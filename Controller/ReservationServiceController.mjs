import crypto from "node:crypto";
import Reservation from "../Models/Reservation.mjs";
import Guest from "../Models/Guests.mjs";
import Room from "../Models/Rooms.mjs";
import Invoice from "../Models/Invoice.mjs";
import Payment from "../Models/Payment.mjs";
import Settings from "../Models/Settings.mjs";
import { sendMail } from "../Utils/mailer.mjs";
import { notifyRole, notifyUser } from "../Utils/notifications.mjs";
import { syncInvoiceStatus, paidTotalForInvoice, refundPaymentRecord } from "../Utils/invoicePaymentSync.mjs";
import { nightsBetween, computeTax, roundMoney, saveInvoiceWithNumber } from "../Utils/billing.mjs";
import { activeStatuses, findDateConflicts, isHardUnavailable } from "../Utils/roomAvailability.mjs";
import { emitRoomStatus } from "../Utils/roomStatusEvents.mjs";
import { paginateQuery } from "../Utils/paginate.mjs";
import { refundStripePayment } from "../Utils/stripeRefund.mjs";
import { ensureGuestProfile } from "../Utils/guestProfile.mjs";

const escapeRegex = (value = "") => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const confirmationCode = () => `LS-${new Date().getFullYear()}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

const staffRoles = ["admin", "manager", "receptionist"];

const formatDate = (value) => {
    const d = new Date(value);
    return Number.isNaN(d.valueOf()) ? String(value || "—") : d.toLocaleDateString("en-US", { weekday: "short", year: "numeric", month: "short", day: "numeric" });
};

/* Build a confirmation / cancellation email including room number and booking dates. */
function buildReservationEmail(reservation, guest, room, { cancellation = false, invoice } = {}) {
    const nights = Math.max(1, Math.round((new Date(reservation.checkOutDate) - new Date(reservation.checkInDate)) / 86400000));
    const lines = [
        `Dear ${guest?.guestName || "Guest"},`,
        cancellation
            ? "Your reservation at LuxuryStay has been cancelled."
            : "Thank you for booking at LuxuryStay — your reservation is confirmed.",
        "",
        `Confirmation code: ${reservation.confirmationCode || ""}`,
        `Room: ${room?.roomType || "Room"}${room?.roomNumber ? `  ·  Room ${room.roomNumber}` : ""}`,
        `Check-in:  ${formatDate(reservation.checkInDate)}`,
        `Check-out: ${formatDate(reservation.checkOutDate)}`,
        `Nights: ${nights}`,
        `Booked on: ${formatDate(reservation.createdAt || new Date())}`,
    ];
    if (!cancellation && invoice?.totalAmount) lines.push(`Total: $${Number(invoice.totalAmount).toFixed(2)}`);
    if (cancellation && reservation.cancellationReason) lines.push(`Cancellation reason: ${reservation.cancellationReason}`);
    lines.push(
        "",
        "With warm regards,",
        "LuxuryStay — The Lusaka Star Hotel"
    );
    return { subject: cancellation ? "Your LuxuryStay reservation has been cancelled" : "Your LuxuryStay booking is confirmed", text: lines.join("\n") };
}

function sendReservationEmail(reservation, guest, room, options = {}) {
    if (!guest?.guestEmail) return;
    const mail = buildReservationEmail(reservation, guest, room, options);
    sendMail({ to: guest.guestEmail, subject: mail.subject, text: mail.text }).catch((error) => console.warn(`Reservation ${options.cancellation ? "cancellation" : "confirmation"} email was not sent: ${error.message}`));
}

async function notifyReservationCreated(req, reservation, guest) {
    const message = `New reservation ${reservation.confirmationCode} from ${guest?.guestName || "a guest"} (${reservation.checkInDate?.toISOString?.().slice(0, 10) || reservation.checkInDate}).`;
    for (const role of staffRoles) {
        await notifyRole(req, role, { title: "New reservation received", message, notificationType: "booking" });
    }
    if (guest?.userId) {
        await notifyUser(req, guest.userId, {
            title: "Reservation confirmed",
            message: `Your stay is confirmed — code ${reservation.confirmationCode}. We look forward to welcoming you.`,
            notificationType: "booking"
        });
    }
}

async function validateBooking({ guestId, roomId, checkInDate, checkOutDate, numberOfGuests, excludeId }) {
    const checkIn = new Date(checkInDate);
    const checkOut = new Date(checkOutDate);
    if (Number.isNaN(checkIn.valueOf()) || Number.isNaN(checkOut.valueOf()) || checkOut <= checkIn) { const error = new Error("Check-out date must be later than check-in date."); error.status = 400; throw error; }
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const checkInDay = new Date(checkIn);
    checkInDay.setHours(0, 0, 0, 0);
    if (checkInDay < today) { const error = new Error("Check-in date cannot be in the past."); error.status = 400; throw error; }
    const [guest, room] = await Promise.all([Guest.findById(guestId), Room.findById(roomId)]);
    if (!guest) { const error = new Error("Guest not found."); error.status = 404; throw error; }
    if (!room) { const error = new Error("Room not found."); error.status = 404; throw error; }
    if (!Number.isFinite(Number(numberOfGuests)) || Number(numberOfGuests) < 1 || Number(numberOfGuests) > room.maxGuests) { const error = new Error("Guest count exceeds this room's capacity."); error.status = 400; throw error; }
    if (isHardUnavailable(room.roomStatus)) { const error = new Error("This room is unavailable."); error.status = 409; throw error; }
    if ((await findDateConflicts(checkIn, checkOut, { roomId, excludeId })).length) { const error = new Error("This room is already booked for the selected dates."); error.status = 409; throw error; }
}

/* Keep a room's status in sync with its active reservations: an in-house guest
   means "occupied", an upcoming stay means "reserved", otherwise "available".
   Maintenance/cleaning are intentional staff states and are deliberately left
   untouched — sync only manages the served states. */
async function syncRoomAvailability(roomId, io) {
    const [checkedIn, active] = await Promise.all([
        Reservation.findOne({ roomId, bookingStatus: "checked-in" }),
        Reservation.findOne({ roomId, bookingStatus: { $in: activeStatuses } })
    ]);
    const current = await Room.findById(roomId).select("roomStatus");
    if (current && isHardUnavailable(current.roomStatus)) return;
    const roomStatus = checkedIn ? "occupied" : active ? "reserved" : "available";
    await Room.findByIdAndUpdate(roomId, { roomStatus }, { runValidators: true });
    emitRoomStatus(io, roomId, roomStatus);
}

/* When a reservation is cancelled, unwind its money trail: void any pending
   (uncollected) claims against the linked invoice and return collected card
   payments automatically. If non-card money remains collected the invoice
   stays on the ledger so revenue is never silently erased — staff are told a
   refund is still due. */
async function refundCollectedCardPayment(payment, invoiceLabel) {
    const refundable = roundMoney(Number(payment.amount || 0) - Number(payment.refundedAmount || 0));
    if (refundable <= 0) return true;
    // Non-card references and non-Stripe card references are skipped by the
    // helper; for an automatic cancellation that means the money could not be
    // returned here, so staff are told (false) rather than falsely cleared.
    const result = await refundStripePayment(payment, refundable);
    if (result.error) {
        console.warn(`Automatic Stripe refund failed for ${payment.transactionId}: ${result.error}`);
        return false;
    }
    if (result.skipped) return false;
    await refundPaymentRecord(payment._id, { amount: refundable, notes: `Automatic refund — ${invoiceLabel} cancelled.` });
    return true;
}

async function reconcileCancellation(reservation, req) {
    const invoice = await Invoice.findOne({ reservationId: reservation._id });
    if (!invoice || invoice.paymentStatus === "cancelled") return;
    const guest = await Guest.findById(reservation.guestId);
    const label = `${guest?.guestName || "A guest"}'s reservation ${reservation.confirmationCode || ""}`;
    const invoiceLabel = invoice.invoiceNumber || String(invoice._id).slice(-6).toUpperCase();
    await Payment.updateMany(
        { invoiceId: invoice._id, paymentStatus: "pending" },
        { paymentStatus: "failed", paymentNotes: "Reservation cancelled." }
    );

    // Collected card payments are returned automatically ONLY when the hotel's
    // cancellation policy allows it. Outside the free-cancellation window — or
    // when refunds are turned off — staff are notified to decide manually.
    const [hotelSettings] = await Settings.find().sort({ _id: 1 }).limit(1);
    const hoursUntilCheckIn = (new Date(reservation.checkInDate).valueOf() - Date.now()) / 3_600_000;
    const freeHours = Number(hotelSettings?.freeCancellationHours ?? 0);
    const withinFreeWindow = freeHours > 0 && hoursUntilCheckIn >= 0 && hoursUntilCheckIn <= freeHours;
    const refundable = hotelSettings?.refundOnCancellation === true || withinFreeWindow;

    const collectedPayments = await Payment.find({ invoiceId: invoice._id, paymentStatus: "paid" });
    let anyRefundFailed = false;
    for (const payment of collectedPayments) {
        if (!refundable) { anyRefundFailed = true; continue; }
        if (payment.paymentMethod !== "card") { anyRefundFailed = true; continue; }
        if (!(await refundCollectedCardPayment(payment, invoiceLabel))) anyRefundFailed = true;
    }

    const netCollected = await paidTotalForInvoice(invoice._id);
    if (collectedPayments.length === 0 || (netCollected <= 0.001 && !anyRefundFailed)) {
        await Invoice.findByIdAndUpdate(invoice._id, { paymentStatus: "cancelled" });
        req.app.get("io")?.to("role:manager").emit("invoice:updated", { _id: invoice._id });
        req.app.get("io")?.to("role:receptionist").emit("invoice:updated", { _id: invoice._id });
        return;
    }

    const amountStillDue = roundMoney(Math.max(netCollected, 0));
    const detail = { title: "Refund required", message: `${label} was cancelled with $${Number(amountStillDue).toFixed(2)} still collected — issue a refund.`, notificationType: "payment" };
    await notifyRole(req, "admin", detail);
    await notifyRole(req, "manager", detail);
    await notifyRole(req, "receptionist", detail);
}

