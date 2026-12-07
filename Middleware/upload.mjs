import multer from "multer";
import { CloudinaryStorage } from "multer-storage-cloudinary";
import cloudinary, { ensureCloudinaryConfigured } from "../Config/cloudinary.mjs";

const storage = new CloudinaryStorage({
    cloudinary,
    params: {
        folder: "luxurystay",
        resource_type: "image",
        allowed_formats: ["jpg", "jpeg", "png", "webp"],
        transformation: [{ quality: "auto", fetch_format: "auto" }]
    }
});

function imageOnly(req, file, callback) {
    if (!file.mimetype.startsWith("image/")) {
        return callback(new multer.MulterError("LIMIT_UNEXPECTED_FILE", "Only image files are allowed."));
    }
    return callback(null, true);
}

function configuredUpload(uploadHandler) {
    return (req, res, next) => {
        try {
            ensureCloudinaryConfigured();
            return uploadHandler(req, res, next);
        } catch (error) {
            return next(error);
        }
    };
}

const upload = multer({ storage, fileFilter: imageOnly, limits: { fileSize: 5 * 1024 * 1024 } });

export const uploadRoomImages = configuredUpload(upload.array("images", 8));
export const uploadProfileImage = configuredUpload(upload.single("profileImage"));
export const uploadAboutImage = configuredUpload(upload.single("heroImage"));
