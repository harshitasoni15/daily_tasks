const mongoose = require('mongoose');

const feedbackSchema = new mongoose.Schema({
  project: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Project',
    required: true
  },
  userId: {
    type: String,
    required: [true, 'Feedback user ID is required'],
    trim: true,
    minlength: 1,
    maxlength: 100
  },
  feedbackText: {
    type: String,
    required: [true, 'Feedback text is required'],
    trim: true,
    minlength: 1,
    maxlength: [500, 'Feedback must not exceed 500 characters']
  },
  name: {
    type: String,
    trim: true,
    minlength: 2,
    maxlength: 100
  },
  email: {
    type: String,
    trim: true,
    lowercase: true,
    maxlength: 254,
    validate: {
      validator: (value) => !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),
      message: 'A valid email address is required'
    }
  },
  rating: {
    type: Number,
    required: [true, 'Rating is required'],
    min: [1, 'Rating must be between 1 and 5'],
    max: [5, 'Rating must be between 1 and 5'],
    validate: {
      validator: Number.isInteger,
      message: 'Rating must be a whole number between 1 and 5'
    }
  },
  comment: {
    type: String,
    trim: true,
    maxlength: [500, 'Comment must not exceed 500 characters']
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

module.exports = mongoose.model('Feedback', feedbackSchema);

