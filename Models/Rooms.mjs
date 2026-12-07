import mongoose from "mongoose";

const { Schema } = mongoose;

const roomSchema = new Schema(
    {
        roomNumber: {
            type: Number,
            required: [
                true,
                "Room Number is required"
            ]
        },

        roomType: {
            type: String,
            required: [
                true,
                "Room Type is required"
            ]
        },

        roomPrice: {
            type: Number,
            required: [
                true,
                "Room Price is required"
            ]
        },

        floor: {
            type: Number,
            required: [
                true,
                "Floor is required"
            ]
        },

        roomStatus: {
            type: String,

            enum: [
                "available",
                "occupied",
                "reserved",
                "cleaning",
                "maintenance"
            ],

            default: "available"
        },

maxGuests: {
            type: Number,
            default: 2
        },

        description: {
            type: String,
            default: ""
        },

        amenities: [{
            type: String
        }],

        images: [{
            url: { type: String, required: true },
            publicId: { type: String, required: true }
        }]
    },

    {
        timestamps: true
    }
);

roomSchema.index({ roomNumber: 1 }, { unique: true, name: "unique_room_number" });

const Room = mongoose.model(
    "Room",
    roomSchema
);

export default Room;
