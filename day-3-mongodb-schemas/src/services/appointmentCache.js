const { getRedisClient } = require('../config/redis');

const DEFAULT_TTL_SECONDS = 60;

function getTtlSeconds(value = process.env.REDIS_CACHE_TTL_SECONDS) {
  if (value === undefined || value === '') {
    return DEFAULT_TTL_SECONDS;
  }

  const ttlSeconds = Number(value);
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 1) {
    throw new Error('REDIS_CACHE_TTL_SECONDS must be a positive whole number');
  }
  return ttlSeconds;
}

function createAppointmentCache({
  getClient = getRedisClient,
  ttlSeconds = getTtlSeconds(),
  logger = console
} = {}) {
  function keyFor(patientId) {
    return `appointments:patient:${patientId}`;
  }

  return {
    async get(patientId) {
      try {
        const client = await getClient();
        if (!client || !client.isReady) {
          return null;
        }

        const cached = await client.get(keyFor(patientId));
        if (cached === null) {
          logger.info('[cache] appointment list miss');
          return null;
        }

        try {
          const appointments = JSON.parse(cached);
          logger.info('[cache] appointment list hit');
          return appointments;
        } catch {
          logger.warn('[cache] invalid appointment cache entry; reading from MongoDB');
          await client.del(keyFor(patientId));
          return null;
        }
      } catch {
        logger.warn('[cache] appointment cache read failed; reading from MongoDB');
        return null;
      }
    },

    async set(patientId, appointments) {
      try {
        const client = await getClient();
        if (client && client.isReady) {
          await client.set(keyFor(patientId), JSON.stringify(appointments), { EX: ttlSeconds });
        }
      } catch {
        logger.warn('[cache] appointment cache write failed; serving MongoDB result');
      }
    },

    async invalidate(patientId) {
      try {
        const client = await getClient();
        if (client && client.isReady) {
          await client.del(keyFor(patientId));
        }
      } catch {
        logger.warn('[cache] appointment cache invalidation failed; entry will expire by TTL');
      }
    }
  };
}

module.exports = {
  DEFAULT_TTL_SECONDS,
  createAppointmentCache,
  appointmentCache: createAppointmentCache()
};