/* Flag invoices that collected more than their (possibly re-priced) total so
   staff are prompted to return the excess instead of pocketing a credit. */
async function notifyOvercollection(invoice, req) {
    if (!invoice) return;
    const paidNet = await paidTotalForInvoice(invoice._id);
    if (paidNet > Number(invoice.totalAmount || 0) + 0.001) {
        const credit = roundMoney(paidNet - Number(invoice.totalAmount || 0));
        const detail = { title: "Refund due", message: `Invoice ${invoice.invoiceNumber || String(invoice._id).slice(-6).toUpperCase()} collected $${Number(paidNet).toFixed(2)} but its total is now $${Number(invoice.totalAmount || 0).toFixed(2)} — refund $${credit.toFixed(2)}.`, notificationType: "payment" };
        await notifyRole(req, "admin", detail);
        await notifyRole(req, "manager", detail);
        await notifyRole(req, "receptionist", detail);
    }
}

export const getAvailableRooms = async (req, res, next) => {
    try {
        const { checkInDate, checkOutDate, numberOfGuests } = req.query;
        const checkIn = new Date(checkInDate);
        const checkOut = new Date(checkOutDate);
        if (!checkInDate || !checkOutDate || Number.isNaN(checkIn.valueOf()) || Number.isNaN(checkOut.valueOf()) || checkOut <= checkIn) {
            return res.status(400).json({ message: "Valid check-in and check-out dates are required." });
        }
        const conflicting = await findDateConflicts(checkIn, checkOut, { select: "roomId" });
        const filter = { roomStatus: { $nin: ["maintenance", "cleaning"] }, _id: { $nin: conflicting.map((reservation) => reservation.roomId) } };
        if (numberOfGuests) filter.maxGuests = { $gte: Number(numberOfGuests) };
        return res.json(await Room.find(filter).sort({ roomPrice: 1, roomNumber: 1 }));
    } catch (error) { return next(error); }
};

