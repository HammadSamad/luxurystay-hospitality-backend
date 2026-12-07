export function notFound(req, res) {
    return res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
}

export function errorHandler(error, req, res, next) { // eslint-disable-line no-unused-vars
    console.error(error);
    if (error.name === "MulterError") return res.status(400).json({ message: error.message });
    if (error.name === "ValidationError") return res.status(400).json({ message: error.message });
    if (error.code === 11000) return res.status(409).json({ message: "A record with this value already exists." });
    return res.status(error.status || 500).json({ message: error.status ? error.message : "An unexpected server error occurred." });
}
