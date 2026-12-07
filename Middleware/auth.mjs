import jwt from "jsonwebtoken";
import User from "../Models/User.mjs";
import Staff from "../Models/Staffs.mjs";
import { getMergedRolePolicies } from "./rolePolicies.mjs";
import crypto from "node:crypto";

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

const extractToken = (req) => {
    const cookies = parseCookies(req.headers.cookie || "");
    return cookies.luxurystay_token
        || (req.headers.authorization?.startsWith("Bearer ") && req.headers.authorization.slice(7))
        || undefined;
};

const csrfCookieOptions = () => ({
    httpOnly: false, // Must be readable by JavaScript for double-submit pattern
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 24 * 60 * 60 * 1000
});

/* Generate a new CSRF token and set it as a cookie */
export function issueCsrfToken(res) {
    const token = crypto.randomBytes(32).toString("hex");
    res.cookie("csrf_token", token, csrfCookieOptions());
    return token;
}

/* Validate CSRF token from header against cookie. Compares SHA-256 digests so
   the comparison is constant-time regardless of the token lengths — feeding
   mismatched lengths straight into timingSafeEqual would throw a RangeError. */
export function validateCsrfToken(req) {
    const cookieToken = parseCookies(req.headers.cookie || "").csrf_token;
    const headerToken = req.headers["x-csrf-token"] || req.headers["x-xsrf-token"];
    if (!cookieToken || !headerToken) return false;
    const cookieDigest = crypto.createHash("sha256").update(cookieToken).digest();
    const headerDigest = crypto.createHash("sha256").update(headerToken).digest();
    return crypto.timingSafeEqual(cookieDigest, headerDigest);
}

/* Middleware to enforce CSRF protection on state-changing requests */
export function csrfProtection(req, res, next) {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    if (!validateCsrfToken(req)) {
        return res.status(403).json({ message: "Invalid or missing CSRF token." });
    }
    next();
}

/* Short-lived cache of resolved identities. The JWT is stateless, but the live
   user is re-checked (exists, active, tokenVersion, staff status) on every
   request so revocation is immediate. That check costs a full MongoDB
   round-trip, which dominates latency on a remote cluster. Successful and
   negative resolutions are therefore memoised for a short window and dropped
   the moment a user/staff record changes (see invalidateUser* callers), so
   revocation stays effectively immediate while repeat requests skip the DB.

   Caveat: with clustering enabled each worker keeps its own cache, so an
   invalidation only clears the worker that handled the write; other workers
   fall back to the TTL. Set AUTH_CACHE_TTL_MS=0 to disable caching entirely. */
const AUTH_CACHE_TTL_MS = Number.isFinite(Number(process.env.AUTH_CACHE_TTL_MS))
    ? Math.max(0, Number(process.env.AUTH_CACHE_TTL_MS))
    : 30000;
const AUTH_CACHE_MAX = 10000;
const userCache = new Map(); // `${userId}:${tokenVersion}` -> { user, expiresAt }

function cacheKey(id, tokenVersion) {
    return `${String(id)}:${tokenVersion ?? "v0"}`;
}

function readCachedUser(id, tokenVersion) {
    if (!AUTH_CACHE_TTL_MS) return undefined;
    const key = cacheKey(id, tokenVersion);
    const entry = userCache.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) { userCache.delete(key); return undefined; }
    // Return a copy so a downstream req.user mutation can never poison the cache.
    return entry.user === null ? null : { ...entry.user };
}

function writeCachedUser(id, tokenVersion, user) {
    if (!AUTH_CACHE_TTL_MS) return;
    if (userCache.size >= AUTH_CACHE_MAX) pruneUserCache();
    userCache.set(cacheKey(id, tokenVersion), { user, expiresAt: Date.now() + AUTH_CACHE_TTL_MS });
}

function pruneUserCache() {
    const now = Date.now();
    for (const [key, entry] of userCache) if (entry.expiresAt <= now) userCache.delete(key);
    if (userCache.size >= AUTH_CACHE_MAX) userCache.clear();
}

/* Drop every cached identity for the given user id(s). Call this from any
   endpoint that deactivates, re-roles, deletes, or re-credentials an account,
   or that changes the status of a linked staff record. */
export function invalidateUser(...ids) {
    for (const id of ids) {
        if (id === undefined || id === null) continue;
        const prefix = `${String(id)}:`;
        for (const key of userCache.keys()) if (key.startsWith(prefix)) userCache.delete(key);
    }
}

