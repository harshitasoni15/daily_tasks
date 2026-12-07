import "dotenv/config";
import { createApp } from "./app.js";
import { requireJwtSecret } from "./auth.js";

const port = Number(process.env.API_PORT || 3001);

try {
  requireJwtSecret(process.env.JWT_SECRET);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const app = createApp();
app.listen(port, "127.0.0.1", () => {
  console.log(`Job tracker API listening on http://127.0.0.1:${port}`);
});