export const addReservation = async (req, res, next) => {
    try {
        const { roomId, checkInDate, checkOutDate, numberOfGuests, specialRequest } = req.body;
        // A guest booking is always tied to the signed-in user's own profile;
        // staff must name the guest explicitly. Resolve (and if necessary
        // rebuild) the guest profile so an account whose Guest record was
        // deleted can still complete a booking instead of failing with
        // "Guest not found."
        const guestId = req.user?.role === "guest"
            ? (await ensureGuestProfile(req.user))?._id
            : req.body.guestId;
        if (!guestId || !roomId || !checkInDate || !checkOutDate || !numberOfGuests) return res.status(400).json({ message: "Guest, room, dates, and guest count are required." });
        await validateBooking({ guestId, roomId, checkInDate, checkOutDate, numberOfGuests });
        let reservation;
        try {
            reservation = await Reservation.create({ guestId, roomId, checkInDate, checkOutDate, numberOfGuests, specialRequest, confirmationCode: confirmationCode(), bookingStatus: "confirmed", bookingSource: req.user?.role === "guest" ? "direct" : "walk-in" });
        } catch (error) {
            // The partial unique index on (roomId, checkInDate, checkOutDate)
            // prevents two concurrent bookings for the same stay.
            if (error?.code === 11000) return res.status(409).json({ message: "This room was just booked for the selected dates." });
            throw error;
        }
        // Only an idle room becomes "reserved"; a room that is already occupied
        // by a checked-in guest (or held by staff) keeps its truer status.
        const bookedRoom = await Room.findById(roomId).select("roomStatus");
        if (bookedRoom && bookedRoom.roomStatus === "available") {
            await Room.findByIdAndUpdate(roomId, { roomStatus: "reserved" });
            emitRoomStatus(req.app?.get?.("io"), roomId, "reserved");
        }

        // Auto-generate the invoice for this stay so guests can pay online
        // (e.g. via Stripe) as soon as the booking is confirmed. Night count,
        // tax and cents come from the shared billing helpers so booking,
        // checkout and re-pricing never disagree.
        const room = await Room.findById(roomId);
        const nightsBooked = nightsBetween(checkInDate, checkOutDate);
        const roomCharges = roundMoney((room?.roomPrice || 0) * nightsBooked);
        const [hotelSettings] = await Settings.find().sort({ _id: 1 }).limit(1);
        const taxPercentage = Number(hotelSettings?.taxPercentage ?? 9);
        const tax = computeTax(roomCharges, taxPercentage);
        const invoice = await saveInvoiceWithNumber({
            guestId,
            roomId,
            reservationId: reservation._id,
            roomCharges,
            tax,
            totalAmount: roundMoney(roomCharges + tax),
            paymentStatus: "pending",
        });

        const guest = await Guest.findById(guestId);
        sendReservationEmail(reservation, guest, room, { invoice });
        await notifyReservationCreated(req, reservation, guest);
        req.app.get("io")?.to("role:manager").emit("reservation:created", reservation.toObject());
        req.app.get("io")?.to("role:receptionist").emit("reservation:created", reservation.toObject());
        return res.status(201).json({ message: "Reservation created successfully.", reservation, invoice });
    } catch (error) { return next(error); }
};

