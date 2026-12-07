import mongoose from "mongoose";

const { Schema } = mongoose;

const guestSchema = new Schema({

    userId: {
        type: Schema.Types.ObjectId,
        ref: "User",
        unique: true,
        sparse: true
    },

    guestName: {

        type: String,

        required: [
            true,
            "Guest Name is required"
        ]

    },


    guestEmail: {

        type: String

    },


guestPhone: {

        type: String,

        required: [
            true,
            "Guest Phone Number is required"
        ],

        validate: {

            validator: (v) =>
                !v || /^(?=(?:\D*\d){11,15}\D*$)[\d\s().+/-]*$/.test(v),

            message:
                "Guest Phone Number must contain 11 to 15 digits"

        }

    },

    guestAddress: {

        type: String

    },
    guestIdNumber: {

        type: String

    },
    guestPreferences: {

        type: String
    },
    guestCity: String,
    guestCountry: String,

profileImage: {
        url: String,
        publicId: String
    },
    isActive: {
        type: Boolean,
        default: true
    },
    vip: {
        type: Boolean,
        default: false
    }
});
const Guest =
    mongoose.model(
        "Guest",
        guestSchema
    );

export default Guest;
