import express from "express";
import { uploadAboutImage } from "../Middleware/upload.mjs";
import { authenticate, authorizeModule, csrfProtection } from "../Middleware/auth.mjs";
import {
    addAbout,
    getAbout,
    editAbout
} from "../Controller/AboutController.mjs";

const aboutRoute = express.Router();

aboutRoute.post("/addAbout", authenticate, csrfProtection, authorizeModule("settings", "manager", "receptionist", "housekeeping", "maintenance"), uploadAboutImage, addAbout);
aboutRoute.get("/viewAbout", getAbout);
aboutRoute.put("/editAbout", authenticate, csrfProtection, authorizeModule("settings", "manager", "receptionist", "housekeeping", "maintenance"), uploadAboutImage, editAbout);

export default aboutRoute;
