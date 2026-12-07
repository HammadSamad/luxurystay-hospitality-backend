import mongoose from "mongoose";

const { Schema } = mongoose;


const feedbackSchema = new Schema({

    guestId: {

        type: Schema.Types.ObjectId,

        ref: "Guest",

        default: null

    },

    // Contact messages have no guest profile or rating — the reviewer fields
    // capture the sender's identity so the front desk can reply to them.
    guestName: {
        type: String,
        default: ""
    },

    guestEmail: {
        type: String,
        default: ""
    },

    subject: {
        type: String,
        default: ""
    },

    rating: {

        type: Number,

        default: null,

        min: 1,

        max: 5

    },


    feedbackMessage: {

        type: String,

        required: [
            true,
            "Feedback message is required"
        ]

    },


    feedbackStatus: {

        type: String,

        enum: [
            "new",
            "reviewed",
            "resolved"
        ],

        default: "new"

    },


    feedbackDate: {

        type: Date,

        default: Date.now

    },

    reply: {
        type: String,
        default: ""
    },

    repliedAt: {
        type: String,
        default: ""
    },

    category: {
        type: String,
        default: ""
    },

    room: {
        type: String,
        default: ""
    }

});

// Satisfaction reporting and guest self-service.
feedbackSchema.index({ category: 1, rating: 1 });
feedbackSchema.index({ guestId: 1 });


const Feedback =
    mongoose.model(
        "Feedback",
        feedbackSchema
    );


export default Feedback;