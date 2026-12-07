import express from "express";
import { uploadRoomImages } from "../Middleware/upload.mjs";
import { authenticate, authorizeModule, csrfProtection } from "../Middleware/auth.mjs";

import {
    addRoom,
    getRooms,
    getRoomById,
    getRoomByNumber,
    updateRoom,
    deleteRoom,
    updateRoomStatus,
    searchRoom,
    filterRoom,
    getRoomAvailability
} from "../Controller/RoomsController.mjs";


const roomRoute = express.Router();


roomRoute.get(
    "/available",
    getRoomAvailability
);


roomRoute.post(
    "/addRoom",
    authenticate,
    authorizeModule("rooms", "manager", "receptionist"),
    csrfProtection,
    uploadRoomImages,
    addRoom
);


roomRoute.get(
    "/viewRoom",
    getRooms
);


roomRoute.get(
    "/viewRoom/:id",
    getRoomById
);

roomRoute.get(
    "/viewRoom/number/:roomNumber",
    getRoomByNumber
);


roomRoute.put(
    "/updateRoom/:id",
    authenticate,
    authorizeModule("rooms", "manager", "receptionist"),
    csrfProtection,
    uploadRoomImages,
    updateRoom
);


roomRoute.delete(
    "/deleteRoom/:id",
    authenticate,
    authorizeModule("rooms", "manager"),
    csrfProtection,
    deleteRoom
);


roomRoute.put(
    "/updateRoomStatus/:id",
    authenticate,
    authorizeModule("rooms", "manager", "receptionist", "housekeeping", "maintenance"),
    csrfProtection,
    updateRoomStatus
);


roomRoute.post(
    "/searchRoom",
    searchRoom
);


roomRoute.post(
    "/filterRoom",
    filterRoom
);


export default roomRoute;
