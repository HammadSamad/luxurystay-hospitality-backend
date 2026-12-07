import About from "../Models/About.mjs";
import { removeImageAsset, toImageAsset } from "../Utils/images.mjs";

export const addAbout = async (req, res) => {
    try {
        const {
            hotelName,
            title,
            description,
            mission,
            vision,
            facilities
        } = req.body;

        const existingAbout = await About.findOne();

        if (existingAbout) {
            return res.status(409).json({ message: "About information already exists. Please edit it." });
        }

        const about = new About({
            hotelName,
            title,
            description,
            mission,
            vision,
            facilities,
            heroImage: toImageAsset(req.file)
        });

        await about.save();

        res.send({
            successMessage: "About Added Successfully!"
        });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: error.message || "An unexpected server error occurred." });
    }
};

export const getAbout = async (req, res) => {
    try {
        const about = await About.findOne();

        if (!about) {
            return res.status(404).json({ message: "About Information Not Found" });
        }

        res.send(about);
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: error.message || "An unexpected server error occurred." });
    }
};

export const editAbout = async (req, res) => {
    try {
        const {
            hotelName,
            title,
            description,
            mission,
            vision,
            facilities
        } = req.body;

        const about = await About.findOne();

        if (!about) {
            return res.status(404).json({ message: "About Information Not Found" });
        }

        if (req.file) {
            await removeImageAsset(about.heroImage);
            about.heroImage = toImageAsset(req.file);
        }
        about.hotelName = hotelName;
        about.title = title;
        about.description = description;
        about.mission = mission;
        about.vision = vision;
        about.facilities = facilities;

        await about.save();

        res.send({
            successMessage: "About Updated Successfully!"
        });
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: error.message || "An unexpected server error occurred." });
    }
};