export const getReservations = async (req, res, next) => {
    try { return res.json(await paginateQuery(Reservation, req.user?.role === "guest" ? { guestId: req.user.guestId } : {}, req, { populate: ["guestId", "roomId"], sort: { checkInDate: -1 } })); }
    catch (error) { return next(error); }
};

export const getReservationById = async (req, res, next) => {
    try {
        const reservation = await Reservation.findById(req.params.id).populate("guestId").populate("roomId");
        if (!reservation || (req.user?.role === "guest" && reservation.guestId._id.toString() !== req.user.guestId)) return res.status(404).json({ message: "Reservation not found." });
        return res.json(reservation);
    } catch (error) { return next(error); }
};

export const updateReservation = async (req, res, next) => {
    try {
        const reservation = await Reservation.findById(req.params.id);
        if (!reservation) return res.status(404).json({ message: "Reservation not found." });
        if (req.user?.role === "guest" && reservation.guestId.toString() !== req.user.guestId) return res.status(403).json({ message: "You can only change your own reservation." });

        // Staff-driven status transitions.
        const { bookingStatus, reason } = req.body;
        if (bookingStatus) {
            if (req.user?.role === "guest") return res.status(403).json({ message: "Guests cannot change the status of a reservation." });
            if (bookingStatus === "checked-in" || bookingStatus === "checked-out") {
                // Stay transitions only happen through the check-in flow, which
                // keeps the CheckInOut ledger, the room state and the invoice in
                // sync. A bare status change here would bypass all of that.
                return res.status(409).json({ message: "Check-in and check-out happen through the dedicated check-in flow." });
            }
            const valid = ["pending", "confirmed", "cancelled"];
            if (!valid.includes(bookingStatus)) return res.status(400).json({ message: "Invalid reservation status." });
            if (bookingStatus === "cancelled") {
                if (["checked-in", "checked-out"].includes(reservation.bookingStatus)) return res.status(409).json({ message: "This reservation cannot be cancelled." });
                reservation.bookingStatus = "cancelled";
                reservation.cancellationReason = reason?.trim();
                await reservation.save();
                await syncRoomAvailability(reservation.roomId, req.app?.get?.("io"));
                await reconcileCancellation(reservation, req);
                const populated = await Reservation.findById(reservation._id).populate("guestId").populate("roomId");
                const guest = await Guest.findById(reservation.guestId);
                const room = await Room.findById(reservation.roomId);
                sendReservationEmail(reservation, guest, room, { cancellation: true });
                if (guest?.userId) {
                    await notifyUser(req, guest.userId, {
                        title: "Reservation cancelled",
                        message: `Your reservation ${reservation.confirmationCode || ""} was cancelled.`,
                        notificationType: "booking"
                    });
                }
                return res.json({ message: "Reservation cancelled successfully.", reservation: populated });
            }
            return res.status(409).json({ message: "This reservation cannot be modified." });
        }

        if (["checked-in", "checked-out"].includes(reservation.bookingStatus)) return res.status(409).json({ message: "This reservation cannot be modified." });
        await validateBooking({ guestId: reservation.guestId, roomId: req.body.roomId || reservation.roomId, checkInDate: req.body.checkInDate || reservation.checkInDate, checkOutDate: req.body.checkOutDate || reservation.checkOutDate, numberOfGuests: req.body.numberOfGuests || reservation.numberOfGuests, excludeId: reservation._id });
        const previousRoom = String(reservation.roomId);
        const allowed = ["roomId", "checkInDate", "checkOutDate", "numberOfGuests", "specialRequest"];
        for (const key of allowed) if (req.body[key] !== undefined) reservation[key] = req.body[key];
        await reservation.save();
        if (String(reservation.roomId) !== previousRoom) {
            await syncRoomAvailability(previousRoom, req.app?.get?.("io"));
            const newRoom = await Room.findById(reservation.roomId).select("roomStatus");
            if (newRoom && newRoom.roomStatus === "available") {
                await Room.findByIdAndUpdate(reservation.roomId, { roomStatus: "reserved" }, { runValidators: true });
                emitRoomStatus(req.app?.get?.("io"), reservation.roomId, "reserved");
            }
        }
        // A date or room change alters what the guest owes: re-price the linked
        // invoice and re-derive its payment status so it never shows stale totals.
        const invoice = await Invoice.findOne({ reservationId: reservation._id });
        if (invoice) {
            const [room, [hotelSettings]] = await Promise.all([Room.findById(reservation.roomId), Settings.find().sort({ _id: 1 }).limit(1)]);
            const nightsBooked = nightsBetween(reservation.checkInDate, reservation.checkOutDate);
            const taxPercentage = Number(hotelSettings?.taxPercentage ?? 9);
            invoice.roomCharges = roundMoney((room?.roomPrice || 0) * nightsBooked);
            const subtotal = Number(invoice.roomCharges || 0) + Number(invoice.foodCharges || 0) + Number(invoice.laundryCharges || 0) + Number(invoice.otherCharges || 0);
            invoice.tax = computeTax(subtotal, taxPercentage);
            invoice.totalAmount = roundMoney(subtotal + invoice.tax);
            await invoice.save();
            await syncInvoiceStatus(invoice._id);
            await notifyOvercollection(invoice, req);
        }
        const updatedByStaff = req.user?.role !== "guest";
        const guest = reservation.guestId ? await Guest.findById(reservation.guestId) : null;
        if (updatedByStaff) {
            if (guest?.userId) {
                await notifyUser(req, guest.userId, {
                    title: req.body.bookingStatus ? "Reservation confirmed" : "Reservation updated",
                    message: `Your reservation ${reservation.confirmationCode || ""} ${req.body.bookingStatus ? `is now ${req.body.bookingStatus}` : "was updated by the hotel"}.`,
                    notificationType: "booking"
                });
            }
        } else {
            const detail = { title: "Reservation updated by guest", message: `${guest?.guestName || "A guest"} changed reservation ${reservation.confirmationCode || ""}.` };
            await notifyRole(req, "admin", { ...detail, notificationType: "booking" });
            await notifyRole(req, "manager", { ...detail, notificationType: "booking" });
            await notifyRole(req, "receptionist", { ...detail, notificationType: "booking" });
            req.app.get("io")?.to("role:manager").emit("reservation:updated", reservation.toObject());
            req.app.get("io")?.to("role:receptionist").emit("reservation:updated", reservation.toObject());
        }
        return res.json({ message: "Reservation updated successfully.", reservation });
    } catch (error) { return next(error); }
};

