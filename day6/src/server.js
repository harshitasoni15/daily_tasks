require('dotenv').config();
const http = require('http');
const { Server } = require('socket.io');
const app = require('./app');
const connectDatabase = require('./config/database');
const { getJwtSecret } = require('./utils/token');
const { attachAttemptRealtime } = require('./realtime/attemptRealtime');

const port = Number(process.env.PORT) || 3000;
const server = http.createServer(app);
const io = new Server(server);

async function start() {
  const jwtSecret = getJwtSecret();
  attachAttemptRealtime(io, { jwtSecret });
  await connectDatabase();
  server.listen(port, () => {
    console.log(`Online exam API listening on port ${port}`);
  });
}

start().catch((error) => {
  console.error(`Unable to start online exam API: ${error.name || 'Error'}`);
  io.close();
  process.exitCode = 1;
});

