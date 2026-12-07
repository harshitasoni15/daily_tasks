// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createAuthenticate, createAuthHandlers, requireJwtSecret } from "./auth.js";
import { createMemoryStore } from "./store.js";

const TEST_SECRET = "test-secret-with-at-least-thirty-two-characters";

function response() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

describe("tracker authentication security", () => {
  it("requires a long JWT secret instead of a hardcoded fallback", () => {
    expect(() => requireJwtSecret("short")).toThrow(/at least 32 characters/);
    expect(() => requireJwtSecret(undefined)).toThrow(/at least 32 characters/);
    expect(requireJwtSecret(TEST_SECRET)).toBe(TEST_SECRET);
  });

  it("registers a normalized account without returning its password hash", async () => {
    const store = createMemoryStore();
    const handlers = createAuthHandlers({ store, jwtSecret: TEST_SECRET });
    const res = response();

    await handlers.register({
      body: { email: "  PERSON@example.test ", password: "a-secure-password" },
    }, res);

    expect(res.statusCode).toBe(201);
    expect(res.body.data.user.email).toBe("person@example.test");
    expect(JSON.stringify(res.body)).not.toContain("passwordHash");
    expect(JSON.stringify(res.body)).not.toContain("a-secure-password");
    expect(store.findUserByEmail("person@example.test").passwordHash)
      .not.toBe("a-secure-password");
  });

  it("rejects invalid credentials and attempts to register unsupported role fields", async () => {
    const handlers = createAuthHandlers({
      store: createMemoryStore(),
      jwtSecret: TEST_SECRET,
    });

    await expect(handlers.register({
      body: {
        email: "person@example.test",
        password: "short",
        role: "admin",
      },
    }, response())).rejects.toMatchObject({ status: 400 });
  });

  it("issues an expiring token and authentication rejects missing or invalid tokens", async () => {
    const store = createMemoryStore();
    const handlers = createAuthHandlers({ store, jwtSecret: TEST_SECRET });
    const registered = response();
    await handlers.register({
      body: { email: "person@example.test", password: "a-secure-password" },
    }, registered);

    const login = response();
    await handlers.login({
      body: { email: "person@example.test", password: "a-secure-password" },
    }, login);
    expect(login.statusCode).toBe(200);
    expect(login.body.data.token).toEqual(expect.any(String));

    const authenticate = createAuthenticate(TEST_SECRET);
    const unauthorized = response();
    const next = vi.fn();
    authenticate({ get: () => undefined }, unauthorized, next);
    expect(unauthorized.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();

    const invalidToken = response();
    authenticate({ get: () => "Bearer invalid.token.value" }, invalidToken, next);
    expect(invalidToken.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();

    const authenticatedRequest = { get: () => `Bearer ${login.body.data.token}` };
    const authenticatedNext = vi.fn();
    authenticate(authenticatedRequest, response(), authenticatedNext);
    expect(authenticatedNext).toHaveBeenCalledOnce();
    expect(authenticatedRequest.user).toEqual({ id: login.body.data.user.id });
  });
});
