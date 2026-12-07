import Feedback from "../Models/Feedback.mjs";
import Guest from "../Models/Guests.mjs";
import { notifyRole } from "../Utils/notifications.mjs";
import { paginateQuery } from "../Utils/paginate.mjs";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ADD FEEDBACK (guests and authenticated staff)
export const addFeedback = async (req, res) => {
    try {
        const {
            guestId: requestedGuestId,
            rating,
            feedbackMessage,
            category,
            room
        } = req.body;

        const guestId = req.user?.role === "guest" ? req.user.guestId : requestedGuestId;
        if (!guestId) return res.status(400).json({ message: "Guest is required" });
        const guest = await Guest.findById(guestId);

        if (!guest) {
            return res.status(404).json({ message: "Guest Not Found" });
        }

        const feedback = new Feedback({
            guestId,
            rating,
            feedbackMessage,
            feedbackStatus: "new",
            category: category || "",
            room: room || ""
        });

        await feedback.save();

        return res.status(201).json(feedback);

    } catch (error) {
        console.log("Add Feedback Error:", error);
        return res.status(500).json({ message: error.message || "An unexpected server error occurred." });
    }
};

// REVIEWS WALL (public — no login required). Guests submit a review under an
// optional name; the front desk may later reply from the feedback console.
export const getPublicReviews = async (req, res) => {
    try {
        const reviews = await Feedback.find({ category: { $ne: "contact" }, rating: { $ne: null } })
            .sort({ feedbackDate: -1 })
            .limit(12)
            .populate("guestId", "guestName");

        return res.status(200).json(reviews.map((review) => {
            const doc = review.toObject();
            const reviewer = String(doc.guestName || doc.guestId?.guestName || "").trim();
            doc.name = reviewer || (doc.room ? `Guest · ${doc.room}` : "Guest");
            delete doc.guestName;
            delete doc.guestEmail;
            delete doc.guestId;
            delete doc.subject;
            delete doc.feedbackStatus;
            delete doc.reply;
            delete doc.repliedAt;
            return doc;
        }));
    } catch (error) {
        console.log("Get Public Reviews Error:", error);
        return res.status(500).json({ message: error.message || "An unexpected server error occurred." });
    }
};

export const submitPublicReview = async (req, res) => {
    try {
        // Must be authenticated guest
        if (!req.user || req.user.role !== "guest") {
            return res.status(403).json({ message: "Only registered guests can submit reviews." });
        }
        const guestId = req.user.guestId;
        if (!guestId) {
            return res.status(400).json({ message: "Guest profile not linked to your account." });
        }

        // Check for at least one completed stay (checked-out)
        const Reservation = (await import("../Models/Reservation.mjs")).default;
        const completedStay = await Reservation.exists({ guestId, bookingStatus: "checked-out" });
        if (!completedStay) {
            return res.status(403).json({ message: "You can submit a review after completing your first stay." });
        }

        const { name, rating, message, category, room } = req.body;
        if (!name || String(name).trim().length < 2) return res.status(400).json({ message: "Please provide your name." });
        const numericRating = Number(rating);
        if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) return res.status(400).json({ message: "Please choose a rating between 1 and 5." });
        if (!message || String(message).trim().length < 10) return res.status(400).json({ message: "Your review is too short — please include a few more details." });

        const feedback = await Feedback.create({
            guestId,
            guestName: String(name).trim().slice(0, 80),
            rating: numericRating,
            feedbackMessage: String(message).trim(),
            feedbackStatus: "new",
            category: String(category || "").trim().slice(0, 40),
            room: String(room || "").trim().slice(0, 80)
        });

        const detail = {
            title: "New website review",
            message: `${feedback.guestName} rated ${numericRating}/5${feedback.room ? ` for ${feedback.room}` : ""}: ${feedback.feedbackMessage.slice(0, 140)}`,
            notificationType: "other"
        };
        await notifyRole(req, "admin", detail);
        await notifyRole(req, "manager", detail);
        await notifyRole(req, "receptionist", detail);

        return res.status(201).json({ message: "Thank you — your review was received.", id: feedback._id });
    } catch (error) {
        console.log("Submit Public Review Error:", error);
        return res.status(500).json({ message: error.message || "Your review could not be submitted. Please try again later." });
    }
};

