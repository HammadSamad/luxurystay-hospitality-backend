import winston from "winston";
import path from "path";
import fs from "fs";

const isVercel = Boolean(process.env.VERCEL);

const logDir = process.env.VERCEL
  ? path.join('/tmp', 'logs')
  : path.join(process.cwd(), 'logs');

if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}
const isProduction = process.env.NODE_ENV === "production";

const logger = winston.createLogger({
    level: isProduction ? "info" : "debug",
    format: winston.format.combine(
        winston.format.timestamp({ format: "YYYY-MM-DD HH:mm:ss.SSS" }),
        winston.format.errors({ stack: true }),
        winston.format.json()
    ),
    defaultMeta: { service: "luxurystay-api" },
    transports: [
        new winston.transports.File({
            filename: path.join(logDir, "error.log"),
            level: "error",
            maxsize: 10 * 1024 * 1024,
            maxFiles: 5,
        }),
        new winston.transports.File({
            filename: path.join(logDir, "combined.log"),
            maxsize: 10 * 1024 * 1024,
            maxFiles: 5,
        }),
    ],
});

if (!isProduction) {
    logger.add(new winston.transports.Console({
        format: winston.format.combine(
            winston.format.colorize(),
            winston.format.simple()
        ),
    }));
}

export const logRequest = (req, res, next) => {
    const start = process.hrtime.bigint();
    res.on("finish", () => {
        const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
        logger.http("HTTP Request", {
            method: req.method,
            url: req.originalUrl,
            statusCode: res.statusCode,
            durationMs: Math.round(durationMs * 100) / 100,
            ip: req.ip,
            userAgent: req.get("user-agent"),
            userId: req.user?.id || "anonymous",
        });
    });
    next();
};

export const logError = (err, req, res, next) => {
    logger.error("Unhandled Error", {
        message: err.message,
        stack: err.stack,
        method: req.method,
        url: req.originalUrl,
        ip: req.ip,
        userId: req.user?.id || "anonymous",
    });
    next(err);
};

export default logger;
