import express from "express";
import { createCheckoutSession } from "../Controller/StripeController.mjs";
import { authenticate, csrfProtection } from "../Middleware/auth.mjs";

const stripeRoute = express.Router();

// Both guests and staff may initiate a Stripe Checkout session. The
// createCheckoutSession controller resolves the identity from the request.
stripeRoute.post("/checkout", authenticate, csrfProtection, createCheckoutSession);

export default stripeRoute;
