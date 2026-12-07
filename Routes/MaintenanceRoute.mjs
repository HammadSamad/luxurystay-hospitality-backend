import express from "express";

import {
    addMaintenanceRequest,
    getMaintenanceRequests,
    getMaintenanceById,
    updateMaintenance,
    deleteMaintenance,
    filterMaintenance
} from "../Controller/MaintenanceController.mjs";

const maintenanceRoute = express.Router();

maintenanceRoute.post("/addMaintenance", addMaintenanceRequest);

maintenanceRoute.get("/viewMaintenance", getMaintenanceRequests);

maintenanceRoute.get("/viewMaintenance/:id", getMaintenanceById);

maintenanceRoute.put("/updateMaintenance/:id", updateMaintenance);

maintenanceRoute.delete("/deleteMaintenance/:id", deleteMaintenance);

maintenanceRoute.post("/filterMaintenance", filterMaintenance);

export default maintenanceRoute;