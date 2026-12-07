import express from "express";

import { authenticate, authorizeModule, optionalAuthenticate } from "../Middleware/auth.mjs";

import {
    createSettings,
    getSettings,
    getPublicSettings,
    viewSettings,
    updateSettings,
    updateTax,
    updateRoomRate,
    getRolePolicies,
    updateRolePolicies
} from "../Controller/SettingsController.mjs";

const publicSettingsRoute = express.Router();

publicSettingsRoute.get("/viewSettings", optionalAuthenticate, viewSettings);

const settingsRoute = express.Router();

settingsRoute.post("/addSettings", authenticate, authorizeModule("settings", "manager", "receptionist", "housekeeping", "maintenance"), createSettings);

settingsRoute.put("/updateSettings", authenticate, authorizeModule("settings", "manager", "receptionist", "housekeeping", "maintenance"), updateSettings);

settingsRoute.put("/updateTax", authenticate, authorizeModule("settings", "manager", "receptionist", "housekeeping", "maintenance"), updateTax);

settingsRoute.put("/updateRoomRate", authenticate, authorizeModule("settings", "manager", "receptionist", "housekeeping", "maintenance"), updateRoomRate);

settingsRoute.put("/roles", authenticate, authorizeModule("roles", "manager", "receptionist", "housekeeping", "maintenance"), updateRolePolicies);

/* Role policies are consumed by every module gate (sidebar + route guards),
   so any authenticated user must be able to read them. Writes stay locked to
   the roles module above. */
const rolePoliciesRoute = express.Router();

rolePoliciesRoute.get("/roles", getRolePolicies);

export { publicSettingsRoute, rolePoliciesRoute };
export default settingsRoute;