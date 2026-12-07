import mongoose from "mongoose";

const { Schema } = mongoose;


const reservationSchema = new Schema({

    guestId: {

        type: Schema.Types.ObjectId,

        ref: "Guest",

        required: [
            true,
            "Guest is required"
        ]

    },


    roomId: {

        type: Schema.Types.ObjectId,

        ref: "Room",

        required: [
            true,
            "Room is required"
        ]

    },


    checkInDate: {

        type: Date,

        required: [
            true,
            "Check-in date is required"
        ]

    },


    checkOutDate: {

        type: Date,

        required: [
            true,
            "Check-out date is required"
        ]

    },


    numberOfGuests: {

        type: Number,

        required: [
            true,
            "Number of guests is required"
        ]

    },


    specialRequest: {

        type: String

    },

    confirmationCode: {
        type: String,
        required: true,
        unique: true,
        index: true
    },

    cancellationReason: String,


    bookingStatus: {

        type: String,

        enum: [

            "pending",
            "confirmed",
            "cancelled",
            "checked-in",
            "checked-out"

        ],

        default: "pending"

    },

    bookingSource: {

        type: String,

        enum: [
            "direct",
            "partner",
            "corporate",
            "walk-in"
        ],

        default: "direct"

    }

}, { timestamps: true });


// Unique active booking per room for the exact same stay. Together with the
// room-scoped overlap check this closes the check-then-create race: two
// concurrent requests can both pass validation, but only one insert wins.
reservationSchema.index(
    { roomId: 1, checkInDate: 1, checkOutDate: 1 },
    { unique: true, partialFilterExpression: { bookingStatus: { $in: ["pending", "confirmed", "checked-in"] } } }
);

// Guest self-service and reporting query by guest + arrival window.
reservationSchema.index({ guestId: 1, checkInDate: -1 });
reservationSchema.index({ checkInDate: 1, bookingStatus: 1 });


const Reservation =
    mongoose.model(
        "Reservation",
        reservationSchema
    );


export default Reservation;