export const cancelReservation = async (req, res, next) => {
    try {
        const reservation = await Reservation.findById(req.params.id);
        if (!reservation) return res.status(404).json({ message: "Reservation not found." });
        if (req.user?.role === "guest" && reservation.guestId.toString() !== req.user.guestId) return res.status(403).json({ message: "You can only cancel your own reservation." });
        if (["checked-in", "checked-out"].includes(reservation.bookingStatus)) return res.status(409).json({ message: "This reservation cannot be cancelled." });
        reservation.bookingStatus = "cancelled";
        reservation.cancellationReason = req.body.reason?.trim();
        await reservation.save();
        await syncRoomAvailability(reservation.roomId, req.app?.get?.("io"));
        await reconcileCancellation(reservation, req);
        const guest = reservation.guestId ? await Guest.findById(reservation.guestId) : null;
        const room = await Room.findById(reservation.roomId);
        if (guest) sendReservationEmail(reservation, guest, room, { cancellation: true });
        if (req.user?.role === "guest") {
            const detail = { title: "Reservation cancelled by guest", message: `${guest?.guestName || "A guest"} cancelled reservation ${reservation.confirmationCode || ""}${reservation.cancellationReason ? ` — ${reservation.cancellationReason}` : ""}.`, notificationType: "booking" };
            await notifyRole(req, "admin", detail);
            await notifyRole(req, "manager", detail);
            await notifyRole(req, "receptionist", detail);
            req.app.get("io")?.to("role:manager").emit("reservation:cancelled", reservation.toObject());
            req.app.get("io")?.to("role:receptionist").emit("reservation:cancelled", reservation.toObject());
        } else if (guest?.userId) {
            await notifyUser(req, guest.userId, {
                title: "Reservation cancelled",
                message: `Your reservation ${reservation.confirmationCode || ""} was cancelled${reservation.cancellationReason ? ` — ${reservation.cancellationReason}` : " by the hotel"}.`,
                notificationType: "booking"
            });
        }
        return res.json({ message: "Reservation cancelled successfully.", reservation });
    } catch (error) { return next(error); }
};

