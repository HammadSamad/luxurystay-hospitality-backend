import mongoose from "mongoose";
import User from "../Models/User.mjs";
import Guest from "../Models/Guests.mjs";
import Reservation from "../Models/Reservation.mjs";
import Invoice from "../Models/Invoice.mjs";
import Payment from "../Models/Payment.mjs";
import Service from "../Models/Services.mjs";
import Maintenance from "../Models/Maintenance.mjs";
import Feedback from "../Models/Feedback.mjs";
import CheckInOut from "../Models/CheckInOut.mjs";
import Notification from "../Models/Notification.mjs";
import { invalidateUser } from "../Middleware/auth.mjs";

// Right to access: returns everything we hold about the signed-in guest in a
// portable JSON document. Only guest accounts carry personal data here.
export const exportMyData = async (req, res, next) => {
    try {
        const user = await User.findById(req.user.id).select("-hashedPassword -emailVerificationOtpHash -emailVerificationOtpExpiresAt");
        if (!user) return res.status(404).json({ message: "User not found." });
        if (user.role !== "guest") return res.status(403).json({ message: "Only guest accounts can request their personal data." });
        const guestId = user.guestId;
        const [guest, reservations, invoices, payments, services, maintenanceRequests, feedback, notifications] = await Promise.all([
            guestId ? Guest.findById(guestId) : null,
            guestId ? Reservation.find({ guestId }).sort({ checkInDate: -1 }) : [],
            guestId ? Invoice.find({ guestId }).sort({ createdAt: -1 }) : [],
            guestId ? Payment.find({ guestId }).sort({ paymentDate: -1 }) : [],
            guestId ? Service.find({ guestId }).sort({ requestDate: -1 }) : [],
            guestId ? Maintenance.find({ guestId }).sort({ reportedDate: -1 }) : [],
            guestId ? Feedback.find({ guestId }).sort({ createdAt: -1 }) : [],
            Notification.find({ userId: user._id }).sort({ notificationDate: -1 })
        ]);
        return res.json({
            generatedAt: new Date().toISOString(),
            user: {
                id: user._id,
                username: user.username,
                email: user.email,
                phone: user.phone,
                role: user.role,
                isEmailVerified: user.isEmailVerified,
                createdAt: user.createdAt
            },
            guest,
            reservations,
            invoices,
            payments,
            services,
            maintenanceRequests,
            feedback,
            notifications
        });
    } catch (error) { return next(error); }
};

// Right to erasure: removes the guest account and severs personal data from
// business records. Financial/operational documents are kept for accounting
// purposes but the guestId link is removed so nothing can be traced back to
// the individual. Requires an explicit confirmation to prevent accidents.
export const eraseMyData = async (req, res, next) => {
    try {
        if (req.body.confirm !== true) return res.status(400).json({ message: "Confirm the erasure with { confirm: true } to continue." });
        const user = await User.findById(req.user.id);
        if (!user) return res.status(404).json({ message: "User not found." });
        if (user.role !== "guest") return res.status(403).json({ message: "Only guest accounts can be erased." });
        const guestId = user.guestId;

        if (guestId) {
            // guestId is required on these business records, so a null writes
            // would violate the schema on the next save. Instead the link is
            // repointed to a sentinel ObjectId that matches no guest — the
            // personal record is deleted and nothing traces back to the person.
            const erased = new mongoose.Types.ObjectId("000000000000000000000000");
            await Promise.all([
                Reservation.updateMany({ guestId }, { $set: { guestId: erased } }),
                Invoice.updateMany({ guestId }, { $set: { guestId: erased } }),
                Payment.updateMany({ guestId }, { $set: { guestId: erased } }),
                Service.updateMany({ guestId }, { $set: { guestId: erased } }),
                Maintenance.updateMany({ guestId }, { $set: { guestId: erased } }),
                CheckInOut.updateMany({ guestId }, { $set: { guestId: erased } }),
                Feedback.deleteMany({ guestId }),
                Guest.deleteOne({ _id: guestId })
            ]);
        }
        await Promise.all([
            Notification.deleteMany({ userId: user._id }),
            User.deleteOne({ _id: user._id })
        ]);
        invalidateUser(user._id);
        return res.json({ message: "Your account and personal data have been erased. Business records were kept afterwards with no link to you." });
    } catch (error) { return next(error); }
};