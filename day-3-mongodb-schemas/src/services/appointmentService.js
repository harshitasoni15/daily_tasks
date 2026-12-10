const mongoose = require('mongoose');
const Patient = require('../models/Patient');
const Appointment = require('../models/Appointment');
const { toSafeError } = require('../utils/safeErrors');
const { appointmentCache } = require('./appointmentCache');

class ServiceError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function createPatient(patientData) {
  try {
    return await Patient.create(patientData);
  } catch (error) {
    throw toSafeError(error);
  }
}

async function createAppointment(patientId, appointmentData) {
  if (!mongoose.isObjectIdOrHexString(patientId)) {
    throw new ServiceError(400, 'INVALID_PATIENT_ID', 'Patient ID must be a valid ObjectId');
  }

  const patientExists = await Patient.exists({ _id: patientId });
  if (!patientExists) {
    throw new ServiceError(404, 'PATIENT_NOT_FOUND', 'Patient not found');
  }

  const allowedFields = ['doctorName', 'appointmentDate', 'reason', 'patientId'];
  if (!appointmentData || typeof appointmentData !== 'object' || Array.isArray(appointmentData) ||
      Object.keys(appointmentData).some((field) => !allowedFields.includes(field)) ||
      (appointmentData.patientId !== undefined &&
        String(appointmentData.patientId) !== String(patientId))) {
    throw new ServiceError(400, 'INVALID_APPOINTMENT', 'Appointment contains invalid fields');
  }

  try {
    const appointment = await Appointment.create({
      patientId,
      doctorName: appointmentData.doctorName,
      appointmentDate: appointmentData.appointmentDate,
      reason: appointmentData.reason
    });
    await appointmentCache.invalidate(patientId.toString());
    return appointment;
  } catch (error) {
    throw toSafeError(error);
  }
}

async function getPatientAppointments(patientId) {
  if (!mongoose.isObjectIdOrHexString(patientId)) {
    throw new ServiceError(400, 'INVALID_PATIENT_ID', 'Patient ID must be a valid ObjectId');
  }

  const patientKey = patientId.toString();
  const cachedAppointments = await appointmentCache.get(patientKey);
  if (cachedAppointments !== null) {
    return cachedAppointments;
  }

  const appointments = await Appointment.find({ patientId })
    .sort({ appointmentDate: 1 })
    .populate('patientId', 'fullName')
    .lean();
  await appointmentCache.set(patientKey, appointments);
  return appointments;
}

async function updateAppointment(appointmentId, updates) {
  if (!mongoose.isObjectIdOrHexString(appointmentId)) {
    throw new ServiceError(400, 'INVALID_APPOINTMENT_ID', 'Appointment ID must be a valid ObjectId');
  }
  const allowedFields = ['doctorName', 'appointmentDate', 'reason', 'status'];
  if (!updates || typeof updates !== 'object' || Array.isArray(updates) ||
      Object.keys(updates).length === 0 ||
      Object.keys(updates).some((field) => !allowedFields.includes(field))) {
    throw new ServiceError(400, 'INVALID_APPOINTMENT_UPDATE', 'Appointment update contains invalid fields');
  }

  try {
    const appointment = await Appointment.findByIdAndUpdate(
      appointmentId,
      updates,
      { new: true, runValidators: true }
    );
    if (appointment) {
      await appointmentCache.invalidate(appointment.patientId.toString());
    }
    return appointment;
  } catch (error) {
    throw toSafeError(error);
  }
}

async function deleteAppointment(appointmentId) {
  if (!mongoose.isObjectIdOrHexString(appointmentId)) {
    throw new ServiceError(400, 'INVALID_APPOINTMENT_ID', 'Appointment ID must be a valid ObjectId');
  }

  const appointment = await Appointment.findByIdAndDelete(appointmentId);
  if (appointment) {
    await appointmentCache.invalidate(appointment.patientId.toString());
  }
  return appointment;
}

async function cancelPatientAppointment(appointmentId, patientId) {
  if (!mongoose.isObjectIdOrHexString(appointmentId) ||
      !mongoose.isObjectIdOrHexString(patientId)) {
    throw new ServiceError(400, 'INVALID_APPOINTMENT_ID', 'Appointment ID must be a valid ObjectId');
  }

  const appointment = await Appointment.findOneAndUpdate(
    {
      _id: appointmentId,
      patientId,
      status: { $in: ['pending', 'confirmed'] }
    },
    { $set: { status: 'cancelled' } },
    { new: true, runValidators: true }
  );
  if (appointment) {
    await appointmentCache.invalidate(patientId.toString());
  }
  return appointment;
}

module.exports = {
  ServiceError,
  createPatient,
  createAppointment,
  getPatientAppointments,
  updateAppointment,
  deleteAppointment,
  cancelPatientAppointment
};
