import "dotenv/config";
import argon2 from "argon2";
import { connectDatabase } from "../Connection.mjs";
import User from "../Models/User.mjs";
import mongoose from "mongoose";

const { ADMIN_USERNAME, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;

if (!ADMIN_USERNAME || !ADMIN_EMAIL || !ADMIN_PASSWORD) {
    console.error("Set ADMIN_USERNAME, ADMIN_EMAIL, and ADMIN_PASSWORD in .env before running this command.");
    process.exit(1);
}

if (ADMIN_PASSWORD.length < 12) {
    console.error("ADMIN_PASSWORD must contain at least 12 characters.");
    process.exit(1);
}

try {
    await connectDatabase();
    const email = ADMIN_EMAIL.trim().toLowerCase();
    const existingUser = await User.findOne({ email });
    if (existingUser) {
        console.log("An account with this email already exists; no changes were made.");
    } else {
        await User.create({
            username: ADMIN_USERNAME.trim(),
            email,
            role: "admin",
            hashedPassword: await argon2.hash(ADMIN_PASSWORD, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 })
        });
        console.log("Admin account created successfully.");
    }
} catch (error) {
    console.error("Unable to seed admin:", error.message);
    process.exitCode = 1;
} finally {
    await mongoose.disconnect();
}
