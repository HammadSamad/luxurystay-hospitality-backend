import express from "express";
import { authenticate, authorizeModule } from "../Middleware/auth.mjs";
import { getAuditLogs } from "../Controller/AuditLogController.mjs";

const auditLogRoute = express.Router();
auditLogRoute.get("/", authenticate, authorizeModule("settings"), getAuditLogs);
export default auditLogRoute;
