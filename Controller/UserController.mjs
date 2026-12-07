import argon2 from "argon2";
import User from "../Models/User.mjs";
import Staff from "../Models/Staffs.mjs";
import Guest from "../Models/Guests.mjs";
import { isMailConfigured, sendMail } from "../Utils/mailer.mjs";
import { toImageAsset, removeImageAsset } from "../Utils/images.mjs";
import { canManageRole } from "../Middleware/rolePolicies.mjs";
import { invalidateUser } from "../Middleware/auth.mjs";
import { paginateQuery } from "../Utils/paginate.mjs";
import crypto from "node:crypto";

const staffRoles = ["admin", "manager", "receptionist", "housekeeping", "maintenance"];
const hashPassword = (password) => argon2.hash(password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
const PHONE_RE = /^(?=(?:\D*\d){11,15}\D*$)[\d\s().+/-]*$/;

export const getCurrentUser = async (req, res, next) => {
    try {
        const user = await User.findById(req.user.id).populate("guestId").populate("staffId");
        if (!user) return res.status(404).json({ message: "User not found." });
        return res.json(user);
    } catch (error) { return next(error); }
};

export const changePassword = async (req, res, next) => {
    try {
        const { currentPassword, newPassword } = req.body;
        if (!currentPassword || !newPassword || newPassword.length < 8) return res.status(400).json({ message: "Current password and a new password of at least 8 characters are required." });
        const user = await User.findById(req.user.id).select("+hashedPassword");
        if (!user || !(await argon2.verify(user.hashedPassword, currentPassword))) return res.status(401).json({ message: "Current password is incorrect." });
        user.hashedPassword = await hashPassword(newPassword);
        user.tokenVersion = (user.tokenVersion || 0) + 1;
        await user.save();
        invalidateUser(user._id);
        return res.json({ message: "Password changed successfully. Log in again on other devices." });
    } catch (error) { return next(error); }
};

export const updateProfile = async (req, res, next) => {
    try {
        const { username, email, phone, address, city, country, preferences } = req.body;
        const user = await User.findById(req.user.id);
        if (!user) return res.status(404).json({ message: "User not found." });
        if (username !== undefined && !username.trim()) return res.status(400).json({ message: "Name cannot be empty." });
        if (username) user.username = username.trim();
        if (phone !== undefined && phone.trim() && !PHONE_RE.test(String(phone).trim())) return res.status(400).json({ message: "Phone number must contain 11 to 15 digits." });
        if (phone !== undefined) user.phone = phone.trim();
        // Handle profile image upload (via multer/Cloudinary)
        if (req.file) {
            if (user.profileImage?.publicId) await removeImageAsset(user.profileImage);
            user.profileImage = toImageAsset(req.file);
        }
        let verificationRequired = false;
        const normalizedEmail = email?.trim().toLowerCase();
        if (normalizedEmail && normalizedEmail !== user.email) {
            if (!/^\S+@\S+\.\S+$/.test(normalizedEmail)) return res.status(400).json({ message: "Enter a valid email address." });
            if (await User.exists({ email: normalizedEmail, _id: { $ne: user._id } })) return res.status(409).json({ message: "An account with this email already exists." });
            if (!isMailConfigured()) return res.status(503).json({ message: "Email service is not configured, so your email cannot be changed." });
            const otp = String(crypto.randomInt(100000, 1000000));
            user.email = normalizedEmail; user.isEmailVerified = false;
            user.emailVerificationOtpHash = crypto.createHash("sha256").update(otp).digest("hex");
            user.emailVerificationOtpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
            verificationRequired = true;
            await sendMail({ to: normalizedEmail, subject: "LuxuryStay email verification code", text: `Your verification code is ${otp}. It expires in 10 minutes.` });
        }
        await user.save();
        invalidateUser(user._id);
        if (user.role === "guest" && user.guestId) {
            const guestUpdate = { guestName: user.username, guestEmail: user.email, guestPhone: user.phone };
            if (address !== undefined) guestUpdate.guestAddress = address;
            if (city !== undefined) guestUpdate.guestCity = city;
            if (country !== undefined) guestUpdate.guestCountry = country;
            if (preferences !== undefined) guestUpdate.guestPreferences = preferences;
            await Guest.findByIdAndUpdate(user.guestId, guestUpdate, { new: true, runValidators: true });
        }
        return res.json({ message: "Profile updated successfully.", verificationRequired, user: { id: user._id, username: user.username, email: user.email, phone: user.phone, profileImage: user.profileImage, isEmailVerified: user.isEmailVerified } });
    } catch (error) { return next(error); }
};

export const listUsers = async (req, res, next) => {
    try { return res.json(await paginateQuery(User, {}, req, { populate: [{ path: "guestId", select: "guestName guestEmail" }, { path: "staffId", select: "staffName staffRole staffStatus" }] })); }
    catch (error) { return next(error); }
};

export const createStaffAccount = async (req, res, next) => {
    try {
        const { staffId, username, email, password, role } = req.body;
        if (!staffId || !username || !email || !password || !staffRoles.includes(role)) return res.status(400).json({ message: "Staff ID, username, email, password, and a valid staff role are required." });
        if (!canManageRole(req.user.role, role)) return res.status(403).json({ message: "You cannot create an account with that role." });
        const staff = await Staff.findById(staffId);
        if (!staff) return res.status(404).json({ message: "Staff profile not found." });
        if (staff.userId || await User.exists({ email: email.trim().toLowerCase() })) return res.status(409).json({ message: "A user account is already linked to this staff member or email." });
        const user = await User.create({ username: username.trim(), email: email.trim().toLowerCase(), role, staffId, hashedPassword: await hashPassword(password) });
        staff.userId = user._id;
        await staff.save();
        return res.status(201).json({ message: "Staff account created successfully.", user: { id: user._id, username: user.username, email: user.email, role: user.role } });
    } catch (error) { return next(error); }
};

export const setUserStatus = async (req, res, next) => {
    try {
        if (req.params.id === req.user.id) return res.status(400).json({ message: "You cannot deactivate your own account." });
        const target = await User.findById(req.params.id).select("role");
        if (!target) return res.status(404).json({ message: "User not found." });
        if (!canManageRole(req.user.role, target.role)) return res.status(403).json({ message: "You cannot change the status of that account." });
        const isActive = req.body.isActive === true || req.body.isActive === 'true';
        const user = await User.findByIdAndUpdate(req.params.id, { isActive }, { new: true });
        if (!user) return res.status(404).json({ message: "User not found." });
        invalidateUser(user._id);
        return res.json({ message: "User status updated successfully.", user: { id: user._id, isActive: user.isActive } });
    } catch (error) { return next(error); }
};

export const changeUserRole = async (req, res, next) => {
    try {
        const { role } = req.body;
        if (!role) return res.status(400).json({ message: "Role is required." });
        const validRoles = ["admin", "manager", "receptionist", "housekeeping", "maintenance", "guest"];
        if (!validRoles.includes(role)) return res.status(400).json({ message: "Invalid role." });
        if (req.params.id === req.user.id) return res.status(400).json({ message: "You cannot change your own role." });
        const user = await User.findByIdAndUpdate(req.params.id, { role }, { new: true }).populate("guestId").populate("staffId");
        if (!user) return res.status(404).json({ message: "User not found." });
        invalidateUser(user._id);
        return res.json({ message: "User role updated successfully.", user: { id: user._id, username: user.username, email: user.email, role: user.role } });
    } catch (error) { return next(error); }
};
