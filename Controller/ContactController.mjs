import Contact from "../Models/Contact.mjs";
import { notifyRole } from "../Utils/notifications.mjs";
import { paginateQuery } from "../Utils/paginate.mjs";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// SUBMIT A CONTACT MESSAGE (public — no login required). A separate Contact
// collection (not Feedback) keeps concierge enquiries apart from reviews.
export const submitContact = async (req, res) => {
    try {
        const { name, email, phone, subject, message } = req.body;
        if (!name || String(name).trim().length < 2) return res.status(400).json({ message: "Please provide your name." });
        if (!email || !EMAIL_RE.test(String(email))) return res.status(400).json({ message: "Please provide a valid email address." });
        if (!message || String(message).trim().length < 10) return res.status(400).json({ message: "Your message is too short — please include a few more details." });

        const contact = await Contact.create({
            name: String(name).trim().slice(0, 80),
            email: String(email).trim().toLowerCase(),
            phone: String(phone || "").trim().slice(0, 40),
            subject: String(subject || "").trim().slice(0, 120),
            message: String(message).trim()
        });

        const detail = {
            title: "Website contact message",
            message: `${contact.name} (${contact.email}) wrote${contact.subject ? ` about ${contact.subject}:` : ":"} ${contact.message.slice(0, 140)}`,
            notificationType: "other"
        };
        await notifyRole(req, "admin", detail);
        await notifyRole(req, "manager", detail);
        await notifyRole(req, "receptionist", detail);

        const io = req.app.get("io");
        io?.to("role:manager").emit("contact:created", contact.toObject());
        io?.to("role:receptionist").emit("contact:created", contact.toObject());

        return res.status(201).json({ message: "Thank you — your message has reached our concierge.", id: contact._id });
    } catch (error) {
        console.log("Contact Message Error:", error);
        return res.status(500).json({ message: error.message || "Your message could not be sent. Please try again later." });
    }
};

// GET ALL CONTACT MESSAGES (staff)
export const getContacts = async (req, res) => {
    try {
        const contacts = await paginateQuery(Contact, {}, req, { sort: { contactDate: -1 } });

        return res.status(200).json(contacts);
    } catch (error) {
        console.log("Get Contact Messages Error:", error);
        return res.status(500).json({ message: error.message || "An unexpected server error occurred." });
    }
};

// GET CONTACT MESSAGE BY ID
export const getContactById = async (req, res) => {
    try {
        const { id } = req.params;

        const contact = await Contact.findById(id);

        if (!contact) {
            return res.status(404).json({ message: "Contact message Not Found" });
        }

        return res.status(200).json(contact);
    } catch (error) {
        console.log("Get Contact Message By ID Error:", error);
        return res.status(500).json({ message: error.message || "An unexpected server error occurred." });
    }
};

// UPDATE CONTACT MESSAGE — status transitions, reply, or sender detail edits
export const updateContact = async (req, res) => {
    try {
        const { id } = req.params;

        const {
            name,
            email,
            phone,
            subject,
            status,
            reply,
            repliedAt
        } = req.body;

        const existing = await Contact.findById(id);
        if (!existing) return res.status(404).json({ message: "Contact message Not Found" });

        const updates = {};
        if (name !== undefined) updates.name = String(name).trim().slice(0, 80);
        if (email !== undefined) updates.email = String(email).trim().toLowerCase();
        if (phone !== undefined) updates.phone = String(phone).trim().slice(0, 40);
        if (subject !== undefined) updates.subject = String(subject).trim().slice(0, 120);
        if (status !== undefined) updates.status = status;
        if (reply !== undefined) updates.reply = String(reply).trim().slice(0, 2000);
        if (repliedAt !== undefined) updates.repliedAt = String(repliedAt).slice(0, 24);

        const contact = await Contact.findByIdAndUpdate(
            id,
            updates,
            {
                new: true,
                runValidators: true
            }
        );

        if (!contact) {
            return res.status(404).json({ message: "Contact message Not Found" });
        }

        return res.status(200).json(contact);
    } catch (error) {
        console.log("Update Contact Message Error:", error);
        return res.status(500).json({ message: error.message || "An unexpected server error occurred." });
    }
};

// DELETE CONTACT MESSAGE
export const deleteContact = async (req, res) => {
    try {
        const { id } = req.params;

        const contact = await Contact.findByIdAndDelete(id);

        if (!contact) {
            return res.status(404).json({ message: "Contact message Not Found" });
        }

        return res.status(200).json({
            successMessage: "Contact message Deleted Successfully"
        });
    } catch (error) {
        console.log("Delete Contact Message Error:", error);
        return res.status(500).json({ message: error.message || "An unexpected server error occurred." });
    }
};