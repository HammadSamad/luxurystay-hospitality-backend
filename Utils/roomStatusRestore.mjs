import Room from "../Models/Rooms.mjs";
import Housekeeping from "../Models/HouseKeeping.mjs";
import { emitRoomStatus } from "./roomStatusEvents.mjs";

export async function restoreRoomStatus(roomId, { taskId, io }) {
    const room = await Room.findById(roomId).select("roomStatus");
    if (!room) return;
    if (["maintenance", "cleaning"].includes(room.roomStatus)) return;

    const pendingTasks = await Housekeeping.find({
        roomId,
        taskStatus: { $in: ["pending", "in-progress"] },
        _id: { $ne: taskId }
    }).select("_id").lean();

    const hasActiveTasks = pendingTasks.length > 0;
    const newStatus = hasActiveTasks ? "cleaning" : "available";
    
    if (room.roomStatus !== newStatus) {
        await Room.findByIdAndUpdate(roomId, { roomStatus: newStatus });
        emitRoomStatus(io, roomId, newStatus);
    }
}