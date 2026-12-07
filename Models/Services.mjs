import mongoose from "mongoose";

const { Schema } = mongoose;


const serviceSchema = new Schema({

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

        ref: "Room"

    },


    serviceType: {

        type: String,

        enum: [

            "room-service",
            "wake-up-call",
            "transportation",
            "laundry",
            "food",
            "other"

        ],

        required: [
            true,
            "Service type is required"
        ]

    },


    serviceDescription: {

        type: String

    },


    servicePrice: {

        type: Number,

        default: 0,

        min: [
            0,
            "Service price cannot be negative"
        ]

    },


    serviceStatus: {

        type: String,

        enum: [

            "requested",
            "in-progress",
            "completed",
            "cancelled"

        ],

        default: "requested"

    },


    requestDate: {

        type: Date,

        default: Date.now

    },


    invoiceBilled: {

        type: Boolean,

        default: false

    }

});

// Guest service history and staff board queries.
serviceSchema.index({ guestId: 1, requestDate: -1 });
serviceSchema.index({ serviceStatus: 1 });


const Service =
    mongoose.model(
        "Service",
        serviceSchema
    );


export default Service;