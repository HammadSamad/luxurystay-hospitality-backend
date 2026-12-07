import express from "express";

import { authenticate, authorizeModule, csrfProtection } from "../Middleware/auth.mjs";

import {
    addFeedback,
    getFeedback,
    getFeedbackById,
    updateFeedback,
    deleteFeedback,
    filterFeedback,
    getPublicReviews,
    submitPublicReview
} from "../Controller/FeedbackController.mjs";

const feedbackRoute = express.Router();

// The public reviews wall: reads (review wall) are unauthenticated.
feedbackRoute.get("/public-reviews", getPublicReviews);

// Submit a review: must be authenticated guest with at least one completed stay
feedbackRoute.post("/public-review", authenticate, csrfProtection, submitPublicReview);

feedbackRoute.post("/addFeedback", authenticate, csrfProtection, addFeedback);

feedbackRoute.get("/viewFeedback", authenticate, authorizeModule("feedback", "manager", "receptionist", "housekeeping", "maintenance"), getFeedback);

feedbackRoute.get("/viewFeedback/:id", authenticate, authorizeModule("feedback", "manager", "receptionist", "housekeeping", "maintenance"), getFeedbackById);

feedbackRoute.put("/updateFeedback/:id", authenticate, authorizeModule("feedback", "manager", "receptionist", "housekeeping", "maintenance"), csrfProtection, updateFeedback);

feedbackRoute.delete("/deleteFeedback/:id", authenticate, authorizeModule("feedback", "manager", "receptionist", "housekeeping", "maintenance"), csrfProtection, deleteFeedback);

feedbackRoute.post("/filterFeedback", authenticate, authorizeModule("feedback", "manager", "receptionist", "housekeeping", "maintenance"), filterFeedback);

export default feedbackRoute;