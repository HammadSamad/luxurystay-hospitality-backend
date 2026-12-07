import Service from "../Models/Services.mjs";
import Guest from "../Models/Guests.mjs";
import Room from "../Models/Rooms.mjs";
import Reservation from "../Models/Reservation.mjs";
import { paginateQuery } from "../Utils/paginate.mjs";

 
export const addService = async (req, res) => {

    try {

        const {
            guestId: requestedGuestId,
            roomId,
            serviceType,
            serviceDescription,
            servicePrice
        } = req.body;


const guestId = req.user?.role === "guest" ? req.user.guestId : requestedGuestId;
        if (!guestId) return res.status(400).json({ message: "Guest is required" });
        // Guests never set their own price — the hotel decides the charge when
        // the request is fulfilled. Staff-supplied prices are validated.
        const price = req.user?.role === "guest"
            ? 0
            : Number(servicePrice === undefined || servicePrice === null || servicePrice === "" ? 0 : servicePrice);
        if (!Number.isFinite(price) || price < 0) {
            return res.status(400).json({ message: "A valid non-negative service price is required." });
        }
        const guest =
            await Guest.findById(guestId);


        if (!guest) {

            return res.status(404).json({ message: "Guest Not Found" });

        }


        // Guests must only request services for the room they are actually
        // staying in — the same constraint the maintenance endpoint enforces.
        // Otherwise any signed-in visitor could tag requests against any room
        // in the hotel, or against none at all.
        if (req.user?.role === "guest") {
            if (!roomId) {
                return res.status(400).json({ message: "A room is required for a service request." });
            }
            const room =
                await Room.findById(roomId);
            if (!room) {
                return res.status(404).json({ message: "Room Not Found" });
            }
            const ownStay = await Reservation.findOne({ guestId: req.user.guestId, roomId, bookingStatus: { $in: ["confirmed", "checked-in"] } }).select("_id");
            if (!ownStay) {
                return res.status(403).json({ message: "You can only request services for the room in your reservation." });
            }
        } else if (roomId) {

            const room =
                await Room.findById(roomId);


            if (!room) {

                return res.status(404).json({ message: "Room Not Found" });

            }

        }


        const service =
            new Service({

                guestId,
                roomId,
                serviceType,
                serviceDescription,
                servicePrice: price,
                serviceStatus:
                    "requested"

            });


        await service.save();

        const populated = await Service.findById(service._id).populate("guestId").populate("roomId");
        res.send(populated);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const getServices = async (req, res) => {

    try {

const services =
            await paginateQuery(Service, req.user?.role === "guest" ? { guestId: req.user.guestId } : {}, req, { populate: ["guestId", "roomId"], sort: { requestDate: -1 } });


        res.send(services);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const getServiceById = async (req, res) => {

    try {

        const { id } = req.params;


        const service =
            await Service.findById(id)
                .populate("guestId")
                .populate("roomId");


        if (service && (req.user?.role !== "guest" || service.guestId?._id?.toString() === req.user.guestId)) {

            res.send(service);

        } else {

            res.status(404).json({ message: "Service Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const updateService = async (req, res) => {

    try {

        const { id } = req.params;


        const {
            serviceType,
            serviceDescription,
            servicePrice,
            serviceStatus
        } = req.body;


const current = await Service.findById(id);
        if (!current || (req.user?.role === "guest" && current.guestId.toString() !== req.user.guestId)) return res.status(404).json({ message: "Service Not Found" });
        if (req.user?.role === "guest" && !["requested", "cancelled"].includes(serviceStatus || current.serviceStatus)) return res.status(403).json({ message: "Guests can only cancel a requested service." });
        let updates;
        if (req.user?.role === "guest") {
            updates = { serviceDescription, serviceStatus: serviceStatus || current.serviceStatus };
        } else {
            updates = { serviceType, serviceDescription, serviceStatus };
            if (servicePrice !== undefined && servicePrice !== null && servicePrice !== "") {
                const parsedPrice = Number(servicePrice);
                if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
                    return res.status(400).json({ message: "A valid non-negative service price is required." });
                }
                updates.servicePrice = parsedPrice;
            }
        }
        const service =
            await Service.findByIdAndUpdate(

                id,

                updates,

                {

                    new: true,
                    runValidators: true

                }

            );


        if (service) {

            const populated = await Service.findById(service._id).populate("guestId").populate("roomId");
            res.send(populated);

        } else {

            res.status(404).json({ message: "Service Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const deleteService = async (req, res) => {

    try {

        const { id } = req.params;


        const current = await Service.findById(id);
        if (!current || (req.user?.role === "guest" && current.guestId.toString() !== req.user.guestId)) return res.status(404).json({ message: "Service Not Found" });
        const service = await Service.findByIdAndDelete(id);


        if (service) {

            res.send({

                successMessage:
                    "Service Deleted Successfully"

            });

        } else {

            res.status(404).json({ message: "Service Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const updateServiceStatus = async (req, res) => {

    try {

        const { id } = req.params;

        const { serviceStatus } = req.body;

        if (req.user?.role === "guest") {
            return res.status(403).json({ message: "You do not have permission to perform this action." });
        }

        const service =
            await Service.findByIdAndUpdate(

                id,

                {

                    serviceStatus

                },

                {

                    new: true,
                    runValidators: true

                }

            );


        if (service) {

            const populated = await Service.findById(service._id).populate("guestId").populate("roomId");
            res.send(populated);

        } else {

            res.status(404).json({ message: "Service Not Found" });

        }


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};

 
export const filterServices = async (req, res) => {

    try {

        const {
            serviceType,
            serviceStatus
        } = req.body;


        let filter = req.user?.role === "guest" ? { guestId: req.user.guestId } : {};


        if (serviceType) {

            filter.serviceType =
                serviceType;

        }


        if (serviceStatus) {

            filter.serviceStatus =
                serviceStatus;

        }


        const services =
            await Service.find(filter)
                .populate("guestId")
                .populate("roomId");


        res.send(services);


    } catch (error) {

        console.log(error);

        res.status(500).json({ message: error.message || "An unexpected server error occurred." });

    }

};
