const express = require('express');
const mongoose = require('mongoose');
const Patient = require('./models/Patient');
const authService = require('./services/authService');
const appointmentService = require('./services/appointmentService');
const requirePatient = require('./middleware/requirePatient');

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasOnlyFields(value, allowedFields) {
  return isRecord(value) && Object.keys(value).every((field) => allowedFields.includes(field));
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '10kb' }));

app.get('/health', (req, res) => res.status(200).json({ status: 'ok' }));

app.post('/api/auth/register', asyncRoute(async (req, res) => {
  const allowedFields = ['fullName', 'email', 'phoneNumber', 'dateOfBirth', 'password'];
  if (!hasOnlyFields(req.body, allowedFields) ||
      ['fullName', 'email', 'phoneNumber', 'password'].some((field) => !req.body[field])) {
    throw new ApiError(400, 'INVALID_REGISTRATION', 'Required registration fields are missing or invalid');
  }

  const result = await authService.registerPatient(req.body);
  res.status(201).json(result);
}));

app.post('/api/auth/login', asyncRoute(async (req, res) => {
  if (!hasOnlyFields(req.body, ['email', 'password']) || !req.body.email || !req.body.password) {
    throw new ApiError(400, 'INVALID_LOGIN', 'Email and password are required');
  }
  const result = await authService.loginPatient(req.body.email, req.body.password);
  res.status(200).json(result);
}));

app.get('/api/patients/me', requirePatient, asyncRoute(async (req, res) => {
  const patient = await Patient.findById(req.patient.id)
    .select('fullName email phoneNumber dateOfBirth createdAt')
    .lean();
  if (!patient) {
    throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient not found');
  }
  res.status(200).json({ patient });
}));

app.post('/api/appointments', requirePatient, asyncRoute(async (req, res) => {
  if (!hasOnlyFields(req.body, ['doctorName', 'appointmentDate', 'reason'])) {
    throw new ApiError(400, 'INVALID_APPOINTMENT', 'Appointment contains invalid fields');
  }
  const appointment = await appointmentService.createAppointment(req.patient.id, req.body);
  res.status(201).json({ appointment });
}));

app.get('/api/appointments/me', requirePatient, asyncRoute(async (req, res) => {
  const appointments = await appointmentService.getPatientAppointments(req.patient.id);
  res.status(200).json({ appointments });
}));

app.patch('/api/appointments/:appointmentId/cancel', requirePatient, asyncRoute(async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.appointmentId)) {
    throw new ApiError(400, 'INVALID_APPOINTMENT_ID', 'Appointment ID must be a valid ObjectId');
  }
  const appointment = await appointmentService.cancelPatientAppointment(
    req.params.appointmentId,
    req.patient.id
  );
  if (!appointment) {
    throw new ApiError(404, 'APPOINTMENT_NOT_FOUND', 'Appointment not found');
  }
  res.status(200).json({ appointment });
}));

app.use((req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } });
});

app.use((error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  const isDatabaseUnavailable = [
    'MongoNetworkError',
    'MongoServerSelectionError',
    'MongooseServerSelectionError'
  ].includes(error.name);
  const isInvalidJson = error.type === 'entity.parse.failed';
  const isOversizedBody = error.type === 'entity.too.large';
  const status = isInvalidJson ? 400 : isOversizedBody ? 413 : isDatabaseUnavailable ? 503 : error.status || 500;
  const safeError = isInvalidJson
    ? { code: 'INVALID_JSON', message: 'Request body must contain valid JSON' }
    : isOversizedBody
      ? { code: 'REQUEST_TOO_LARGE', message: 'Request body is too large' }
      : status >= 500
    ? { code: 'INTERNAL_ERROR', message: 'The request could not be completed' }
    : { code: error.code || 'INVALID_REQUEST', message: error.message };

  return res.status(status).json({ error: safeError });
});

module.exports = app;
