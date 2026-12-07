import Reservation from "../Models/Reservation.mjs";

export const activeStatuses = ["pending", "confirmed", "checked-in"];

export const isHardUnavailable = (roomStatus) => ["maintenance", "cleaning"].includes(roomStatus);

/* True when a reservation interval overlaps the requested [checkIn, checkOut) stay. */
export function overlaps(checkIn, checkOut, reservationCheckIn, reservationCheckOut) {
    return new Date(reservationCheckIn) < new Date(checkOut) && new Date(reservationCheckOut) > new Date(checkIn);
}

/* Active reservations whose dates overlap the requested stay. When a `roomId`
   is supplied the result is scoped to that room only — used by booking
   validation, where an overlap in ANY other room must not block the request.
   Availability listings omit `roomId` so they can collect every conflicting
   reservation and exclude all of their rooms at once. */
export async function findDateConflicts(checkIn, checkOut, { roomId, excludeId, select } = {}) {
    const filter = {
        bookingStatus: { $in: activeStatuses },
        checkInDate: { $lt: checkOut },
        checkOutDate: { $gt: checkIn },
    };
    if (roomId) filter.roomId = roomId;
    if (excludeId) filter._id = { $ne: excludeId };
    const query = Reservation.find(filter);
    if (select) query.select(select);
    return query;
}

/* Annotate each room with an `available` flag for the requested dates, matching
   reservation-creation validation: only maintenance/cleaning status plus an
   overlapping active reservation make a room unavailable. */
export function annotateRoomAvailability(rooms, conflictRoomIds, { numberOfGuests } = {}) {
    const conflictIds = new Set(conflictRoomIds.map((id) => String(id)));
    return rooms.map((room) => {
        const doc = room.toObject ? room.toObject() : { ...room };
        const available = !isHardUnavailable(doc.roomStatus)
            && !conflictIds.has(String(doc._id || doc.id))
            && (!numberOfGuests || Number(numberOfGuests) <= Number(doc.maxGuests || Infinity));
        return { ...doc, available };
    });
}