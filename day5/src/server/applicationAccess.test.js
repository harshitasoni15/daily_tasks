// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createApplicationHandlers } from "./applicationHandlers.js";
import { createMemoryStore } from "./store.js";
import { HttpError } from "./validation.js";

const validApplication = {
  company: "Northstar Labs",
  role: "Designer",
  applicationDate: "2026-12-01",
  stage: "Applied",
  followUpDate: "",
  notes: "Interview notes are private.",
};

function response() {
  return {
    statusCode: 200,
    body: undefined,
    ended: false,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
    end() {
      this.ended = true;
      return this;
    },
  };
}

function seedApplication(store, ownerId = "owner-a") {
  return store.createApplication(ownerId, validApplication);
}

describe("application ownership and input validation", () => {
  it("rejects malformed or unsupported fields before storing an application", () => {
    const store = createMemoryStore();
    const handlers = createApplicationHandlers(store);

    expect(() => handlers.create({
      user: { id: "owner-a" },
      body: { ...validApplication, ownerId: "attacker" },
    }, response())).toThrow(HttpError);
    expect(() => handlers.create({
      user: { id: "owner-a" },
      body: { ...validApplication, stage: "Unknown" },
    }, response())).toThrow(HttpError);
    expect(store.listApplications("owner-a")).toEqual([]);
  });

  it("returns no information when another user changes the application ID", () => {
    const store = createMemoryStore();
    const application = seedApplication(store);
    const handlers = createApplicationHandlers(store);
    const res = response();

    expect(() => handlers.get({
      user: { id: "attacker" },
      params: { id: application.id },
    }, res)).toThrow(expect.objectContaining({
      status: 404,
      message: "Application not found",
    }));
    expect(res.body).toBeUndefined();
    expect(store.findApplicationForOwner("owner-a", application.id).notes)
      .toBe(validApplication.notes);
  });

  it("does not allow another user to update or delete an application", () => {
    const store = createMemoryStore();
    const application = seedApplication(store);
    const handlers = createApplicationHandlers(store);
    const attacker = { id: "attacker" };

    expect(() => handlers.update({
      user: attacker,
      params: { id: application.id },
      body: { stage: "Offer" },
    }, response())).toThrow(expect.objectContaining({ status: 404 }));
    expect(() => handlers.remove({
      user: attacker,
      params: { id: application.id },
    }, response())).toThrow(expect.objectContaining({ status: 404 }));
    expect(store.findApplicationForOwner("owner-a", application.id).stage).toBe("Applied");
  });

  it("lists only the authenticated user's applications and omits internal owner IDs", () => {
    const store = createMemoryStore();
    const owned = seedApplication(store, "owner-a");
    seedApplication(store, "owner-b");
    const handlers = createApplicationHandlers(store);
    const res = response();

    handlers.list({ user: { id: "owner-a" } }, res);

    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].id).toBe(owned.id);
    expect(res.body.data[0]).not.toHaveProperty("ownerId");
    expect(JSON.stringify(res.body)).not.toContain("owner-b");
  });

  it("accepts an owned update and delete while returning the correct response statuses", () => {
    const store = createMemoryStore();
    const application = seedApplication(store);
    const handlers = createApplicationHandlers(store);
    const owner = { id: "owner-a" };
    const updateResponse = response();

    handlers.update({
      user: owner,
      params: { id: application.id },
      body: { stage: "Interview" },
    }, updateResponse);
    expect(updateResponse.statusCode).toBe(200);
    expect(updateResponse.body.data.stage).toBe("Interview");

    const deleteResponse = response();
    handlers.remove({ user: owner, params: { id: application.id } }, deleteResponse);
    expect(deleteResponse.statusCode).toBe(204);
    expect(deleteResponse.ended).toBe(true);
    expect(store.findApplicationForOwner("owner-a", application.id)).toBeNull();
  });
});
