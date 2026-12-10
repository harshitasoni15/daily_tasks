jest.mock('../src/models/Patient', () => ({
  exists: jest.fn()
}));

jest.mock('../src/models/Appointment', () => ({
  create: jest.fn(),
  find: jest.fn(),
  findByIdAndUpdate: jest.fn(),
  findByIdAndDelete: jest.fn(),
  findOneAndUpdate: jest.fn()
}));

jest.mock('../src/services/appointmentCache', () => ({
  appointmentCache: {
    get: jest.fn(),
    set: jest.fn(),
    invalidate: jest.fn()
  }
}));

const mongoose = require('mongoose');
const Patient = require('../src/models/Patient');
const Appointment = require('../src/models/Appointment');
const { appointmentCache } = require('../src/services/appointmentCache');
const {
  createAppointment,
  getPatientAppointments,
  updateAppointment,
  deleteAppointment,
  cancelPatientAppointment
} = require('../src/services/appointmentService');

const patientId = new mongoose.Types.ObjectId();
const appointmentId = new mongoose.Types.ObjectId();

beforeEach(() => {
  jest.clearAllMocks();
  appointmentCache.get.mockResolvedValue(null);
  appointmentCache.set.mockResolvedValue(undefined);
  appointmentCache.invalidate.mockResolvedValue(undefined);
});

describe('appointment cache service integration', () => {
  test('serves a cache hit without querying MongoDB', async () => {
    const cached = [{ doctorName: 'Dr. Example' }];
    appointmentCache.get.mockResolvedValue(cached);

    await expect(getPatientAppointments(patientId)).resolves.toBe(cached);
    expect(Appointment.find).not.toHaveBeenCalled();
  });

  test('loads on the first miss and serves the next nine reads from cache', async () => {
    const appointments = [{ doctorName: 'Dr. Example' }];
    const query = {
      sort: jest.fn().mockReturnThis(),
      populate: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue(appointments)
    };
    Appointment.find.mockReturnValue(query);
    appointmentCache.get.mockImplementation(async () => (
      appointmentCache.set.mock.calls.length > 0 ? appointments : null
    ));

    for (let request = 0; request < 10; request += 1) {
      await expect(getPatientAppointments(patientId)).resolves.toBe(appointments);
    }

    expect(Appointment.find).toHaveBeenCalledWith({ patientId });
    expect(Appointment.find).toHaveBeenCalledTimes(1);
    expect(query.populate).toHaveBeenCalledWith('patientId', 'fullName');
    expect(appointmentCache.set).toHaveBeenCalledTimes(1);
    expect(appointmentCache.set).toHaveBeenCalledWith(patientId.toString(), appointments);
  });

  test('invalidates the patient cache after creating an appointment', async () => {
    Patient.exists.mockResolvedValue({ _id: patientId });
    const appointment = { _id: appointmentId, patientId };
    Appointment.create.mockResolvedValue(appointment);

    await expect(createAppointment(patientId, { doctorName: 'Dr. Example' }))
      .resolves.toBe(appointment);
    expect(appointmentCache.invalidate).toHaveBeenCalledWith(patientId.toString());
  });

  test('rejects an appointment whose supplied patient ID does not match the owner argument', async () => {
    Patient.exists.mockResolvedValue({ _id: patientId });

    await expect(createAppointment(patientId, {
      doctorName: 'Dr. Example',
      appointmentDate: new Date('2035-06-15T10:00:00.000Z'),
      reason: 'Routine visit',
      patientId: new mongoose.Types.ObjectId()
    })).rejects.toMatchObject({ status: 400, code: 'INVALID_APPOINTMENT' });

    expect(Appointment.create).not.toHaveBeenCalled();
  });

  test('invalidates the patient cache after updating an appointment', async () => {
    const appointment = { _id: appointmentId, patientId };
    Appointment.findByIdAndUpdate.mockResolvedValue(appointment);

    await expect(updateAppointment(appointmentId, { status: 'confirmed' }))
      .resolves.toBe(appointment);
    expect(Appointment.findByIdAndUpdate).toHaveBeenCalledWith(
      appointmentId,
      { status: 'confirmed' },
      { new: true, runValidators: true }
    );
    expect(appointmentCache.invalidate).toHaveBeenCalledWith(patientId.toString());
  });

  test('invalidates the patient cache after deleting an appointment', async () => {
    const appointment = { _id: appointmentId, patientId };
    Appointment.findByIdAndDelete.mockResolvedValue(appointment);

    await expect(deleteAppointment(appointmentId)).resolves.toBe(appointment);
    expect(appointmentCache.invalidate).toHaveBeenCalledWith(patientId.toString());
  });

  test('cancels only the current patient appointment and invalidates their list cache', async () => {
    const appointment = { _id: appointmentId, patientId, status: 'cancelled' };
    Appointment.findOneAndUpdate.mockResolvedValue(appointment);

    await expect(cancelPatientAppointment(appointmentId, patientId)).resolves.toBe(appointment);
    expect(Appointment.findOneAndUpdate).toHaveBeenCalledWith(
      {
        _id: appointmentId,
        patientId,
        status: { $in: ['pending', 'confirmed'] }
      },
      { $set: { status: 'cancelled' } },
      { new: true, runValidators: true }
    );
    expect(appointmentCache.invalidate).toHaveBeenCalledWith(patientId.toString());
  });
});
