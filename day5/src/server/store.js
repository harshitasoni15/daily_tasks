import { randomUUID } from "node:crypto";

function withoutOwnerId(application) {
  const publicApplication = { ...application };
  delete publicApplication.ownerId;
  return publicApplication;
}

export function createMemoryStore() {
  const usersByEmail = new Map();
  const applicationsById = new Map();

  return {
    createUser({ email, passwordHash }) {
      if (usersByEmail.has(email)) {
        return null;
      }
      const user = { id: randomUUID(), email, passwordHash };
      usersByEmail.set(email, user);
      return user;
    },

    findUserByEmail(email) {
      return usersByEmail.get(email) ?? null;
    },

    listApplications(ownerId) {
      return [...applicationsById.values()]
        .filter((application) => application.ownerId === ownerId)
        .map(withoutOwnerId);
    },

    createApplication(ownerId, data) {
      const application = {
        id: randomUUID(),
        ...data,
        ownerId,
        createdAt: new Date().toISOString(),
      };
      applicationsById.set(application.id, application);
      return withoutOwnerId(application);
    },

    findApplicationForOwner(ownerId, applicationId) {
      const application = applicationsById.get(applicationId);
      if (!application || application.ownerId !== ownerId) {
        return null;
      }
      return withoutOwnerId(application);
    },

    updateApplicationForOwner(ownerId, applicationId, updates) {
      const application = applicationsById.get(applicationId);
      if (!application || application.ownerId !== ownerId) {
        return null;
      }
      Object.assign(application, updates, { updatedAt: new Date().toISOString() });
      return withoutOwnerId(application);
    },

    deleteApplicationForOwner(ownerId, applicationId) {
      const application = applicationsById.get(applicationId);
      if (!application || application.ownerId !== ownerId) {
        return false;
      }
      applicationsById.delete(applicationId);
      return true;
    },
  };
}
