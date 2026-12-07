import mongoose from "mongoose";

const { Schema } = mongoose;


const reportSchema = new Schema({

    reportType: {

        type: String,

        enum: [
            "occupancy",
            "revenue",
            "booking",
            "guest",
            "feedback",
            "maintenance"
        ],

        required: [
            true,
            "Report type is required"
        ]

    },


    reportTitle: {

        type: String,

        required: [
            true,
            "Report title is required"
        ]

    },


    reportDescription: {

        type: String

    },


    reportData: {

        type: Object,

        default: {}

    },


    reportDate: {

        type: Date,

        default: Date.now

    }

});


const Report =
    mongoose.model(
        "Report",
        reportSchema
    );


export default Report;