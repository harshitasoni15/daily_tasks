process.env.JWT_SECRET = 'test-secret-with-more-than-thirty-two-characters';

jest.mock('../src/models/Patient', () => ({
  findById: jest.fn()
}));

jest.mock('../src/services/authService', () => ({
  registerPatient: jest.fn(),
  loginPatient: jest.fn(),
  TOKEN_ISSUER: 'clinic-appointment-portal',
  TOKEN_AUDIENCE: 'clinic-appointment-portal',
  getJwtSecret: () => process.env.JWT_SECRET
}));

jest.mock('../src/services/appointmentService', () => ({
  createAppointment: jest.fn(),
  getPatientAppointments: jest.fn(),
  cancelPatientAppointment: jest.fn()
}));

const jwt = require('jsonwebtoken');
const request = require('supertest');
const Patient = require('../src/models/Patient');
const appointmentService = require('../src/services/appointmentService');
const app = require('../src/app');

const patientId = '507f1f77bcf86cd799439011';

function patientToken(id = patientId) {
  return jwt.sign({}, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    subject: id,
    issuer: 'clinic-appointment-portal',
    audience: 'clinic-appointment-portal',
    expiresIn: '1h'
  });
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('Clinic REST API', () => {
  test('health endpoint responds without exposing database information', async () => {
    await request(app)
      .get('/health')
      .expect(200, { status: 'ok' });
  });

  test('blocks patient data access without a valid token', async () => {
    await request(app)
      .get('/api/appointments/me')
      .expect(401);
    expect(appointmentService.getPatientAppointments).not.toHaveBeenCalled();
  });

  test('scopes appointment reads to the authenticated patient', async () => {
    const appointments = [{ doctorName: 'Dr. Example' }];
    appointmentService.getPatientAppointments.mockResolvedValue(appointments);

    await request(app)
      .get('/api/appointments/me')
      .set('Authorization', `Bearer ${patientToken()}`)
      .expect(200, { appointments });

    expect(appointmentService.getPatientAppointments).toHaveBeenCalledWith(patientId);
  });

  test('does not accept a client-supplied patient ID when booking', async () => {
    await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${patientToken()}`)
      .send({
        patientId: '507f191e810c19729de860ea',
        doctorName: 'Dr. Example',
        appointmentDate: '2035-06-15T10:00:00.000Z',
        reason: 'Routine visit'
      })
      .expect(400);

    expect(appointmentService.createAppointment).not.toHaveBeenCalled();
  });

  test('creates an appointment for the authenticated patient', async () => {
    const appointment = { doctorName: 'Dr. Example' };
    appointmentService.createAppointment.mockResolvedValue(appointment);

    await request(app)
      .post('/api/appointments')
      .set('Authorization', `Bearer ${patientToken()}`)
      .send({
        doctorName: 'Dr. Example',
        appointmentDate: '2035-06-15T10:00:00.000Z',
        reason: 'Routine visit'
      })
      .expect(201, { appointment });

    expect(appointmentService.createAppointment).toHaveBeenCalledWith(patientId, {
      doctorName: 'Dr. Example',
      appointmentDate: '2035-06-15T10:00:00.000Z',
      reason: 'Routine visit'
    });
  });

  test('cancellation is ownership-scoped and does not reveal another patient record', async () => {
    appointmentService.cancelPatientAppointment.mockResolvedValue(null);

    await request(app)
      .patch('/api/appointments/507f191e810c19729de860ea/cancel')
      .set('Authorization', `Bearer ${patientToken()}`)
      .expect(404, {
        error: { code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found' }
      });

    expect(appointmentService.cancelPatientAppointment).toHaveBeenCalledWith(
      '507f191e810c19729de860ea',
      patientId
    );
  });

  test('returns only selected patient profile fields', async () => {
    const patient = { fullName: 'Taylor Example', email: 'taylor@example.test' };
    const query = {
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue(patient)
    };
    Patient.findById.mockReturnValue(query);

    await request(app)
      .get('/api/patients/me')
      .set('Authorization', `Bearer ${patientToken()}`)
      .expect(200, { patient });

    expect(query.select).toHaveBeenCalledWith('fullName email phoneNumber dateOfBirth createdAt');
  });

  test('returns generic errors for malformed JSON and unknown routes', async () => {
    await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email":')
      .expect(400, {
        error: { code: 'INVALID_JSON', message: 'Request body must contain valid JSON' }
      });

    await request(app)
      .get('/missing')
      .expect(404, { error: { code: 'NOT_FOUND', message: 'Route not found' } });
  });
});
