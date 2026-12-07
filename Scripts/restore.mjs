import "dotenv/config";
import mongoose from "mongoose";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";

/* Restore a JSON backup directory (see backup.mjs) into the database.
   Supports both .json and .json.gz files.
   Usage:
     node Scripts/restore.mjs                     # newest backup, upsert
     node Scripts/restore.mjs --latest
     node Scripts/restore.mjs --backup <dir>
     node Scripts/restore.mjs --collection guests  # single collection
     node Scripts/restore.mjs --drop                # wipe target collections first

   Restoring replaces the target collection: with --drop existing documents are
   removed before import; without it, upserts merge by _id. */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backupsRoot = process.env.BACKUP_DIR || path.join(root, "Backups");

function arg(name) {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 ? process.argv[i + 1] : undefined;
}

/* Map each collection name to its Mongoose model. JSON backups store ObjectIds
   and Dates as plain strings, so importing them raw leaves string _ids that no
   findById()/find() query can ever match (and string dates that break range
   queries). Casting through the model restores the schema's BSON types. */
async function loadModels() {
    const modelsDir = path.join(root, "Models");
    const entries = await readdir(modelsDir);
    const byName = new Map();
    for (const entry of entries.filter((f) => f.endsWith(".mjs"))) {
        const mod = await import(pathToFileURL(path.join(modelsDir, entry)).href);
        const model = mod.default;
        if (model && model.modelName) byName.set(model.collection.name, model);
    }
    return byName;
}

/* Cast every document through its model. Casted values (ObjectId/Date/Number)
   overwrite the raw strings, while any field the schema does not know about is
   preserved because the raw document is spread underneath the casted object. */
function castDocuments(model, docs) {
    if (!model || !docs.length) return docs;
    let failed = 0;
    const casted = docs.map((doc) => {
        try {
            return { ...doc, ...new model(doc).toObject() };
        } catch {
            failed += 1;
            return doc;
        }
    });
    if (failed) console.warn(`  ! ${failed} document(s) could not be cast and were imported unchanged.`);
    return casted;
}

async function main() {
    const mongoUri = process.env.MONGODB_URI;
    if (!mongoUri) throw new Error("MONGODB_URI is required. Add it to the .env file.");

    const backupDir = arg("backup");
    let dir = backupDir ? path.resolve(backupDir) : null;
    if (!dir) {
        const names = (await readdir(backupsRoot, { withFileTypes: true }))
            .filter((e) => e.isDirectory())
            .map((e) => e.name)
            .sort();
        if (names.length) dir = path.join(backupsRoot, names[names.length - 1]);
    }
    if (!dir) throw new Error(`No backups found in ${backupsRoot}. Run backup.mjs first.`);

    const only = arg("collection");
    const drop = process.argv.includes("--drop");
    const files = (await readdir(dir)).filter((f) => (f.endsWith(".json") || f.endsWith(".json.gz")) && (!only || f.startsWith(`${only}.`)));
    if (!files.length) throw new Error(`No collection files to restore from ${dir}${only ? ` for ${only}` : ""}.`);

    await mongoose.connect(mongoUri);
    const db = mongoose.connection.db;
    const modelsByName = await loadModels();
    const applied = [];
    for (const file of files) {
        const name = file.replace(/\.json(\.gz)?$/, "");
        const filePath = path.join(dir, file);
        let docs;
        if (file.endsWith(".gz")) {
            const compressed = await readFile(filePath);
            docs = JSON.parse(gunzipSync(compressed).toString("utf8"));
        } else {
            docs = JSON.parse(await readFile(filePath, "utf8"));
        }
        docs = castDocuments(modelsByName.get(name), docs);
        if (drop && docs.length) await db.collection(name).deleteMany({});
        if (docs.length) {
            const ops = docs.map((doc) => ({ updateOne: { filter: { _id: doc._id }, update: { $set: doc }, upsert: true } }));
            await db.collection(name).bulkWrite(ops, { ordered: false });
        }
        applied.push(`${name}: ${docs.length} documents (${drop ? "replaced" : "upserted"})`);
    }
    console.log(`Restored from ${dir}`);
    console.log(applied.map((s) => `  ${s}`).join("\n"));
    await mongoose.disconnect();
}

main().catch((err) => { console.error(err.message); process.exit(1); });