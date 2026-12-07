import Stripe from "stripe";
import Invoice from "../Models/Invoice.mjs";
import Payment from "../Models/Payment.mjs";
import Guest from "../Models/Guests.mjs";
import { notifyRole, notifyUser } from "../Utils/notifications.mjs";
import { pendingTotalForInvoice, paidTotalForInvoice, syncInvoiceStatus } from "../Utils/invoicePaymentSync.mjs";
import { roundMoney } from "../Utils/billing.mjs";

const stripeKey = process.env.STRIPE_SECRET_KEY;
const stripe = stripeKey ? new Stripe(stripeKey) : null;
const SITE_URL = (process.env.SITE_URL || "http://localhost:5173").replace(/\/$/, "");

const CURRENCY = "usd";

// Resolve which guest a checkout belongs to. Guests are always taken from the
// session; staff must pass an explicit guestId in the request body.
const resolveGuestId = (req) => {
    if (req.user?.role === "guest") return req.user.guestId?.toString() || null;
    return req.body?.guestId || null;
};

// Creates a Stripe Checkout session for an invoice (full or partial payment).
export const createCheckoutSession = async (req, res, next) => {
    try {
        if (!stripe) return res.status(503).json({ message: "Stripe is not configured. Add STRIPE_SECRET_KEY to the backend .env file." });

        const guestId = resolveGuestId(req);
        if (!guestId) return res.status(400).json({ message: "A guest is required to start a payment." });

        const invoiceId = req.body?.invoiceId;
        if (!invoiceId) return res.status(400).json({ message: "An invoice is required." });

        const invoice = await Invoice.findById(invoiceId);
        if (!invoice) return res.status(404).json({ message: "Invoice not found." });
        if (String(invoice.guestId) !== guestId) return res.status(403).json({ message: "This invoice does not belong to that guest." });

        // Closing an abandoned checkout creates a NEW pending payment; otherwise
        // each page reload stacks another pending card payment onto the same
        // invoice, and the first completed checkout can be double-charged. Only
        // supersede payments created by previous checkout sessions (transactionId
        // starts with "stripe-" for temp IDs or "cs_" for actual Stripe session
        // IDs), and do it BEFORE computing "owed" so stale card claims never
        // reduce what a brand-new checkout may request.
        await Payment.updateMany(
            {
                invoiceId: invoice._id,
                guestId,
                paymentMethod: "card",
                paymentStatus: "pending",
                transactionId: { $regex: "^(stripe-|cs_)" }
            },
            { paymentStatus: "failed", paymentNotes: "Superseded by a new checkout session." }
        );

        // The guest may already owe nothing if the invoice is fully collected
        // or fully claimed by an outstanding bank/cash promise (which a new
        // checkout must not bypass). Card pendings were just superseded above,
        // so "pendingClaimed" here reflects only real, non-superseded claims.
        const [paid, pendingClaimed] = await Promise.all([
            paidTotalForInvoice(invoice._id),
            pendingTotalForInvoice(invoice._id),
        ]);
        const owed = roundMoney(Math.max(Number(invoice.totalAmount || 0) - paid - pendingClaimed, 0));
        if (owed <= 0) return res.status(409).json({ message: "This invoice has no remaining balance." });

        const requested = Number(req.body?.amount);
        if (Number.isFinite(requested) && requested > 0 && requested > owed + 0.001) {
            return res.status(409).json({ message: `The requested amount exceeds the invoice's remaining balance of $${owed.toFixed(2)}.` });
        }
        const amount = Number.isFinite(requested) && requested > 0 ? roundMoney(requested) : roundMoney(owed);
        if (!(amount > 0)) return res.status(400).json({ message: "A valid amount is required." });

        const guest = await Guest.findById(guestId);

        // Reserve a pending payment so the webhook can settle the right record.
        const payment = await Payment.create({
            invoiceId: invoice._id,
            guestId,
            amount,
            paymentMethod: "card",
            paymentStatus: "pending",
            transactionId: `stripe-${Date.now().toString(36)}`,
        });

        const session = await stripe.checkout.sessions.create({
            mode: "payment",
            payment_method_types: ["card"],
            line_items: [{
                price_data: {
                    currency: CURRENCY,
                    product_data: {
                        name: `LuxuryStay invoice ${invoice.invoiceNumber || String(invoice._id).slice(-6).toUpperCase()}`,
                        description: `${guest?.guestName || "Guest"} · partial payment available`,
                    },
                    unit_amount: Math.round(amount * 100),
                },
                quantity: 1,
            }],
            customer_email: guest?.guestEmail || undefined,
            client_reference_id: invoice._id.toString(),
            metadata: { paymentId: payment._id.toString(), invoiceId: invoice._id.toString() },
            success_url: req.user?.role !== "guest"
                ? `${SITE_URL}/dashboard/payments?paid=${invoice._id}`
                : `${SITE_URL}/billing?paid=${invoice._id}`,
            cancel_url: req.user?.role !== "guest"
                ? `${SITE_URL}/dashboard/payments`
                : `${SITE_URL}/billing`,
        });

        // Persist the real session id for the audit trail and the webhook's
        // transactionId lookup. If this write fails the collect is still tracked
        // via metadata.paymentId, so surface the checkout URL regardless — the
        // customer must always be able to pay.
        try {
            await Payment.findByIdAndUpdate(payment._id, { transactionId: session.id });
        } catch (writeError) {
            console.warn(`Stripe checkout ${session.id} created but transactionId writeback failed: ${writeError.message}`);
        }

        return res.status(201).json({ url: session.url, payment: { _id: payment._id } });
    } catch (error) {
        return next(error);
    }
};

