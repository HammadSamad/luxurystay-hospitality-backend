import express from "express";
import { downloadInvoicePdf, emailInvoicePdf } from "../Controller/InvoiceDeliveryController.mjs";

import {
    createInvoice,
    getInvoices,
    getInvoiceById,
    updateInvoice,
    deleteInvoice,
    updatePaymentStatus
} from "../Controller/InvoiceController.mjs";

const invoiceRoute = express.Router();

invoiceRoute.post("/addInvoice", createInvoice);

invoiceRoute.get("/viewInvoice", getInvoices);

invoiceRoute.get("/viewInvoice/:id", getInvoiceById);

invoiceRoute.put("/updateInvoice/:id", updateInvoice);

invoiceRoute.delete("/deleteInvoice/:id", deleteInvoice);

invoiceRoute.put("/updatePaymentStatus/:id", updatePaymentStatus);
invoiceRoute.get("/:id/pdf", downloadInvoicePdf);
invoiceRoute.post("/:id/email", emailInvoicePdf);

export default invoiceRoute;
