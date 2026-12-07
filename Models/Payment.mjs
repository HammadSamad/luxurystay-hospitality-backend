import mongoose from "mongoose";

const { Schema } = mongoose;


const paymentSchema = new Schema({

    invoiceId: {

        type: Schema.Types.ObjectId,

        ref: "Invoice",

        required: [
            true,
            "Invoice is required"
        ]

    },


    guestId: {

        type: Schema.Types.ObjectId,

        ref: "Guest",

        required: [
            true,
            "Guest is required"
        ]

    },


    amount: {

        type: Number,

        required: [
            true,
            "Payment amount is required"
        ],

        min: [
            0.01,
            "Payment amount must be greater than zero"
        ]

    },


    paymentMethod: {

        type: String,

        enum: [
            "cash",
            "card",
            "bank_transfer"
        ],

        required: [
            true,
            "Payment method is required"
        ]

    },


    paymentStatus: {

        type: String,

        enum: [
            "pending",
            "paid",
            "failed",
            "refunded"
        ],

        default: "pending"

    },


    transactionId: {

        type: String

    },


    paymentDate: {

        type: Date,

        default: Date.now

    },


    paymentNotes: {

        type: String

    },


    refundedAmount: {

        type: Number,

        default: 0,

        min: [
            0,
            "Refunded amount cannot be negative"
        ]

    },


    refundDate: {

        type: Date

    },


    refundNotes: {

        type: String

    }

}, { timestamps: true }
);

// Payment ledger lookups: by invoice and by guest.
paymentSchema.index({ invoiceId: 1 });
paymentSchema.index({ guestId: 1, paymentDate: -1 });


const Payment =
    mongoose.model(
        "Payment",
        paymentSchema
    );


export default Payment;