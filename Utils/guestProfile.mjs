import Guest from "../Models/Guests.mjs";
import User from "../Models/User.mjs";

const PHONE_RE = /^(?=(?:\D*\d){11,15}\D*$)[\d\s().+/-]*$/;

/* Resolve the Guest profile for an authenticated guest account and keep the
   User <-> Guest link healthy.

   A guest account whose linked Guest record was deleted out from under it (a
   dashboard guest delete, or a `restore --drop` of the guests collection) can
   still sign in — its token stays valid — but every booking fails with
   "Guest not found." because the reservation flow trusts `user.guestId`.
   Rather than failing the whole booking, this re-links an existing profile or
   rebuilds one from the account's own details so the link can never dangle.

   Accepts the slim `req.user` object (plain `_id`/`guestId` strings). */
export async function ensureGuestProfile(user) {
    if (!user?._id) return null;

    // Fast path: the existing link still resolves.
    if (user.guestId) {
        const linked = await Guest.findById(user.guestId).exec();
        if (linked) return linked;
    }

    // The profile may exist but no longer be linked to this account.
    const byUser = await Guest.findOne({ userId: user._id }).exec();
    if (byUser) {
        await User.updateOne({ _id: user._id }, { $set: { guestId: byUser._id } });
        return byUser;
    }

    const email = String(user.email || "").trim().toLowerCase();
    const byEmail = email ? await Guest.findOne({ guestEmail: email }).exec() : null;
    if (byEmail) {
        if (!byEmail.userId) await Guest.updateOne({ _id: byEmail._id }, { $set: { userId: user._id } });
        await User.updateOne({ _id: user._id }, { $set: { guestId: byEmail._id } });
        return byEmail;
    }

    let phone = String(user.phone || "").trim();
    if (!phone) {
        // The slim req.user object does not carry the phone; load it before
        // deciding the profile cannot be rebuilt.
        const account = await User.findById(user._id).select("phone").lean();
        phone = String(account?.phone || "").trim();
    }
    if (!PHONE_RE.test(phone)) {
        const error = new Error("Your guest profile is missing. Add a valid phone number to your account and try booking again.");
        error.status = 400;
        throw error;
    }

    return createGuest(user, phone);
}

async function createGuest(user, phone) {
    const guest = await Guest.create({
        userId: user._id,
        guestName: String(user.username || "").trim() || String(user.email || "").trim().toLowerCase() || "Guest",
        guestEmail: String(user.email || "").trim().toLowerCase(),
        guestPhone: phone
    });
    await User.updateOne({ _id: user._id }, { $set: { guestId: guest._id } });
    return guest;
}
