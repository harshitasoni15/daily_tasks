import express from "express";
import { createApplicationHandlers } from "./applicationHandlers.js";
import { createAuthenticate, createAuthHandlers, requireJwtSecret } from "./auth.js";
import { createMemoryStore } from "./store.js";
import { HttpError } from "./validation.js";

export function createApp({
  jwtSecret = process.env.JWT_SECRET,
  jwtExpiresIn = process.env.JWT_EXPIRES_IN || "1h",
  store = createMemoryStore(),
} = {}) {
  const secret = requireJwtSecret(jwtSecret);
  const app = express();
  const auth = createAuthHandlers({ store, jwtSecret: secret, expiresIn: jwtExpiresIn });
  const applications = createApplicationHandlers(store);
  const authenticate = createAuthenticate(secret);

  app.disable("x-powered-by");
  app.use(express.json({ limit: "16kb", strict: true }));
  app.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    res.set("X-Content-Type-Options", "nosniff");
    return next();
  });

  app.post("/api/auth/register", auth.register);
  app.post("/api/auth/login", auth.login);
  app.get("/api/applications", authenticate, applications.list);
  app.post("/api/applications", authenticate, applications.create);
  app.get("/api/applications/:id", authenticate, applications.get);
  app.patch("/api/applications/:id", authenticate, applications.update);
  app.delete("/api/applications/:id", authenticate, applications.remove);

  app.use((_req, res) => {
    res.status(404).json({ success: false, message: "Route not found" });
  });

  app.use((error, _req, res, _next) => {
    if (error instanceof HttpError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    if (error?.type === "entity.parse.failed" || error?.type === "entity.too.large") {
      const status = error.type === "entity.too.large" ? 413 : 400;
      return res.status(status).json({
        success: false,
        message: status === 413 ? "Request body is too large" : "Invalid JSON request body",
      });
    }
    return res.status(500).json({ success: false, message: "Internal server error" });
  });

  app.locals.store = store;
  return app;
}
