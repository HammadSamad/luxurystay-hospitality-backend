import Invoice from "../Models/Invoice.mjs";
import { buildInvoicePdf } from "../Utils/invoicePdf.mjs";
import { sendMail } from "../Utils/mailer.mjs";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function findInvoice(id) {
    return Invoice.findById(id).populate("guestId").populate("roomId").populate("reservationId");
}

const fileName = (invoice) => `luxurystay-invoice-${invoice.invoiceNumber || invoice._id}.pdf`;

export const downloadInvoicePdf = async (req, res, next) => {
    try {
        const invoice = await findInvoice(req.params.id);
        if (!invoice) return res.status(404).json({ message: "Invoice not found." });
        const pdf = await buildInvoicePdf(invoice);
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="${fileName(invoice)}"`);
        return res.send(pdf);
    } catch (error) { return next(error); }
};

export const emailInvoicePdf = async (req, res, next) => {
    try {
        const invoice = await findInvoice(req.params.id);
        if (!invoice) return res.status(404).json({ message: "Invoice not found." });
        const recipient = req.body.email || invoice.guestId?.guestEmail;
        if (!recipient) return res.status(400).json({ message: "The guest does not have an email address." });
        if (typeof recipient !== "string" || recipient.length > 254 || !EMAIL_PATTERN.test(recipient)) {
            return res.status(400).json({ message: "A valid recipient email address is required." });
        }
        const pdf = await buildInvoicePdf(invoice);
        await sendMail({ to: recipient, subject: "Your LuxuryStay invoice", text: `Your invoice total is ${invoice.totalAmount}.`, attachments: [{ filename: fileName(invoice), content: pdf, contentType: "application/pdf" }] });
        return res.json({ message: "Invoice email sent successfully." });
    } catch (error) { return next(error); }
};
