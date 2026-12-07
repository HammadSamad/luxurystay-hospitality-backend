import cloudinary from "../Config/cloudinary.mjs";

export function toImageAsset(file) {
    if (!file) return undefined;
    return {
        publicId: file.filename,
        url: file.path,
        width: file.width,
        height: file.height,
        format: file.format
    };
}

export function toImageAssets(files) {
    if (!files?.length) return [];
    return files.map(toImageAsset).filter(Boolean);
}

export async function removeImageAsset(asset) {
    if (!asset?.publicId) return;
    try {
        await cloudinary.uploader.destroy(asset.publicId);
    } catch (error) {
        console.error("Failed to delete image from Cloudinary:", error);
    }
}

export async function removeImageAssets(assets) {
    if (!assets?.length) return;
    await Promise.all(assets.map(removeImageAsset));
}