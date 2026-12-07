import PDFDocument from "pdfkit";

export function buildInvoicePdf(invoice) {
    return new Promise((resolve, reject) => {
        const document = new PDFDocument({ margin: 48 });
        const chunks = [];
        document.on("data", (chunk) => chunks.push(chunk));
        document.on("end", () => resolve(Buffer.concat(chunks)));
        document.on("error", reject);
        document.fontSize(22).text("LuxuryStay Hospitality", { align: "center" });
        document.moveDown().fontSize(16).text(`Invoice ${invoice.invoiceNumber || `#${invoice._id}`}`);
        document.fontSize(11).text(`Guest: ${invoice.guestId?.guestName || "Guest"}`);
        document.text(`Issued: ${new Date(invoice.createdAt || Date.now()).toLocaleDateString()}`);
        document.moveDown().fontSize(12);
        [["Room charges", invoice.roomCharges], ["Food charges", invoice.foodCharges], ["Laundry charges", invoice.laundryCharges], ["Other charges", invoice.otherCharges], ["Tax", invoice.tax]].forEach(([label, amount]) => document.text(`${label}: ${Number(amount || 0).toFixed(2)}`));
        document.moveDown().fontSize(15).text(`Total: ${Number(invoice.totalAmount || 0).toFixed(2)}`, { align: "right" });
        document.moveDown().fontSize(10).text(`Payment status: ${invoice.paymentStatus}`);
        document.end();
    });
}
