import express from "express";
import { authenticate } from "../Middleware/auth.mjs";
import { exportMyData, eraseMyData } from "../Controller/PrivacyController.mjs";

const privacyRoute = express.Router();

privacyRoute.get("/export", authenticate, exportMyData);

privacyRoute.delete("/eradicate", authenticate, eraseMyData);

export default privacyRoute;