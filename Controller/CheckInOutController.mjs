import crypto from "node:crypto";
import CheckInOut from "../Models/CheckInOut.mjs";
import Room from "../Models/Rooms.mjs";
import Guest from "../Models/Guests.mjs";
import Invoice from "../Models/Invoice.mjs";
import Service from "../Models/Services.mjs";
import Settings from "../Models/Settings.mjs";
import Reservation from "../Models/Reservation.mjs";
import { notifyRole } from "../Utils/notifications.mjs";
import { syncInvoiceStatus, paidTotalForInvoice, remainingForInvoice } from "../Utils/invoicePaymentSync.mjs";
import { nightsBetween, roundMoney, computeTax, saveInvoiceWithNumber } from "../Utils/billing.mjs";
import { emitRoomStatus } from "../Utils/roomStatusEvents.mjs";

/* Flag invoices that collected more than their total so staff are prompted to
   return the excess instead of pocketing a credit. */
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


export const checkInGuest = async (req, res) => {

    try {

        const {
            guestId,
            roomId,
            reservationId,
            checkInDate,
            numberOfGuests,
            keyReference
        } = req.body;


        const guest =
            await Guest.findById(guestId);


        if (!guest) {

            return res.status(404).json({ message: "Guest Not Found" });

        }


        const room =
            await Room.findById(roomId);


        if (!room) {

            return res.status(404).json({ message: "Room Not Found" });

        }


        if (room.roomStatus !== "available" && room.roomStatus !== "reserved") {

            return res.status(409).json({ message: "Room is not available for check-in!" });

        }


if (!reservationId) return res.status(400).json({ message: "A confirmed reservation is required for check-in." });
        const reservation = await Reservation.findById(reservationId);
        if (!reservation || reservation.bookingStatus !== "confirmed" || reservation.guestId.toString() !== guestId || reservation.roomId.toString() !== roomId) {
            return res.status(409).json({ message: "The reservation is not valid for this guest and room." });
        }
        if (await CheckInOut.exists({ reservationId, checkInStatus: "checked-in" })) return res.status(409).json({ message: "This reservation is already checked in." });

        const guestCount = Number(numberOfGuests) > 0 ? Number(numberOfGuests) : Number(reservation.numberOfGuests || 1);
        if (!Number.isFinite(guestCount) || guestCount < 1 || guestCount > Number(room.maxGuests || 0)) {
            return res.status(400).json({ message: `Guest count must be between 1 and the room capacity (${room.maxGuests}).` });
        }
        if (!checkInDate || Number.isNaN(new Date(checkInDate).valueOf())) {
            return res.status(400).json({ message: "A valid check-in date is required." });
        }
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const checkInDay = new Date(checkInDate);
        checkInDay.setHours(0, 0, 0, 0);
        if (checkInDay > today) {
            return res.status(400).json({ message: "Check-in date cannot be in the future." });
        }

        const checkIn =
            new CheckInOut({

                guestId,
                roomId,
                reservationId,
                checkInDate,
                numberOfGuests: guestCount,
                keyReference,
                keyIssuedAt: new Date(),
                checkInStatus: "checked-in"

            });


        await checkIn.save();


await Room.findByIdAndUpdate(

            roomId,

            {

                roomStatus: "occupied"

            }

        );
        emitRoomStatus(req.app?.get?.("io"), roomId, "occupied");
        reservation.bookingStatus = "checked-in";
        await reservation.save();

        // Create an invoice at check-in so charges can accumulate
        // during the stay. Room charges are pre-computed from the
        // booked nights; additional services are added at checkout.
        const nights = nightsBetween(checkIn.checkInDate, reservation.checkOutDate);
        const roomPrice = Number(room?.roomPrice || 0);
        const roomChargesAtCheckIn = roundMoney(roomPrice * nights);
        const existingInvoice = await Invoice.findOne({ reservationId: reservation._id });
        if (!existingInvoice) {
            const initialInvoice = await saveInvoiceWithNumber({
                guestId: checkIn.guestId,
                roomId: checkIn.roomId,
                reservationId: reservation._id,
                roomCharges: roomChargesAtCheckIn,
                foodCharges: 0,
                laundryCharges: 0,
                otherCharges: 0,
                tax: 0,
                totalAmount: roomChargesAtCheckIn,
                paymentStatus: "pending"
            });
            await syncInvoiceStatus(initialInvoice._id);
        }

        res.send({

            successMessage:
                "Guest Checked-In Successfully!"

        });


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const checkOutGuest = async (req, res) => {

    try {

        const { id } = req.params;


        const checkIn =
            await CheckInOut.findById(id);


        if (!checkIn) {

            return res.status(404).json({ message: "Check-In Record Not Found" });

        }


        if (checkIn.checkInStatus === "checked-out") return res.status(409).json({ message: "Guest is already checked out." });
const checkOutDate =
            new Date();


        // The booking auto-creates an invoice linked to the reservation. Manual
        // invoices are not always linked, so also fall back to the guest+room
        // invoice (most recent first) to avoid generating a duplicate for the
        // same stay and double-charging its services.
        const reservation = checkIn.reservationId ? await Reservation.findById(checkIn.reservationId) : null;
        const bookedNights = reservation
            ? nightsBetween(reservation.checkInDate, reservation.checkOutDate)
            : nightsBetween(checkIn.checkInDate, checkOutDate);
        // Charge by nights of occupancy, ignoring the clock: a checkout at 11am
        // on the scheduled departure day is still the booked number of nights.
        // Only a checkout that rolls past the departure midnight adds nights.
        const checkoutDay = new Date(checkOutDate);
        checkoutDay.setHours(0, 0, 0, 0);
        const actualNights = nightsBetween(checkIn.checkInDate, checkoutDay);
        const nights = Math.max(bookedNights, actualNights);

        const existingInvoiceByReservation = checkIn.reservationId ? await Invoice.findOne({ reservationId: checkIn.reservationId }) : null;
        const stayStart = new Date(checkIn.checkInDate);
        stayStart.setHours(0, 0, 0, 0);
        const existingInvoiceFallback = !existingInvoiceByReservation
            ? await Invoice.findOne({
                guestId: checkIn.guestId,
                roomId: checkIn.roomId,
                // Only an invoice created during THIS stay may be reused; a
                // previous stay's invoice must never absorb this stay's charges.
                createdAt: { $gte: stayStart }
            }).sort({ createdAt: -1 })
            : null;

        const [room, services, settings] = await Promise.all([
            Room.findById(checkIn.roomId),
            Service.find({ guestId: checkIn.guestId, roomId: checkIn.roomId, serviceStatus: "completed", invoiceBilled: { $ne: true } }),
            Settings.findOne()
        ]);
        const roomCharges = roundMoney(Number(room?.roomPrice || 0) * nights);
        const foodChargesAdded = services.filter((service) => service.serviceType === "food").reduce((sum, service) => sum + Math.max(0, Number(service.servicePrice || 0)), 0);
        const laundryChargesAdded = services.filter((service) => service.serviceType === "laundry").reduce((sum, service) => sum + Math.max(0, Number(service.servicePrice || 0)), 0);
        const otherChargesAdded = services.filter((service) => !["food", "laundry"].includes(service.serviceType)).reduce((sum, service) => sum + Math.max(0, Number(service.servicePrice || 0)), 0);
        const taxPercentage = Number(settings?.taxPercentage ?? 9);

        let invoice = existingInvoiceByReservation || existingInvoiceFallback;
        if (!invoice) {
            const foodC = roundMoney(foodChargesAdded);
            const laundryC = roundMoney(laundryChargesAdded);
            const otherC = roundMoney(otherChargesAdded);
            const subtotal = roundMoney(roomCharges + foodC + laundryC + otherC);
            const tax = computeTax(subtotal, taxPercentage);
            invoice = await saveInvoiceWithNumber({
                guestId: checkIn.guestId,
                roomId: checkIn.roomId,
                reservationId: checkIn.reservationId,
                roomCharges,
                foodCharges: foodC,
                laundryCharges: laundryC,
                otherCharges: otherC,
                tax,
                totalAmount: roundMoney(subtotal + tax),
                paymentStatus: "pending"
            });
        } else {
            // Link a manual invoice to the reservation so later lookups and the
            // reports can always trace the stay.
            if (!invoice.reservationId && checkIn.reservationId) invoice.reservationId = checkIn.reservationId;
            // The booking created this invoice with room charges and tax. An
            // extended (late) checkout grew the actual stay, so recompute the
            // room charge from the nights actually stayed — never less than the
            // nights originally booked — and add the stay services on top.
            invoice.roomCharges = roomCharges;
            invoice.foodCharges = roundMoney(Number(invoice.foodCharges || 0) + foodChargesAdded);
            invoice.laundryCharges = roundMoney(Number(invoice.laundryCharges || 0) + laundryChargesAdded);
            invoice.otherCharges = roundMoney(Number(invoice.otherCharges || 0) + otherChargesAdded);
            const subtotal = roundMoney(Number(invoice.roomCharges || 0) + Number(invoice.foodCharges || 0) + Number(invoice.laundryCharges || 0) + Number(invoice.otherCharges || 0));
            invoice.tax = computeTax(subtotal, taxPercentage);
            invoice.totalAmount = roundMoney(subtotal + invoice.tax);
            await invoice.save();
        }
        // Only fully-added services may never be billed twice on a later checkout.
        if (services.length) {
            await Service.updateMany(
                { _id: { $in: services.map((service) => service._id) } },
                { $set: { invoiceBilled: true } }
            );
        }
        // Adding stay charges changed the balance — re-derive the invoice's
        // payment status from real Payment records so a guest who prepaid at
        // booking is correctly shown with a remaining balance, not a false
        // "paid" flag from before the extra charges existed.
        await syncInvoiceStatus(invoice._id);
        await notifyOvercollection(invoice, req);

        // Block checkout if there's an outstanding balance
        const remaining = remainingForInvoice(invoice._id);
        if (remaining > 0) {
            return res.status(409).json({ message: `Cannot check out with outstanding balance of $${Number(remaining).toFixed(2)}. Please settle the invoice first.` });
        }

        // Only once the invoice is settled do we flip the stay state, so a
        // failed invoice never leaves a half-checked-out guest mid-stay.
        await CheckInOut.findByIdAndUpdate(
            id,
            {
                checkOutDate,
                checkInStatus: "checked-out",
                keyReturnedAt: new Date()
            },
            { new: true }
        );
        await Room.findByIdAndUpdate(checkIn.roomId, { roomStatus: "cleaning" });
        emitRoomStatus(req.app?.get?.("io"), checkIn.roomId, "cleaning");
        if (checkIn.reservationId) await Reservation.findByIdAndUpdate(checkIn.reservationId, { bookingStatus: "checked-out" });
        await notifyRole(req, "housekeeping", { title: "Room cleaning required", message: `Room ${checkIn.roomId} requires cleaning after checkout.`, notificationType: "housekeeping" });


        res.send({

            successMessage:
                "Guest Checked-Out Successfully!",
            invoice

        });


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const getCheckIns = async (req, res) => {

    try {

        const checkIns =
            await CheckInOut.find({

                checkInStatus: "checked-in"

            })
            .populate("guestId")
            .populate("roomId")
            .populate("reservationId");


        res.send(checkIns);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const getCheckOuts = async (req, res) => {

    try {

        const checkOuts =
            await CheckInOut.find({

                checkInStatus: "checked-out"

            })
            .populate("guestId")
            .populate("roomId")
            .populate("reservationId");


        res.send(checkOuts);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const getCheckInById = async (req, res) => {

    try {

        const { id } = req.params;


        const checkIn =
            await CheckInOut.findById(id)
                .populate("guestId")
                .populate("roomId")
                .populate("reservationId");


        if (checkIn) {

            res.send(checkIn);

        } else {

            res.status(404).json({ message: "Check-In Record Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};
