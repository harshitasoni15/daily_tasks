const {
  DEFAULT_TTL_SECONDS,
  createAppointmentCache
} = require('../src/services/appointmentCache');

function createMemoryRedis() {
  let now = 0;
  const entries = new Map();
  return {
    client: {
      isReady: true,
      get: jest.fn(async (key) => {
        const entry = entries.get(key);
        if (!entry || entry.expiresAt <= now) {
          entries.delete(key);
          return null;
        }
        return entry.value;
      }),
      set: jest.fn(async (key, value, options) => {
        entries.set(key, { value, expiresAt: now + options.EX * 1000 });
      }),
      del: jest.fn(async (key) => entries.delete(key))
    },
    advance(milliseconds) {
      now += milliseconds;
    }
  };
}

describe('patient-scoped appointment cache', () => {
  test('reads from cache on a hit and scopes entries by patient ID', async () => {
    const redis = createMemoryRedis();
    const cache = createAppointmentCache({
      getClient: async () => redis.client,
      logger: { info: jest.fn(), warn: jest.fn() }
    });
    const appointments = [{ doctorName: 'Dr. Example' }];

    await cache.set('patient-a', appointments);

    await expect(cache.get('patient-a')).resolves.toEqual(appointments);
    await expect(cache.get('patient-b')).resolves.toBeNull();
    expect(redis.client.get).toHaveBeenCalledWith('appointments:patient:patient-a');
    expect(redis.client.get).toHaveBeenCalledWith('appointments:patient:patient-b');
  });

  test('sets the configured TTL and treats expired data as a cache miss', async () => {
    const redis = createMemoryRedis();
    const cache = createAppointmentCache({
      getClient: async () => redis.client,
      ttlSeconds: DEFAULT_TTL_SECONDS,
      logger: { info: jest.fn(), warn: jest.fn() }
    });

    await cache.set('patient-a', []);
    expect(redis.client.set).toHaveBeenCalledWith(
      'appointments:patient:patient-a',
      '[]',
      { EX: DEFAULT_TTL_SECONDS }
    );
    redis.advance(DEFAULT_TTL_SECONDS * 1000);
    await expect(cache.get('patient-a')).resolves.toBeNull();
  });

  test('invalidates an entry and gracefully bypasses an unavailable Redis server', async () => {
    const redis = createMemoryRedis();
    const cache = createAppointmentCache({
      getClient: async () => redis.client,
      logger: { info: jest.fn(), warn: jest.fn() }
    });
    await cache.set('patient-a', [{ status: 'pending' }]);
    await cache.invalidate('patient-a');
    await expect(cache.get('patient-a')).resolves.toBeNull();

    const unavailableCache = createAppointmentCache({
      getClient: async () => null,
      logger: { info: jest.fn(), warn: jest.fn() }
    });
    await expect(unavailableCache.get('patient-a')).resolves.toBeNull();
    await expect(unavailableCache.set('patient-a', [])).resolves.toBeUndefined();
    await expect(unavailableCache.invalidate('patient-a')).resolves.toBeUndefined();
  });
});
