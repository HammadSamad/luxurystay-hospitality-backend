import express from "express";
import {
    addPayment,
    getPayments,
    getPaymentById,
    updatePayment,
    deletePayment,
    getPaymentsByGuest,
    getPaymentsByInvoice,
    markPaymentAsPaid,
    refundPayment
} from "../Controller/PaymentController.mjs";

const paymentRoute = express.Router();

paymentRoute.post("/addPayment", addPayment);
paymentRoute.get("/viewPayment", getPayments);
paymentRoute.get("/viewPayment/:id", getPaymentById);
paymentRoute.put("/updatePayment/:id", updatePayment);
paymentRoute.delete("/deletePayment/:id", deletePayment);
paymentRoute.get("/guestPayments/:guestId", getPaymentsByGuest);
paymentRoute.get("/invoicePayments/:invoiceId", getPaymentsByInvoice);
paymentRoute.put("/markPaid/:id", markPaymentAsPaid);
paymentRoute.put("/refundPayment/:id", refundPayment);

export default paymentRoute;