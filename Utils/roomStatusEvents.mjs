export function emitRoomStatus(io, roomId, roomStatus) {
    if (!io) return;
    io.to("role:admin").emit("room:status", { roomId, roomStatus });
    io.to("role:manager").emit("room:status", { roomId, roomStatus });
    io.to("role:receptionist").emit("room:status", { roomId, roomStatus });
    io.to("role:housekeeping").emit("room:status", { roomId, roomStatus });
    io.to("role:maintenance").emit("room:status", { roomId, roomStatus });
}