import "dotenv/config";
import mongoose from "mongoose";
import { mkdir, writeFile, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

/* JSON backup of every collection with optional compression. Uses its own mongoose connection
   to avoid interfering with the main server's connection. */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backupsRoot = process.env.BACKUP_DIR || path.join(root, "Backups");
const keep = Math.max(1, Number(process.env.BACKUP_KEEP || 7));
const compress = process.env.BACKUP_COMPRESS !== "false"; // Enable compression by default

async function runBackup({ mongoUri, backupsDir, keepCount, useCompression, notify } = {}) {
    const uri = mongoUri || process.env.MONGODB_URI;
    if (!uri) throw new Error("MONGODB_URI is required. Add it to the .env file.");
    const backupDir = backupsDir || process.env.BACKUP_DIR || path.join(root, "Backups");
    const keepNum = keepCount || Math.max(1, Number(process.env.BACKUP_KEEP || 7));
    const useComp = useCompression !== undefined ? useCompression : compress;
    
    // Create a separate connection for backup to avoid interfering with the main server
    const backupConn = mongoose.createConnection(uri);
    
    // Wait for connection to be ready
    await new Promise((resolve, reject) => {
        backupConn.once('open', resolve);
        backupConn.once('error', reject);
    });
    
    const db = backupConn.db;
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const dir = path.join(backupDir, stamp);
    await mkdir(dir, { recursive: true });

    const collections = await db.listCollections().toArray();
    let total = 0;
    const summary = [];
    for (const c of collections) {
        const docs = await db.collection(c.name).find({}).toArray();
        const filePath = path.join(dir, `${c.name}.json${useComp ? ".gz" : ""}`);
        const jsonStr = JSON.stringify(docs, null, 2);
        if (useComp) {
            const gzipped = gzipSync(jsonStr);
            await writeFile(filePath, gzipped);
        } else {
            await writeFile(filePath, jsonStr, "utf8");
        }
        total += docs.length;
        summary.push(`${c.name}: ${docs.length}`);
    }

    console.log(`Backup complete → ${dir}`);
    console.log(`Collections\n${summary.map((s) => `  ${s}`).join("\n")}`);
    console.log(`Total ${total} documents.`);

    const entries = (await readdir(backupDir, { withFileTypes: true }))
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
        .sort();
    while (entries.length > keepNum) {
        const old = entries.shift();
        await rm(path.join(backupDir, old), { recursive: true, force: true });
        console.log(`Pruned old backup ${old}`);
    }
    
    // Note: Do NOT disconnect mongoose here - the main server needs the connection.
    // The backup script creates its own connection which will be garbage collected.
    
    if (notify) {
        notify({ success: true, dir, total, summary });
    }
    
    // Close the backup connection, not the main server's connection
    await backupConn.close();
    
    return { dir, total, summary };
}

async function main() {
    try {
        await runBackup({ notify: ({ success, dir, total }) => {
            if (success) console.log(`✓ Backup successful: ${dir} (${total} docs)`);
        }});
    } catch (err) {
        console.error("Backup failed:", err.message);
        process.exit(1);
    }
}

// Scheduler for automated backups
export function startBackupScheduler(options = {}) {
    const intervalMs = options.intervalMs || Number(process.env.BACKUP_INTERVAL_MS) || 24 * 60 * 60 * 1000; // Default 24 hours
    const runImmediately = options.runImmediately !== false;
    
    if (runImmediately) {
        runBackup(options).catch(err => console.error("Scheduled backup failed:", err.message));
    }
    
    const interval = setInterval(() => {
        runBackup(options).catch(err => console.error("Scheduled backup failed:", err.message));
    }, intervalMs);
    
    console.log(`Backup scheduler started (interval: ${intervalMs}ms)`);
    return interval;
}

export function stopBackupScheduler(interval) {
    if (interval) clearInterval(interval);
}

main().catch((err) => { console.error(err.message); process.exit(1); });