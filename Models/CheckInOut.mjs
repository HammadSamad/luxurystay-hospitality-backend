import mongoose from "mongoose";

const { Schema } = mongoose;


const checkInOutSchema = new Schema({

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


    reservationId: {

        type: Schema.Types.ObjectId,

        ref: "Reservation"

    },


    checkInDate: {

        type: Date,

        required: [
            true,
            "Check-in date is required"
        ]

    },


    checkOutDate: {

        type: Date

    },


    checkInStatus: {

        type: String,

        enum: [
            "checked-in",
            "checked-out"
        ],

        default: "checked-in"

    },


    numberOfGuests: {

        type: Number,

        required: [
            true,
            "Number of guests is required"
        ]

    }

,keyReference: { type: String, trim: true },
    keyIssuedAt: { type: Date },
    keyReturnedAt: { type: Date }

});

// A reservation can only ever have one active check-in. The partial unique
// index closes the check-then-insert race in CheckInOutController so two
// concurrent requests cannot both insert a "checked-in" record for the same
// reservation (the room would otherwise be occupied twice).
checkInOutSchema.index(
    { reservationId: 1 },
    { unique: true, partialFilterExpression: { checkInStatus: "checked-in", reservationId: { $type: "objectId" } } }
);

const CheckInOut =
    mongoose.model(
        "CheckInOut",
        checkInOutSchema
    );


export default CheckInOut;
