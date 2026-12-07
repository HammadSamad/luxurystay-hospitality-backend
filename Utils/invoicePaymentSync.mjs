import Payment from "../Models/Payment.mjs";
import Invoice from "../Models/Invoice.mjs";

export async function syncInvoiceStatus(invoiceId) {
    const invoice = await Invoice.findById(invoiceId);
    if (!invoice) return;
    const payments = await Payment.find({ invoiceId });
    const paid = payments.filter(p => p.paymentStatus === "paid").reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const pending = payments.filter(p => p.paymentStatus === "pending").reduce((sum, p) => sum + Number(p.amount || 0), 0);
    let status;
    if (paid >= Number(invoice.totalAmount || 0)) status = "paid";
    else if (paid > 0) status = "partial";
    else if (pending > 0) status = "pending";
    else status = "unpaid";
    await Invoice.findByIdAndUpdate(invoiceId, { paymentStatus: status });
}

export async function paidTotalForInvoice(invoiceId) {
    const payments = await Payment.find({ invoiceId, paymentStatus: "paid" });
    return payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
}

export async function pendingTotalForInvoice(invoiceId) {
    const payments = await Payment.find({ invoiceId, paymentStatus: "pending" });
    return payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
}

export async function refundPaymentRecord(paymentId, { amount, notes }) {
    const payment = await Payment.findById(paymentId);
    if (!payment) throw new Error("Payment not found");
    payment.refundedAmount = Number(payment.refundedAmount || 0) + amount;
    if (payment.refundedAmount >= Number(payment.amount || 0)) payment.paymentStatus = "refunded";
    payment.paymentNotes = notes ? `${payment.paymentNotes || ""}\n${notes}`.trim() : payment.paymentNotes;
    await payment.save();
}

export async function remainingForInvoice(invoiceId) {
    const invoice = await Invoice.findById(invoiceId);
    if (!invoice) return 0;
    const paid = await paidTotalForInvoice(invoiceId);
    return Math.max(Number(invoice.totalAmount || 0) - paid, 0);
}

export async function settleInvoiceToPaid(invoiceId) {
    const invoice = await Invoice.findById(invoiceId);
    if (!invoice) return;
    await Invoice.findByIdAndUpdate(invoiceId, { paymentStatus: "paid" });
}

export async function settlePendingPaymentsForInvoice(invoiceId) {
    await Payment.updateMany(
        { invoiceId, paymentStatus: "pending" },
        { paymentStatus: "paid" }
    );
    await syncInvoiceStatus(invoiceId);
}