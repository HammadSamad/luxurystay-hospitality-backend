import mongoose from "mongoose";

const { Schema } = mongoose;

const contactSchema = new Schema({

    name: {
        type: String,
        required: [true, "Name is required"]
    },

    email: {
        type: String,
        required: [true, "Email is required"]
    },

    phone: {
        type: String,
        default: ""
    },

    subject: {
        type: String,
        default: ""
    },

    message: {
        type: String,
        required: [true, "Message is required"]
    },

    // Whether the front desk has picked it up yet: new → reviewed → resolved.
    status: {
        type: String,
        enum: [
            "new",
            "reviewed",
            "resolved"
        ],
        default: "new"
    },

    contactDate: {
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
    }

});

// The front desk list is ordered by recency; status filters drive the inbox.
contactSchema.index({ status: 1, contactDate: -1 });

const Contact =
    mongoose.model(
        "Contact",
        contactSchema
    );


export default Contact;