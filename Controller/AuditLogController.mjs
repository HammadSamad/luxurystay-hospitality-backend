import AuditLog from "../Models/AuditLog.mjs";

const escapeRegex = (value = "") => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const getAuditLogs = async (req, res) => {
    try {
        const { page = 1, limit = 50, action, userId } = req.query;
        const filter = {};
        if (action) filter.action = { $regex: escapeRegex(action), $options: "i" };
        if (userId) filter.userId = userId;
        const logs = await AuditLog.find(filter)
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(Number(limit))
            .populate("userId", "username email role");
        const total = await AuditLog.countDocuments(filter);
        return res.json({ logs, total, page: Number(page), totalPages: Math.ceil(total / limit) });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};
