require('dotenv').config();
const mongoose = require('mongoose');
const app = require('./app');
const connectDatabase = require('./config/database');
const { disconnectRedis } = require('./config/redis');
const { getJwtSecret } = require('./services/authService');

async function startServer() {
  getJwtSecret();
  await connectDatabase();

  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be a valid TCP port');
  }

  const server = app.listen(port, () => {
    console.log(`Clinic API listening on port ${port}`);
  });

  async function shutdown() {
    server.close(async () => {
      await Promise.all([mongoose.disconnect(), disconnectRedis()]);
    });
  }

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

startServer().catch(() => {
  console.error('Unable to start the clinic API. Check server configuration and database availability.');
  process.exitCode = 1;
});
