import "dotenv/config";
import { createServer } from "node:http";
import cluster from "cluster";
import os from "os";
import express from "express";
import { Server } from "socket.io";
import authRoute from "./Routes/AuthRoute.mjs";
import staffRoute from "./Routes/StaffRoute.mjs";
import guestRoute from "./Routes/GuestRoute.mjs";
import roomRoute from "./Routes/RoomRoute.mjs";
import reservationRoute from "./Routes/ReservationRoute.mjs";
import checkInOutRoute from "./Routes/CheckInOut.mjs";
import invoiceRoute from "./Routes/InvoiceRoute.mjs";
import housekeepingRoute from "./Routes/HouseKeepingRoute.mjs";
import maintenanceRoute from "./Routes/MaintenanceRoute.mjs";
import serviceRoute from "./Routes/ServicesRoute.mjs";
import notificationRoute from "./Routes/NotificationsRoute.mjs";
import myBillingRoute from "./Routes/MyBillingRoute.mjs";
import reportRoute from "./Routes/ReportRoute.mjs";
import paymentRoute from "./Routes/PaymentRoute.mjs";
import aboutRoute from "./Routes/AboutRoute.mjs";
import auditLogRoute from "./Routes/AuditLogRoute.mjs";
import settingsRoute, { publicSettingsRoute, rolePoliciesRoute } from "./Routes/SettingsRoute.mjs";
import cors from "cors";
import compression from "compression";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import morgan from "morgan";
import mongoose from "mongoose";
import feedbackRoute from "./Routes/FeedbackRoute.mjs";
import contactRoute from "./Routes/ContactRoute.mjs";
import userRoute from "./Routes/UserRoute.mjs";
import privacyRoute from "./Routes/PrivacyRoute.mjs";
import stripeRoute from "./Routes/StripeRoute.mjs";
import { stripeWebhook } from "./Controller/StripeController.mjs";
import AuditLog from "./Models/AuditLog.mjs";
import Room from "./Models/Rooms.mjs";
import Reservation from "./Models/Reservation.mjs";
import CheckInOut from "./Models/CheckInOut.mjs";
import { connectDatabase } from "./Connection.mjs";
import { authenticate, authorizeModule, resolveUserFromToken, csrfProtection } from "./Middleware/auth.mjs";
import { errorHandler, notFound } from "./Middleware/errors.mjs";
import logger, { logRequest, logError } from "./Utils/logger.mjs";
import { initRedis, isRedisReady, getRedisPub, getRedisSub } from "./Utils/redis.mjs";
import { createAdapter } from "@socket.io/redis-adapter";
import { metricsMiddleware, getMetrics, getMetricsContentType, incrementActiveConnections, decrementActiveConnections } from "./Utils/metrics.mjs";
import { startBackupScheduler, stopBackupScheduler } from "./Scripts/backup.mjs";


let app;
let server;
const numCPUs = os.cpus().length;
const enableClustering = process.env.ENABLE_CLUSTERING === "true" && !process.env.NODE_ENV?.includes("test");