// Verifies and settles Stripe webhook events (checkout completion, refunds).
export const stripeWebhook = async (req, res, next) => {
    const signature = req.headers["stripe-signature"];
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

    if (!stripe || !webhookSecret) {
        return res.status(503).json({ message: "Stripe webhook is not configured." });
    }

    let event;
    try {
        event = stripe.webhooks.constructEvent(req.body, signature, webhookSecret);
    } catch (error) {
        return res.status(400).json({ message: `Webhook signature verification failed: ${error.message}` });
    }

    try {
        if (event.type === "checkout.session.completed") {
            const session = event.data.object;
            if (session.payment_status !== "paid") return res.json({ received: true });

            // Key the payment off the checkout session metadata (stored when the
            // session was created), falling back to the transaction/session id for
            // sessions created before metadata existed. This keeps a paid charge
            // findable even if the transactionId writeback in createCheckoutSession
            // failed, and it stays idempotent when the settle rewrites transactionId
            // to the payment_intent on subsequent redeliveries of the same event.
            let payment = null;
            const paymentId = session.metadata?.paymentId;
            if (paymentId) payment = await Payment.findById(paymentId);
            if (!payment) payment = await Payment.findOne({ transactionId: session.id });
            if (!payment) {
                // A real charge happened but the ledger has no record of it. Silently
                // acking would lose the revenue — make sure staff can find and
                // reconcile the orphaned charge.
                console.error(`Stripe webhook: checkout ${session.id} is PAID but no local payment record matches (metadata.paymentId=${session.metadata?.paymentId || "none"}}). Revenue is unrecorded — staff must reconcile manually.`);
                return res.json({ received: true, skipped: "payment not found", alert: true });
            }
            if (payment.paymentStatus === "paid") return res.json({ received: true, already: true });
            // An abandoned checkout is superseded to "failed" when a new session
            // opens. Only a still-pending payment may be settled — a failed or
            // refunded record must never be flipped back to paid by a late event.
            if (payment.paymentStatus !== "pending") {
                // The customer may still have completed payment on the old
                // (superseded) session just before the new one opened. The funds
                // were charged but must not be recorded as revenue, so release
                // them back best-effort and leave a paper trail on the record.
                if (payment.paymentStatus === "failed" && session.payment_intent) {
                    try {
                        await stripe.refunds.create({ payment_intent: session.payment_intent, idempotency_key: `supersede-${session.id}` });
                        await Payment.findByIdAndUpdate(payment._id, {
                            paymentNotes: [payment.paymentNotes, "Payment refunded — completed on a superseded checkout session."].filter(Boolean).join(" ")
                        });
                        console.warn(`Refunded ${session.payment_intent} from superseded checkout session ${session.id}.`);
                    } catch (refundError) {
                        console.warn(`Stripe refund for superseded session ${session.id} failed: ${refundError.message}`);
                    }
                }
                return res.json({ received: true, skipped: "payment superseded" });
            }

            // Cap the settled amount to the balance actually owed. If the invoice
            // was edited or re-priced down after checkout, settle only up to the
            // remaining balance so revenue never exceeds the invoice total.
            const invoice = await Invoice.findById(payment.invoiceId);
            if (!invoice) return res.json({ received: true, skipped: "invoice not found" });
            const paidNet = await paidTotalForInvoice(payment.invoiceId);
            const remainingExcludingThis = Math.max(Number(invoice.totalAmount || 0) - paidNet, 0);
            const rawSettled = Math.min(Number(payment.amount || 0), remainingExcludingThis);
            if (rawSettled <= 0.001) {
                await Payment.findByIdAndUpdate(
                    payment._id,
                    { paymentStatus: "failed", paymentNotes: "No outstanding balance remaining on the invoice." }
                );
                return res.json({ received: true, skipped: "no outstanding balance" });
            }
            const settledAmount = roundMoney(rawSettled);

            const settleUpdate = {
                paymentStatus: "paid",
                transactionId: session.payment_intent || session.id,
                paymentDate: new Date(),
            };
            if (settledAmount < Number(payment.amount || 0) - 0.001) {
                settleUpdate.amount = settledAmount;
                settleUpdate.paymentNotes = "Settled up to the invoice's remaining balance.";
            }

            // Atomic guard: only a pending record may be settled, so concurrent
            // duplicate webhook deliveries can never double-charge the invoice.
            // runValidators keeps amounts below the Payment min (0.01) out of
            // the ledger even after the rounding above.
            const paidPayment = await Payment.findOneAndUpdate(
                { _id: payment._id, paymentStatus: "pending" },
                settleUpdate,
                { new: true, runValidators: true }
            );
            if (!paidPayment) {
                // The record was no longer pending when the settle landed — a
                // concurrent checkout superseded it mid-flight while the customer
                // still completed THIS session. Stripe already captured the funds;
                // re-read the record and release them back best-effort so the
                // money is never silently booked as both payments or silently lost.
                const fresh = await Payment.findById(payment._id);
                if (fresh && fresh.paymentStatus === "failed" && session.payment_intent) {
                    try {
                        await stripe.refunds.create({ payment_intent: session.payment_intent, idempotency_key: `supersede-race-${session.id}` });
                        await Payment.findByIdAndUpdate(fresh._id, {
                            paymentNotes: [fresh.paymentNotes, "Payment refunded — completed on a superseded checkout session."].filter(Boolean).join(" ")
                        });
                        console.warn(`Refunded ${session.payment_intent} from ${session.id} — superseded between creation and settlement.`);
                    } catch (refundError) {
                        console.warn(`Stripe refund for racing supersede ${session.id} failed: ${refundError.message}`);
                    }
                }
                return res.json({ received: true, skipped: "already settled" });
            }

            await syncInvoiceStatus(paidPayment.invoiceId, { paymentMethod: paidPayment.paymentMethod });

            const populated = await Payment.findById(paidPayment._id).populate("invoiceId").populate("guestId");
            const guest = populated?.guestId;
            const recipient = guest?.userId;
            if (recipient) {
                await notifyUser(req, recipient, {
                    title: "Payment successful",
                    message: `Your Stripe payment of $${Number(paidPayment.amount || 0).toFixed(2)} for invoice ${populated.invoiceId?.invoiceNumber || String(paidPayment.invoiceId).slice(-6).toUpperCase()} was received. Thank you.`,
                    notificationType: "payment"
                });
            }
            const staffDetail = { title: "Stripe payment received", message: `${guest?.guestName || "A guest"} paid $${Number(paidPayment.amount || 0).toFixed(2)} via Stripe (${paidPayment.transactionId}).`, notificationType: "payment" };
            await notifyRole(req, "admin", staffDetail);
            await notifyRole(req, "manager", staffDetail);
            await notifyRole(req, "receptionist", staffDetail);
            req.app.get("io")?.to("role:manager").emit("payment:created", populated);
            req.app.get("io")?.to("role:receptionist").emit("payment:created", populated);
        }

        if (event.type === "checkout.session.expired") {
            const session = event.data.object;
            const filter = session.metadata?.paymentId
                ? { _id: session.metadata.paymentId, paymentStatus: "pending" }
                : { transactionId: session.id, paymentStatus: "pending" };
            await Payment.findOneAndUpdate(filter, { paymentStatus: "failed" });
            // Re-derive invoice status: the failed payment may have been
            // the only pending claim, so the invoice may need to revert
            // to pending or partially_paid.
            const payment = await Payment.findOne(filter);
            if (payment?.invoiceId) {
                await syncInvoiceStatus(payment.invoiceId);
            }
        }

        // Refunds issued from the Stripe Dashboard must be reflected in the
        // local ledger, or the invoice would stay "paid" and revenue reports
        // would overstate collections. charge.refunded fires once the money
        // actually moves; amount_refunded is cumulative so this is idempotent
        // for redeliveries and partial-refund sequences.
        if (event.type === "charge.refunded") {
            const charge = event.data.object;
            const paymentIntent = charge.payment_intent;
            if (typeof paymentIntent !== "string") return res.json({ received: true });
            const payment = await Payment.findOne({
                transactionId: paymentIntent,
                paymentStatus: { $in: ["paid", "refunded"] }
            });
            if (!payment) return res.json({ received: true, skipped: "charge refunded — no matching paid payment" });
            const totalRefunded = roundMoney(Number(charge.amount_refunded || 0) / 100);
            if (totalRefunded <= 0) return res.json({ received: true });
            const fullyRefunded = totalRefunded >= Number(payment.amount || 0) - 0.001;
            const updatedPayment = await Payment.findByIdAndUpdate(
                payment._id,
                {
                    ...(fullyRefunded ? { paymentStatus: "refunded" } : {}),
                    refundedAmount: totalRefunded,
                    refundDate: new Date(),
                    ...(payment.refundNotes ? {} : { refundNotes: `Refund issued via Stripe (${Number(totalRefunded).toFixed(2)})` })
                },
                { new: true, runValidators: true }
            ).populate("invoiceId").populate("guestId");
            await syncInvoiceStatus(updatedPayment.invoiceId);

            // Notify guest and staff about the refund
            const guest = updatedPayment?.guestId;
            const recipient = guest?.userId;
            if (recipient) {
                await notifyUser(req, recipient, {
                    title: "Refund processed",
                    message: `A refund of $${Number(totalRefunded).toFixed(2)} for invoice ${updatedPayment.invoiceId?.invoiceNumber || String(updatedPayment.invoiceId).slice(-6).toUpperCase()} has been processed to your original payment method.`,
                    notificationType: "payment"
                });
            }
            const staffDetail = { title: "Refund processed via Stripe", message: `${guest?.guestName || "A guest"} received a refund of $${Number(totalRefunded).toFixed(2)} via Stripe (${updatedPayment.transactionId}).`, notificationType: "payment" };
            await notifyRole(req, "admin", staffDetail);
            await notifyRole(req, "manager", staffDetail);
            await notifyRole(req, "receptionist", staffDetail);
            req.app.get("io")?.to("role:manager").emit("payment:created", updatedPayment);
            req.app.get("io")?.to("role:receptionist").emit("payment:created", updatedPayment);

            console.warn(`Stripe charge.refunded ${paymentIntent}: ${Number(totalRefunded).toFixed(2)} recorded on payment ${payment._id}.`);
            return res.json({ received: true });
        }

        // refund.created / refund.updated provide granular refund lifecycle events.
        // They fire before charge.refunded and include the refund object directly,
        // allowing real-time sync without waiting for charge.refunded.
        if (event.type === "refund.created" || event.type === "refund.updated") {
            const refund = event.data.object;
            const paymentIntent = refund.payment_intent;
            if (typeof paymentIntent !== "string") return res.json({ received: true });
            const payment = await Payment.findOne({
                transactionId: paymentIntent,
                paymentStatus: { $in: ["paid", "refunded"] }
            });
            if (!payment) return res.json({ received: true, skipped: "refund event — no matching paid payment" });
            const totalRefunded = roundMoney(Number(refund.amount || 0) / 100);
            if (totalRefunded <= 0) return res.json({ received: true });
            const fullyRefunded = totalRefunded >= Number(payment.amount || 0) - 0.001;
            const updatedPayment = await Payment.findByIdAndUpdate(
                payment._id,
                {
                    ...(fullyRefunded ? { paymentStatus: "refunded" } : {}),
                    refundedAmount: totalRefunded,
                    refundDate: new Date(),
                    ...(payment.refundNotes ? {} : { refundNotes: `Refund via Stripe (${Number(totalRefunded).toFixed(2)})` })
                },
                { new: true, runValidators: true }
            ).populate("invoiceId").populate("guestId");
            await syncInvoiceStatus(updatedPayment.invoiceId);

            // Notify guest and staff about the refund
            const guest = updatedPayment?.guestId;
            const recipient = guest?.userId;
            if (recipient) {
                await notifyUser(req, recipient, {
                    title: "Refund processed",
                    message: `A refund of $${Number(totalRefunded).toFixed(2)} for invoice ${updatedPayment.invoiceId?.invoiceNumber || String(updatedPayment.invoiceId).slice(-6).toUpperCase()} has been processed to your original payment method.`,
                    notificationType: "payment"
                });
            }
            const staffDetail = { title: "Refund processed via Stripe", message: `${guest?.guestName || "A guest"} received a refund of $${Number(totalRefunded).toFixed(2)} via Stripe (${updatedPayment.transactionId}).`, notificationType: "payment" };
            await notifyRole(req, "admin", staffDetail);
            await notifyRole(req, "manager", staffDetail);
            await notifyRole(req, "receptionist", staffDetail);
            req.app.get("io")?.to("role:manager").emit("payment:created", updatedPayment);
            req.app.get("io")?.to("role:receptionist").emit("payment:created", updatedPayment);

            console.warn(`Stripe ${event.type} ${refund.id}: ${Number(totalRefunded).toFixed(2)} recorded on payment ${payment._id}.`);
            return res.json({ received: true });
        }

        // payment_intent.payment_fired fires when a PaymentIntent fails (e.g. card declined).
        // Mark the corresponding local payment as failed and re-derive invoice status.
        if (event.type === "payment_intent.payment_failed") {
            const intent = event.data.object;
            const payment = await Payment.findOne({
                transactionId: { $in: [intent.id, intent.latest_charge] },
                paymentStatus: "pending"
            });
            if (payment) {
                await Payment.findByIdAndUpdate(payment._id, {
                    paymentStatus: "failed",
                    paymentNotes: `Stripe payment failed: ${intent.last_payment_error?.message || "Card declined"}.`
                });
                await syncInvoiceStatus(payment.invoiceId);
            }
            return res.json({ received: true });
        }

        return res.json({ received: true });
    } catch (error) {
        return next(error);
    }
};