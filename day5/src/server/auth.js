import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { HttpError, validateCredentials } from "./validation.js";

const ISSUER = "job-application-tracker";
const AUDIENCE = "job-application-tracker-api";
const SALT_ROUNDS = 12;

export function requireJwtSecret(secret) {
  if (typeof secret !== "string" || secret.length < 32) {
    throw new Error("JWT_SECRET must be configured with at least 32 characters");
  }
  return secret;
}

function publicUser(user) {
  return { id: user.id, email: user.email };
}

export function createAuthHandlers({ store, jwtSecret, expiresIn = "1h" }) {
  const secret = requireJwtSecret(jwtSecret);

  return {
    async register(req, res) {
      const { email, password } = validateCredentials(req.body, true);
      if (store.findUserByEmail(email)) {
        throw new HttpError(409, "An account with this email already exists");
      }

      const user = store.createUser({
        email,
        passwordHash: await bcrypt.hash(password, SALT_ROUNDS),
      });
      if (!user) {
        throw new HttpError(409, "An account with this email already exists");
      }
      return res.status(201).json({
        success: true,
        data: { user: publicUser(user) },
      });
    },

    async login(req, res) {
      const { email, password } = validateCredentials(req.body);
      const user = store.findUserByEmail(email);
      if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
        throw new HttpError(401, "Invalid email or password");
      }

      const token = jwt.sign({}, secret, {
        algorithm: "HS256",
        subject: user.id,
        issuer: ISSUER,
        audience: AUDIENCE,
        expiresIn,
      });
      return res.status(200).json({
        success: true,
        data: { user: publicUser(user), token, expiresIn },
      });
    },
  };
}

export function createAuthenticate(jwtSecret) {
  const secret = requireJwtSecret(jwtSecret);

  return function authenticate(req, res, next) {
    const match = req.get("authorization")?.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }

    try {
      const payload = jwt.verify(match[1], secret, {
        algorithms: ["HS256"],
        issuer: ISSUER,
        audience: AUDIENCE,
      });
      if (typeof payload.sub !== "string" || !payload.sub) {
        return res.status(401).json({ success: false, message: "Invalid or expired token" });
      }
      req.user = { id: payload.sub };
      return next();
    } catch {
      return res.status(401).json({ success: false, message: "Invalid or expired token" });
    }
  };
}
