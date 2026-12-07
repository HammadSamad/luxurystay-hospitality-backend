import express from "express";
import { register, login, verifyEmail, resendVerificationOtp, requestPasswordReset, resetPassword } from "../Controller/AuthController.mjs";
import { authenticate } from "../Middleware/auth.mjs";

const authRoute = express.Router();

authRoute.post("/register", register);
authRoute.post("/login", login);
authRoute.post("/verify-email", verifyEmail);
authRoute.post("/resend-verification", resendVerificationOtp);
authRoute.post("/forgot-password", requestPasswordReset);
authRoute.post("/reset-password", resetPassword);
authRoute.post("/logout", authenticate, (req, res) => {
    res.clearCookie("luxurystay_token", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/" });
    res.json({ message: "Logged out successfully." });
});

export default authRoute;
