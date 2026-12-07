import express from "express";

import {
    addHousekeepingTask,
    getHousekeepingTasks,
    getHousekeepingTaskById,
    updateHousekeepingTask,
    deleteHousekeepingTask,
    updateHousekeepingStatus,
    filterHousekeepingTasks
} from "../Controller/HouseKeepingController.mjs";

const housekeepingRoute = express.Router();

housekeepingRoute.post("/addHousekeeping", addHousekeepingTask);

housekeepingRoute.get("/viewHousekeeping", getHousekeepingTasks);

housekeepingRoute.get("/viewHousekeeping/:id", getHousekeepingTaskById);

housekeepingRoute.put("/updateHousekeeping/:id", updateHousekeepingTask);

housekeepingRoute.delete("/deleteHousekeeping/:id", deleteHousekeepingTask);

housekeepingRoute.put("/updateHousekeepingStatus/:id", updateHousekeepingStatus);

housekeepingRoute.post("/filterHousekeeping", filterHousekeepingTasks);

export default housekeepingRoute;