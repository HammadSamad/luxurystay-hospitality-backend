import Settings from "../Models/Settings.mjs";
import { DEFAULT_ROLE_POLICIES, getMergedRolePolicies, sanitizeRolePolicies, invalidateRolePolicies } from "../Middleware/rolePolicies.mjs";

export { DEFAULT_ROLE_POLICIES };

export const getRolePolicies = async (req, res) => {
    try {
        return res.send(await getMergedRolePolicies());
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: error.message || "Unable to load role policies." });
    }
};

export const updateRolePolicies = async (req, res) => {
    try {
        const { rolePolicies } = req.body;
        if (!rolePolicies || typeof rolePolicies !== "object" || Array.isArray(rolePolicies)) {
            return res.status(400).json({ message: "Role policies are required." });
        }
        let settings = await Settings.findOne();
        if (!settings) settings = new Settings();
        settings.rolePolicies = sanitizeRolePolicies(rolePolicies);
        await settings.save();
        invalidateRolePolicies();
        return res.send(await getMergedRolePolicies());
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: error.message || "Unable to update role policies." });
    }
};

const saveableSettings = (body) => {
    const result = {};
    for (const key of ["hotelName", "hotelEmail", "hotelPhone", "checkInTime", "checkOutTime", "cancellationPolicy", "currency"]) {
        if (body[key] !== undefined) result[key] = body[key];
    }
    for (const key of ["taxPercentage", "defaultRoomRate", "freeCancellationHours"]) {
        if (body[key] !== undefined) {
            const value = Number(body[key]);
            if (!Number.isFinite(value) || value < 0) return { error: `${key} must be a non-negative number.` };
            result[key] = value;
        }
    }
    if (body.refundOnCancellation !== undefined) {
        if (typeof body.refundOnCancellation !== "boolean") return { error: "refundOnCancellation must be true or false." };
        result.refundOnCancellation = body.refundOnCancellation;
    }
    if (body.policies !== undefined && body.policies !== null && typeof body.policies === "object" && !Array.isArray(body.policies)) result.policies = body.policies;
    if (body.notifications !== undefined && body.notifications !== null && typeof body.notifications === "object" && !Array.isArray(body.notifications)) result.notifications = body.notifications;
    return { result };
};

export const createSettings = async (req, res) => {
    try {
        const { error, result } = saveableSettings(req.body);
        if (error) return res.status(400).json({ message: error });

        const existingSettings = await Settings.findOne();
        if (existingSettings) {
            return res.status(409).json({ message: "Settings already exist. Please update them." });
        }

        const settings = new Settings(result);
        await settings.save();
        return res.send(settings);
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: error.message || "An unexpected server error occurred." });
    }
};

export const getSettings = async (req, res) => {
    try {
        const settings = await Settings.findOne();
        if (!settings) return res.status(404).json({ message: "Settings Not Found" });
        return res.send(settings);
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: error.message || "An unexpected server error occurred." });
    }
};

// Public view for the website: everything staff and guests may read, minus the
// internal authorization (rolePolicies) and notification preferences.
export const getPublicSettings = async (req, res) => {
    try {
        const settings = await Settings.findOne();
        if (!settings) return res.status(404).json({ message: "Settings Not Found" });
        const publicSettings = settings.toObject();
        delete publicSettings.rolePolicies;
        delete publicSettings.notifications;
        return res.send(publicSettings);
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: error.message || "An unexpected server error occurred." });
    }
};

/* Shared /settings/viewSettings handler: members of the dashboard roles see the
   full settings (role policies + notification preferences); the public site and
   guest accounts get the sanitised copy. */
export const viewSettings = async (req, res) => {
    if (req.user && req.user.role !== "guest") return getSettings(req, res);
    return getPublicSettings(req, res);
};

export const updateSettings = async (req, res) => {
    try {
        const { error, result } = saveableSettings(req.body);
        if (error) return res.status(400).json({ message: error });

        let settings = await Settings.findOne();
        if (!settings) {
            settings = new Settings(result);
            await settings.save();
            return res.send(settings);
        }

        Object.assign(settings, result);

        await settings.save();
        invalidateRolePolicies();
        return res.send(settings);
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: error.message || "An unexpected server error occurred." });
    }
};

export const updateTax = async (req, res) => {
    try {
        const { taxPercentage } = req.body;
        const value = Number(taxPercentage);
        if (!Number.isFinite(value) || value < 0) return res.status(400).json({ message: "Tax must be a non-negative number." });
        const settings = await Settings.findOneAndUpdate(
            {},
            { taxPercentage: value },
            { new: true, runValidators: true }
        );
        if (!settings) return res.status(404).json({ message: "Settings Not Found" });
        return res.send(settings);
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: error.message || "An unexpected server error occurred." });
    }
};

export const updateRoomRate = async (req, res) => {
    try {
        const { defaultRoomRate } = req.body;
        const value = Number(defaultRoomRate);
        if (!Number.isFinite(value) || value < 0) return res.status(400).json({ message: "Room rate must be a non-negative number." });
        const settings = await Settings.findOneAndUpdate(
            {},
            { defaultRoomRate: value },
            { new: true, runValidators: true }
        );
        if (!settings) return res.status(404).json({ message: "Settings Not Found" });
        return res.send(settings);
    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: error.message || "An unexpected server error occurred." });
    }
};