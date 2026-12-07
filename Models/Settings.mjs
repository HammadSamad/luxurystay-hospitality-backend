import mongoose from "mongoose";

const { Schema } = mongoose;


const settingsSchema = new Schema({

    hotelName: {

        type: String,

        default: "LuxuryStay Hospitality"

    },


    hotelEmail: {

        type: String

    },


    hotelPhone: {

        type: String

    },


    taxPercentage: {

        type: Number,

        default: 9

    },


    defaultRoomRate: {

        type: Number,

        default: 0

    },


    checkInTime: {

        type: String,

        default: "14:00"

    },


    checkOutTime: {

        type: String,

        default: "12:00"

    },


    cancellationPolicy: {

        type: String

    },


    refundOnCancellation: {

        type: Boolean,

        default: true

    },


    freeCancellationHours: {

        type: Number,

        default: 48,

        min: 0

    },


    currency: {

        type: String,

        default: "PKR"

    },

    rolePolicies: {

        type: mongoose.Schema.Types.Mixed,

        default: {}

    },

    policies: {

        type: mongoose.Schema.Types.Mixed,

        default: {}

    },

    notifications: {

        type: mongoose.Schema.Types.Mixed,

        default: { newBooking: true, maintenance: true, lowInventory: true, dailyReport: true }

    }

});


const Settings =
    mongoose.model(
        "Settings",
        settingsSchema
    );


export default Settings;