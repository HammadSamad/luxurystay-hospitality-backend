// Shared pagination support for list endpoints.
// All endpoints return consistent paginated shape: { data, pagination }.
// Pagination params (page, limit, pageSize) control page size and offset.

export function parsePagination(req, { defaultLimit = 50, maxLimit = 200 } = {}) {
    const rawLimitValue = req.query.limit ?? req.query.pageSize;
    const rawPage = Number.parseInt(req.query.page, 10);
    const rawLimit = Number.parseInt(rawLimitValue, 10);
    const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, maxLimit) : defaultLimit;
    return { page, limit, skip: (page - 1) * limit };
}

// Paginates an already-resolved array. Kept as an array-based helper so
// controllers that must post-process results (populate, filter, map) still get
// consistent output without duplicating the pagination logic.
export function paginateResult(items, { page, limit }) {
    const total = items.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    return { data: items.slice((page - 1) * limit, page * limit), pagination: { page, limit, total, totalPages } };
}

// Query-level helper for the common pattern: `Model.find(filter)` plus sort and
// populate. Always returns paginated shape: { data, pagination }.
export async function paginateQuery(model, query, req, { sort, populate, options = {}, defaultLimit, maxLimit } = {}) {
    const { page, limit, skip } = parsePagination(req, { defaultLimit, maxLimit });
    const q = req.query || {};
    // `countDocuments` is only meaningful when the caller is actually paginating,
    // i.e. it asked for a specific page/size. Bulk list loads (the dashboard
    // bootstrap fetches every module at once and renders with client-side
    // pagination) never send those params and never read `pagination.total`, so
    // we skip the extra count round-trip entirely and report a null total.
    const wantsCount = q.page !== undefined || q.limit !== undefined || q.pageSize !== undefined;
    const dataPromise = model.find(query, options).sort(sort).skip(skip).limit(limit).populate(populate);
    if (!wantsCount) {
        const data = await dataPromise;
        return { data, pagination: { page, limit, total: null, totalPages: 1 } };
    }
    // When a count is requested, dispatch it alongside the page query so the two
    // Atlas round-trips overlap instead of serialising (the old code paid a full
    // network round-trip twice).
    const [total, data] = await Promise.all([model.countDocuments(query), dataPromise]);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    return { data, pagination: { page, limit, total, totalPages } };
}