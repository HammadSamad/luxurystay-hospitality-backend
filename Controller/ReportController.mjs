import Report from "../Models/Report.mjs";
import Room from "../Models/Rooms.mjs";
import Reservation from "../Models/Reservation.mjs";
import Invoice from "../Models/Invoice.mjs";
import Payment from "../Models/Payment.mjs";
import Feedback from "../Models/Feedback.mjs";
import { paginateQuery } from "../Utils/paginate.mjs";
import PDFDocument from "pdfkit";
import { roundMoney } from "../Utils/billing.mjs";

/* Revenue from the money actually collected: paid payments net of any partial
   refunds, keyed by payment date (never by invoice creation), so partial
   collections count and refunded money never shows up. Fully refunded records
   are excluded automatically. */
async function revenueInRange(dateFilter) {
    const match = { paymentStatus: "paid" };
    if (dateFilter) match.paymentDate = dateFilter;
    const result = await Payment.aggregate([
        { $match: match },
        { $group: { _id: null, totalRevenue: { $sum: { $subtract: ["$amount", { $ifNull: ["$refundedAmount", 0] }] } } } }
    ]);
    return result.length > 0 ? result[0].totalRevenue : 0;
}

async function runDashboardStats(startDate, endDate) {
    const dateFilter = {};
    if (startDate) dateFilter["$gte"] = new Date(startDate);
    if (endDate) dateFilter["$lte"] = new Date(endDate);
    const hasDateRange = Object.keys(dateFilter).length > 0;
    const bookingDateFilter = hasDateRange ? { checkInDate: dateFilter } : {};
    const totalRooms = await Room.countDocuments();
    const occupiedRooms = await Room.countDocuments({ roomStatus: "occupied" });
    const occupancyPercentage = totalRooms > 0 ? Number(((occupiedRooms / totalRooms) * 100).toFixed(2)) : 0;
    const totalRevenue = await revenueInRange(hasDateRange ? dateFilter : null);
    const bookingCounts = await Promise.all(
        ["pending", "confirmed", "checked-in", "checked-out", "cancelled"].map(async (status) => ({
            status,
            count: await Reservation.countDocuments({ bookingStatus: status, ...bookingDateFilter })
        }))
    );
    const checkInBookings = (bookingCounts.find((b) => b.status === "checked-in") || {}).count || 0;
    const feedbackResult = await Feedback.aggregate([
        { "$match": { category: { "$ne": "contact" }, rating: { "$ne": null } } },
        { "$group": { _id: null, averageRating: { "$avg": "$rating" }, totalFeedback: { "$sum": 1 } } }
    ]);
    const averageRating = feedbackResult.length > 0 && feedbackResult[0].averageRating !== null ? Number(feedbackResult[0].averageRating.toFixed(2)) : 0;
    const totalFeedback = feedbackResult.length > 0 ? feedbackResult[0].totalFeedback : 0;
    return {
        totalRooms, occupiedRooms, occupancyPercentage,
        revenue: totalRevenue,
        adr: occupiedRooms > 0 ? Math.round(totalRevenue / occupiedRooms) : 0,
        revpar: totalRooms > 0 ? Math.round(totalRevenue / totalRooms) : 0,
        bookings: bookingCounts, averageRating, totalFeedback
    };
}

