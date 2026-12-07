import express from "express";
import {
    checkInGuest,
    checkOutGuest,
    getCheckIns,
    getCheckOuts,
    getCheckInById
} from "../Controller/CheckInOutController.mjs";

const checkInOutRoute = express.Router();

checkInOutRoute.post("/checkIn", checkInGuest);
checkInOutRoute.put("/checkOut/:id", checkOutGuest);
checkInOutRoute.get("/viewCheckIns", getCheckIns);
checkInOutRoute.get("/viewCheckOuts", getCheckOuts);
checkInOutRoute.get("/viewCheckIn/:id", getCheckInById);

export default checkInOutRoute;