import Notification from "../Models/Notification.mjs";
import User from "../Models/User.mjs";
import { paginateQuery } from "../Utils/paginate.mjs";

const ROLES = ["admin", "manager", "receptionist", "housekeeping", "maintenance", "guest"];
const STAFF_ROLES = ROLES.filter((role) => role !== "guest");
const managers = new Set(["admin", "manager"]);
const scopeFor = (user) => managers.has(user.role) ? {} : { userId: user.id };

const deliver = (io, userId, notification) =>
    io?.to(`user:${userId}`).emit("notification", notification.toObject());

export const addNotification = async (req, res, next) => {
    try {
        if (!managers.has(req.user.role)) return res.status(403).json({ message: "Only administrators and managers can create notifications." });
        const { userId, role, title, message, notificationType } = req.body;
        if (!title || !message) return res.status(400).json({ message: "Title and message are required." });

        const io = req.app.get("io");

        // Target a single user (the original behaviour).
        if (userId) {
            if (!await User.exists({ _id: userId })) return res.status(404).json({ message: "Target user not found." });
            const notification = await Notification.create({ userId, role: role || undefined, title, message, notificationType });
            deliver(io, userId, notification);
            return res.status(201).json(notification);
        }

        // Target every active member of a role, or all staff when no target is given.
        const targetRoles = role ? (ROLES.includes(role) ? [role] : null) : STAFF_ROLES;
        if (role && !targetRoles) return res.status(400).json({ message: "Invalid target role." });

        const users = await User.find({ role: { $in: targetRoles }, isActive: true }).select("_id");
        if (!users.length) return res.status(404).json({ message: "No active users match the notification target." });

        const notifications = await Promise.all(users.map((u) =>
            Notification.create({ userId: u._id, role: targetRoles.length === 1 ? targetRoles[0] : undefined, title, message, notificationType })
        ));
        users.forEach((u, i) => deliver(io, u._id, notifications[i]));
        return res.status(201).json({ message: `Notification sent to ${notifications.length} recipient(s).`, count: notifications.length });
    } catch (error) { return next(error); }
};

export const getNotifications = async (req, res, next) => {
    try { return res.json(await paginateQuery(Notification, scopeFor(req.user), req, { populate: [{ path: "userId", select: "username email role" }], sort: { notificationDate: -1 } })); }
    catch (error) { return next(error); }
};

export const getNotificationById = async (req, res, next) => {
    try {
        const notification = await Notification.findOne({ _id: req.params.id, ...scopeFor(req.user) }).populate("userId", "username email role");
        return notification ? res.json(notification) : res.status(404).json({ message: "Notification not found." });
    } catch (error) { return next(error); }
};

export const markNotificationAsRead = async (req, res, next) => {
    try {
        const notification = await Notification.findOneAndUpdate({ _id: req.params.id, ...scopeFor(req.user) }, { isRead: true }, { new: true });
        return notification ? res.json(notification) : res.status(404).json({ message: "Notification not found." });
    } catch (error) { return next(error); }
};

export const deleteNotification = async (req, res, next) => {
    try {
        const notification = await Notification.findOneAndDelete({ _id: req.params.id, ...scopeFor(req.user) });
        return notification ? res.json({ message: "Notification deleted successfully." }) : res.status(404).json({ message: "Notification not found." });
    } catch (error) { return next(error); }
};

export const getUnreadNotifications = async (req, res, next) => {
    try { return res.json(await Notification.find({ ...scopeFor(req.user), isRead: false }).populate("userId", "username email role").sort({ notificationDate: -1 })); }
    catch (error) { return next(error); }
};
