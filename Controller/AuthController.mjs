import argon2 from "argon2";
import jwt from "jsonwebtoken";
import User from "../Models/User.mjs";
import Guest from "../Models/Guests.mjs";
import Staff from "../Models/Staffs.mjs";
import crypto from "node:crypto";
import { isMailConfigured, sendMail } from "../Utils/mailer.mjs";
import { issueCsrfToken, invalidateUser } from "../Middleware/auth.mjs";

const OTP_TTL_MS = 10 * 60 * 1000;
const PHONE_RE = /^(?=(?:\D*\d){11,15}\D*$)[\d\s().+/-]*$/;
const isProd = process.env.NODE_ENV === "production";
const cookieOptions = () => ({ httpOnly: true, secure: isProd, sameSite: isProd ? "none" : "lax", path: "/", maxAge: 24 * 60 * 60 * 1000 });
const otpHash = (otp) => crypto.createHash("sha256").update(String(otp)).digest("hex");
const createOtp = () => String(crypto.randomInt(100000, 1000000));
const sendOtp = async ({ email, username, otp, purpose }) => sendMail({
    to: email,
    subject: `LuxuryStay ${purpose} code`,
    text: `Hello ${username}, your LuxuryStay ${purpose.toLowerCase()} code is ${otp}. It expires in 10 minutes.`,
    html: `<p>Hello ${username},</p><p>Your LuxuryStay <strong>${purpose.toLowerCase()}</strong> code is:</p><h1 style="letter-spacing:6px">${otp}</h1><p>This code expires in 10 minutes. If you did not request this, you can ignore this email.</p>`
});


export const register = async (req, res, next) => {
    try {
        const { username, email, password, phone } = req.body;
        const requestedRole = req.body.role || "guest";
        if (!username || !email || !password || !phone) return res.status(400).json({ message: "Username, email, password, and phone are required." });
        if (requestedRole !== "guest") return res.status(403).json({ message: "Public registration can only create guest accounts." });
        if (password.length < 8) return res.status(400).json({ message: "Password must contain at least 8 characters." });
        if (!PHONE_RE.test(String(phone).trim())) return res.status(400).json({ message: "Phone number must contain 11 to 15 digits." });

        if (!isMailConfigured()) return res.status(503).json({ message: "Email service is not configured. Please contact the hotel." });
        const normalizedEmail = email.trim().toLowerCase();
        if (await User.exists({ email: normalizedEmail })) return res.status(409).json({ message: "An account with this email already exists." });

        const otp = createOtp();
        const user = await User.create({
            username: username.trim(), email: normalizedEmail, phone: phone?.trim(), role: "guest",
            hashedPassword: await argon2.hash(password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 }),
            emailVerificationOtpHash: otpHash(otp), emailVerificationOtpExpiresAt: new Date(Date.now() + OTP_TTL_MS)
        });
        let guest;
        try {
            guest = await Guest.create({ userId: user._id, guestName: username.trim(), guestEmail: normalizedEmail, guestPhone: phone.trim() });
        } catch (error) {
            await User.findByIdAndDelete(user._id).catch(() => {});
            throw error;
        }
        user.guestId = guest._id;
        await user.save();
        try {
            await sendOtp({ email: user.email, username: user.username, otp, purpose: "email verification" });
        } catch (error) {
            // Never leave a half-created account behind if the mailer fails:
            // roll both records back so the guest can register again cleanly.
            await Guest.findByIdAndDelete(guest._id).catch(() => {});
            await User.findByIdAndDelete(user._id).catch(() => {});
            throw error;
        }
        issueCsrfToken(res);
        return res.status(201).json({ message: "Account created. Check your email for the verification code.", user: { id: user._id, username: user.username, email: user.email, role: user.role, guestId: guest._id } });
    } catch (error) { return next(error); }
};


