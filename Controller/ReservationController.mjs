import Reservation from "../Models/Reservation.mjs";
import Guest from "../Models/Guests.mjs";
import Room from "../Models/Rooms.mjs";
import Invoice from "../Models/Invoice.mjs";
import Payment from "../Models/Payment.mjs";
import { syncInvoiceStatus, paidTotalForInvoice } from "../Utils/invoicePaymentSync.mjs";
import { findDateConflicts, activeStatuses, isHardUnavailable } from "../Utils/roomAvailability.mjs";

const escapeRegex = (value = "") => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const isGuest = (req) => req.user?.role === "guest";

/* When a reservation is cancelled or deleted, cascade to the linked
   invoice and its pending payments so the books stay consistent. */
const cancelReservationInvoice = async (reservationId) => {
    try {
        const invoice = await Invoice.findOne({ reservationId });
        if (!invoice || invoice.paymentStatus === "cancelled") return;
        await Payment.updateMany(
            { invoiceId: invoice._id, paymentStatus: "pending" },
            { paymentStatus: "failed", paymentNotes: "Reservation cancelled." }
        );
        await Invoice.findByIdAndUpdate(invoice._id, { paymentStatus: "cancelled" });
    } catch (err) {
        console.warn("Reservation cascade cancellation failed:", err.message);
    }
};

