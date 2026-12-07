import Maintenance from "../Models/Maintenance.mjs";
import Room from "../Models/Rooms.mjs";
import Staff from "../Models/Staffs.mjs";
import Reservation from "../Models/Reservation.mjs";
import { notifyRole, notifyStaff } from "../Utils/notifications.mjs";
import { restoreRoomStatus } from "../Utils/roomStatusRestore.mjs";
import { emitRoomStatus } from "../Utils/roomStatusEvents.mjs";
import { paginateQuery } from "../Utils/paginate.mjs";

 
export const addMaintenanceRequest = async (req, res) => {

    try {

        const {
            roomId,
            staffId,
            issueTitle,
            issueDescription,
            priority
        } = req.body;


        const room =
            await Room.findById(roomId);


        if (!room) {

            return res.status(404).json({ message: "Room Not Found" });

        }

        // Guests must only report issues in the room they are actually staying
        // in — otherwise any signed-in visitor could force any room in the hotel
        // into maintenance.
        if (req.user?.role === "guest") {
            const ownStay = await Reservation.findOne({ guestId: req.user.guestId, roomId, bookingStatus: { $in: ["confirmed", "checked-in"] } }).select("_id");
            if (!ownStay) {
                return res.status(403).json({ message: "You can only report maintenance issues for the room in your reservation." });
            }
        }


        if (staffId) {

            const staff =
                await Staff.findById(staffId);


            if (!staff) {

                return res.status(404).json({ message: "Staff Not Found" });

            }


            if (staff.staffStatus !== "active") {

                return res.status(404).json({ message: "Inactive staff members cannot be assigned tasks." });

            }

        }


        const maintenance =
            new Maintenance({

                roomId,
                guestId: req.user?.role === "guest" ? req.user.guestId : null,
                staffId,
                issueTitle,
                issueDescription,
                priority,
                maintenanceStatus: "pending"

            });


        await maintenance.save();

        await Room.findByIdAndUpdate(

            roomId,

            {

                roomStatus: "maintenance"

            }

        );
        emitRoomStatus(req.app?.get?.("io"), roomId, "maintenance");
        if (staffId) await notifyStaff(req, staffId, { title: "Maintenance request assigned", message: issueTitle, notificationType: "maintenance" });
        else await notifyRole(req, "maintenance", { title: "New maintenance request", message: issueTitle, notificationType: "maintenance" });

        const populated = await Maintenance.findById(maintenance._id).populate("roomId").populate("staffId");
        res.send(populated);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 

export const getMaintenanceRequests = async (req, res) => {

    try {

        const query =
            req.user?.role === "guest" ? { guestId: req.user.guestId } : {};

        const requests =
            await paginateQuery(Maintenance, query, req, { populate: ["roomId", "staffId"], sort: { reportedDate: -1 } });


        res.send(requests);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 

export const getMaintenanceById = async (req, res) => {

    try {

        const { id } = req.params;


        const query =
            req.user?.role === "guest" ? { _id: id, guestId: req.user.guestId } : { _id: id };

        const maintenance =
            await Maintenance.findOne(query)
                .populate("roomId")
                .populate("staffId");


        if (maintenance) {

            res.send(maintenance);

        } else {

            res.status(404).json({ message: "Maintenance Request Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 

export const updateMaintenance = async (req, res) => {

    try {

        const { id } = req.params;

        if (req.user?.role === "guest") {
            return res.status(403).json({ message: "You do not have permission to perform this action." });
        }

        const {
            staffId,
            issueTitle,
            issueDescription,
            priority,
            maintenanceStatus
        } = req.body;


        if (staffId) {

            const staff =
                await Staff.findById(staffId);


            if (!staff) {

                return res.status(404).json({ message: "Staff Not Found" });

            }


            if (staff.staffStatus !== "active") {

                return res.status(404).json({ message: "Inactive staff members cannot be assigned tasks." });

            }

        }


        const maintenance =
            await Maintenance.findByIdAndUpdate(

                id,

                {

                    staffId,
                    issueTitle,
                    issueDescription,
                    priority,
                    maintenanceStatus

                },

                {

                    new: true,
                    runValidators: true

                }

            );


if (maintenance) {

            if (
                ["completed", "cancelled"].includes(
                    maintenanceStatus
                )
            ) {

                // Closing or cancelling a request must free the room for the
                // next guest, but never blindly: an occupied/reserved room is
                // restored to its correct status by the shared helper instead
                // of "available".
                await restoreRoomStatus(maintenance.roomId, { maintenanceRequestId: id, io: req.app?.get?.("io") });


                if (maintenanceStatus === "completed") {
                    await Maintenance.findByIdAndUpdate(

                        id,

                        {

                            completedDate:
                                new Date()

                        }

                    );
                }

            }
            if (maintenance.staffId) await notifyStaff(req, maintenance.staffId, { title: "Maintenance request updated", message: `${maintenance.issueTitle}: ${maintenance.maintenanceStatus}`, notificationType: "maintenance" });

            const populated = await Maintenance.findById(maintenance._id).populate("roomId").populate("staffId");
            res.send(populated);

        } else {

            res.status(404).json({ message: "Maintenance Request Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 

export const deleteMaintenance = async (req, res) => {

    try {

        const { id } = req.params;

        if (req.user?.role === "guest") {
            return res.status(403).json({ message: "You do not have permission to perform this action." });
        }

        const maintenance =
            await Maintenance.findByIdAndDelete(id);


        if (maintenance) {

            if (["pending", "in-progress", "cancelled"].includes(maintenance.maintenanceStatus)) {
                await restoreRoomStatus(maintenance.roomId, { maintenanceRequestId: id, io: req.app?.get?.("io") });
            }

            res.send({

                successMessage:
                    "Maintenance Request Deleted Successfully"

            });

        } else {

            res.status(404).json({ message: "Maintenance Request Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 

export const filterMaintenance = async (req, res) => {

    try {

        const {
            maintenanceStatus,
            priority
        } = req.body;


        let filter = {};

        if (req.user?.role === "guest") {
            filter.guestId = req.user.guestId;
        }

        if (maintenanceStatus) {

            filter.maintenanceStatus =
                maintenanceStatus;

        }


        if (priority) {

            filter.priority =
                priority;

        }


        const requests =
            await Maintenance.find(filter)
                .populate("roomId")
                .populate("staffId");


        res.send(requests);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};