// GET ALL FEEDBACK
export const getFeedback = async (req, res) => {
    try {

        const feedback = await paginateQuery(Feedback, req.user?.role === "guest" ? { guestId: req.user.guestId } : { category: { $ne: "contact" } }, req, { populate: [{ path: "guestId", select: req.user ? "guestName guestEmail guestPhone" : "guestName" }], sort: { feedbackDate: -1 } });

        return res.status(200).json(feedback);

    } catch (error) {
        console.log("Get Feedback Error:", error);
        return res.status(500).json({ message: error.message || "An unexpected server error occurred." });
    }
};


// GET FEEDBACK BY ID
export const getFeedbackById = async (req, res) => {
    try {

        const { id } = req.params;

        const feedback = await Feedback.findById(id)
            .populate("guestId", req.user ? "guestName guestEmail guestPhone" : "guestName");

        if (!feedback || feedback.category === "contact" || (req.user?.role === "guest" && feedback.guestId?._id?.toString() !== req.user.guestId)) {
            return res.status(404).json({ message: "Feedback Not Found" });
        }

        return res.status(200).json(feedback);

    } catch (error) {
        console.log("Get Feedback By ID Error:", error);
        return res.status(500).json({ message: error.message || "An unexpected server error occurred." });
    }
};


// UPDATE FEEDBACK
export const updateFeedback = async (req, res) => {
    try {

        const { id } = req.params;

        const {
            rating,
            feedbackMessage,
            feedbackStatus,
            reply,
            repliedAt,
            category,
            room
        } = req.body;

        const existing = await Feedback.findById(id);
        if (!existing || existing.category === "contact" || (req.user?.role === "guest" && existing.guestId?.toString() !== req.user.guestId)) return res.status(404).json({ message: "Feedback Not Found" });
        const updates = req.user?.role === "guest" ? { rating, feedbackMessage, reply, repliedAt, category, room } : { rating, feedbackMessage, feedbackStatus, reply, repliedAt, category, room };
        const feedback =
            await Feedback.findByIdAndUpdate(
                id,
                updates,
                {
                    new: true,
                    runValidators: true
                }
            );

        if (!feedback) {
            return res.status(404).json({ message: "Feedback Not Found" });
        }

        return res.status(200).json(feedback);

    } catch (error) {
        console.log("Update Feedback Error:", error);
        return res.status(500).json({ message: error.message || "An unexpected server error occurred." });
    }
};


// DELETE FEEDBACK
export const deleteFeedback = async (req, res) => {
    try {

        const { id } = req.params;

        const existing = await Feedback.findById(id);
        if (!existing || existing.category === "contact" || (req.user?.role === "guest" && existing.guestId?.toString() !== req.user.guestId)) return res.status(404).json({ message: "Feedback Not Found" });
        const feedback = await Feedback.findByIdAndDelete(id);

        if (!feedback) {
            return res.status(404).json({ message: "Feedback Not Found" });
        }

        return res.status(200).json({
            successMessage: "Feedback Deleted Successfully"
        });

    } catch (error) {
        console.log("Delete Feedback Error:", error);
        return res.status(500).json({ message: error.message || "An unexpected server error occurred." });
    }
};


// FILTER FEEDBACK
export const filterFeedback = async (req, res) => {
    try {

        const {
            rating,
            feedbackStatus
        } = req.body;

        const filter = req.user?.role === "guest" ? { guestId: req.user.guestId } : { category: { $ne: "contact" } };

        if (rating) {
            filter.rating = Number(rating);
        }

        if (feedbackStatus) {
            filter.feedbackStatus = feedbackStatus;
        }

        const feedback =
            await Feedback.find(filter)
                .populate("guestId");

        return res.status(200).json(feedback);

    } catch (error) {
        console.log("Filter Feedback Error:", error);
        return res.status(500).json({ message: error.message || "An unexpected server error occurred." });
    }
};