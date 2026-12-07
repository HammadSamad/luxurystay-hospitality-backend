import Settings from "../Models/Settings.mjs";

/* Default access for each role: `false` modules are shown in the UI but
   write access is denied server-side unless explicitly granted via the
   Roles & permissions page. Only boolean keys listed here are honoured;
   anything else (unknown roles/modules/non-boolean values) is dropped on
   write and on read so a tampered payload can never grant new privileges. */
export const DEFAULT_ROLE_POLICIES = {
    admin: { overview: true, reservations: true, checkinout: true, rooms: true, guests: true, housekeeping: true, services: true, billing: true, payments: true, feedback: true, reports: true, staff: true, notifications: true, settings: true, roles: true, contact: true },
    manager: { overview: true, reservations: true, checkinout: true, rooms: true, guests: true, housekeeping: true, services: true, billing: true, payments: true, feedback: true, reports: true, staff: true, notifications: true, settings: false, roles: false, contact: true },
    receptionist: { overview: true, reservations: true, checkinout: true, rooms: true, guests: true, housekeeping: true, services: true, billing: true, payments: true, feedback: false, reports: false, staff: false, notifications: true, settings: false, roles: false, contact: false },
    housekeeping: { overview: true, reservations: false, checkinout: false, rooms: false, guests: false, housekeeping: true, services: true, billing: false, payments: false, feedback: false, reports: false, staff: false, notifications: true, settings: false, roles: false, contact: false },
    maintenance: { overview: true, reservations: false, checkinout: false, rooms: false, guests: false, housekeeping: true, services: false, billing: false, payments: false, feedback: false, reports: false, staff: false, notifications: true, settings: false, roles: false, contact: false },
    guest: { overview: false, reservations: false, checkinout: false, rooms: false, guests: false, housekeeping: false, services: false, billing: false, payments: false, feedback: false, reports: false, staff: false, notifications: false, settings: false, roles: false, contact: false }
};

let rolePoliciesCache = null;
let cachePromise = null;

function sanitizeStored(raw) {
    const result = {};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return result;
    for (const role of Object.keys(DEFAULT_ROLE_POLICIES)) {
        const entry = raw[role];
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
        const sanitized = {};
        for (const [key, value] of Object.entries(entry)) {
            if (typeof value === "boolean" && DEFAULT_ROLE_POLICIES[role][key] !== undefined) {
                sanitized[key] = value;
            }
        }
        if (Object.keys(sanitized).length) result[role] = sanitized;
    }
    return result;
}

function mergeStored(stored) {
    const merged = {};
    for (const role of Object.keys(DEFAULT_ROLE_POLICIES)) {
        merged[role] = { ...DEFAULT_ROLE_POLICIES[role], ...(stored[role] || {}) };
    }
    return merged;
}

/* Sanitize a client-supplied rolePolicies payload before persisting. */
export function sanitizeRolePolicies(raw) {
    return sanitizeStored(raw);
}

/* Drop the in-memory cache after a policy update. */
export function invalidateRolePolicies() {
    rolePoliciesCache = null;
    cachePromise = null;
}

/* Strict role hierarchy so lower-privilege accounts can never create, modify,
   or deactivate accounts of equal or higher privilege. Admins are the only
   role that may manage other admins. Guests sit below every staff role. */
const ROLE_RANK = { admin: 6, manager: 5, receptionist: 4, housekeeping: 3, maintenance: 2, guest: 1 };

export function canManageRole(callerRole, targetRole) {
    if (callerRole === "admin") return true;
    const callerRank = ROLE_RANK[callerRole];
    const targetRank = ROLE_RANK[targetRole];
    if (callerRank === undefined || targetRank === undefined) return false;
    return targetRank < callerRank;
}

/* Load policies once and merge stored overrides over the defaults. The merge
   is sanitized so legacy/foreign entries can never widen access. */
export async function getMergedRolePolicies() {
    if (rolePoliciesCache) return rolePoliciesCache;
    if (cachePromise) return cachePromise;
    cachePromise = Settings.findOne()
        .then((settings) => mergeStored(sanitizeStored(settings?.rolePolicies)))
        .then((merged) => { rolePoliciesCache = merged; return merged; })
        .finally(() => { cachePromise = null; });
    return cachePromise;
}