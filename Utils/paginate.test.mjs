import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parsePagination, paginateResult, paginateQuery } from "./paginate.mjs";

const makeReq = (query = {}) => ({ query });

const fakeModel = ({ docs = [], total = 0, delayMs = 0 } = {}) => {
    const calls = [];
    const wait = () => delayMs > 0 ? new Promise((r) => setTimeout(r, delayMs)) : Promise.resolve();
    return {
        calls,
        countDocuments: async (q) => { calls.push("count"); await wait(); return total; },
        find: () => {
            const chain = {
                sort() { return chain; },
                skip() { return chain; },
                limit() { return chain; },
                async populate() { calls.push("find"); await wait(); return docs; },
            };
            return chain;
        },
    };
};

describe("parsePagination", () => {
    it("defaults to page 1 and the supplied limit", () => {
        assert.deepEqual(parsePagination(makeReq(), { defaultLimit: 25 }), { page: 1, limit: 25, skip: 0 });
    });
    it("clamps to maxLimit and parses page/limit", () => {
        assert.deepEqual(parsePagination(makeReq({ page: "3", limit: "500" }), { maxLimit: 200 }), { page: 3, limit: 200, skip: 400 });
    });
    it("falls back on invalid input", () => {
        assert.deepEqual(parsePagination(makeReq({ page: "-1", pageSize: "abc" }), { defaultLimit: 50 }), { page: 1, limit: 50, skip: 0 });
    });
});

describe("paginateResult", () => {
    it("slices the requested page and reports totals", () => {
        const items = Array.from({ length: 7 }, (_, i) => i);
        assert.deepEqual(paginateResult(items, { page: 2, limit: 3 }), {
            data: [3, 4, 5],
            pagination: { page: 2, limit: 3, total: 7, totalPages: 3 },
        });
    });
});

describe("paginateQuery", () => {
    it("skips the count query when the caller is not paginating", async () => {
        const model = fakeModel({ docs: [{ _id: "a" }], total: 99 });
        const result = await paginateQuery(model, {}, makeReq(), {});
        assert.deepEqual(model.calls, ["find"]);
        assert.deepEqual(result, { data: [{ _id: "a" }], pagination: { page: 1, limit: 50, total: null, totalPages: 1 } });
    });

    it("computes the count when a page/size is supplied", async () => {
        const model = fakeModel({ docs: [{ _id: "a" }], total: 1 });
        const result = await paginateQuery(model, {}, makeReq({ page: "1" }), {});
        assert.deepEqual(model.calls.sort(), ["count", "find"]);
        assert.deepEqual(result, { data: [{ _id: "a" }], pagination: { page: 1, limit: 50, total: 1, totalPages: 1 } });
    });

    it("runs count and find concurrently when counting", async () => {
        const model = fakeModel({ docs: [{ _id: "a" }], total: 1, delayMs: 60 });
        const started = Date.now();
        await paginateQuery(model, {}, makeReq({ page: "1" }), {});
        const elapsed = Date.now() - started;
        // Serial would be >=120ms; concurrent should stay close to one 60ms wait.
        assert.ok(elapsed < 110, `expected concurrent (<110ms), took ${elapsed}ms`);
    });

    it("applies page offset to skip", async () => {
        const model = fakeModel({ docs: [], total: 100 });
        const result = await paginateQuery(model, {}, makeReq({ page: "3", limit: "10" }), {});
        assert.equal(result.pagination.page, 3);
        assert.equal(result.pagination.totalPages, 10);
    });
});
