import Invoice from "../Models/Invoice.mjs";

/* Shared money/night math for the billing workflow so booking, checkout and
   re-pricing always agree to the cent and to the same night count. */
export const roundMoney = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

/* Stayed nights are whole nights of occupancy — partial days count as a full
   night, and a booking is never zero nights. */
export const nightsBetween = (from, to) => Math.max(1, Math.ceil((new Date(to) - new Date(from)) / 86400000));

export const computeTax = (subtotal, taxPercentage) => roundMoney((subtotal * Number(taxPercentage ?? 9)) / 100);

/* Human-readable invoice reference (INV-YYYY-NNNN). Falls back to clients that
   only have the raw _id once generated. */
export const invoiceLabel = (invoice) => {
    if (!invoice) return null;
    const number = invoice.invoiceNumber || (typeof invoice === "string" ? invoice : null);
    if (number) return number;
    const id = invoice._id || (typeof invoice === "object" ? null : invoice);
    return id ? `#${String(id).slice(-6).toUpperCase()}` : null;
};

export async function nextInvoiceNumber() {
    const year = new Date().getFullYear();
    const prefix = `INV-${year}-`;
    /* String sorting collides once we pass INV-YYYY-9999: "9999" sorts above
       "10000", so find the highest numeric suffix instead of relying on the
       document order of the padded label. */
    const [row] = await Invoice.aggregate([
        { $match: { invoiceNumber: { $regex: `^${prefix}` } } },
        {
            $project: {
                seq: {
                    $toInt: {
                        $arrayElemAt: [{ $split: ["$invoiceNumber", prefix] }, 1]
                    }
                }
            }
        },
        { $sort: { seq: -1 } },
        { $limit: 1 }
    ]);
    const counter = (row?.seq ? Number(row.seq) : 0) + 1;
    return `${prefix}${String(counter).padStart(4, "0")}`;
}

/* Persist an invoice with a unique invoice number. On a (rare) concurrency
   collision the number is regenerated and the save retried. */
export async function saveInvoiceWithNumber(data) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
        const invoice = new Invoice({ ...data, invoiceNumber: await nextInvoiceNumber() });
        try {
            return await invoice.save();
        } catch (error) {
            if (error?.code !== 11000) throw error;
        }
    }
    const error = new Error("Unable to assign a unique invoice number. Please try again.");
    error.status = 409;
    throw error;
}