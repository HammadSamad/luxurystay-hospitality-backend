import express from "express";

import {
    addService,
    getServices,
    getServiceById,
    updateService,
    deleteService,
    updateServiceStatus,
    filterServices
} from "../Controller/ServicesController.mjs";

const serviceRoute = express.Router();

serviceRoute.post("/addService", addService);

serviceRoute.get("/viewService", getServices);

serviceRoute.get("/viewService/:id", getServiceById);

serviceRoute.put("/updateService/:id", updateService);

serviceRoute.delete("/deleteService/:id", deleteService);

serviceRoute.put("/updateServiceStatus/:id", updateServiceStatus);

serviceRoute.post("/filterServices", filterServices);

export default serviceRoute;