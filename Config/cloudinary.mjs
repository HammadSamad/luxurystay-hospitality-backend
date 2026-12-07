import { v2 as cloudinary } from "cloudinary";

const requiredSettings = ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"];

export function ensureCloudinaryConfigured() {
    const missing = requiredSettings.filter((setting) => !process.env[setting] || /^replace_/i.test(process.env[setting]));
    if (missing.length) {
        throw new Error(`Cloudinary is not configured. Missing: ${missing.join(", ")}.`);
    }
}

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true
});

export default cloudinary;
