import Staff from "../Models/Staffs.mjs";
import User from "../Models/User.mjs";
import argon2 from "argon2";
import { removeImageAsset, toImageAsset } from "../Utils/images.mjs";
import { canManageRole } from "../Middleware/rolePolicies.mjs";
import { invalidateUser } from "../Middleware/auth.mjs";
import { paginateQuery } from "../Utils/paginate.mjs";

const staffRoles = ["admin", "manager", "receptionist", "housekeeping", "maintenance"];


const normalizeEmail = (email) => String(email || "").trim().toLowerCase();

const passwordPolicy = (password) => String(password || "").length >= 8;

const PHONE_RE = /^(?=(?:\D*\d){11,15}\D*$)[\d\s().+/-]*$/;

const validPhone = (phone) => {
    const value = String(phone || "").trim();
    return value.length > 0 && PHONE_RE.test(value);
};

const ARGON_OPTIONS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };

const escapeRegex = (value = "") => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Find the sign-in account linked to a staff member.
const userForStaff = async (staff) => User.findOne({
    $or:
        [
            { staffId: staff._id },
            { _id: staff.userId }
        ]
});

// Create a sign-in account for a staff member, reusing the existing one if present.
// Returns null when no password is given and no account exists yet, so existing
// (legacy) staff records simply keep working without a sign-in until one is set.
const upsertUserForStaff = async (staff, { password } = {}) => {
    const existing = await userForStaff(staff);
    if (existing) {
        existing.username = String(staff.staffName || "").trim();
        existing.email = normalizeEmail(staff.staffEmail);
        existing.phone = staff.staffPhone;
        existing.role = staff.staffRole;
        existing.isActive = staff.staffStatus !== "inactive";
        if (password) {
            existing.set("hashedPassword", await argon2.hash(password, ARGON_OPTIONS));
        }
        await existing.save();
        invalidateUser(existing._id);
        return existing;
    }
    if (!password) return null;
    return User.create({
        username: String(staff.staffName || "").trim(),
        email: normalizeEmail(staff.staffEmail),
        phone: staff.staffPhone,
        role: staff.staffRole,
        staffId: staff._id,
        hashedPassword: await argon2.hash(password, ARGON_OPTIONS),
        isActive: staff.staffStatus !== "inactive",
        isEmailVerified: true
    });
};


