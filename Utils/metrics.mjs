import client from "prom-client";

const collectDefaultMetrics = client.collectDefaultMetrics;
const Registry = client.Registry;
const Counter = client.Counter;
const Histogram = client.Histogram;
const Gauge = client.Gauge;

const register = new Registry();

collectDefaultMetrics({ register, prefix: "luxurystay_" });

export const httpRequestsTotal = new Counter({
    name: "luxurystay_http_requests_total",
    help: "Total number of HTTP requests",
    labelNames: ["method", "route", "status_code"],
    registers: [register],
});

export const httpRequestDuration = new Histogram({
    name: "luxurystay_http_request_duration_seconds",
    help: "Duration of HTTP requests in seconds",
    labelNames: ["method", "route", "status_code"],
    buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    registers: [register],
});

export const activeConnections = new Gauge({
    name: "luxurystay_active_connections",
    help: "Number of active WebSocket connections",
    labelNames: ["role"],
    registers: [register],
});

export const dbOperations = new Counter({
    name: "luxurystay_db_operations_total",
    help: "Total number of database operations",
    labelNames: ["operation", "collection", "status"],
    registers: [register],
});

export const paymentTransactions = new Counter({
    name: "luxurystay_payment_transactions_total",
    help: "Total number of payment transactions",
    labelNames: ["method", "status"],
    registers: [register],
});

export const roomStatusChanges = new Counter({
    name: "luxurystay_room_status_changes_total",
    help: "Total number of room status changes",
    labelNames: ["from_status", "to_status"],
    registers: [register],
});

export const reservationsCreated = new Counter({
    name: "luxurystay_reservations_created_total",
    help: "Total number of reservations created",
    labelNames: ["source"],
    registers: [register],
});

export const checkIns = new Counter({
    name: "luxurystay_checkins_total",
    help: "Total number of check-ins",
    registers: [register],
});

export const checkOuts = new Counter({
    name: "luxurystay_checkouts_total",
    help: "Total number of check-outs",
    registers: [register],
});

export const metricsMiddleware = (req, res, next) => {
    const start = process.hrtime.bigint();
    const route = req.route?.path || req.originalUrl;

    res.on("finish", () => {
        const durationSeconds = Number(process.hrtime.bigint() - start) / 1e9;
        httpRequestsTotal.inc({ method: req.method, route, status_code: res.statusCode });
        httpRequestDuration.observe({ method: req.method, route, status_code: res.statusCode }, durationSeconds);
    });
    next();
};

export const getMetrics = async () => {
    return register.metrics();
};

export const getMetricsContentType = () => register.contentType;

export const incrementActiveConnections = (role = "unknown") => {
    activeConnections.inc({ role });
};

export const decrementActiveConnections = (role = "unknown") => {
    activeConnections.dec({ role });
};

export const recordDbOperation = (operation, collection, status = "success") => {
    dbOperations.inc({ operation, collection, status });
};

export const recordPayment = (method, status = "success") => {
    paymentTransactions.inc({ method, status });
};

export const recordRoomStatusChange = (fromStatus, toStatus) => {
    roomStatusChanges.inc({ from_status: fromStatus, to_status: toStatus });
};

export const recordReservation = (source = "direct") => {
    reservationsCreated.inc({ source });
};

export const recordCheckIn = () => {
    checkIns.inc();
};

export const recordCheckOut = () => {
    checkOuts.inc();
};

export default register;