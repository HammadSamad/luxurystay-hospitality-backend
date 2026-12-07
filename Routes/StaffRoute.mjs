import express from "express";
import { uploadProfileImage } from "../Middleware/upload.mjs";
import {
    addStaff,
    getStaff,
    getStaffById,
    updateStaff,
    deleteStaff,
    searchStaff,
    filterStaff,
    updateStaffStatus
} from "../Controller/StaffsController.mjs";

const staffRoute = express.Router();

staffRoute.post("/addStaff", uploadProfileImage, addStaff);
staffRoute.get("/viewStaff", getStaff);
staffRoute.get("/viewStaff/:id", getStaffById);
staffRoute.put("/updateStaff/:id", uploadProfileImage, updateStaff);
staffRoute.delete("/deleteStaff/:id", deleteStaff);
staffRoute.post("/searchStaff", searchStaff);
staffRoute.post("/filterStaff", filterStaff);
staffRoute.put("/status/:id", updateStaffStatus);

export default staffRoute;
