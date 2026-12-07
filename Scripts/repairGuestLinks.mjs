import "dotenv/config";
import mongoose from "mongoose";
import { connectDatabase } from "../Connection.mjs";
import User from "../Models/User.mjs";
import Guest from "../Models/Guests.mjs";
import { ensureGuestProfile } from "../Utils/guestProfile.mjs";

/* Rebuild dangling User -> Guest links.

   A guest account whose linked Guest record was deleted out from under it (a
   dashboard guest delete, or a `restore --drop` of the guests collection) can
   still sign in, but every booking fails with "Guest not found." because the
   reservation flow trusts `user.guestId`.

   This walks every guest account, re-creates or re-links the missing profile
   from the account's own details, and reports what it changed. Safe to re-run:
   healthy links are left untouched.

   Usage:
     node Scripts/repairGuestLinks.mjs             # repair every broken link
     node Scripts/repairGuestLinks.mjs --dry-run   # report only, change nothing */

const dryRun = process.argv.includes("--dry-run");

try {
    await connectDatabase();

    const users = await User.find({ role: "guest" }).select("_id username email phone guestId").lean();
    let healthy = 0;
    let handled = 0;
    const skipped = [];

    for (const user of users) {
        const linked = user.guestId ? await Guest.exists({ _id: user.guestId }) : null;
        if (linked) { healthy += 1; continue; }

        if (dryRun) {
            console.log(`  would repair ${user.email || user._id} (guestId ${user.guestId || "missing"})`);
            handled += 1;
            continue;
        }

        try {
            const guest = await ensureGuestProfile(user);
            console.log(`  repaired ${user.email || user._id} -> guest ${guest._id}`);
            handled += 1;
        } catch (error) {
            skipped.push(`${user.email || user._id}: ${error.message}`);
        }
    }

    console.log(`\nGuest accounts: ${users.length} | healthy: ${healthy} | ${dryRun ? "to repair" : "repaired"}: ${handled} | skipped: ${skipped.length}`);
    for (const line of skipped) console.log(`  ! ${line}`);
} catch (error) {
    console.error("Unable to repair guest links:", error.message);
    process.exitCode = 1;
} finally {
    await mongoose.disconnect();
}
