function toSafeError(error) {
  if (error && error.code === 11000) {
    if (error.keyPattern?.doctorName && error.keyPattern?.appointmentDate) {
      const conflictError = new Error('This doctor already has an active appointment at that time');
      conflictError.status = 409;
      conflictError.code = 'APPOINTMENT_SLOT_TAKEN';
      return conflictError;
    }

    const duplicateError = new Error('A patient with this email already exists');
    duplicateError.status = 409;
    duplicateError.code = 'DUPLICATE_PATIENT_EMAIL';
    return duplicateError;
  }

  if (error && (error.name === 'ValidationError' || error.name === 'CastError')) {
    const validationError = new Error('Invalid data. Check required fields, formats, and allowed values');
    validationError.status = 400;
    validationError.code = 'VALIDATION_ERROR';
    return validationError;
  }

  return error;
}

module.exports = { toSafeError };
