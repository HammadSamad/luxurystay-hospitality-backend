import Stripe from "stripe";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || "");

export function isStripeTransaction(payment) {
    return payment?.paymentMethod === "card" && !!payment?.stripePaymentIntentId;
}

export async function refundStripePayment(payment, amount) {
    if (!payment.stripePaymentIntentId) {
        return { error: "No Stripe Payment Intent ID found", skipped: true };
    }
    try {
        const refund = await stripe.refunds.create({
            payment_intent: payment.stripePaymentIntentId,
            amount: Math.round(amount * 100)
        });
        return { refundId: refund.id };
    } catch (error) {
        return { error: error.message };
    }
}