import { HttpError, validateApplication } from "./validation.js";

function respondWithApplication(res, application, status = 200) {
  return res.status(status).json({ success: true, data: application });
}

export function createApplicationHandlers(store) {
  return {
    list(req, res) {
      return res.status(200).json({
        success: true,
        data: store.listApplications(req.user.id),
      });
    },

    create(req, res) {
      const application = validateApplication(req.body);
      return respondWithApplication(
        res,
        store.createApplication(req.user.id, application),
        201,
      );
    },

    get(req, res) {
      const application = store.findApplicationForOwner(req.user.id, req.params.id);
      if (!application) {
        throw new HttpError(404, "Application not found");
      }
      return respondWithApplication(res, application);
    },

    update(req, res) {
      const updates = validateApplication(req.body, { partial: true });
      const application = store.updateApplicationForOwner(
        req.user.id,
        req.params.id,
        updates,
      );
      if (!application) {
        throw new HttpError(404, "Application not found");
      }
      return respondWithApplication(res, application);
    },

    remove(req, res) {
      if (!store.deleteApplicationForOwner(req.user.id, req.params.id)) {
        throw new HttpError(404, "Application not found");
      }
      return res.status(204).end();
    },
  };
}
