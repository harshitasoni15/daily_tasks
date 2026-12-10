module.exports = {
  Patient: require('./models/Patient'),
  Appointment: require('./models/Appointment'),
  app: require('./app'),
  appointmentService: require('./services/appointmentService'),
  connectDatabase: require('./config/database'),
  redis: require('./config/redis')
};
