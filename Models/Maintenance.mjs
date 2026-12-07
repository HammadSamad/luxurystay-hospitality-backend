import mongoose from "mongoose";

const { Schema } = mongoose;


const maintenanceSchema = new Schema({

    roomId: {

        type: Schema.Types.ObjectId,

        ref: "Room",

        required: [
            true,
            "Room is required"
        ]

    },


    guestId: {
        type: Schema.Types.ObjectId,
        ref: "Guest"
    },

    staffId: {

        type: Schema.Types.ObjectId,

        ref: "Staff"

    },


    issueTitle: {

        type: String,

        required: [
            true,
            "Issue title is required"
        ]

    },


    issueDescription: {

        type: String,

        required: [
            true,
            "Issue description is required"
        ]

    },


    priority: {

        type: String,

        enum: [
            "low",
            "medium",
            "high",
            "urgent"
        ],

        default: "medium"

    },


    maintenanceStatus: {

        type: String,

        enum: [
            "pending",
            "in-progress",
            "cancelled",
            "completed"
        ],

        default: "pending"

    },


    reportedDate: {

        type: Date,

        default: Date.now

    },


    completedDate: {

        type: Date

    }

});

// Room-specific board and guest-reported issue lookups.
maintenanceSchema.index({ roomId: 1, maintenanceStatus: 1 });
maintenanceSchema.index({ guestId: 1, reportedDate: -1 });


const Maintenance =
    mongoose.model(
        "Maintenance",
        maintenanceSchema
    );


export default Maintenance;