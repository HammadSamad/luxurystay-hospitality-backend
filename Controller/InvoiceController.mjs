import Invoice from "../Models/Invoice.mjs";
import Payment from "../Models/Payment.mjs";
import { paidTotalForInvoice, syncInvoiceStatus, settleInvoiceToPaid } from "../Utils/invoicePaymentSync.mjs";
import { roundMoney, saveInvoiceWithNumber } from "../Utils/billing.mjs";
import { paginateQuery } from "../Utils/paginate.mjs";

const PAYMENT_STATUSES = ["pending", "partially_paid", "paid", "cancelled"];
const PAYMENT_METHODS = ["cash", "card", "bank_transfer"];

/* Treat NaN/invalid numeric input as a client error instead of storing NaN. */
const isGuest = (req) => req.user?.role === "guest";
const charge = (value) => {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? roundMoney(n) : NaN;
};

export const createInvoice = async (req, res) => {

    try {

        const {
            guestId,
            roomId,
            reservationId,
            roomCharges,
            foodCharges,
            laundryCharges,
            otherCharges,
            tax,
            paymentMethod
        } = req.body;


        const roomC = charge(roomCharges);
        const foodC = charge(foodCharges);
        const laundryC = charge(laundryCharges);
        const otherC = charge(otherCharges);
        const taxC = charge(tax);
        if ([roomC, foodC, laundryC, otherC, taxC].some(Number.isNaN)) {
            return res.status(400).json({ message: "Charges and tax must be non-negative numbers." });
        }
        if (paymentMethod !== undefined && !PAYMENT_METHODS.includes(paymentMethod)) {
            return res.status(400).json({ message: "Invalid payment method." });
        }

        const totalAmount = roundMoney(roomC + foodC + laundryC + otherC + taxC);

        const invoice =
            await saveInvoiceWithNumber({

                guestId,
                roomId,
                reservationId,
                roomCharges: roomC,
                foodCharges: foodC,
                laundryCharges: laundryC,
                otherCharges: otherC,
                tax: taxC,
                totalAmount,
                paymentMethod,
                paymentStatus: "pending"

            });


        const populated = await Invoice.findById(invoice._id).populate("guestId").populate("roomId").populate("reservationId");
        res.send(populated);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const getInvoices = async (req, res) => {

    try {

        const filter = isGuest(req) ? { guestId: req.user.guestId } : {};

        const invoices =
            await paginateQuery(Invoice, filter, req, { populate: ["guestId", "roomId", "reservationId"], sort: { createdAt: -1 } });


        res.send(invoices);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 

export const getInvoiceById = async (req, res) => {

    try {

        const { id } = req.params;


        const invoice =
            await Invoice.findById(id)
                .populate("guestId")
                .populate("roomId")
                .populate("reservationId");

if (invoice) {

            if (isGuest(req) && invoice.guestId.toString() !== req.user.guestId) {
                return res.status(403).json({ message: "Access denied." });
            }

            res.send(invoice);

        } else {

            res.status(404).json({ message: "Invoice Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 


export const updateInvoice = async (req, res) => {

    try {

        const { id } = req.params;
        const { roomCharges, foodCharges, laundryCharges, otherCharges, tax, paymentStatus, paymentMethod } = req.body;

        const existing = await Invoice.findById(id);
        if (!existing) return res.status(404).json({ message: "Invoice Not Found" });

        if (isGuest(req) && existing.guestId.toString() !== req.user.guestId) {
            return res.status(403).json({ message: "Access denied." });
        }

        // Partial updates must never zero out the charges the caller did not
        // send. Merge the request over the stored invoice and only recompute
        // the total when a charge or tax field is actually present.
        const chargeFields = { roomCharges, foodCharges, laundryCharges, otherCharges, tax };
        const merged = { ...existing.toObject() };
        let totalDirty = false;
        for (const [key, value] of Object.entries(chargeFields)) {
            if (value === undefined) continue;
            const parsed = charge(value);
            if (Number.isNaN(parsed)) {
                return res.status(400).json({ message: "Charges and tax must be non-negative numbers." });
            }
            merged[key] = parsed;
            totalDirty = true;
        }
        if (totalDirty) {
            const subtotal = Number(merged.roomCharges || 0) + Number(merged.foodCharges || 0) + Number(merged.laundryCharges || 0) + Number(merged.otherCharges || 0);
            merged.tax = Number(merged.tax || 0);
            merged.totalAmount = roundMoney(subtotal + merged.tax);
        }
        // Payment method cannot be changed through invoice edit — it is derived
        // from settled payments (see updatePaymentStatus) so the revenue ledger
        // always reflects the actual collection method.
        if (paymentMethod !== undefined) {
            return res.status(400).json({ message: "Payment method cannot be changed through invoice edit — settle the invoice through payments instead." });
        }

        // A payment status change is NOT applied here: settlement is derived
        // from real Payment records (see updatePaymentStatus) so the reports and
        // the revenue ledger can never disagree.
        if (paymentStatus !== undefined && paymentStatus !== merged.paymentStatus) {
            return res.status(400).json({ message: "Payment status cannot be changed through invoice edit — settle the invoice through payments instead." });
        }

        await Invoice.findByIdAndUpdate(id, {
            roomCharges: merged.roomCharges,
            foodCharges: merged.foodCharges,
            laundryCharges: merged.laundryCharges,
            otherCharges: merged.otherCharges,
            tax: merged.tax,
            totalAmount: merged.totalAmount,
            paymentMethod: merged.paymentMethod
        }, { runValidators: true });

        await syncInvoiceStatus(id);

        const populated = await Invoice.findById(id).populate("guestId").populate("roomId").populate("reservationId");
        return res.send(populated);

    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 

export const deleteInvoice = async (req, res) => {

    try {

        const { id } = req.params;


        const invoice =
            await Invoice.findById(id);


        if (!invoice) {
            return res.status(404).json({ message: "Invoice Not Found" });
        }

        // Never orphan a real money trail: an invoice with a collected, pending
        // or refunded payment is protected. Failed (void) claims are cleaned up
        // alongside the invoice.
        const hasProtectedPayments = await Payment.exists({ invoiceId: id, paymentStatus: { $in: ["pending", "paid", "refunded"] } });
        if (hasProtectedPayments) {
            return res.status(409).json({ message: "This invoice has payments on record and cannot be deleted." });
        }

        await Payment.deleteMany({ invoiceId: id, paymentStatus: "failed" });
        await Invoice.findByIdAndDelete(id);

        res.send({

            successMessage:
                "Invoice Deleted Successfully"

        });


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 

export const updatePaymentStatus = async (req, res) => {

    try {

        const { id } = req.params;

        const { paymentStatus } = req.body;

        if (!PAYMENT_STATUSES.includes(paymentStatus)) {
            return res.status(400).json({ message: "Invalid invoice payment status." });
        }


        const invoice = await Invoice.findById(id);
        if (!invoice) return res.status(404).json({ message: "Invoice Not Found" });

        if (isGuest(req) && invoice.guestId.toString() !== req.user.guestId) {
            return res.status(403).json({ message: "Access denied." });
        }

        if (paymentStatus === "pending") {
            const paid = await paidTotalForInvoice(id);
            const invoice = await Invoice.findById(id);
            // Allow re-opening partially_paid invoices to collect remaining balance,
            // but block re-opening fully paid invoices.
            if (paid > 0.001 && invoice.paymentStatus === "paid") {
                return res.status(409).json({ message: "This invoice already has collected payments. Refund them before re-opening it." });
            }
            await syncInvoiceStatus(id, { targetStatus: "pending" });
            const populated = await Invoice.findById(id).populate("guestId").populate("roomId").populate("reservationId");
            return res.send(populated);
        }

        if (paymentStatus === "cancelled") {
            const paid = await paidTotalForInvoice(id);
            if (paid > 0.001) {
                return res.status(409).json({ message: "This invoice has collected payments. Refund them before cancelling the invoice." });
            }
            await Payment.updateMany(
                { invoiceId: id, paymentStatus: "pending" },
                { paymentStatus: "failed", paymentNotes: "Invoice cancelled." }
            );
            await Invoice.findByIdAndUpdate(id, { paymentStatus: "cancelled" });
            const populated = await Invoice.findById(id).populate("guestId").populate("roomId").populate("reservationId");
            return res.send(populated);
        }

        // "paid" — settle based on the real payment history. Existing pending
        // payments are collected first and only the uncovered remainder is
        // booked as a new front-desk payment, so the balance is never double
        // claimed and the revenue ledger always agrees with the payments.
        await settleInvoiceToPaid(id, { paymentMethod: invoice.paymentMethod });
        const populated = await Invoice.findById(id).populate("guestId").populate("roomId").populate("reservationId");
        return res.send(populated);

    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};