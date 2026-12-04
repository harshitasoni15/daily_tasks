require("dotenv").config();

const { createApp } = require("./app");

const port = Number(process.env.PORT) || 3000;
const app = createApp();
const server = app.listen(port, "0.0.0.0", () => {
  console.info(`Exam debugging API listening on http://localhost:${port}`);
  console.info(`Allowed frontend origin: ${process.env.FRONTEND_ORIGIN || "http://localhost:5173"}`);
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${port} is already in use. Stop the identified service or choose another PORT.`);
  } else {
    console.error(`Unable to start API: ${error.message}`);
  }
  process.exitCode = 1;
});
