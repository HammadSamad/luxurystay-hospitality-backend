import mongoose from "mongoose";

const { Schema } = mongoose;

const aboutSchema = new Schema({

    hotelName: {

        type: String,

        required: [
            true,
            "Hotel Name is required"
        ]

    },

    title: {

        type: String,

        required: [
            true,
            "About Title is required"
        ]

    },

    description: {

        type: String,

        required: [
            true,
            "About Description is required"
        ]

    },

    mission: {

        type: String

    },

    vision: {

        type: String

    },

    facilities: {

        type: [String],

        default: []

    },

    heroImage: {
        url: String,
        publicId: String
    }

});


const About =
    mongoose.model(
        "About",
        aboutSchema
    );


export default About;
