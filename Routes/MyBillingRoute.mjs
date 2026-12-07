import express from "express";
import { getMyInvoices, getMyPayments, getMyInvoicePdf, emailMyInvoice, payMyInvoice } from "../Controller/MyBillingController.mjs";

const myBillingRoute = express.Router();

myBillingRoute.get("/invoices", getMyInvoices);
myBillingRoute.get("/invoices/:id/pdf", getMyInvoicePdf);
myBillingRoute.post("/invoices/:id/email", emailMyInvoice);
myBillingRoute.get("/payments", getMyPayments);
myBillingRoute.post("/pay", payMyInvoice);

export default myBillingRoute;