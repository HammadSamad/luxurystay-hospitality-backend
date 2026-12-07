import express from "express";
import {
    addReservation,
    getReservations,
    getReservationById,
    updateReservation,
    deleteReservation,
    searchReservation,
    filterReservation,
    cancelReservation,
    getAvailableRooms
} from "../Controller/ReservationServiceController.mjs";

const reservationRoute = express.Router();

reservationRoute.get("/available", getAvailableRooms);
reservationRoute.post("/addReservation", addReservation);
reservationRoute.get("/viewReservation", getReservations);
reservationRoute.get("/viewReservation/:id", getReservationById);
reservationRoute.put("/updateReservation/:id", updateReservation);
reservationRoute.delete("/deleteReservation/:id", deleteReservation);
reservationRoute.post("/searchReservation", searchReservation);
reservationRoute.post("/filterReservation", filterReservation);
reservationRoute.put("/cancelReservation/:id", cancelReservation);

export default reservationRoute;
