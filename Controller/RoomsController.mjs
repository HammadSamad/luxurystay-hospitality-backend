import Room from "../Models/Rooms.mjs";
import Reservation from "../Models/Reservation.mjs";
import { removeImageAssets, toImageAssets } from "../Utils/images.mjs";
import { findDateConflicts, annotateRoomAvailability, activeStatuses } from "../Utils/roomAvailability.mjs";
import { paginateQuery } from "../Utils/paginate.mjs";

function conflictStatus(error) {
    if (error?.code === 11000) return 409;
    if (error?.name === "ValidationError") return 400;
    return null;
}

function toAmenities(value) {
    if (Array.isArray(value)) {
        return value.map((a) => String(a).trim()).filter(Boolean);
    }
    if (typeof value === "string" && value.trim()) {
        try {
            const parsed = JSON.parse(value);
            if (Array.isArray(parsed)) return parsed.map((a) => String(a).trim()).filter(Boolean);
        } catch {
            /* fall through to comma-split */
        }
        return value.split(",").map((a) => a.trim()).filter(Boolean);
    }
    return [];
}


export const addRoom = async (req, res) => {

    try {

        const {
            roomNumber,
            roomType,
            roomPrice,
            floor,
            roomStatus,
            maxGuests,
            description,
            amenities
        } = req.body;


        const parsedPrice = Number(roomPrice);
        const parsedFloor = Number(floor);
        if (!Number.isFinite(parsedPrice) || parsedPrice < 0) return res.status(400).json({ message: "Room price must be a non-negative number." });
        const parsedGuests = Number(maxGuests);
        if (!Number.isFinite(parsedGuests) || parsedGuests < 1 || parsedGuests > 10) return res.status(400).json({ message: "Max guests must be a whole number between 1 and 10." });

        const room =
            new Room({

                roomNumber: Number(roomNumber),
                roomType,
                roomPrice: parsedPrice,
                floor: Number.isFinite(parsedFloor) ? parsedFloor : 0,
                roomStatus,
maxGuests: parsedGuests,
                description: String(description || ""),
                amenities: toAmenities(amenities),
                images: toImageAssets(req.files)

            });


        await room.save();

        res.send(room);


    } catch (error) {

        console.log(error);

        const status = conflictStatus(error);
        if (status) return res.status(status).json({ message: status === 409 ? `A room with number ${roomNumber} already exists.` : "Please provide all required room fields." });

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};


export const getRooms = async (req, res) => {

    try {

        const Rooms =
            await paginateQuery(Room, {}, req);


        res.send(Rooms);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};


export const getRoomAvailability = async (req, res, next) => {

    try {

        const { checkInDate, checkOutDate, numberOfGuests } = req.query;

        const checkIn = new Date(checkInDate);
        const checkOut = new Date(checkOutDate);

        if (!checkInDate || !checkOutDate || Number.isNaN(checkIn.valueOf()) || Number.isNaN(checkOut.valueOf()) || checkOut <= checkIn) {
            return res.status(400).json({ message: "Valid check-in and check-out dates are required." });
        }

        const conflicting = await findDateConflicts(checkIn, checkOut, { select: "roomId" });
        const rooms = await Room.find();
        return res.json(annotateRoomAvailability(rooms, conflicting.map((reservation) => reservation.roomId), { numberOfGuests }));

    } catch (error) { return next(error); }

};


export const getRoomById = async (req, res) => {

    try {

        const { id } = req.params;


        const room =
            await Room.findById(id);


        if (room) {

            res.send(room);

        } else {

            res.status(404).json({ message: "Room Not Found" });

        }


    } catch (error) {

        console.log("getRoomById error:", error);
        
        // Handle CastError for invalid ObjectId format
        if (error.name === 'CastError') {
            return res.status(400).json({ message: "Invalid room ID format" });
        }

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};


export const getRoomByNumber = async (req, res) => {

    try {

        const { roomNumber } = req.params;

        const parsedNumber = Number(roomNumber);
        if (!Number.isFinite(parsedNumber)) {
            return res.status(400).json({ message: "Invalid room number" });
        }

        const room = await Room.findOne({ roomNumber: parsedNumber });

        if (room) {
            res.send(room);
        } else {
            res.status(404).json({ message: "Room Not Found" });
        }

    } catch (error) {

        console.log("getRoomByNumber error:", error);
        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};



export const updateRoom = async (req, res) => {

    try {

        const { id } = req.params;


const {
            roomNumber,
            roomType,
            roomPrice,
            floor,
            roomStatus,
            maxGuests,
            description,
            amenities
        } = req.body;

        const currentRoom = await Room.findById(id);
        if (!currentRoom) return res.status(404).json({ message: "Room Not Found" });
        const parsedPrice = Number(roomPrice);
        const parsedFloor = Number(floor);
        if (!Number.isFinite(parsedPrice) || parsedPrice < 0) return res.status(400).json({ message: "Room price must be a non-negative number." });
        const parsedGuests = Number(maxGuests);
        if (!Number.isFinite(parsedGuests) || parsedGuests < 1 || parsedGuests > 10) return res.status(400).json({ message: "Max guests must be a whole number between 1 and 10." });
        const updates = {
            roomNumber: Number(roomNumber),
            roomType,
            roomPrice: parsedPrice,
            floor: Number.isFinite(parsedFloor) ? parsedFloor : 0,
            roomStatus,
            maxGuests: Number(maxGuests) || 2,
            description: String(description ?? currentRoom.description ?? ""),
            amenities: toAmenities(amenities ?? currentRoom.amenities)
        };
        if (req.files?.length) {
            await removeImageAssets(currentRoom.images);
            updates.images = toImageAssets(req.files);
        }


        const room =
            await Room.findByIdAndUpdate(

                id,

                updates,

                {
                    new: true,
                    runValidators: true
                }

            );


        if (room) {
            res.send(room);

        } else {

            res.status(404).json({ message: "Room Not Found" });

        }


} catch (error) {

        console.log(error);

        if (error?.code === 11000) return res.status(409).json({ message: `A room with number ${roomNumber} already exists.` });

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};



export const deleteRoom = async (req, res) => {

    try {

        const { id } = req.params;

        const room = await Room.findById(id);
        if (!room) {
            return res.status(404).json({ message: "Room Not Found" });
        }

        // A room with active reservations must not be removed: deleting it would
        // orphan the reservations (and their invoices). Never destroy past data.
        const active = await Reservation.findOne({ roomId: id, bookingStatus: { $in: activeStatuses } });
        if (active) {
            return res.status(409).json({ message: "This room has active reservations and cannot be deleted." });
        }

        const deleted = await Room.findByIdAndDelete(id);
        await removeImageAssets(deleted.images);
        res.send({
            successMessage:
                "Room Deleted Successfully"
        });

    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};




export const updateRoomStatus = async (req, res) => {

    try {

        const { id } = req.params;

        const { roomStatus } = req.body;


        const room =
            await Room.findByIdAndUpdate(

                id,

                {
                    roomStatus
                },

                {
                    new: true,
                    runValidators: true
                }

            );

        if (room && req.app?.get?.("io")) {
            req.app.get("io").to("role:receptionist").to("role:housekeeping").to("role:maintenance").to("role:manager").emit("room:status-changed", { roomId: room._id, roomStatus: room.roomStatus });
        }


        if (room) {

            res.send(room);

        } else {

            res.status(404).json({ message: "Room Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};


export const searchRoom = async (req, res) => {

    try {

        const { searchQuery } = req.body;


        const searchedData =
            await Room.find({

                roomType: {

                    $regex: String(searchQuery || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),

                    $options: "i"

                }

            });


        console.log(searchedData);


        res.send(searchedData);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};



export const filterRoom = async (req, res) => {

    try {

        const { roomStatus } = req.body;


        const filteredData =
            await Room.find({

                roomStatus

            });


        console.log(filteredData);


        res.send(filteredData);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};
