import Redis from "ioredis";

let redisClient = null;
let redisPubClient = null;
let redisSubClient = null;
let isRedisAvailable = false;

export const initRedis = () => {
    const redisUrl = process.env.REDIS_URL || "redis://localhost:6379";
    const enableRedis = process.env.ENABLE_REDIS === "true";

    if (!enableRedis) {
        console.log("Redis disabled (set ENABLE_REDIS=true to enable)");
        return null;
    }

    try {
        // Main client for caching/sessions
        redisClient = new Redis(redisUrl, {
            maxRetriesPerRequest: 3,
            retryStrategy: (times) => {
                if (times > 3) return null;
                return Math.min(times * 200, 2000);
            },
            lazyConnect: true,
        });

        // Pub/Sub clients for Socket.io Redis adapter
        redisPubClient = new Redis(redisUrl, { lazyConnect: true });
        redisSubClient = new Redis(redisUrl, { lazyConnect: true });

        const clients = [redisClient, redisPubClient, redisSubClient];

        clients.forEach((client, i) => {
            client.on("connect", () => {
                isRedisAvailable = true;
                console.log(`Redis ${i === 0 ? "main" : i === 1 ? "pub" : "sub"} connected`);
            });
            client.on("error", (err) => {
                console.warn(`Redis ${i === 0 ? "main" : i === 1 ? "pub" : "sub"} error:`, err.message);
            });
            client.on("close", () => {
                console.warn(`Redis ${i === 0 ? "main" : i === 1 ? "pub" : "sub"} connection closed`);
            });
        });

        Promise.all(clients.map((c) => c.connect())).catch(() => {
            isRedisAvailable = false;
            console.warn("Redis initial connection failed, continuing without cache");
        });

        return redisClient;
    } catch (err) {
        console.warn("Redis initialization failed:", err.message);
        return null;
    }
};

export const getRedis = () => redisClient;
export const getRedisPub = () => redisPubClient;
export const getRedisSub = () => redisSubClient;

export const isRedisReady = () => isRedisAvailable && redisClient?.status === "ready";

// ... rest of the file unchanged
export const cacheGet = async (key) => {
    if (!isRedisReady()) return null;
    try {
        const value = await redisClient.get(key);
        return value ? JSON.parse(value) : null;
    } catch {
        return null;
    }
};

export const cacheSet = async (key, value, ttlSeconds = 300) => {
    if (!isRedisReady()) return false;
    try {
        await redisClient.setex(key, ttlSeconds, JSON.stringify(value));
        return true;
    } catch {
        return false;
    }
};

export const cacheDel = async (key) => {
    if (!isRedisReady()) return false;
    try {
        await redisClient.del(key);
        return true;
    } catch {
        return false;
    }
};

export const cacheDelPattern = async (pattern) => {
    if (!isRedisReady()) return false;
    try {
        const keys = await redisClient.keys(pattern);
        if (keys.length > 0) await redisClient.del(...keys);
        return true;
    } catch {
        return false;
    }
};

export const getSession = async (sessionId) => {
    return cacheGet(`session:${sessionId}`);
};

export const setSession = async (sessionId, data, ttlSeconds = 86400) => {
    return cacheSet(`session:${sessionId}`, data, ttlSeconds);
};

export const delSession = async (sessionId) => {
    return cacheDel(`session:${sessionId}`);
};