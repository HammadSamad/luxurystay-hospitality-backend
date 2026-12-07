// Simple concurrent load test against the running API. No dependencies — uses
// global fetch (Node 18+). Default target is the public room-availability list.
//   node Scripts/loadtest.mjs                     # 200 requests, 20 concurrent
//   node Scripts/loadtest.mjs --url /api/room/viewRoom --requests 500 --concurrency 25
const TARGET = process.env.LOADTEST_URL || `${process.env.LOADTEST_BASE || "http://localhost:3000"}/api/room/viewRoom`;
const REQUESTS = Number(process.env.LOADTEST_REQUESTS || 200);
const CONCURRENCY = Number(process.env.LOADTEST_CONCURRENCY || 20);

function arg(name) {
    const i = process.argv.indexOf(`--${name}`);
    return i > -1 ? process.argv[i + 1] : undefined;
}

async function one() {
    const start = process.hrtime.bigint();
    try {
        const res = await fetch(TARGET);
        await res.text();
        return { ok: res.ok, ms: Number(process.hrtime.bigint() - start) / 1e6 };
    } catch {
        return { ok: false, ms: Number(process.hrtime.bigint() - start) / 1e6 };
    }
}

async function main() {
    const requests = Number(arg("requests") || REQUESTS);
    const concurrency = Number(arg("concurrency") || CONCURRENCY);
    console.log(`Load test: ${requests} requests, ${concurrency} concurrent → ${TARGET}`);

    const results = [];
    let cursor = 0;
    const worker = async () => {
        while (cursor < requests) {
            const i = cursor; cursor += 1;
            results[i] = await one();
        }
    };
    const started = Date.now();
    await Promise.all(Array.from({ length: concurrency }, worker));
    const wallMs = Date.now() - started;

    const ok = results.filter((r) => r.ok).length;
    const failed = requests - ok;
    const lats = results.filter((r) => r.ok).map((r) => r.ms).sort((a, b) => a - b);
    const pct = (p) => lats.length ? lats[Math.min(lats.length - 1, Math.floor((p / 100) * lats.length))].toFixed(1) : "0";
    const mean = lats.length ? (lats.reduce((s, v) => s + v, 0) / lats.length).toFixed(1) : "0";

    console.log(`Completed in ${wallMs} ms` + (concurrency > 1 ? ` (~${concurrency} workers)` : ""));
    console.log(`Success: ${ok}/${requests} (${((ok / requests) * 100).toFixed(1)}%)${failed ? `  failed: ${failed}` : ""}`);
    console.log(`Latency (successful): avg ${mean} ms  p50 ${pct(50)} ms  p90 ${pct(90)} ms  p95 ${pct(95)} ms  max ${pct(100)} ms`);
    if (failed) process.exitCode = 1;
}

main().catch((err) => { console.error(err.message); process.exitCode = 1; });