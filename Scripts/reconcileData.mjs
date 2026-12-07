import "dotenv/config";
import crypto from "node:crypto";
import argon2 from "argon2";
import { connectDatabase } from "../Connection.mjs";
import User from "../Models/User.mjs";
import Staff from "../Models/Staffs.mjs";
import Reservation from "../Models/Reservation.mjs";
import Room from "../Models/Rooms.mjs";
import Invoice from "../Models/Invoice.mjs";
import Payment from "../Models/Payment.mjs";
import mongoose from "mongoose";

// Staff members with no linked User cannot log in. This script reconciles
// staff <-> user pairs: it creates a user for staff whose email matches
// STAFF_EMAIL (default asad@gmail.com, the manager account from setup), and
// links userId <-> staffId in both directions. Existing users are never
// modified, and no password is ever printed — the generated account uses a
// random password and the owner must use "Forgot password" to set a real one.

const VALID_ROLES = ["admin", "manager", "receptionist", "housekeeping", "maintenance", "guest"];

async function reconcileStaffUser() {
    const email = (process.env.STAFF_EMAIL || "asad@gmail.com").trim().toLowerCase();
    const staff = await Staff.findOne({ staffEmail: new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") });
    if (!staff) {
        console.log(`No staff record found for ${email} — nothing to link.`);
        return;
    }
    if (!VALID_ROLES.includes(staff.staffRole)) {
        console.log(`Staff ${email} has unsupported role "${staff.staffRole}" — skipping.`);
        return;
    }
    let user = await User.findOne({ email });
    if (!user) {
        const password = crypto.randomBytes(18).toString("base64url");
        user = await User.create({
            username: (staff.staffName || email.split("@")[0]).trim(),
            email,
            role: staff.staffRole,
            staffId: staff._id,
            isActive: staff.staffStatus !== "inactive",
            isEmailVerified: true,
            hashedPassword: await argon2.hash(password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 })
        });
        console.log(`Created user account for staff ${email} (${staff.staffRole}). The password is randomly generated — ${email} should use "Forgot password" to set a login password.`);
    } else {
        console.log(`User account already exists for ${email} — no changes made.`);
    }
    if (user && !staff.userId) {
        await Staff.findByIdAndUpdate(staff._id, { $set: { userId: user._id } });
        console.log(`Linked staff record ${staff._id} to user ${user._id}.`);
    }
}

async function reportIntegrityGaps() {
    const rooms = new Set((await Room.find({}, { _id: 1 })).map((r) => String(r._id)));
    const orphanReservations = (await Reservation.find({}, { _id: 1, roomId: 1, confirmationCode: 1, bookingStatus: 1, guestId: 1 })
        .lean()).filter((r) => !rooms.has(String(r.roomId)));
    console.log(`Orphan reservations (room deleted): ${orphanReservations.length}`);
    for (const r of orphanReservations) console.log(`  ${r.confirmationCode} — room ${r.roomId} (${r.bookingStatus})`);

    const orphanInvoices = [];
    for (const i of await Invoice.find({ reservationId: { $exists: true } }).lean()) {
        if (i.reservationId && !(await Reservation.exists({ _id: i.reservationId }))) orphanInvoices.push(i);
    }
    console.log(`Invoices with missing reservation: ${orphanInvoices.length}`);

    const anomalies = [];
    for (const invoice of await Invoice.find({ paymentStatus: "paid" }).lean()) {
        const paid = (await Payment.aggregate([
            { $match: { invoiceId: invoice._id, paymentStatus: "paid" } },
            { $group: { _id: null, total: { $sum: "$amount" } } }
        ]))[0]?.total || 0;
        if (paid === 0) anomalies.push({ code: invoice.invoiceNumber || String(invoice._id), paid });
    }
    console.log(`Paid-status invoices with no settled payment record: ${anomalies.length}`);
}

try {
    await connectDatabase();
    await reconcileStaffUser();
    console.log("\nIntegrity report (no data was modified):");
    await reportIntegrityGaps();
    console.log("\nReconcile complete.");
} catch (error) {
    console.error("Unable to reconcile data:", error.message);
    process.exitCode = 1;
} finally {
    await mongoose.disconnect();
}