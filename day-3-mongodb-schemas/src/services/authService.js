const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const Patient = require('../models/Patient');
const { toSafeError } = require('../utils/safeErrors');

const TOKEN_ISSUER = 'clinic-appointment-portal';
const TOKEN_AUDIENCE = 'clinic-appointment-portal';
const PASSWORD_HASH_ROUNDS = 12;

class AuthError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('JWT_SECRET must contain at least 32 characters');
  }
  return secret;
}

function publicPatient(patient) {
  const record = typeof patient.toObject === 'function' ? patient.toObject() : { ...patient };
  return {
    id: String(record._id),
    fullName: record.fullName,
    email: record.email,
    phoneNumber: record.phoneNumber,
    ...(record.dateOfBirth ? { dateOfBirth: record.dateOfBirth } : {})
  };
}

function createToken(patientId) {
  return jwt.sign({}, getJwtSecret(), {
    algorithm: 'HS256',
    subject: String(patientId),
    issuer: TOKEN_ISSUER,
    audience: TOKEN_AUDIENCE,
    expiresIn: '1h'
  });
}

function validatePassword(password) {
  if (typeof password !== 'string' ||
      password.length < 12 ||
      Buffer.byteLength(password, 'utf8') > 72) {
    throw new AuthError(
      400,
      'INVALID_PASSWORD',
      'Password must be at least 12 characters and no more than 72 UTF-8 bytes'
    );
  }
}

async function registerPatient(patientData) {
  const allowedFields = ['fullName', 'email', 'phoneNumber', 'dateOfBirth', 'password'];
  if (!patientData || typeof patientData !== 'object' || Array.isArray(patientData) ||
      Object.keys(patientData).some((field) => !allowedFields.includes(field)) ||
      typeof patientData.email !== 'string') {
    throw new AuthError(400, 'INVALID_REGISTRATION', 'Registration details are invalid');
  }
  validatePassword(patientData.password);
  getJwtSecret();

  const { password, ...profile } = patientData;
  try {
    const patient = await Patient.create({
      ...profile,
      email: profile.email.trim().toLowerCase(),
      passwordHash: await bcrypt.hash(password, PASSWORD_HASH_ROUNDS)
    });
    return { patient: publicPatient(patient), token: createToken(patient._id) };
  } catch (error) {
    throw toSafeError(error);
  }
}

async function loginPatient(email, password) {
  if (typeof email !== 'string' || typeof password !== 'string' ||
      Buffer.byteLength(password, 'utf8') > 72) {
    throw new AuthError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
  }
  getJwtSecret();

  const patient = await Patient.findOne({ email: email.trim().toLowerCase() })
    .select('+passwordHash');
  if (!patient || !patient.passwordHash || !(await bcrypt.compare(password, patient.passwordHash))) {
    throw new AuthError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
  }

  return { patient: publicPatient(patient), token: createToken(patient._id) };
}

module.exports = {
  AuthError,
  TOKEN_ISSUER,
  TOKEN_AUDIENCE,
  getJwtSecret,
  publicPatient,
  registerPatient,
  loginPatient
};
