import express from "express";

import { authenticate, authorizeModule, csrfProtection } from "../Middleware/auth.mjs";

import {
    submitContact,
    getContacts,
    getContactById,
    updateContact,
    deleteContact
} from "../Controller/ContactController.mjs";

const contactRoute = express.Router();

// Public contact form — no login required, same as the site's concierge form.
contactRoute.post("/submit", submitContact);

// The front-desk inbox is an admin/manager function.
contactRoute.get("/view", authenticate, authorizeModule("contact", "manager", "receptionist", "housekeeping", "maintenance"), getContacts);

contactRoute.get("/view/:id", authenticate, authorizeModule("contact", "manager", "receptionist", "housekeeping", "maintenance"), getContactById);

contactRoute.put("/update/:id", authenticate, authorizeModule("contact", "manager", "receptionist", "housekeeping", "maintenance"), csrfProtection, updateContact);

contactRoute.delete("/delete/:id", authenticate, authorizeModule("contact", "manager", "receptionist", "housekeeping", "maintenance"), csrfProtection, deleteContact);

export default contactRoute;