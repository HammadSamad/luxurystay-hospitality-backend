import Invoice from "../Models/Invoice.mjs";
import Payment from "../Models/Payment.mjs";
import Guest from "../Models/Guests.mjs";
import { notifyRole, notifyUser } from "../Utils/notifications.mjs";
import { remainingForInvoice, syncInvoiceStatus } from "../Utils/invoicePaymentSync.mjs";
import { roundMoney } from "../Utils/billing.mjs";
import { buildInvoicePdf } from "../Utils/invoicePdf.mjs";
import { sendMail } from "../Utils/mailer.mjs";

// Guests always resolve their own billing identity from the session token —
// never from client-supplied ids.
const myGuestId = (user) => {
    if (!user || user.role !== "guest" || !user.guestId) return null;
    return user.guestId.toString();
};

export const getMyInvoices = async (req, res) => {
    try {
        const guestId = myGuestId(req.user);
        if (!guestId) return res.status(403).json({ message: "Only guest accounts can access billing." });
        const invoices = await Invoice.find({ guestId: guestId }).sort({ createdAt: -1 }).populate("roomId");
        return res.json(invoices);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

export const getMyPayments = async (req, res) => {
    try {
        const guestId = myGuestId(req.user);
        if (!guestId) return res.status(403).json({ message: "Only guest accounts can access billing." });
        const payments = await Payment.find({ guestId: guestId }).sort({ paymentDate: -1 }).populate("invoiceId");
        return res.json(payments);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

export const getMyInvoicePdf = async (req, res) => {
    try {
        const guestId = myGuestId(req.user);
        if (!guestId) return res.status(403).json({ message: "Only guest accounts can access billing." });
        const invoice = await Invoice.findById(req.params.id).populate("guestId").populate("roomId").populate("reservationId");
        if (!invoice) return res.status(404).json({ message: "Invoice not found." });
        if (String(invoice.guestId?._id || invoice.guestId) !== guestId) return res.status(403).json({ message: "This invoice does not belong to your account." });
        const pdf = await buildInvoicePdf(invoice);
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="luxurystay-invoice-${invoice.invoiceNumber || invoice._id}.pdf"`);
        return res.send(pdf);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

export const emailMyInvoice = async (req, res) => {
    try {
        const guestId = myGuestId(req.user);
        if (!guestId) return res.status(403).json({ message: "Only guest accounts can access billing." });
        const invoice = await Invoice.findById(req.params.id).populate("guestId").populate("roomId").populate("reservationId");
        if (!invoice) return res.status(404).json({ message: "Invoice not found." });
        if (String(invoice.guestId?._id || invoice.guestId) !== guestId) return res.status(403).json({ message: "This invoice does not belong to your account." });
        const recipient = invoice.guestId?.guestEmail;
        if (!recipient || typeof recipient !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
            return res.status(400).json({ message: "We do not have a valid email address for this invoice." });
        }
        const pdf = await buildInvoicePdf(invoice);
        const filename = `luxurystay-invoice-${invoice.invoiceNumber || invoice._id}.pdf`;
        await sendMail({
            to: recipient,
            subject: "Your LuxuryStay invoice",
            text: `Thank you for staying with us. Your invoice total is ${invoice.totalAmount}. A copy is attached to this email.`,
            attachments: [{ filename, content: pdf, contentType: "application/pdf" }]
        });
        return res.json({ message: "Invoice emailed to your address." });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

export const payMyInvoice = async (req, res) => {
    try {
        const guestId = myGuestId(req.user);
        if (!guestId) return res.status(403).json({ message: "Only guest accounts can access billing." });

        const { invoiceId, amount, paymentMethod, transactionId, paymentNotes } = req.body;
        const numericAmount = Number(amount);
        if (!invoiceId || !Number.isFinite(numericAmount) || numericAmount <= 0) return res.status(400).json({ message: "A valid amount is required." });
        if (!["card", "bank_transfer", "cash"].includes(paymentMethod)) return res.status(400).json({ message: "Choose a card, bank transfer, or cash payment method." });
        // Card payments are handled exclusively by the Stripe hosted checkout —
        // a guest can never self-settle a card payment (or invent a transaction
        // reference) directly through this endpoint.
        if (paymentMethod === "card") return res.status(400).json({ message: "Card payments are processed securely on our checkout page." });

        const invoice = await Invoice.findById(invoiceId);
        if (!invoice) return res.status(404).json({ message: "Invoice not found." });
        if (String(invoice.guestId) !== guestId) return res.status(403).json({ message: "This invoice does not belong to your account." });
        if (invoice.paymentStatus === "paid") return res.status(409).json({ message: "This invoice is already settled." });

        // Stay within the amount actually owed. Pending claims count too, so a
        // guest cannot stack transfers/cash promises beyond the invoice total.
        const remaining = await remainingForInvoice(invoice._id, invoice.totalAmount);
        if (remaining <= 0.001) return res.status(409).json({ message: "This invoice has no remaining balance." });
        if (numericAmount > remaining + 0.001) {
            return res.status(409).json({ message: `The amount exceeds the remaining balance of $${remaining.toFixed(2)}.` });
        }

        // Bank transfers are not settled by the guest: they stay "pending" until
        // the front desk verifies the funds arrived. A duplicate pending transfer
        // for the same invoice is rejected so a guest cannot stack up references.
        if (paymentMethod === "bank_transfer") {
            const duplicate = await Payment.findOne({ invoiceId: invoice._id, guestId, paymentMethod: "bank_transfer", paymentStatus: "pending" });
            if (duplicate) return res.status(409).json({ message: "A bank transfer for this invoice is already awaiting confirmation." });
        }

        // No user-supplied transaction reference is trusted for settlement — the
        // reference below is a server-generated tracking label only.
        const serverReference = paymentMethod === "cash" ? "CASH" : `BT-${Date.now().toString(36).toUpperCase()}`;
        const payment = await Payment.create({
            invoiceId: invoice._id,
            guestId,
            amount: roundMoney(numericAmount),
            paymentMethod,
            paymentStatus: "pending",
            paymentDate: new Date(),
            transactionId: serverReference,
            paymentNotes: paymentNotes || (paymentMethod === "cash" ? "To be collected at the hotel" : "Awaiting confirmation of funds"),
        });

        // Update invoice status to reflect the new pending payment
        await syncInvoiceStatus(payment.invoiceId, { paymentMethod });

        const populated = await Payment.findById(payment._id).populate("invoiceId");
        const updatedInvoice = await Invoice.findById(invoice._id).populate("roomId");

        await notifyUser(req, req.user._id, {
            title: "Payment recorded",
            message: paymentMethod === "cash"
                ? `Your cash payment of $${Number(payment.amount || 0).toFixed(2)} was recorded — it will be collected at the front desk during your stay.`
                : `Your bank transfer of $${Number(payment.amount || 0).toFixed(2)} for invoice ${invoice.invoiceNumber || invoice._id} was recorded and is awaiting confirmation.`,
            notificationType: "payment"
        });

        const staffDetail = {
            title: paymentMethod === "cash" ? "Cash payment to collect" : "Bank transfer to confirm",
            message: `A guest recorded $${Number(payment.amount || 0).toFixed(2)} ${paymentMethod === "cash" ? "in cash — to be collected at the front desk" : "via bank transfer — verify the funds then mark it paid"}.`,
            notificationType: "payment"
        };
        await notifyRole(req, "admin", staffDetail);
        await notifyRole(req, "manager", staffDetail);
        await notifyRole(req, "receptionist", staffDetail);
        req.app.get("io")?.to("role:manager").emit("payment:created", populated);
        req.app.get("io")?.to("role:receptionist").emit("payment:created", populated);

        return res.status(201).json({ payment: populated, invoice: updatedInvoice });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};