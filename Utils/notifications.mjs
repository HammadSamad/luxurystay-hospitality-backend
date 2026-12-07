import Notification from "../Models/Notification.mjs";
import User from "../Models/User.mjs";
import Staff from "../Models/Staffs.mjs";

export async function notifyUser(req, userId, { title, message, notificationType, link }) {
    if (!userId) return;
    await Notification.create({
        userId,
        title,
        message,
        notificationType,
        link
    });
    req.app.get("io")?.to(`user:${userId}`).emit("notification", { title, message, notificationType, link });
}

export async function notifyRole(req, role, { title, message, notificationType, link }) {
    const users = await User.find({ role, isActive: true }).select("_id").lean();
    if (!users.length) return;
    const notifications = users.map(u => ({
        userId: u._id,
        title,
        message,
        notificationType,
        link
    }));
    await Notification.insertMany(notifications);
    req.app.get("io")?.to(`role:${role}`).emit("notification", { title, message, notificationType, link });
}

export async function notifyStaff(req, staffId, { title, message, notificationType, link }) {
    const staff = await Staff.findById(staffId);
    if (!staff?.userId) return;
    await notifyUser(req, staff.userId, { title, message, notificationType, link });
}