const { createClient } = require('redis');

const redisClient = createClient({
  url: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
  socket: {
    connectTimeout: 1000,
    reconnectStrategy: false
  }
});

redisClient.on('error', () => {
  console.warn('Redis client error; appointment caching may be unavailable.');
});

let connectionAttempt;

async function getRedisClient() {
  if (redisClient.isReady) {
    return redisClient;
  }

  if (redisClient.isOpen) {
    return null;
  }

  if (!connectionAttempt) {
    connectionAttempt = redisClient.connect()
      .then(() => redisClient)
      .catch(() => {
        console.warn('Redis connection failed; continuing without appointment caching.');
        return null;
      })
      .finally(() => {
        connectionAttempt = null;
      });
  }

  return connectionAttempt;
}

async function disconnectRedis() {
  if (redisClient.isOpen) {
    await redisClient.quit();
  }
}

module.exports = { getRedisClient, disconnectRedis };
