import express from "express";

import {
    addNotification,
    getNotifications,
    getNotificationById,
    markNotificationAsRead,
    deleteNotification,
    getUnreadNotifications
} from "../Controller/NotificationsController.mjs";

const notificationRoute = express.Router();

notificationRoute.post("/addNotification", addNotification);

notificationRoute.get("/viewNotification", getNotifications);

notificationRoute.get("/viewNotification/:id", getNotificationById);

notificationRoute.put("/markAsRead/:id", markNotificationAsRead);

notificationRoute.delete("/deleteNotification/:id", deleteNotification);

notificationRoute.get("/viewUnreadNotifications", getUnreadNotifications);

export default notificationRoute;