export const deleteReservation = async (req, res, next) => {
    try {
        const reservation = await Reservation.findById(req.params.id);
        if (!reservation) return res.status(404).json({ message: "Reservation not found." });
        if (["checked-in", "checked-out"].includes(reservation.bookingStatus)) return res.status(409).json({ message: "This reservation cannot be deleted." });
        const guest = reservation.guestId ? await Guest.findById(reservation.guestId) : null;
        const room = await Room.findById(reservation.roomId);
        await reservation.deleteOne();
        await syncRoomAvailability(reservation.roomId, req.app?.get?.("io"));
        await reconcileCancellation(reservation, req);
        if (guest) sendReservationEmail(reservation, guest, room, { cancellation: true });
        return res.json({ message: "Reservation deleted successfully." });
    } catch (error) { return next(error); }
};

export const searchReservation = async (req, res, next) => {
    try {
        const query = req.body.searchQuery?.trim();
        const filter = {};
        if (query) {
            const regex = escapeRegex(query);
            const orConditions = [
                { bookingStatus: { $regex: regex, $options: "i" } },
                { confirmationCode: { $regex: regex, $options: "i" } }
            ];
            if (req.user?.role !== "guest") {
                // Staff can search by guest name/email
                const guests = await Guest.find({
                    $or: [
                        { guestName: { $regex: regex, $options: "i" } },
                        { email: { $regex: regex, $options: "i" } }
                    ]
                }).select("_id").lean();
                const guestIds = guests.map(g => g._id);
                if (guestIds.length > 0) {
                    orConditions.push({ guestId: { $in: guestIds } });
                }
            }
            filter.$or = orConditions;
        }
        if (req.user?.role === "guest") filter.guestId = req.user.guestId;
        return res.json(await Reservation.find(filter).populate("guestId").populate("roomId"));
    } catch (error) { return next(error); }
};
export const filterReservation = async (req, res, next) => { try { const filter = req.body.bookingStatus ? { bookingStatus: req.body.bookingStatus } : {}; if (req.user?.role === "guest") filter.guestId = req.user.guestId; return res.json(await Reservation.find(filter).populate("guestId").populate("roomId")); } catch (error) { return next(error); } };
