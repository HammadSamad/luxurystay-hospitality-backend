import mongoose from "mongoose";

const { Schema } = mongoose;


const notificationSchema = new Schema({

    userId: {

        type: Schema.Types.ObjectId,

        ref: "User"

    },


    // Role this notification was targeted at (present when it is delivered
    // to every active member of that role).

    role: {

        type: String,

        enum: [
            "admin",
            "manager",
            "receptionist",
            "housekeeping",
            "maintenance",
            "guest"
        ],

        default: null

    },


    title: {

        type: String,

        required: [
            true,
            "Notification title is required"
        ]

    },


    message: {

        type: String,

        required: [
            true,
            "Notification message is required"
        ]

    },


    notificationType: {

        type: String,

        enum: [
            "booking",
            "payment",
            "maintenance",
            "housekeeping",
            "service",
            "system",
            "other"
        ],

        default: "system"

    },


    isRead: {

        type: Boolean,

        default: false

    },


    notificationDate: {

        type: Date,

        default: Date.now

    }

});

// Guest inbox and role-targeted broadcast queries.
notificationSchema.index({ userId: 1, notificationDate: -1 });
notificationSchema.index({ role: 1, isRead: 1 });


const Notification =
    mongoose.model(
        "Notification",
        notificationSchema
    );


export default Notification;