export function invalidateAllUsers() {
    userCache.clear();
}

/* Load the live user for a verified token. Returns null when the user no
   longer exists, is deactivated, or is a staff member whose staff record was
   removed/set inactive. Never trusts claims carried inside the token. */
async function resolveUserFromPayload(payload) {
    const userId = payload?.id;
    if (!userId) return null;

    const cached = readCachedUser(userId, payload.tokenVersion);
    if (cached !== undefined) return cached;

    const user = await User.findById(userId).exec();
    let resolved = null;
    if (user && user.isActive) {
        // Validate token version to invalidate sessions on password reset/change
        const versionOk = payload.tokenVersion === undefined || payload.tokenVersion === user.tokenVersion;
        if (versionOk) {
            let staffOk = true;
            if (user.staffId) {
                const staff = await Staff.findById(user.staffId).exec();
                staffOk = Boolean(staff) && staff.staffStatus !== "inactive";
            }
            if (staffOk) {
                resolved = {
                    id: String(user._id),
                    _id: user._id,
                    username: user.username || "",
                    email: user.email || "",
                    role: user.role,
                    guestId: user.guestId ? String(user.guestId) : undefined,
                    staffId: user.staffId ? String(user.staffId) : undefined
                };
            }
        }
    }
    writeCachedUser(userId, payload.tokenVersion, resolved);
    return resolved === null ? null : { ...resolved };
}

/* Factory used by tests to inject a stub resolver; the default `authenticate`
   exported below uses the real database-backed resolver. */
export function makeAuthenticate({ resolver }) {
    return async function authenticate(req, res, next) {
        const token = extractToken(req);
        if (!token) return res.status(401).json({ message: "Authentication is required." });
        let payload;
        try { payload = jwt.verify(token, process.env.JWT_SECRET_KEY); }
        catch { return res.status(401).json({ message: "Invalid or expired authentication token." }); }
        const user = await resolver(payload);
        if (!user) return res.status(401).json({ message: "Invalid or expired authentication token." });
        req.user = user;
        return next();
    };
}

/* Resolve a token to a current, active user — used by the socket.io handshake
   so live connections are bound to the database state, not stale claims. */
export async function resolveUserFromToken(token) {
    if (!token) return null;
    let payload;
    try { payload = jwt.verify(token, process.env.JWT_SECRET_KEY); }
    catch { return null; }
    return resolveUserFromPayload(payload);
}

export const authenticate = makeAuthenticate({ resolver: resolveUserFromPayload });

/* Attach the current user when a valid token is present, but never reject —
   lets a single route serve both public callers and authenticated staff. */
export async function optionalAuthenticate(req, res, next) {
    try {
        const token = extractToken(req);
        if (token) {
            let payload;
            try { payload = jwt.verify(token, process.env.JWT_SECRET_KEY); }
            catch { payload = null; }
            if (payload) {
                const user = await resolveUserFromPayload(payload);
                if (user) req.user = user;
            }
        }
    } catch { /* run as anonymous */ }
    return next();
}

export function authorize(...roles) {
    return (req, res, next) => roles.includes(req.user.role)
        ? next()
        : res.status(403).json({ message: "You do not have permission to perform this action." });
}

/* Module-level access control. An admin can always pass. Other roles must be
   an allowed fallback for the route AND have the module enabled in the role
   policies (admin-granted on the Roles & permissions page).

   Guest self-service exception: when "guest" is in the fallback list the route
   serves guest self-service (booking, billing, notifications, etc.). Module
   policies only govern the dashboard; guests never access the dashboard, so
   they pass once the fallbackRoles check succeeds. Data-level scoping is
   enforced by the controllers (e.g. filtering by guestId). */
export function authorizeModule(module, ...fallbackRoles) {
    return async (req, res, next) => {
        const role = req.user?.role;
        if (role === "admin") return next();
        if (!fallbackRoles.includes(role)) {
            return res.status(403).json({ message: "You do not have permission to perform this action." });
        }
        if (role === "guest") return next();
        try {
            const policies = await getMergedRolePolicies();
            if (policies[role]?.[module] === true) return next();
            return res.status(403).json({ message: "You do not have permission to perform this action." });
        } catch (error) {
            return res.status(503).json({ message: "Unable to load role policies. Try again later." });
        }
    };
}