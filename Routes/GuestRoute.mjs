import express from "express";
import { uploadProfileImage } from "../Middleware/upload.mjs";
import {
    addGuest,
    getGuests,
    getGuestById,
    updateGuest,
    deleteGuest,
    searchGuest
} from "../Controller/GuestController.mjs";

const guestRoute = express.Router();

guestRoute.post("/addGuest", uploadProfileImage, addGuest);
guestRoute.get("/viewGuest", getGuests);
guestRoute.get("/viewGuest/:id", getGuestById);
guestRoute.put("/updateGuest/:id", uploadProfileImage, updateGuest);
guestRoute.delete("/deleteGuest/:id", deleteGuest);
guestRoute.post("/searchGuest", searchGuest);


import { toggleGuestStatus } from "../Controller/GuestController.mjs";
guestRoute.put("/status/:id", toggleGuestStatus);

export default guestRoute;
