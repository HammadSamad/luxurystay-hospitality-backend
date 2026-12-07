import Guest from "../Models/Guests.mjs";
import User from "../Models/User.mjs";
import { invalidateUser } from "../Middleware/auth.mjs";
import { removeImageAsset, toImageAsset } from "../Utils/images.mjs";
import { paginateQuery } from "../Utils/paginate.mjs";

const PHONE_RE = /^(?=(?:\D*\d){11,15}\D*$)[\d\s().+/-]*$/;

const escapeRegex = (value = "") => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const addGuest = async (req, res) => {

    try {

        const {
            guestName,
            guestEmail,
            guestPhone,
            guestAddress,
            guestIdNumber,
            guestPreferences,
            guestCity,
            guestCountry
        } = req.body;

        if (!guestPhone || !PHONE_RE.test(String(guestPhone).trim())) {
            return res.status(400).json({ message: "Enter a phone number with 11 to 15 digits, e.g. +65 8123 4567." });
        }


        const guest =
            new Guest({

                guestName,
                guestEmail,
                guestPhone,
                guestAddress,
                guestIdNumber,
                guestPreferences,
                guestCity,
                guestCountry,
                profileImage: toImageAsset(req.file)

            });
        await guest.save();

        res.send(guest);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

export const getGuests = async (req, res) => {

    try {

        const Guests =
            await paginateQuery(Guest, {}, req, { sort: { _id: -1 } });


        res.send(Guests);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 

export const getGuestById = async (req, res) => {

    try {

        const { id } = req.params;


        const guest =
            await Guest.findById(id);


        if (guest) {

            res.send(guest);

        } else {

            res.status(404).json({ message: "Guest Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const updateGuest = async (req, res) => {

    try {

        const { id } = req.params;


        const {
            guestName,
            guestEmail,
            guestPhone,
            guestAddress,
            guestIdNumber,
            guestPreferences,
            guestCity,
            guestCountry
        } = req.body;

const currentGuest = await Guest.findById(id);
        if (!currentGuest) return res.status(404).json({ message: "Guest Not Found" });
        if (guestPhone !== undefined && !PHONE_RE.test(String(guestPhone).trim())) {
            return res.status(400).json({ message: "Enter a phone number with 11 to 15 digits, e.g. +65 8123 4567." });
        }
        const updates = { guestName, guestEmail, guestPhone, guestAddress, guestIdNumber, guestPreferences, guestCity, guestCountry };
        // `vip` arrives as "true"/"false" (or a real boolean); never coerce the
        // string "false" to truthy.
        if (req.body.vip !== undefined) updates.vip = req.body.vip === true || String(req.body.vip) === "true";
        if (req.file) {
            await removeImageAsset(currentGuest.profileImage);
            updates.profileImage = toImageAsset(req.file);
        }


        const guest =
            await Guest.findByIdAndUpdate(

                id,

                updates,

                {
                    new: true,
                    runValidators: true
                }

            );


        if (guest) {
            res.send(guest);

        } else {

            res.status(404).json({ message: "Guest Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const deleteGuest = async (req, res) => {

    try {

        const { id } = req.params;


        const guest = await Guest.findById(id);

        if (!guest) return res.status(404).json({ message: "Guest Not Found" });

        // Remove the guest record and its sign-in account together. Leaving the
        // User behind gives it a dangling guestId, so the account still signs in
        // but every booking fails with "Guest not found."
        const or = [{ guestId: guest._id }];
        if (guest.userId) or.push({ _id: guest.userId });
        const linkedUsers = await User.find({ $or: or }).select("_id");

        await Guest.findByIdAndDelete(id);

        await removeImageAsset(guest.profileImage);

        if (linkedUsers.length) {
            await User.deleteMany({ _id: { $in: linkedUsers.map((user) => user._id) } });
            invalidateUser(...linkedUsers.map((user) => user._id));
        }

        res.send({
            successMessage:
                "Guest Deleted Successfully"
        });


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const searchGuest = async (req, res) => {

    try {

        const { searchQuery } = req.body;


        const searchedData =
            await Guest.find({

                guestName: {

                    $regex: escapeRegex(searchQuery),

                    $options: "i"

                }

            });


        console.log(searchedData);


        res.send(searchedData);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

export const toggleGuestStatus = async (req, res) => {
    try {
        const { id } = req.params;
        const { isActive } = req.body;
        const guest = await Guest.findById(id);
        if (!guest) return res.status(404).json({ message: "Guest not found." });
        const active = isActive === true || String(isActive) === "true";
        guest.isActive = active;
        await guest.save();
        // Deactivating a guest must also block their sign-in account, otherwise
        // the guest keeps logging in (login checks User.isActive, not Guest).
        if (guest.userId) await User.updateOne({ _id: guest.userId, role: "guest" }, { $set: { isActive: active } });
        invalidateUser(guest.userId);
        return res.json({ message: "Guest status updated.", guest: { id: guest._id, isActive: guest.isActive } });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};
