import mongoose from "mongoose";

const userSchema = new mongoose.Schema({
    username: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    email: { type: String, required: true, unique: true, trim: true, lowercase: true },
    hashedPassword: { type: String, required: true, select: false },
    phone: { type: String, trim: true, maxlength: 30 },
    guestId: { type: mongoose.Schema.Types.ObjectId, ref: "Guest" },
    staffId: { type: mongoose.Schema.Types.ObjectId, ref: "Staff" },
    role: { type: String, enum: ["admin", "manager", "receptionist", "housekeeping", "maintenance", "guest"], default: "guest" },
    isActive: { type: Boolean, default: true },
    isEmailVerified: { type: Boolean, default: false },
    emailVerificationOtpHash: { type: String, select: false },
    emailVerificationOtpExpiresAt: { type: Date, select: false },
    passwordResetOtpHash: { type: String, select: false },
    passwordResetOtpExpiresAt: { type: Date, select: false },
    tokenVersion: { type: Number, default: 0 },
    profileImage: {
        url: { type: String },
        publicId: { type: String }
    }
}, { timestamps: true, collection: "Users" });

export default mongoose.models.User || mongoose.model("User", userSchema);
