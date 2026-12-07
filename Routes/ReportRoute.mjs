import express from "express";

import {
    createReport,
    getReports,
    getReportById,
    deleteReport,
    getOccupancyReport,
    getRevenueReport,
    getBookingReport,
    getFeedbackReport,
    getDashboardData,
    getForecastReport,
    exportReportPdf
} from "../Controller/ReportController.mjs";

const reportRoute = express.Router();

reportRoute.post("/createReport", createReport);

reportRoute.get("/viewReports", getReports);

reportRoute.get("/viewReport/:id", getReportById);

reportRoute.delete("/deleteReport/:id", deleteReport);

reportRoute.get("/occupancyReport", getOccupancyReport);

reportRoute.get("/revenueReport", getRevenueReport);

reportRoute.get("/bookingReport", getBookingReport);

reportRoute.get("/feedbackReport", getFeedbackReport);

reportRoute.get("/dashboard", getDashboardData);

reportRoute.get("/forecast", getForecastReport);

reportRoute.get("/exportPdf", exportReportPdf);

export default reportRoute;