if (enableClustering && cluster.isPrimary) {
    logger.info(`Primary ${process.pid} starting ${numCPUs} workers...`);
    for (let i = 0; i < numCPUs; i++) {
        cluster.fork();
    }
    cluster.on("exit", (worker, code, signal) => {
        logger.warn(`Worker ${worker.process.pid} died (code: ${code}, signal: ${signal}). Restarting...`);
        cluster.fork();
    });
} else {
    app = express();
    // Trust the immediate reverse proxy (Vercel).
    app.set("trust proxy", 1);
    server = createServer(app);
    const port = Number(process.env.PORT || 3000);
    const allowedOrigins = (process.env.CORS_ORIGIN || "http://localhost:5173").split(",").map((origin) => origin.trim()).filter(Boolean);
    if (!process.env.JWT_SECRET_KEY || process.env.JWT_SECRET_KEY.length < 32 || /replace_|change_this/i.test(process.env.JWT_SECRET_KEY)) {
        throw new Error("JWT_SECRET_KEY must be set to a value of at least 32 characters.");
    }
    const io = new Server(server, { cors: { origin: allowedOrigins, credentials: true, methods: ["GET", "POST"] },
    transports: ["websocket"], });

    // Initialize Redis adapter for horizontal scaling (Socket.io sticky sessions)
    if (enableClustering && isRedisReady()) {
        try {
            const pubClient = getRedisPub();
            const subClient = getRedisSub();
            if (pubClient && subClient) {
                io.adapter(createAdapter(pubClient, subClient));
                logger.info("Socket.io Redis adapter initialized for horizontal scaling");
            }
        } catch (err) {
            logger.warn("Failed to initialize Socket.io Redis adapter", { error: err.message });
        }
    }

    // Reads cookie header into an object (same shape used by REST auth middleware).
    const parseCookies = (header = "") => {
        const cookies = {};
        for (const part of header.split(";")) {
            const i = part.indexOf("=");
            if (i < 0) continue;
            const key = part.slice(0, i).trim();
            if (key) cookies[key] = decodeURIComponent(part.slice(i + 1).trim());
        }
        return cookies;
    };

    // Optional socket auth: guests may connect (they get no targeted rooms). When a
    // token is present it must belong to a current, active user, otherwise the
    // connection is refused. The user is resolved from the database rather than
    // from the token claims so deactivated/removed accounts lose access at once.
    io.use(async (socket, next) => {
        const token = parseCookies(socket.handshake.headers?.cookie || "").luxurystay_token || socket.handshake.auth?.token;
        // A stale/expired cookie must not kill the socket — fall back to an
        // anonymous connection (no user rooms) instead of rejecting the
        // handshake, which surfaces as "WebSocket closed before established".
        if (token) {
            try {
                const user = await resolveUserFromToken(token);
                if (user) {
                    socket.data.user = user;
                    socket.join(`user:${user.id}`);
                    socket.join(`role:${user.role}`);
                }
            } catch { /* run as anonymous */ }
        }
        next();
    });
    app.set("io", io);

    // WebSocket room status broadcasting. Only staff may push status changes — a
    // guest (or unauthenticated socket) forcing roomStatus broadcasts would let any
    // browser write room state, so the emit is ignored without a staff session.
    const STAFF_ROLES = new Set(["admin", "manager", "receptionist", "housekeeping", "maintenance"]);
    io.on("connection", (socket) => {
        const role = socket.data?.user?.role || "anonymous";
        logger.info("Socket connected", { socketId: socket.id, role });
        incrementActiveConnections(role);

        socket.on("room:status-change", ({ roomId, roomStatus }) => {
            if (!socket.data?.user || !STAFF_ROLES.has(socket.data.user.role)) return;
            io.to("role:receptionist").emit("room:status-changed", { roomId, roomStatus });
            io.to("role:housekeeping").emit("room:status-changed", { roomId, roomStatus });
            io.to("role:maintenance").emit("room:status-changed", { roomId, roomStatus });
            io.to("role:manager").emit("room:status-changed", { roomId, roomStatus });
        });

        socket.on("disconnect", () => {
            decrementActiveConnections(role);
            logger.info("Socket disconnected", { socketId: socket.id, role });
        });
    });

    // Initialize Redis (optional, for horizontal scaling)
    initRedis();

    // Structured request logging
    app.use(logRequest);

    app.disable("x-powered-by");
    // Compress JSON/text responses (gzip/deflate) so list payloads travel much
    // smaller over the wire. Skips tiny (<1kb) and already-encoded responses.
    app.use(compression());
    // Security headers via helmet. This server only returns API/JSON responses,
    // so CSP is left to the frontend host (Vite): a document-level CSP here would
    // be inert and could not break the SPA. Cross-origin resource policy is kept
    // permissive because the frontend (localhost:5173) and the Stripe/socket
    // clients are legitimately cross-origin consumers of this API.
    app.use(helmet({
        contentSecurityPolicy: false,
        crossOriginEmbedderPolicy: false,
        crossOriginResourcePolicy: { policy: "cross-origin" },
        frameguard: { action: "deny" }
    }));
    app.use(cors({ origin: allowedOrigins, credentials: true, methods: ["GET", "POST", "PUT", "DELETE"], allowedHeaders: ["Content-Type", "Authorization", "Stripe-Signature", "X-CSRF-Token", "Idempotency-Key"] }));
    // Stripe webhook endpoint must receive the raw request body (not parsed JSON).
    app.use("/api/stripe/webhook", express.raw({ type: "application/json" }), stripeWebhook);
    app.use(express.json({ limit: "100kb" }));
    app.use(metricsMiddleware);
    app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));
    app.use(rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 2000,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    validate: {
        forwardedHeader: false
    }
}));
    const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: "draft-8", legacyHeaders: false,validate: {
        forwardedHeader: false
}, message: { message: "Too many login attempts. Try again later." } });
    app.use("/api/auth", authLimiter);
    // OTP endpoints are the juiciest brute-force surface: a tight limit keeps
    // verification/forgot-password loops from spraying codes.
    const otpLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: "draft-8", legacyHeaders: false,validate: {
        forwardedHeader: false
    }, message: { message: "Too many verification attempts. Try again later." } });
    app.use("/api/auth/verify-email", otpLimiter);
    app.use("/api/auth/resend-verification", otpLimiter);
    app.use("/api/auth/forgot-password", otpLimiter);
    app.use("/api/auth/reset-password", otpLimiter);
    // Public contact form: a generous-per-human limit stops spamming while never
    // blocking a real message (users are used to typing a reply by hand).
    const contactLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: "draft-8", legacyHeaders: false,validate: {
        forwardedHeader: false
    }, message: { message: "Too many messages sent — please try again later." } });
    app.use("/api/contact/submit", contactLimiter);
    app.use((req, res, next) => {
        res.on("finish", () => {
            if (req.method === "GET" || !req.user || res.statusCode >= 500) return;
            AuditLog.create({ userId: req.user.id, action: `${req.method} ${req.baseUrl || req.path}`, method: req.method, path: req.originalUrl, statusCode: res.statusCode, ipAddress: req.ip }).catch(() => { });
        });
        next();
    });

    app.get("/", (req, res) => {
        res.json({ message: "LuxuryStay Hotel Management System API is running." });
    });
    app.get("/health", (req, res) => {
        const dbReady = mongoose.connection.readyState === 1;
        const redisReady = isRedisReady();
        const healthy = dbReady && (redisReady || process.env.ENABLE_REDIS !== "true");
        res.status(healthy ? 200 : 503).json({
            status: healthy ? "ok" : "degraded",
            database: dbReady ? "connected" : "disconnected",
            redis: redisReady ? "connected" : "disconnected",
            uptimeSeconds: Math.round(process.uptime()),
        });
    });

    // Prometheus metrics endpoint (no auth - for monitoring systems)
    app.get("/metrics", async (req, res) => {
        try {
            res.set("Content-Type", getMetricsContentType());
            res.send(await getMetrics());
        } catch (error) {
            res.status(500).send(error.message);
        }
    });

    // Admin-only diagnostics for monitoring: DB state, per-collection sizes, and
    // process health. Non-sensitive counters only; never guest/booking details.
    app.get("/api/health/detailed", authenticate, authorizeModule("settings"), async (req, res) => {
        try {
            const db = mongoose.connection.db;
            const collections = await db.listCollections().toArray();
            const counts = {};
            await Promise.all(collections.map(async (c) => { counts[c.name] = await db.collection(c.name).estimatedDocumentCount(); }));
            return res.json({
                db: mongoose.connection.readyState === 1 ? "connected" : "disconnected",
                collections: collections.map((c) => c.name).sort(),
                counts,
                process: { pid: process.pid, uptimeSeconds: Math.round(process.uptime()), node: process.version, memoryRssMb: Number((process.memoryUsage().rss / 1048576).toFixed(1)) },
                timestamp: new Date().toISOString()
            });
        } catch (error) {
            return res.status(500).json({ message: error.message });
        }
    });

    app.use("/api/auth", authRoute);
    app.use("/api/users", authenticate, csrfProtection, userRoute);
    app.use("/api/privacy", authenticate, csrfProtection, privacyRoute);
    app.use("/api/staff", authenticate, authorizeModule("staff", "manager", "receptionist", "housekeeping", "maintenance"), csrfProtection, staffRoute);
    app.use("/api/guest", authenticate, authorizeModule("guests", "manager", "receptionist", "housekeeping", "maintenance"), csrfProtection, guestRoute);
    app.use("/api/room", roomRoute);
    app.use("/api/reservation", authenticate, authorizeModule("reservations", "manager", "receptionist", "housekeeping", "maintenance", "guest"), csrfProtection, reservationRoute);
    app.use("/api/checkInOut", authenticate, authorizeModule("checkinout", "manager", "receptionist", "housekeeping", "maintenance"), csrfProtection, checkInOutRoute);
    app.use("/api/invoice", authenticate, authorizeModule("billing", "manager", "receptionist", "housekeeping", "maintenance"), csrfProtection, invoiceRoute);
    app.use("/api/housekeeping", authenticate, authorizeModule("housekeeping", "manager", "receptionist", "housekeeping", "maintenance"), csrfProtection, housekeepingRoute);
    app.use("/api/maintenance", authenticate, authorizeModule("housekeeping", "manager", "receptionist", "housekeeping", "maintenance", "guest"), csrfProtection, maintenanceRoute);
    app.use("/api/service", authenticate, authorizeModule("services", "manager", "receptionist", "housekeeping", "maintenance", "guest"), csrfProtection, serviceRoute);
    app.use("/api/feedback", feedbackRoute);
    app.use("/api/contact", contactRoute);
    app.use("/api/notification", authenticate, authorizeModule("notifications", "manager", "receptionist", "housekeeping", "maintenance", "guest"), csrfProtection, notificationRoute);
    app.use("/api/billing", authenticate, authorizeModule("billing", "manager", "receptionist", "housekeeping", "maintenance", "guest"), csrfProtection, myBillingRoute);
    app.use("/api/report", authenticate, authorizeModule("reports", "manager", "receptionist", "housekeeping", "maintenance"), csrfProtection, reportRoute);
    app.use("/api/settings", publicSettingsRoute);
    app.use("/api/settings", authenticate, rolePoliciesRoute);
    app.use("/api/settings", authenticate, csrfProtection, settingsRoute);
    app.use("/api/payment", authenticate, authorizeModule("payments", "manager", "receptionist", "housekeeping", "maintenance"), csrfProtection, paymentRoute);
    app.use("/api/stripe", stripeRoute);
    app.use("/api/about", aboutRoute);
    app.use("/api/audit-logs", authenticate, authorizeModule("settings"), csrfProtection, auditLogRoute);

    app.use(logError);

    app.use(notFound);

    app.use(errorHandler);

    // Connect to database BEFORE starting server (runs in each worker when clustering)
    connectDatabase()
        .then(async () => {
            try {
                await Room.syncIndexes();
                await Reservation.syncIndexes();
                await CheckInOut.syncIndexes();
            } catch (error) {
                logger.warn("Unable to sync indexes", { error: error.message });
            }

            // Only bind to a port when running locally or on a traditional VPS
            if (!process.env.VERCEL) {
                server.listen(port, () => logger.info(`LuxuryStay server running on port ${port}`, { pid: process.pid }));
            }

            // Start automated backup scheduler (optional, controlled by env)
            if (process.env.ENABLE_BACKUP_SCHEDULER === "true") {
                const intervalMs = Number(process.env.BACKUP_INTERVAL_MS) || 24 * 60 * 60 * 1000;
                const backupInterval = startBackupScheduler({
                    intervalMs,
                    runImmediately: process.env.BACKUP_RUN_IMMEDIATELY !== "false",
                });
                logger.info("Automated backup scheduler started", { intervalMs });

                const shutdown = () => {
                    stopBackupScheduler(backupInterval);
                    logger.info("Backup scheduler stopped");
                };
                process.on("SIGTERM", shutdown);
                process.on("SIGINT", shutdown);
            }
        })
        .catch((error) => {
            logger.error("Unable to start server", { error: error.message });
            if (!process.env.VERCEL) process.exit(1);
        });
}

// Vercel uses this exported http.Server for both Express routes and WebSockets
export default server;