export const addReservation = async (req, res) => {

    try {

        const {
            guestId,
            roomId,
            checkInDate,
            checkOutDate,
            numberOfGuests,
            specialRequest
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


        // Validate guest count against room capacity
        const requestedGuests = Number(numberOfGuests);
        if (!Number.isFinite(requestedGuests) || requestedGuests < 1) {
            return res.status(400).json({ message: "Number of guests must be at least 1." });
        }
        if (requestedGuests > Number(room.maxGuests || 0)) {
            return res.status(400).json({ message: `Guest count exceeds room capacity (${room.maxGuests}).` });
        }

        // Check for date overlaps with existing active reservations for this room
        // Parse dates as UTC to avoid timezone issues (off-by-one day bugs)
        const checkIn = new Date(checkInDate + 'T00:00:00Z');
        const checkOut = new Date(checkOutDate + 'T00:00:00Z');
        if (Number.isNaN(checkIn.valueOf()) || Number.isNaN(checkOut.valueOf()) || checkOut <= checkIn) {
            return res.status(400).json({ message: "Valid check-in and check-out dates are required." });
        }

        const conflicting = await findDateConflicts(checkIn, checkOut, { roomId, select: "_id" });
        if (conflicting.length > 0) {
            return res.status(409).json({ message: "This room is not available for the selected dates." });
        }

        // Room must not be hard-unavailable (maintenance/cleaning); occupied is allowed
        // for non-overlapping dates, which findDateConflicts will enforce.
        if (isHardUnavailable(room.roomStatus)) {
            return res.status(409).json({ message: "Room is not available for booking." });
        }


        const reservation =
            new Reservation({

                guestId,
                roomId,
                checkInDate,
                checkOutDate,
                numberOfGuests: requestedGuests,
                specialRequest,
                bookingStatus: "confirmed"

            });


        await reservation.save();

        // Set room to "reserved" status for confirmed bookings (not "occupied")
        await Room.findByIdAndUpdate(

            roomId,

            {
                roomStatus: "reserved"
            }

        );

        const populated = await Reservation.findById(reservation._id).populate("guestId").populate("roomId");
        res.send(populated);


    } catch (error) {

        console.log(error);

        // Handle duplicate key error for unique index on room+dates
        if (error?.code === 11000) {
            return res.status(409).json({ message: "This room is not available for the selected dates." });
        }
        if (error?.name === "ValidationError") {
            return res.status(400).json({ message: error.message });
        }

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};


export const getReservations = async (req, res) => {

    try {

        const Reservations =
            await Reservation.find()
                .populate("guestId")
                .populate("roomId");


        res.send(Reservations);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};


export const getReservationById = async (req, res) => {

    try {

        const { id } = req.params;


        const reservation =
            await Reservation.findById(id)
                .populate("guestId")
                .populate("roomId");


        if (reservation) {

            res.send(reservation);

        } else {

            res.status(404).json({ message: "Reservation Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};


export const updateReservation = async (req, res) => {

    try {

        const { id } = req.params;


        const {
            checkInDate,
            checkOutDate,
            numberOfGuests,
            specialRequest,
            bookingStatus
        } = req.body;

        // Parse dates as UTC to avoid timezone issues
        const checkIn = checkInDate ? new Date(checkInDate + 'T00:00:00Z') : null;
        const checkOut = checkOutDate ? new Date(checkOutDate + 'T00:00:00Z') : null;
        if ((checkIn && Number.isNaN(checkIn.valueOf())) || (checkOut && Number.isNaN(checkOut.valueOf())) || (checkIn && checkOut && checkOut <= checkIn)) {
            return res.status(400).json({ message: "Valid check-in and check-out dates are required." });
        }

        const reservation =
            await Reservation.findByIdAndUpdate(

                id,

                {

                    checkInDate: checkIn?.toISOString().split('T')[0] || checkInDate,
                    checkOutDate: checkOut?.toISOString().split('T')[0] || checkOutDate,
                    numberOfGuests,
                    specialRequest,
                    bookingStatus

                },

                {

                    new: true,
                    runValidators: true

                }

            );


        if (reservation) {

            if (isGuest(req) && reservation.guestId.toString() !== req.user.guestId) {
                return res.status(403).json({ message: "Access denied." });
            }

            if (bookingStatus === "cancelled") {
                await cancelReservationInvoice(id);
                // Mark room available again since the guest is no longer staying
                await Room.findByIdAndUpdate(reservation.roomId, { roomStatus: "available" });
            }

            // At check-out, verify the linked invoice is fully settled.
            // A reservation should not be marked checked-out with an
            // outstanding balance — this is the final folio reconciliation.
            if (bookingStatus === "checked-out") {
                try {
                    const invoice = await Invoice.findOne({ reservationId: id });
                    if (invoice && invoice.paymentStatus !== "cancelled") {
                        const paid = await paidTotalForInvoice(invoice._id);
                        const total = Number(invoice.totalAmount || 0);
                        if (paid < total - 0.001) {
                            return res.status(409).json({ message: `Cannot mark reservation as checked-out: Invoice has outstanding balance of $${(total - paid).toFixed(2)}.` });
                        }
                    }
                } catch (err) {
                    return res.status(500).json({ message: "Check-out invoice reconciliation failed." });
                }
            }

            const populated = await Reservation.findById(reservation._id).populate("guestId").populate("roomId");
            res.send(populated);

        } else {

            res.status(404).json({ message: "Reservation Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};


export const deleteReservation = async (req, res) => {

    try {

        const { id } = req.params;


        const reservation =
            await Reservation.findByIdAndDelete(id);


        if (reservation) {

            if (isGuest(req) && reservation.guestId.toString() !== req.user.guestId) {
                return res.status(403).json({ message: "Access denied." });
            }

            await cancelReservationInvoice(id);

            // Mark room for cleaning instead of directly available;
            // a cancelled reservation's room must be inspected
            // before being offered again.
            await Room.findByIdAndUpdate(

                reservation.roomId,

                {

                    roomStatus: "cleaning"

                }

            );


            res.send({

                successMessage:
                    "Reservation Deleted Successfully"

            });

        } else {

            res.status(404).json({ message: "Reservation Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};


export const searchReservation = async (req, res) => {

    try {

        const { searchQuery } = req.body;

        if (!searchQuery || !searchQuery.trim()) {
            return res.send([]);
        }

        const regex = new RegExp(escapeRegex(searchQuery), 'i');

        const searchedData = await Reservation.find({
            $or: [
                { confirmationCode: { $regex: regex } },
                { bookingStatus: { $regex: regex } },
            ]
        }).populate("guestId").populate("roomId");

        const guestMatch = await Guest.find({ guestName: { $regex: regex } }).select("_id");
        const roomMatch = await Room.find({ roomNumber: { $regex: RegExp(escapeRegex(searchQuery), 'i') } }).select("_id");

        const guestIds = guestMatch.map((g) => g._id);
        const roomIds = roomMatch.map((r) => r._id);

        const additionalData = await Reservation.find({
            $or: [
                { guestId: { $in: guestIds } },
                { roomId: { $in: roomIds } },
            ]
        }).populate("guestId").populate("roomId");

        const seen = new Set();
        const combined = [];
        for (const item of [...searchedData, ...additionalData]) {
            const key = item._id.toString();
            if (!seen.has(key)) {
                seen.add(key);
                combined.push(item);
            }
        }

        res.send(combined);

    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};


export const filterReservation = async (req, res) => {

    try {

        const { bookingStatus } = req.body;


        const filteredData =
            await Reservation.find({

                bookingStatus

            })
                .populate("guestId")
                .populate("roomId");


        console.log(filteredData);


        res.send(filteredData);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};