export const login = async (req, res, next) => {
    try {
        const { email, password } = req.body;
        if (!email || !password) return res.status(400).json({ message: "Email and password are required." });

        const user = await User.findOne({ email: email.trim().toLowerCase() }).select("+hashedPassword");
        if (!user || !(await argon2.verify(user.hashedPassword, password))) return res.status(401).json({ message: "Invalid email or password." });
        if (!user.isActive) return res.status(403).json({ message: "This account has been deactivated." });
        if (user.staffId) {
            const staff = await Staff.findOne({ _id: user.staffId, staffStatus: "active" });
            if (!staff) return res.status(403).json({ message: "This account has been deactivated." });
        }
        if (user.role === "guest" && !user.isEmailVerified) return res.status(403).json({ code: "EMAIL_NOT_VERIFIED", message: "Please verify your email before signing in." });

        const token = jwt.sign({ id: user._id.toString(), username: user.username, email: user.email, role: user.role, guestId: user.guestId, staffId: user.staffId, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET_KEY, { expiresIn: process.env.JWT_EXPIRES_IN || "24h" });
                res.cookie("luxurystay_token", token, cookieOptions());
        const csrfToken = issueCsrfToken(res);
        return res.json({ message: "User logged in successfully.", csrfToken, user: { id: user._id, username: user.username, email: user.email, role: user.role, guestId: user.guestId, staffId: user.staffId } });
    } catch (error) { return next(error); }
};


export const verifyEmail = async (req, res, next) => {
    try {
        const email = String(req.body.email || "").trim().toLowerCase();
        const otp = String(req.body.otp || "").trim();
        if (!email || !/^\d{6}$/.test(otp)) return res.status(400).json({ message: "Email and the 6-digit verification code are required." });
        const user = await User.findOne({ email }).select("+emailVerificationOtpHash +emailVerificationOtpExpiresAt");
        if (!user || user.isEmailVerified) return res.status(400).json({ message: "This verification code is invalid or has already been used." });
        if (!user.emailVerificationOtpExpiresAt || user.emailVerificationOtpExpiresAt < new Date() || user.emailVerificationOtpHash !== otpHash(otp)) return res.status(400).json({ message: "This verification code is invalid or has expired." });
        user.isEmailVerified = true; user.emailVerificationOtpHash = undefined; user.emailVerificationOtpExpiresAt = undefined;
        await user.save();
        return res.json({ message: "Email verified successfully. You can now sign in." });
    } catch (error) { return next(error); }
};

export const resendVerificationOtp = async (req, res, next) => {
    try {
        if (!isMailConfigured()) return res.status(503).json({ message: "Email service is not configured." });
        const email = String(req.body.email || "").trim().toLowerCase();
        const user = await User.findOne({ email }).select("+emailVerificationOtpHash +emailVerificationOtpExpiresAt");
        if (user && !user.isEmailVerified) { const otp = createOtp(); user.emailVerificationOtpHash = otpHash(otp); user.emailVerificationOtpExpiresAt = new Date(Date.now() + OTP_TTL_MS); await user.save(); await sendOtp({ email, username: user.username, otp, purpose: "email verification" }); }
        return res.json({ message: "If that account needs verification, a new code has been sent." });
    } catch (error) { return next(error); }
};

export const requestPasswordReset = async (req, res, next) => {
    try {
        if (!isMailConfigured()) return res.status(503).json({ message: "Email service is not configured." });
        const email = String(req.body.email || "").trim().toLowerCase();
        const user = await User.findOne({ email }).select("+passwordResetOtpHash +passwordResetOtpExpiresAt");
        if (user) { const otp = createOtp(); user.passwordResetOtpHash = otpHash(otp); user.passwordResetOtpExpiresAt = new Date(Date.now() + OTP_TTL_MS); await user.save(); await sendOtp({ email, username: user.username, otp, purpose: "password reset" }); }
        return res.json({ message: "If an account exists for that email, a reset code has been sent." });
    } catch (error) { return next(error); }
};

export const resetPassword = async (req, res, next) => {
    try {
        const email = String(req.body.email || "").trim().toLowerCase(); const otp = String(req.body.otp || "").trim(); const password = req.body.password;
        if (!email || !/^\d{6}$/.test(otp) || !password || password.length < 8) return res.status(400).json({ message: "Email, a 6-digit code, and a password of at least 8 characters are required." });
        const user = await User.findOne({ email }).select("+passwordResetOtpHash +passwordResetOtpExpiresAt");
        if (!user || !user.passwordResetOtpExpiresAt || user.passwordResetOtpExpiresAt < new Date() || user.passwordResetOtpHash !== otpHash(otp)) return res.status(400).json({ message: "This reset code is invalid or has expired." });
        user.hashedPassword = await argon2.hash(password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 }); user.passwordResetOtpHash = undefined; user.passwordResetOtpExpiresAt = undefined; user.tokenVersion = (user.tokenVersion || 0) + 1; await user.save();
        invalidateUser(user._id);
        return res.json({ message: "Password reset successfully. You can now sign in." });
    } catch (error) { return next(error); }
};
