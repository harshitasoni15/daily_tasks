export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const STAGES = new Set([
  "Applied",
  "Assessment",
  "Interview",
  "Offer",
  "Rejected",
]);
const APPLICATION_FIELDS = new Set([
  "company",
  "role",
  "applicationDate",
  "stage",
  "followUpDate",
  "notes",
]);

function isDateString(value, optional = false) {
  if (optional && value === "") {
    return true;
  }
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function rejectUnknownFields(body, allowedFields) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "A JSON object is required");
  }
  if (Object.keys(body).some((field) => !allowedFields.has(field))) {
    throw new HttpError(400, "Request contains unsupported fields");
  }
}

export function validateCredentials(body) {
  rejectUnknownFields(body, new Set(["email", "password"]));

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = body.password;
  if (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    typeof password !== "string" ||
    !password.trim() ||
    password.length < 12 ||
    Buffer.byteLength(password, "utf8") > 72
  ) {
    throw new HttpError(
      400,
      "Provide a valid email and a password of 12 or more characters (maximum 72 UTF-8 bytes)",
    );
  }
  return { email, password };
}

export function validateApplication(body, { partial = false } = {}) {
  rejectUnknownFields(body, APPLICATION_FIELDS);
  if (Object.keys(body).length === 0) {
    throw new HttpError(400, "At least one application field is required");
  }

  const result = {};
  for (const field of ["company", "role", "applicationDate", "stage"]) {
    if (body[field] === undefined && partial) {
      continue;
    }

    if (field === "company" || field === "role") {
      if (typeof body[field] !== "string" || !body[field].trim() || body[field].trim().length > 120) {
        throw new HttpError(400, `${field} must be a non-empty string of at most 120 characters`);
      }
      result[field] = body[field].trim();
    } else if (field === "applicationDate") {
      if (!isDateString(body[field])) {
        throw new HttpError(400, "applicationDate must be a valid YYYY-MM-DD date");
      }
      result[field] = body[field];
    } else {
      if (typeof body[field] !== "string" || !STAGES.has(body[field])) {
        throw new HttpError(400, "Stage is not valid");
      }
      result[field] = body[field];
    }
  }

  for (const field of ["followUpDate", "notes"]) {
    if (body[field] === undefined) {
      if (!partial) {
        result[field] = "";
      }
      continue;
    }
    if (field === "followUpDate") {
      if (!isDateString(body[field], true)) {
        throw new HttpError(400, "followUpDate must be empty or a valid YYYY-MM-DD date");
      }
      result[field] = body[field];
    } else {
      if (typeof body[field] !== "string" || body[field].length > 2000) {
        throw new HttpError(400, "Notes must be text of at most 2000 characters");
      }
      result[field] = body[field].trim();
    }
  }

  return result;
}