export const addStaff = async (req, res) => {

    try {

const {
            staffName,
            staffEmail,
            staffPhone,
            staffRole,
            staffStatus,
            staffTitle,
            staffShift,
            password
        } = req.body;

        if (!staffRoles.includes(staffRole)) {
            return res.status(400).json({ message: "A valid staff role is required." });
        }
        if (!canManageRole(req.user.role, staffRole)) {
            return res.status(403).json({ message: "You cannot create a staff account with that role." });
        }
        if (!passwordPolicy(password)) {
            return res.status(400).json({ message: "A password of at least 8 characters is required so the staff member can sign in." });
        }
        if (!validPhone(staffPhone)) {
            return res.status(400).json({ message: "Enter a phone number with 11 to 15 digits, e.g. +65 8123 4567." });
        }
        const email = normalizeEmail(staffEmail);
        if (await User.exists({ email })) {
            return res.status(409).json({ message: "An account with this email already exists. Use a different email." });
        }

        const staff =
            new Staff({

                staffName,
                staffEmail: email,
                staffPhone,
                staffRole,
                staffStatus,
                staffTitle,
                staffShift,
                profileImage: toImageAsset(req.file)

            });


        await staff.save();

        let user;
        try {
            user = await upsertUserForStaff(staff, { password });
        } catch (error) {
            // Never leave a staff record behind with no sign-in account: the
            // two records are one logical unit.
            await Staff.findByIdAndDelete(staff._id).catch(() => {});
            throw error;
        }
        if (!user) {
            await Staff.findByIdAndDelete(staff._id).catch(() => {});
            return res.status(500).json({ message: "Could not create a sign-in account for this staff member." });
        }

        staff.userId = user._id;
        await staff.save();

        res.send({
            successMessage: "Staff member added — they can now sign in with this email and password.",
            staffId: staff._id
        });


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

export const getStaff = async (req, res) => {

    try {

        const StaffData =
            await paginateQuery(Staff, {}, req, { sort: { _id: -1 } });


        res.send(StaffData);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }
};

 
export const getStaffById = async (req, res) => {

    try {

        const { id } = req.params;

        const staff =
            await Staff.findById(id);

        if (staff) {

            res.send(staff);

        } else {

            res.status(404).json({ message: "Staff Not Found" });

        }

    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};  // end updateStaffStatus
 

export const updateStaff = async (req, res) => {

    try {

        const { id } = req.params;


const {
            staffName,
            staffEmail,
            staffPhone,
            staffRole,
            staffStatus,
            staffTitle,
            staffShift,
            password
        } = req.body;

        const currentStaff = await Staff.findById(id);
        if (!currentStaff) return res.status(404).json({ message: "Staff Not Found" });
        if (!canManageRole(req.user.role, currentStaff.staffRole)) return res.status(403).json({ message: "You cannot manage that staff account." });
        const nextRole = staffRole || currentStaff.staffRole;
        if (!staffRoles.includes(nextRole)) return res.status(400).json({ message: "A valid staff role is required." });
        if (!canManageRole(req.user.role, nextRole)) return res.status(403).json({ message: "You cannot change this account to that role." });
        if (password && !passwordPolicy(password)) return res.status(400).json({ message: "Password must contain at least 8 characters." });
        // Partial updates are legal: only validate the phone when it is actually
        // being changed.
        if (staffPhone !== undefined && staffPhone !== null && !validPhone(staffPhone)) return res.status(400).json({ message: "Enter a phone number with 11 to 15 digits, e.g. +65 8123 4567." });
        const email = staffEmail ? normalizeEmail(staffEmail) : currentStaff.staffEmail;
        const emailTaken = await User.exists({ email, _id: { $ne: currentStaff.userId } });
        if (emailTaken) return res.status(409).json({ message: "An account with this email already exists. Use a different email." });
        const updates = { staffName, staffEmail: email, staffPhone, staffRole, staffStatus, staffTitle, staffShift };
        if (req.file) {
            await removeImageAsset(currentStaff.profileImage);
            updates.profileImage = toImageAsset(req.file);
        }


        const staff =
            await Staff.findByIdAndUpdate(

                id,

                updates,

                {

                    new: true,

                    runValidators: true

                }

            );


if (staff) {

            await upsertUserForStaff(staff, password ? { password } : {});

            res.send(staff);

        } else {

            res.status(404).json({ message: "Staff Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 

export const deleteStaff = async (req, res) => {

    try {

        const { id } = req.params;


        const staff = await Staff.findById(id);
        if (!staff) return res.status(404).json({ message: "Staff Not Found" });

        if (!canManageRole(req.user.role, staff.staffRole)) {
            return res.status(403).json({ message: "You cannot manage that staff account." });
        }
        // Capture the linked sign-in account before deletion so its cached
        // identity is dropped and the account loses access immediately.
        const linkedUser = await userForStaff(staff);
        await Staff.findByIdAndDelete(id);
        await removeImageAsset(staff.profileImage);

        await User.deleteOne({
            $or:
                [
                    { staffId: staff._id },
                    { _id: staff.userId }
                ]
        });
        invalidateUser(staff.userId, linkedUser?._id);

        res.send({
            successMessage:
                "Staff Deleted Successfully"
        });

    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const searchStaff = async (req, res) => {

    try {

        const { searchQuery } = req.body;


        const searchedData =
            await Staff.find({

                staffName: {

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

 
export const filterStaff = async (req, res) => {

    try {

        const { staffRole } = req.body;


        const filteredData =
            await Staff.find({

                staffRole

            });


        console.log(filteredData);


        res.send(filteredData);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 

export const updateStaffStatus = async (req, res) => {

    try {

        const { id } = req.params;

        const { staffStatus } = req.body;

        const currentStaff = await Staff.findById(id);
        if (!currentStaff) return res.status(404).json({ message: "Staff Not Found" });
        if (!canManageRole(req.user.role, currentStaff.staffRole)) return res.status(403).json({ message: "You cannot manage that staff account." });

        const staff =
            await Staff.findByIdAndUpdate(

                id,

                {

                    staffStatus

                },

                {

                    new: true,

                    runValidators: true

                }

            );


        if (staff) {

            await upsertUserForStaff(staff);

            res.send(staff);

        } else {

            res.status(404).json({ message: "Staff Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};
