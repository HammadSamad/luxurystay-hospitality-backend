import Payment from "../Models/Payment.mjs";
import Invoice from "../Models/Invoice.mjs";
import Guest from "../Models/Guests.mjs";
import { notifyUser, notifyRole } from "../Utils/notifications.mjs";
import {
    syncInvoiceStatus as recomputeInvoiceStatus,
    paidTotalForInvoice,
    pendingTotalForInvoice,
    remainingForInvoice,
    settlePendingPaymentsForInvoice,
    refundPaymentRecord
} from "../Utils/invoicePaymentSync.mjs";
import { paginateQuery } from "../Utils/paginate.mjs";
import { roundMoney } from "../Utils/billing.mjs";
import { refundStripePayment, isStripeTransaction } from "../Utils/stripeRefund.mjs";

const VALID_METHODS = ["cash", "card", "bank_transfer"];
const VALID_STATUSES = ["pending", "paid", "failed"];
const isGuest = (req) => req.user?.role === "guest";

const syncInvoiceStatus = async (payment) => {
    if (!payment || !payment.invoiceId) return;
    await recomputeInvoiceStatus(payment.invoiceId, { paymentMethod: payment.paymentMethod });
};

export const addPayment = async (req, res) => {

    try {

        const {
            invoiceId,
            guestId,
            amount,
            paymentMethod,
            paymentStatus,
            transactionId,
            paymentNotes
        } = req.body;


        const invoice =
            await Invoice.findById(invoiceId);


        if (!invoice) {

            return res.status(404).json({ message: "Invoice Not Found" });

        }

        if (invoice.paymentStatus === "cancelled") {
            return res.status(409).json({ message: "This invoice is cancelled and cannot accept new payments." });
        }

        if (invoice.guestId.toString() !== guestId) {
            return res.status(400).json({ message: "Guest ID does not match the invoice." });
        }

        if (isGuest(req) && invoice.guestId.toString() !== req.user.guestId) {
            return res.status(403).json({ message: "Access denied." });
        }

        const guest =
            await Guest.findById(guestId);


        if (!guest) {

            return res.status(404).json({ message: "Guest Not Found" });

        }


        const requested = roundMoney(Number(amount));
        if (!Number.isFinite(requested) || requested <= 0) {
            return res.status(400).json({ message: "A valid payment amount is required." });
        }
        if (!VALID_METHODS.includes(paymentMethod)) {
            return res.status(400).json({ message: "A valid payment method is required." });
        }

        // A client can never choose how a payment is settled: only staff may
        // record a collected ("paid") payment. Guests hit /api/billing/pay or
        // the Stripe checkout instead, both of which go through the webhook or
        // staff confirmation before anything counts as received.
        const status = paymentStatus === undefined || paymentStatus === null ? "pending" : paymentStatus;
        if (!["pending", "paid"].includes(status)) {
            return res.status(400).json({ message: "A new payment may only be recorded as pending or paid." });
        }
        if (status === "paid" && isGuest(req)) {
            return res.status(403).json({ message: "Guests cannot mark a payment as collected." });
        }

        // No silent clamping: the requested amount must fit in the space that
        // is neither already collected nor claimed by an earlier pending
        // payment. Anything more is an explicit conflict.
        const remaining = await remainingForInvoice(invoiceId, invoice.totalAmount);
        if (requested > remaining + 0.001) {
            return res.status(409).json({ message: `This payment exceeds the invoice's remaining balance of $${remaining.toFixed(2)}.` });
        }

        if (status === "paid") {
            // The amount being recorded is real received money: settle any
            // earlier pending claims first (FIFO), then bank only the part the
            // pendings did not already cover. The invoice can never end up
            // counted twice for the same funds.
            const settled = await settlePendingPaymentsForInvoice(invoiceId, { maxAmount: requested });
            const remainder = roundMoney(requested - settled);
            let payment = null;
            if (remainder > 0.001) {
                payment = await Payment.create({
                    invoiceId,
                    guestId,
                    amount: remainder,
                    paymentMethod,
                    paymentStatus: "paid",
                    paymentDate: new Date(),
                    transactionId,
                    paymentNotes: paymentNotes || undefined
                });
            } else {
                payment = await Payment.findOne({ invoiceId, paymentStatus: "paid", paymentMethod, guestId }).sort({ paymentDate: -1 });
            }
            await recomputeInvoiceStatus(invoiceId, { paymentMethod });

            const populated = payment
                ? await Payment.findById(payment._id).populate("invoiceId").populate("guestId")
                : await Invoice.findById(invoiceId).populate("guestId").populate("roomId").populate("reservationId");

            if (guest?.userId) {
                await notifyUser(req, guest.userId, {
                    title: "Payment confirmed",
                    message: `${paymentMethod} payment of $${Number(requested).toFixed(2)} was successfully received${transactionId ? ` (${transactionId})` : ""}.`,
                    notificationType: "payment"
                });
            }
            await notifyRole(req, "admin", { title: "Payment received", message: `${guest?.guestName || "A guest"} paid $${Number(requested).toFixed(2)} via ${paymentMethod}${transactionId ? ` (${transactionId})` : ""}.`, notificationType: "payment" });
            await notifyRole(req, "manager", { title: "Payment received", message: `${guest?.guestName || "A guest"} paid $${Number(requested).toFixed(2)} via ${paymentMethod}.`, notificationType: "payment" });
            await notifyRole(req, "receptionist", { title: "Payment received", message: `${guest?.guestName || "A guest"} paid $${Number(requested).toFixed(2)} via ${paymentMethod}.`, notificationType: "payment" });
            const io = req.app.get("io");
            io?.to("role:manager").emit("payment:created", populated);
            io?.to("role:receptionist").emit("payment:created", populated);

            return res.send(populated);
        }

        const payment =
            new Payment({

                invoiceId,

                guestId,

                amount: requested,

                paymentMethod,

                paymentStatus: "pending",

                transactionId,

                paymentNotes

            });


        await payment.save();

        await syncInvoiceStatus(payment);

        const populated = await Payment.findById(payment._id).populate("invoiceId").populate("guestId");

        if (guest?.userId) {
            await notifyUser(req, guest.userId, {
                title: "Payment recorded",
                message: `${paymentMethod || "A payment"} of $${Number(payment.amount || 0).toFixed(2)} was recorded — payment status: pending${payment.transactionId ? ` (${payment.transactionId})` : ""}.`,
                notificationType: "payment"
            });
        }

        await notifyRole(req, "admin", { title: "Payment to collect", message: `${guest?.guestName || "A guest"} recorded $${Number(payment.amount || 0).toFixed(2)} via ${paymentMethod || "payment"} — mark as collected once received.`, notificationType: "payment" });
        await notifyRole(req, "manager", { title: "Payment to collect", message: `${guest?.guestName || "A guest"} recorded $${Number(payment.amount || 0).toFixed(2)} via ${paymentMethod || "payment"}.`, notificationType: "payment" });
        await notifyRole(req, "receptionist", { title: "Payment to collect", message: `${guest?.guestName || "A guest"} recorded $${Number(payment.amount || 0).toFixed(2)} via ${paymentMethod || "payment"}.`, notificationType: "payment" });
        const io = req.app.get("io");
        io?.to("role:manager").emit("payment:created", populated);
        io?.to("role:receptionist").emit("payment:created", populated);

        res.send(populated)


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

export const getPayments = async (req, res) => {

    try {

        const filter = isGuest(req) ? { guestId: req.user.guestId } : {};

        const payments =
            await paginateQuery(Payment, filter, req, { populate: ["invoiceId", "guestId"], sort: { paymentDate: -1 } });


        res.send(payments);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 

export const getPaymentById = async (req, res) => {

    try {

        const { id } = req.params;


        const payment =
            await Payment.findById(id)
                .populate("invoiceId")
                .populate("guestId");


        if (payment) {
            if (isGuest(req) && payment.guestId.toString() !== req.user.guestId) {
                return res.status(403).json({ message: "Access denied." });
            }

            res.send(payment);

        } else {

            res.status(404).json({ message: "Payment Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const updatePayment = async (req, res) => {

    try {

        const { id } = req.params;


        const {
            amount,
            paymentMethod,
            paymentStatus,
            transactionId,
            paymentNotes
        } = req.body;


        const existing = await Payment.findById(id);
        if (!existing) {
            return res.status(404).json({ message: "Payment Not Found" });
        }
        if (isGuest(req) && existing.guestId.toString() !== req.user.guestId) {
            return res.status(403).json({ message: "Access denied." });
        }
        if (existing.paymentStatus === "refunded") {
            return res.status(409).json({ message: "Refunded payments cannot be changed." });
        }
        if (existing.paymentStatus === "paid" && paymentStatus !== undefined && paymentStatus !== "paid") {
            return res.status(409).json({ message: "A collected payment cannot be un-settled — refund it instead." });
        }
        if (paymentStatus !== undefined) {
            if (paymentStatus === "refunded") {
                return res.status(400).json({ message: "Use refund to mark a payment as refunded." });
            }
            if (!VALID_STATUSES.includes(paymentStatus)) {
                return res.status(400).json({ message: "Invalid payment status." });
            }
        }
        const nextAmount = amount !== undefined && amount !== null ? roundMoney(Number(amount)) : Number(existing.amount || 0);
        if (!Number.isFinite(nextAmount) || nextAmount <= 0) {
            return res.status(400).json({ message: "A valid payment amount is required." });
        }
        if (paymentMethod !== undefined && !VALID_METHODS.includes(paymentMethod)) {
            return res.status(400).json({ message: "Invalid payment method." });
        }

        // Validate BEFORE writing: the edited payment may not push the invoice
        // past its balance. Exclude this payment's own claim from the check.
        const nextStatus = paymentStatus === undefined ? existing.paymentStatus : paymentStatus;
        // A failed Stripe checkout (abandoned or superseded) carries a real
        // Stripe reference. Reviving it to "paid" would book revenue for funds
        // that were refunded or never collected — the guest must start a new
        // checkout instead. markPaymentAsPaid already enforces this; updatePayment
        // must not be the back door.
        if (nextStatus === "paid" && existing.paymentStatus === "failed" && existing.paymentMethod === "card" && isStripeTransaction(existing.transactionId)) {
            return res.status(409).json({ message: "This failed Stripe card payment cannot be revived — record a new payment instead." });
        }
        // A Stripe payment's transaction reference and card method are part of
        // the money trail. Changing either makes refunds unresolvable (Stripe
        // refunds are issued by payment_intent id), so refuse edits that would
        // silently break a future refund.
        if (existing.paymentMethod === "card" && paymentMethod !== undefined && paymentMethod !== "card") {
            return res.status(400).json({ message: "A card payment's method cannot be changed — refund it and record a new payment instead." });
        }
        if (isStripeTransaction(existing.transactionId) && transactionId !== undefined && transactionId !== existing.transactionId) {
            return res.status(400).json({ message: "A Stripe payment's transaction reference cannot be edited." });
        }
        if (nextStatus === "paid") {
            const invoice = await Invoice.findById(existing.invoiceId);
            if (invoice) {
                const total = Number(invoice.totalAmount || 0);
                const paidNet = await paidTotalForInvoice(existing.invoiceId);
                // paidTotalForInvoice only nets paid/refunded records, so only a
                // collected payment has its own claim included in paidNet and
                // needs excluding. A pending record is not counted yet.
                const thisClaim = existing.paymentStatus === "paid"
                    ? roundMoney(Number(existing.amount || 0) - Number(existing.refundedAmount || 0))
                    : 0;
                const remainingExcludingThis = Math.max(total - (paidNet - thisClaim), 0);
                if (nextAmount > remainingExcludingThis + 0.001) {
                    return res.status(409).json({ message: `This payment exceeds the invoice's remaining balance of $${remainingExcludingThis.toFixed(2)}.` });
                }
            }
        }

        const payment =
            await Payment.findByIdAndUpdate(

                id,

                {
                    amount: nextAmount,
                    paymentMethod,
                    paymentStatus,
                    transactionId,
                    paymentNotes
                },

                {
                    new: true,
                    runValidators: true
                }

            );


        if (payment) {
            await syncInvoiceStatus(payment);

            const populated = await Payment.findById(payment._id).populate("invoiceId").populate("guestId");
            res.send(populated);

        } else {

            res.status(404).json({ message: "Payment Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const deletePayment = async (req, res) => {

    try {

        const { id } = req.params;


        const existing =
            await Payment.findById(id);


        if (existing) {

            if (["paid", "refunded"].includes(existing.paymentStatus)) {
                return res.status(409).json({ message: "Collected or refunded payments cannot be deleted — refund them or keep the record." });
            }

            await Payment.findByIdAndDelete(id);

            await recomputeInvoiceStatus(existing.invoiceId);

            res.send({

                successMessage:
                    "Payment Deleted Successfully"

            });

        } else {

            res.status(404).json({ message: "Payment Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const getPaymentsByGuest = async (req, res) => {

    try {

        const { guestId } = req.params;


        const payments =
            await Payment.find({

                guestId

            })
            .populate("invoiceId")
            .populate("guestId");


        res.send(payments);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

export const getPaymentsByInvoice = async (req, res) => {

    try {

        const { invoiceId } = req.params;


        const payments =
            await Payment.find({

                invoiceId

            })
            .populate("invoiceId")
            .populate("guestId");


        res.send(payments);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const markPaymentAsPaid = async (req, res) => {

    try {

        const { id } = req.params;


        const existing = await Payment.findById(id);
        if (!existing) {
            return res.status(404).json({ message: "Payment Not Found" });
        }
        if (existing.paymentStatus === "paid") {
            const populated = await Payment.findById(id).populate("invoiceId").populate("guestId");
            return res.send(populated);
        }
        if (existing.paymentStatus !== "pending") {
            return res.status(409).json({ message: `A ${existing.paymentStatus} payment cannot be marked as collected.` });
        }

        // Stop over-settlement BEFORE writing: the payment being confirmed may
        // not exceed what the invoice still owes with this payment excluded.
        const invoice = await Invoice.findById(existing.invoiceId);
        if (invoice) {
            const total = Number(invoice.totalAmount || 0);
            const paidNet = await paidTotalForInvoice(existing.invoiceId);
            const remainingExcludingThis = Math.max(total - paidNet, 0);
            if (Number(existing.amount || 0) > remainingExcludingThis + 0.001) {
                return res.status(409).json({ message: `This payment exceeds the invoice's remaining balance of $${remainingExcludingThis.toFixed(2)}.` });
            }
        }

        const payment = await Payment.findOneAndUpdate(
            { _id: id, paymentStatus: "pending" },
            { paymentStatus: "paid", paymentDate: new Date() },
            { new: true }
        );
        if (!payment) {
            return res.status(409).json({ message: "This payment was already settled by another action." });
        }

        await recomputeInvoiceStatus(payment.invoiceId, { paymentMethod: payment.paymentMethod });

        const populated = await Payment.findById(payment._id).populate("invoiceId").populate("guestId");
        res.send(populated);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 

export const refundPayment = async (req, res) => {

    try {

        const { id } = req.params;

        const requested = req.body?.amount === undefined || req.body?.amount === null || req.body?.amount === "" ? undefined : Number(req.body.amount);
        const notes = req.body?.notes;

        // Validate here (before touching Stripe) so the exact refundable slice
        // is known and a bad request never reaches the payment processor.
        const payment = await Payment.findById(id);
        if (!payment) return res.status(404).json({ message: "Payment Not Found" });
        if (payment.paymentStatus !== "paid") return res.status(409).json({ message: "Only collected payments can be refunded." });
        const refundable = roundMoney(Number(payment.amount || 0) - Number(payment.refundedAmount || 0));
        if (refundable <= 0) return res.status(409).json({ message: "This payment has already been fully refunded." });
        const refundAmount = requested === undefined ? refundable : roundMoney(requested);
        if (!Number.isFinite(refundAmount) || refundAmount <= 0 || refundAmount > refundable + 0.001) {
            return res.status(400).json({ message: "Refund amount must be between 0.01 and the payment's remaining value." });
        }

        // Card money that actually moved through Stripe must go back through
        // Stripe before the local ledger calls it refunded. If Stripe refuses,
        // stop — the books stay truthful and the guest is never marked refunded
        // for money that never left.
        const stripeResult = await refundStripePayment(payment, refundAmount);
        if (stripeResult.error) {
            return res.status(502).json({ message: stripeResult.error });
        }
        // A card payment that claims to be a Stripe transaction but has no
        // usable Stripe reference must NOT be marked refunded in the ledger —
        // Stripe still holds the money and the guest would be told the refund
        // succeeded when it did not. The staff member must restore the original
        // transaction reference or issue the refund manually from the dashboard.
        if (stripeResult.skipped && payment.paymentMethod === "card" && isStripeTransaction(payment.transactionId)) {
            return res.status(502).json({ message: "Stripe could not resolve this card payment's reference — restore the original transaction ID or refund the guest from the Stripe dashboard." });
        }

        const result = await refundPaymentRecord(id, { amount: refundAmount, notes });

        if (result.error) {
            return res.status(409).json({ message: result.error });
        }

        return res.send(result.payment);

    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};