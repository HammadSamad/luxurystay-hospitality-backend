import os from "node:os";
import process from "node:process";

/* Lightweight health monitor: polls the running server's /health endpoint and
   prints latency percentiles plus basic process/system stats. Used for the
   NFR "monitoring" requirement — run periodically (e.g. via cron) or manually. */
const URL = process.env.MONITOR_URL || "http://localhost:3000/health";
const SAMPLES = Number(process.env.MONITOR_SAMPLES || 10);

async function main() {
    const latencies = [];
    let ok = 0;
    let failed = 0;
    for (let i = 0; i < SAMPLES; i += 1) {
        const start = process.hrtime.bigint();
        try {
            const response = await fetch(URL);
            const took = Number(process.hrtime.bigint() - start) / 1e6;
            latencies.push(took);
            if (response.ok) ok += 1; else failed += 1;
        } catch {
            failed += 1;
            latencies.push(Number(process.hrtime.bigint() - start) / 1e6);
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
    }

    const sorted = [...latencies].sort((a, b) => a - b);
    const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))].toFixed(1);
    const avg = (sorted.reduce((s, v) => s + v, 0) / Math.max(1, sorted.length)).toFixed(1);

    const mem = process.memoryUsage();
    console.log(`Server health:   ${failed ? (ok ? "degraded" : "DOWN") : "OK"}  (${ok}/${SAMPLES} healthy)`);
    console.log(`Response time:   avg ${avg} ms  p50 ${pct(50)} ms  p95 ${pct(95)} ms  max ${sorted[sorted.length - 1].toFixed(1)} ms`);
    console.log(`App uptime:      ${Math.floor(process.uptime())}s (monitor)  Node ${process.version}`);
    console.log(`Process memory:  rss ${(mem.rss / 1048576).toFixed(1)} MB  heap ${(mem.heapUsed / 1048576).toFixed(1)} MB`);
    console.log(`System:          ${os.release()}  ${os.cpus().length} cores  load ${os.loadavg().map((l) => l.toFixed(2)).join(" / ")}`);
    if (failed >= SAMPLES) process.exitCode = 1;
}

main().catch((err) => { console.error(err.message); process.exitCode = 1; });