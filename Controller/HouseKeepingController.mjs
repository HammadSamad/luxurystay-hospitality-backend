import Housekeeping from "../Models/HouseKeeping.mjs";
import Room from "../Models/Rooms.mjs";
import Staff from "../Models/Staffs.mjs";
import { notifyStaff } from "../Utils/notifications.mjs";
import { restoreRoomStatus } from "../Utils/roomStatusRestore.mjs";
import { paginateQuery } from "../Utils/paginate.mjs";

 

export const addHousekeepingTask = async (req, res) => {

    try {

        const {
            roomId,
            staffId,
            taskType,
            taskDate,
            notes
        } = req.body;


        const room =
            await Room.findById(roomId);


        if (!room) {

            return res.status(404).json({ message: "Room Not Found" });

        }


        // A task may be created unassigned and picked up later, so the staff
        // member is validated only when one is actually supplied.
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


        const task =
            new Housekeeping({

                roomId,
                staffId,
                taskType,
                taskDate,
                notes,
                taskStatus: "pending"

            });


        await task.save();
        if (staffId) await notifyStaff(req, staffId, { title: "Housekeeping task assigned", message: `${taskType} task assigned for room ${room.roomNumber}.`, notificationType: "housekeeping" });

        const populated = await Housekeeping.findById(task._id).populate("roomId").populate("staffId");
        res.send(populated);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 

export const getHousekeepingTasks = async (req, res) => {

    try {

        const tasks =
            await paginateQuery(Housekeeping, {}, req, { populate: ["roomId", "staffId"], sort: { _id: -1 } });


        res.send(tasks);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 

export const getHousekeepingTaskById = async (req, res) => {

    try {

        const { id } = req.params;


        const task =
            await Housekeeping.findById(id)
                .populate("roomId")
                .populate("staffId");


        if (task) {

            res.send(task);

        } else {

            res.status(404).json({ message: "Housekeeping Task Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 

export const updateHousekeepingTask = async (req, res) => {

    try {

        const { id } = req.params;


        const {
            roomId,
            staffId,
            taskType,
            taskDate,
            taskStatus,
            notes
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


        const task =
            await Housekeeping.findByIdAndUpdate(

                id,

                {

                    roomId,
                    staffId,
                    taskType,
                    taskDate,
                    taskStatus,
                    notes

                },

                {

                    new: true,
                    runValidators: true

                }

            );


        if (task) { if (taskStatus === "completed") { await restoreRoomStatus(task.roomId, { taskId: id, io: req.app?.get?.("io") }); } const populated = await Housekeeping.findById(task._id).populate("roomId").populate("staffId"); res.send(populated); } else { res.status(404).json({ message: "Housekeeping Task Not Found" }); }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 

export const deleteHousekeepingTask = async (req, res) => {

    try {

        const { id } = req.params;


        const task =
            await Housekeeping.findByIdAndDelete(id);


        if (task) {

            if (["pending", "in-progress"].includes(task.taskStatus)) {
                await restoreRoomStatus(task.roomId, { taskId: id, io: req.app?.get?.("io") });
            }

            res.send({

                successMessage:
                    "Housekeeping Task Deleted Successfully"

            });

        } else {

            res.status(404).json({ message: "Housekeeping Task Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const updateHousekeepingStatus = async (req, res) => {

    try {

        const { id } = req.params;

        const { taskStatus } = req.body;


        const task =
            await Housekeeping.findByIdAndUpdate(

                id,

                {

                    taskStatus

                },

                {

                    new: true,
                    runValidators: true

                }

            );


        if (task) {

    
            if (taskStatus === "completed") {
                await restoreRoomStatus(task.roomId, { taskId: id, io: req.app?.get?.("io") });
            }

            const populated = await Housekeeping.findById(task._id).populate("roomId").populate("staffId");
            res.send(populated);

        } else {

            res.status(404).json({ message: "Housekeeping Task Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const filterHousekeepingTasks = async (req, res) => {

    try {

        const { taskStatus } = req.body;


        const tasks =
            await Housekeeping.find({

                taskStatus

            })
            .populate("roomId")
            .populate("staffId");


        res.send(tasks);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};
