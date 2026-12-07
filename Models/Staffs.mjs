import mongoose from "mongoose";

const { Schema } = mongoose;


mongoose.Schema.Types.Number.cast(false);


const staffSchema = new Schema({

    userId: {
        type: Schema.Types.ObjectId,
        ref: "User",
        unique: true,
        sparse: true
    },

    staffName: {

        type: String,

        required: [
            true,
            "Staff Name is required"
        ]

    },


    staffEmail: {

        type: String,

        required: [
            true,
            "Staff Email is required"
        ]

    },


    staffPhone: {

        type: String,

        required: [
            true,
            "Staff Phone Number is required"
        ],

        validate: {

            validator: (v) =>
                !v || /^(?=(?:\D*\d){11,15}\D*$)[\d\s().+/-]*$/.test(v),

            message:
                "Staff Phone Number must contain 11 to 15 digits"

        }

    },


    staffRole: {

        type: String,

        enum: [
            "admin",
            "manager",
            "receptionist",
            "housekeeping",
            "maintenance"
        ],

        required: [
            true,
            "Staff Role is required"
        ]

    },

    staffTitle: {
        type: String,
        default: ""
    },

    staffShift: {
        type: String,
        enum: ["Day", "Morning", "Evening", "Night"],
        default: "Day"
    },


    staffStatus: {

        type: String,

        enum: [
            "active",
            "inactive"
        ],

        default: "active"

    },

    profileImage: {
        url: String,
        publicId: String
    }

});


const Staff =
    mongoose.model(
        "Staff",
        staffSchema
    );


export default Staff;
