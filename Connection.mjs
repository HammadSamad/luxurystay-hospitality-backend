import "dotenv/config";
import mongoose from "mongoose";

export async function connectDatabase() {
    const mongoUri = process.env.MONGODB_URI;
    if (!mongoUri) throw new Error("MONGODB_URI is required. Add it to the .env file.");

    await mongoose.connect(mongoUri);
    console.log("MongoDB connected successfully.");
}
