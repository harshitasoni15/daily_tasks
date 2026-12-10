process.env.JWT_SECRET = 'test-secret-with-more-than-thirty-two-characters';

jest.mock('../src/models/Patient', () => ({
  create: jest.fn(),
  findOne: jest.fn()
}));

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const Patient = require('../src/models/Patient');
const {
  TOKEN_AUDIENCE,
  TOKEN_ISSUER,
  registerPatient,
  loginPatient
} = require('../src/services/authService');

const patientId = '507f1f77bcf86cd799439011';
const validRegistration = () => ({
  fullName: 'Taylor Example',
  email: 'Taylor@example.test',
  phoneNumber: '+1 555 010 2041',
  password: 'a-long-test-password'
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('patient authentication service', () => {
  test('hashes passwords and returns a signed token without the hash', async () => {
    Patient.create.mockImplementation(async (patient) => ({ ...patient, _id: patientId }));

    const result = await registerPatient(validRegistration());
    const savedPatient = Patient.create.mock.calls[0][0];
    const claims = jwt.verify(result.token, process.env.JWT_SECRET, {
      algorithms: ['HS256'],
      issuer: TOKEN_ISSUER,
      audience: TOKEN_AUDIENCE
    });

    expect(savedPatient.passwordHash).not.toBe(validRegistration().password);
    await expect(bcrypt.compare(validRegistration().password, savedPatient.passwordHash))
      .resolves.toBe(true);
    expect(result.patient).toEqual({
      id: patientId,
      fullName: 'Taylor Example',
      email: 'taylor@example.test',
      phoneNumber: '+1 555 010 2041'
    });
    expect(result.patient).not.toHaveProperty('passwordHash');
    expect(claims.sub).toBe(patientId);
    expect(claims.exp).toBeGreaterThan(claims.iat);

    const query = { select: jest.fn().mockResolvedValue(savedPatient) };
    Patient.findOne.mockReturnValue(query);
    const login = await loginPatient(' TAYLOR@example.test ', validRegistration().password);
    expect(Patient.findOne).toHaveBeenCalledWith({ email: 'taylor@example.test' });
    expect(query.select).toHaveBeenCalledWith('+passwordHash');
    expect(login.patient).not.toHaveProperty('passwordHash');
  });

  test('rejects short passwords before writing a patient record', async () => {
    await expect(registerPatient({ ...validRegistration(), password: 'short' }))
      .rejects.toMatchObject({ status: 400, code: 'INVALID_PASSWORD' });
    expect(Patient.create).not.toHaveBeenCalled();
  });

  test('uses the same credential error for unknown email and wrong password', async () => {
    const query = { select: jest.fn().mockResolvedValue(null) };
    Patient.findOne.mockReturnValue(query);

    await expect(loginPatient('missing@example.test', 'wrong-password'))
      .rejects.toMatchObject({
        status: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'Email or password is incorrect'
      });
    expect(Patient.findOne).toHaveBeenCalledWith({ email: 'missing@example.test' });
    expect(query.select).toHaveBeenCalledWith('+passwordHash');
  });

  test('rejects passwords that exceed bcrypt input capacity', async () => {
    await expect(loginPatient('taylor@example.test', 'x'.repeat(73)))
      .rejects.toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
    expect(Patient.findOne).not.toHaveBeenCalled();
  });
});
