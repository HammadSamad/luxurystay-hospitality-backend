import mongoose from "mongoose";

const { Schema } = mongoose;


const invoiceSchema = new Schema({

    guestId: {

        type: Schema.Types.ObjectId,

        ref: "Guest",

        required: [
            true,
            "Guest is required"
        ]

    },


    invoiceNumber: {

        type: String,

        index: {
            unique: true,
            sparse: true
        }

    },


    roomId: {

        type: Schema.Types.ObjectId,

        ref: "Room"

    },


    reservationId: {

        type: Schema.Types.ObjectId,

        ref: "Reservation"

    },


    roomCharges: {

        type: Number,

        default: 0

    },


    foodCharges: {

        type: Number,

        default: 0

    },


    laundryCharges: {

        type: Number,

        default: 0

    },


    otherCharges: {

        type: Number,

        default: 0

    },


    tax: {

        type: Number,

        default: 0

    },


    totalAmount: {

        type: Number,

        default: 0

    },


    paymentStatus: {

        type: String,

        enum: [
            "pending",
            "partially_paid",
            "paid",
            "cancelled",
            "refunded"
        ],

        default: "pending"

    },


    paymentMethod: {

        type: String,

        enum: [
            "cash",
            "card",
            "bank_transfer"
        ]

    }

}, { timestamps: true });

// Guest self-service and billing queries.
invoiceSchema.index({ guestId: 1, createdAt: -1 });
invoiceSchema.index({ reservationId: 1 });


const Invoice =
    mongoose.model(
        "Invoice",
        invoiceSchema
    );


export default Invoice;