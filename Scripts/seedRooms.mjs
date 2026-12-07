import "dotenv/config";
import { connectDatabase } from "../Connection.mjs";
import Room from "../Models/Rooms.mjs";
import mongoose from "mongoose";

const U = (id, w = 900, q = 72) =>
  `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${w}&q=${q}`;

/* [roomNumber, floor, roomType, price, maxGuests, primaryImageId, secondaryImageId] */
const INVENTORY = [
  // Upgrades to rooms added before seeding
  [22, 1, "Garden Deluxe", 320, 2, "1611892440504-42a792e24d32", "1571003123894-1f0594d2b5d9"],
  [124, 2, "Conservatory Junior Suite", 440, 3, "1631049307264-da0ec9d70304", "1584132967334-10e028bd69f7"],
  // Garden Deluxe
  [101, 1, "Garden Deluxe", 320, 2, "1611892440504-42a792e24d32", "1571003123894-1f0594d2b5d9"],
  [102, 1, "Garden Deluxe", 320, 2, "1611892440504-42a792e24d32", "1571003123894-1f0594d2b5d9"],
  [103, 1, "Garden Deluxe", 320, 2, "1611892440504-42a792e24d32", "1571003123894-1f0594d2b5d9"],
  // Conservatory Junior Suite
  [201, 2, "Conservatory Junior Suite", 440, 3, "1631049307264-da0ec9d70304", "1584132967334-10e028bd69f7"],
  [202, 2, "Conservatory Junior Suite", 440, 3, "1631049307264-da0ec9d70304", "1584132967334-10e028bd69f7"],
  [203, 2, "Conservatory Junior Suite", 440, 3, "1631049307264-da0ec9d70304", "1584132967334-10e028bd69f7"],
  // Poolside Cabana
  [301, 3, "Poolside Cabana", 380, 2, "1590490360182-c33d57733427", "1540541338287-41700207dee6"],
  [302, 3, "Poolside Cabana", 380, 2, "1590490360182-c33d57733427", "1540541338287-41700207dee6"],
  // Palm Court Suite
  [401, 4, "Palm Court Suite", 520, 3, "1631049035182-249067d7618e", "1540555700478-4be289fbecef"],
  [402, 4, "Palm Court Suite", 520, 3, "1631049035182-249067d7618e", "1540555700478-4be289fbecef"],
  [403, 4, "Palm Court Suite", 520, 3, "1631049035182-249067d7618e", "1540555700478-4be289fbecef"],
  // Heritage Suite
  [501, 5, "Heritage Suite", 680, 4, "1566073771259-6a8506099945", "1600607687939-ce8a6c25118c"],
  [502, 5, "Heritage Suite", 680, 4, "1566073771259-6a8506099945", "1600607687939-ce8a6c25118c"],
  // Botanical Penthouse
  [601, 6, "Botanical Penthouse", 950, 4, "1571896349842-33c89424de2d", "1615460549969-36fa19521a4f"],
  [602, 6, "Botanical Penthouse", 950, 4, "1571896349842-33c89424de2d", "1615460549969-36fa19521a4f"],
];

const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

try {
  await connectDatabase();

  let created = 0;
  let updated = 0;
  for (const [roomNumber, floor, roomType, roomPrice, maxGuests, primary, secondary] of INVENTORY) {
    const doc = {
      roomNumber,
      floor,
      roomType,
      roomPrice,
      maxGuests,
      roomStatus: "available",
      images: [
        { url: U(primary), publicId: `seed/${slug(roomType)}` },
        { url: U(secondary, 640), publicId: `seed/${slug(roomType)}-detail` },
      ],
    };
    let existing = await Room.findOne({ roomNumber });
    if (existing) {
      await Room.updateOne({ _id: existing._id }, doc);
      updated += 1;
    } else {
      await Room.create(doc);
      created += 1;
    }
  }

  const byType = await Room.aggregate([{ $group: { _id: "$roomType", count: { $sum: 1 } } }]);
  console.log(`Rooms seeded — created: ${created}, updated: ${updated}`);
  console.log("Inventory by type:", byType.map((r) => `${r._id} (${r.count})`).join(", "));
} catch (error) {
  console.error("Unable to seed rooms:", error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}