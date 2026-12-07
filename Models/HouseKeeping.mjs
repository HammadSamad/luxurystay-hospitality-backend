import mongoose from "mongoose";

const { Schema } = mongoose;


const housekeepingSchema = new Schema({

    roomId: {

        type: Schema.Types.ObjectId,

        ref: "Room",

        required: [
            true,
            "Room is required"
        ]

    },
    staffId: {

        type: Schema.Types.ObjectId,

        ref: "Staff"

    },

    taskType: {

        type: String,

        enum: [
            "cleaning",
            "deep-cleaning",
            "inspection"
        ],

        required: [
            true,
            "Task type is required"
        ]

    },


    taskDate: {

        type: Date,

        required: [
            true,
            "Task date is required"
        ]

    },


    taskStatus: {

        type: String,

        enum: [
            "pending",
            "in-progress",
            "completed"
        ],

        default: "pending"

    },


    notes: {

        type: String

    }

});


const Housekeeping =
    mongoose.model(
        "Housekeeping",
        housekeepingSchema
    );


export default Housekeeping;