export const exportReportPdf = async (req, res) => {
    try {
        const { startDate, endDate } = req.query;
        const stats = await runDashboardStats(startDate, endDate);
        const document = new PDFDocument({ margin: 48 });
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="luxurystay-report-${startDate || "all"}-${endDate || "latest"}.pdf"`);
        document.pipe(res);
        document.fontSize(22).text("LuxuryStay Hospitality", { align: "center" });
        document.fontSize(14).text("Performance Report", { align: "center" });
        document.fontSize(10).text(`Generated ${new Date().toLocaleString()} · ${startDate || "all time"} → ${endDate || "today"}`, { align: "center" });
        document.moveDown();
        document.fontSize(13).text("Key metrics");
        document.fontSize(11);
        [["Occupancy (%)", `${stats.occupancyPercentage}%`], ["Occupied rooms", `${stats.occupiedRooms} of ${stats.totalRooms}`], ["Revenue (paid)", `$${stats.revenue.toFixed(2)}`], ["ADR ($)", `${stats.adr}`], ["RevPAR ($)", `${stats.revpar}`], ["Guest satisfaction (/5)", `${stats.averageRating} (${stats.totalFeedback} reviews)`]].forEach(([label, value]) => document.text(`  ${label}: ${value}`));
        document.moveDown().fontSize(13).text("Reservations by status");
        document.fontSize(11);
        stats.bookings.forEach((b) => document.text(`  ${b.status}: ${b.count}`));
        document.moveDown().fontSize(11).text("LuxuryStay Hospitality — confidential internal report.", { align: "center" });
        document.end();
    } catch (error) {
        if (!res.headersSent) return res.status(500).json({ message: error.message });
        return res.end();
    }
};

export const createReport = async (req, res) => {

    try {

        const {
            reportType,
            reportTitle,
            reportDescription,
            reportData
        } = req.body;


        const report =
            new Report({

                reportType,
                reportTitle,
                reportDescription,
                reportData

            });


        await report.save();


        res.send({

            successMessage:
                "Report Created Successfully!"

        });


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};


export const getReports = async (req, res) => {

    try {

        const reports =
            await paginateQuery(Report, {}, req, { sort: { createdAt: -1 } });


        res.send(reports);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const getReportById = async (req, res) => {

    try {

        const { id } = req.params;


        const report =
            await Report.findById(id);


        if (report) {

            res.send(report);

        } else {

            res.status(404).json({ message: "Report Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};


 
export const deleteReport = async (req, res) => {

    try {

        const { id } = req.params;


        const report =
            await Report.findByIdAndDelete(id);


        if (report) {

            res.send({

                successMessage:
                    "Report Deleted Successfully"

            });

        } else {

            res.status(404).json({ message: "Report Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const getOccupancyReport = async (req, res) => {

    try {

        const totalRooms =
            await Room.countDocuments();


        const occupiedRooms =
            await Room.countDocuments({

                roomStatus: "occupied"

            });


        const availableRooms =
            await Room.countDocuments({

                roomStatus: "available"

            });


        const cleaningRooms =
            await Room.countDocuments({

                roomStatus: "cleaning"

            });


        const maintenanceRooms =
            await Room.countDocuments({

                roomStatus: "maintenance"

            });


        const reservedRooms =
            await Room.countDocuments({

                roomStatus: "reserved"

            });


        let occupancyPercentage = 0;


        if (totalRooms > 0) {

            occupancyPercentage =
                (
                    occupiedRooms /
                    totalRooms
                ) * 100;

        }


        res.send({

            totalRooms,

            occupiedRooms,

            availableRooms,

            cleaningRooms,

            maintenanceRooms,

            reservedRooms,

            occupancyPercentage:
                Number(
                    occupancyPercentage.toFixed(2)
                )

        });


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const getRevenueReport = async (req, res) => {

    try {

        const { startDate, endDate } = req.query;
        const dateFilter = {};
        if (startDate) dateFilter["$gte"] = new Date(startDate);
        if (endDate) dateFilter["$lte"] = new Date(endDate);
        const hasDateRange = Object.keys(dateFilter).length > 0;

        // Money received for the period — paid payments keyed by payment date,
        // net of any refunds, so partial collections are counted correctly.
        const totalRevenue = await revenueInRange(hasDateRange ? dateFilter : null);

        const monthly = await Payment.aggregate([
            { $match: { paymentStatus: "paid", ...(hasDateRange ? { paymentDate: dateFilter } : {}) } },
            { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$paymentDate", timezone: "UTC" } }, revenue: { $sum: { $subtract: ["$amount", { $ifNull: ["$refundedAmount", 0] }] } } } },
            { $sort: { _id: 1 } }
        ]);

        res.send({
            totalRevenue,
            months: monthly.map((m) => m._id),
            revenueByMonth: monthly.map((m) => roundMoney(m.revenue))
        });


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const getBookingReport = async (req, res) => {

    try {

        const { startDate, endDate } = req.query;
        const dateFilter = {};
        if (startDate) dateFilter["$gte"] = new Date(startDate);
        if (endDate) dateFilter["$lte"] = new Date(endDate);
        const hasDateRange = Object.keys(dateFilter).length > 0;

        const totalBookings =
            await Reservation.countDocuments(hasDateRange ? { checkInDate: dateFilter } : {});


        const confirmedBookings =
            await Reservation.countDocuments({

                bookingStatus: "confirmed",

                ...(hasDateRange ? { checkInDate: dateFilter } : {})

            });


        const cancelledBookings =
            await Reservation.countDocuments({

                bookingStatus: "cancelled",

                ...(hasDateRange ? { checkInDate: dateFilter } : {})

            });


        const checkedInBookings =
            await Reservation.countDocuments({

                bookingStatus: "checked-in",

                ...(hasDateRange ? { checkInDate: dateFilter } : {})

            });


        const checkedOutBookings =
            await Reservation.countDocuments({

                bookingStatus: "checked-out",

                ...(hasDateRange ? { checkInDate: dateFilter } : {})

            });


        res.send({

            totalBookings,

            confirmedBookings,

            cancelledBookings,

            checkedInBookings,

            checkedOutBookings

        });


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const getFeedbackReport = async (req, res) => {

    try {

        const result =
            await Feedback.aggregate([

                {

                    $match: {

                        category: { $ne: "contact" },

                        rating: { $ne: null }

                    }

                },

                {

                    $group: {

                        _id: null,

                        averageRating: {

                            $avg: "$rating"

                        },

                        totalFeedback: {

                            $sum: 1

                        }

                    }

                }

            ]);


        const averageRating =
            result.length > 0 && result[0].averageRating !== null
                ? result[0].averageRating
                : 0;


        const totalFeedback =
            result.length > 0
                ? result[0].totalFeedback
                : 0;


        res.send({

            averageRating:
                Number(
                    averageRating.toFixed(2)
                ),

            totalFeedback

        });


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};
// Occupancy forecasting and rate-optimization recommendations.
//
// The forecast blends what is already on the books (confirmed non-cancelled
// stays) with a historical weekday-demand baseline so the analytics dashboard
// can answer "how full should we expect to be, and what should we charge?".
export const getForecastReport = async (req, res) => {
    try {
        const totalRooms = await Room.countDocuments();
        if (!totalRooms) return res.json({ totalRooms: 0, baseRate: 0, horizon: [], pricing: [], recommendation: null });

        const days = Math.min(30, Math.max(7, Number.parseInt(req.query.days, 10) || 14));
        const today = new Date(); today.setHours(0, 0, 0, 0);

        // Historical weekday baseline: average occupied rooms per weekday over
        // the past 28 days (non-cancelled stays only). Used to model expected
        // last-minute / walk-in demand on top of confirmed bookings.
        const pastStart = new Date(today); pastStart.setDate(pastStart.getDate() - 28);
        const pastReservations = await Reservation.find({ bookingStatus: { "$ne": "cancelled" }, checkInDate: { "$lt": today }, checkOutDate: { "$gt": pastStart } })
            .select("roomId checkInDate checkOutDate");
        const weekdayBins = new Array(7).fill(0).map(() => ({ occupied: 0, days: 0 }));
        for (let i = 0; i < 28; i += 1) {
            const day = new Date(pastStart); day.setDate(pastStart.getDate() + i);
            const dayEnd = new Date(day); dayEnd.setDate(day.getDate() + 1);
            const occupied = new Set();
            for (const r of pastReservations) {
                const cin = new Date(r.checkInDate); cin.setHours(0, 0, 0, 0);
                const cout = new Date(r.checkOutDate); cout.setHours(0, 0, 0, 0);
                if (cin < dayEnd && cout > day) occupied.add(String(r.roomId));
            }
            weekdayBins[day.getDay()].occupied += occupied.size;
            weekdayBins[day.getDay()].days += 1;
        }
        const weekdayAvg = weekdayBins.map((b) => (b.days ? b.occupied / b.days : 0));

        // Confirmed non-cancelled stays already on the books for the horizon.
        const horizonEnd = new Date(today); horizonEnd.setDate(horizonEnd.getDate() + days);
        const futureReservations = await Reservation.find({ bookingStatus: { "$ne": "cancelled" }, checkInDate: { "$lt": horizonEnd }, checkOutDate: { "$gt": today } })
            .select("roomId checkInDate checkOutDate");

        // Pricing baseline: average of the configured nightly room rates.
        const rateResult = await Room.aggregate([{ "$group": { _id: null, avg: { "$avg": "$roomPrice" } } }]);
        const baseRate = rateResult.length ? Math.round(rateResult[0].avg || 0) : 0;

        const horizon = [];
        for (let i = 0; i < days; i += 1) {
            const day = new Date(today); day.setDate(today.getDate() + i);
            const dayEnd = new Date(day); dayEnd.setDate(day.getDate() + 1);
            const confirmed = new Set();
            for (const r of futureReservations) {
                const cin = new Date(r.checkInDate); cin.setHours(0, 0, 0, 0);
                const cout = new Date(r.checkOutDate); cout.setHours(0, 0, 0, 0);
                if (cin < dayEnd && cout > day) confirmed.add(String(r.roomId));
            }
            const expected = Math.min(totalRooms, Math.max(confirmed.size, Math.round(weekdayAvg[day.getDay()])));
            const bookedPct = Number(((confirmed.size / totalRooms) * 100).toFixed(1));
            const forecastPct = Number(((expected / totalRooms) * 100).toFixed(1));
            horizon.push({
                date: day.toISOString().slice(0, 10),
                label: day.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }),
                confirmed: confirmed.size,
                expected,
                booked: bookedPct,
                forecast: forecastPct
            });
        }

        // Rate suggestion: volume-driven with conservative steps. Round the
        // suggested nightly rate to the nearest 5 so it reads like a real price.
        const pricing = horizon.map(({ date, label, forecast }) => {
            let change = 0;
            if (forecast >= 85) change = 12;
            else if (forecast >= 70) change = 6;
            else if (forecast <= 40) change = -10;
            const suggestedRate = Math.round((baseRate * (1 + change / 100)) / 5) * 5;
            return { date, label, forecast, change, suggestedRate };
        });

        const avgForecast = horizon.length ? Math.round(horizon.reduce((s, h) => s + h.forecast, 0) / horizon.length) : 0;
        let recommendation;
        if (avgForecast >= 85) {
            recommendation = { level: "high", title: "Raise rates ahead of strong demand", text: `Average forecasted occupancy over the next ${days} days is ${avgForecast}%. Suggesting a roughly +12% nightly-rate uplift to capture value on peak dates.` };
        } else if (avgForecast >= 70) {
            recommendation = { level: "balanced", title: "Healthy demand — hold current rates", text: `Average forecasted occupancy over the next ${days} days is ${avgForecast}%. Keep rates steady and review again once booked occupancy crosses 70%.` };
        } else if (avgForecast >= 50) {
            recommendation = { level: "balanced", title: "Stable demand — maintain rates", text: `Average forecasted occupancy over the next ${days} days is ${avgForecast}%. Current pricing is appropriate; monitor weekends for brief occupancy spikes.` };
        } else {
            recommendation = { level: "soft", title: "Soft demand — consider a small discount", text: `Average forecasted occupancy over the next ${days} days is ${avgForecast}%. Suggesting a modest discount on selected nights to improve fill.` };
        }

        return res.json({ totalRooms, baseRate, horizon, pricing, recommendation });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};

export const getDashboardData = async (req, res) => {
    try {
        const { startDate, endDate } = req.query;
        const dateFilter = {};
        if (startDate) dateFilter["$gte"] = new Date(startDate);
        if (endDate) dateFilter["$lte"] = new Date(endDate);
        const hasDateRange = Object.keys(dateFilter).length > 0;
        const bookingDateFilter = hasDateRange ? { checkInDate: dateFilter } : {};
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const tomorrow = new Date(today); tomorrow.setDate(tomorrow.getDate() + 1);
        const monthStart = new Date(today); monthStart.setDate(1);
        const seriesStart = new Date(today); seriesStart.setDate(seriesStart.getDate() - 13);

        // Every independent read is dispatched together so the dashboard pays a
        // single round-trip to Atlas instead of ~19 sequential ones.
        const [
            roomCounts,
            bookingCounts,
            [totalRevenue, todayRevenueTotal, monthRevenueTotal],
            feedbackResult,
            todayReservations,
            checkedReservations,
            occupancyReservations,
            sourceRows,
        ] = await Promise.all([
            Room.aggregate([{ "$group": { _id: "$roomStatus", count: { "$sum": 1 } } }]),
            Reservation.aggregate([
                { "$match": bookingDateFilter },
                { "$group": { _id: "$bookingStatus", count: { "$sum": 1 } } },
            ]),
            Promise.all([
                revenueInRange(hasDateRange ? dateFilter : null),
                revenueInRange({ "$gte": today }),
                revenueInRange({ "$gte": monthStart }),
            ]),
            Feedback.aggregate([
                { "$match": { category: { "$ne": "contact" }, rating: { "$ne": null } } },
                { "$group": { _id: null, averageRating: { "$avg": "$rating" }, totalFeedback: { "$sum": 1 } } }
            ]),
            // Today's check-ins only (not all future check-ins)
            Reservation.countDocuments({ bookingStatus: "confirmed", checkInDate: { "$gte": today, "$lt": tomorrow } }),
            Reservation.find({
                bookingStatus: { $in: ["checked-in", "checked-out"] },
                ...bookingDateFilter
            }).select("checkInDate checkOutDate").lean(),
            Reservation.find({ bookingStatus: { "$ne": "cancelled" }, checkInDate: { "$lt": today }, checkOutDate: { "$gt": seriesStart } }).select("roomId checkInDate checkOutDate").lean(),
            Reservation.aggregate([{ "$group": { _id: { "$ifNull": ["$bookingSource", "direct"] }, count: { "$sum": 1 } } }]),
        ]);

        const roomByStatus = {};
        let totalRooms = 0;
        for (const r of roomCounts) { roomByStatus[r._id] = r.count; totalRooms += r.count; }
        const occupiedRooms = roomByStatus.occupied || 0;
        const availableRooms = roomByStatus.available || 0;
        const cleaningRooms = roomByStatus.cleaning || 0;
        const maintenanceRooms = roomByStatus.maintenance || 0;
        const reservedRooms = roomByStatus.reserved || 0;
        const occupancyPercentage = totalRooms > 0 ? Number(((occupiedRooms / totalRooms) * 100).toFixed(2)) : 0;

        const bookingByStatus = {};
        let totalBookings = 0;
        for (const b of bookingCounts) { bookingByStatus[b._id] = b.count; totalBookings += b.count; }
        const confirmedBookings = bookingByStatus.confirmed || 0;
        const checkInBookings = bookingByStatus["checked-in"] || 0;
        const checkedOutBookings = bookingByStatus["checked-out"] || 0;

        const averageRating = feedbackResult.length > 0 && feedbackResult[0].averageRating !== null ? Number(feedbackResult[0].averageRating.toFixed(2)) : 0;
        const totalFeedback = feedbackResult.length > 0 ? feedbackResult[0].totalFeedback : 0;

        // Proper ADR: total room revenue from checked-in/checked-out stays / total occupied room nights
        let totalRoomNights = 0;
        for (const r of checkedReservations) {
            const cin = new Date(r.checkInDate); cin.setHours(0, 0, 0, 0);
            const cout = new Date(r.checkOutDate); cout.setHours(0, 0, 0, 0);
            totalRoomNights += Math.max(1, Math.ceil((cout - cin) / (1000 * 60 * 60 * 24)));
        }
        // Depends on the checked-stay ids above, so it waits for that one result.
        const roomRevenueAgg = await Invoice.aggregate([
            { $match: { reservationId: { $in: checkedReservations.map(r => r._id) }, paymentStatus: "paid" } },
            { $group: { _id: null, roomRevenue: { $sum: "$roomCharges" } } }
        ]);
        const roomRevenue = roomRevenueAgg.length > 0 ? roomRevenueAgg[0].roomRevenue : 0;
        const adr = totalRoomNights > 0 ? Math.round(roomRevenue / totalRoomNights) : 0;

        // Real 14-day occupancy trend: for each day count the distinct rooms
        // covered by a non-cancelled stay, so the chart reflects actual
        // bookings instead of static demo data.
        const occupancySeries = [];
        for (let i = 0; i < 14; i += 1) {
            const day = new Date(seriesStart); day.setDate(seriesStart.getDate() + i);
            const dayEnd = new Date(day); dayEnd.setDate(day.getDate() + 1);
            const occupied = new Set();
            for (const r of occupancyReservations) {
                const cin = new Date(r.checkInDate); cin.setHours(0, 0, 0, 0);
                const cout = new Date(r.checkOutDate); cout.setHours(0, 0, 0, 0);
                if (cin < dayEnd && cout > day) occupied.add(String(r.roomId));
            }
            occupancySeries.push(totalRooms > 0 ? Number((((occupied.size) / totalRooms) * 100).toFixed(1)) : 0);
        }

        // Booking-source breakdown from the reservation source field, expressed
        // as share percentages (with a fallback label for legacy records).
        const SOURCE_LABELS = { direct: "Direct / Website", partner: "Travel partners", corporate: "Corporate", "walk-in": "Walk-in" };
        const sourceTotal = sourceRows.reduce((s, r) => s + r.count, 0);
        const bookingSource = sourceRows
            .map((r) => ({ label: SOURCE_LABELS[r._id] || r._id, value: sourceTotal > 0 ? Math.round((r.count / sourceTotal) * 100) : 0 }))
            .sort((a, b) => b.value - a.value);

        return res.json({
            kpis: { occupancy: occupancyPercentage, adr, revpar: totalRooms > 0 ? Math.round(totalRevenue / totalRooms) : 0, revenueMTD: monthRevenueTotal, satisfaction: averageRating },
            roomStats: { total: totalRooms, occupied: occupiedRooms, available: availableRooms, cleaning: cleaningRooms, maintenance: maintenanceRooms, reserved: reservedRooms },
            bookingStats: { total: totalBookings, confirmed: confirmedBookings, checkedIn: checkInBookings, checkedOut: checkedOutBookings },
            feedbackStats: { averageRating, totalFeedback },
            today: { reservations: todayReservations, revenue: todayRevenueTotal },
            occupancySeries,
            bookingSource
        });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
};
