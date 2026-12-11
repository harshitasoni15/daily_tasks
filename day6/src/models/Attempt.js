const mongoose = require('mongoose');

const answerSchema = new mongoose.Schema(
  {
    questionId: { type: mongoose.Schema.Types.ObjectId, required: true },
    selectedOption: { type: String, required: true, trim: true }
  },
  { _id: false }
);

const attemptSchema = new mongoose.Schema(
  {
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true
    },
    examId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Exam',
      required: true,
      immutable: true
    },
    realtimeAttemptId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'RealtimeAttempt',
      immutable: true
    },
    submittedAt: { type: Date, required: true, default: Date.now, immutable: true },
    answers: { type: [answerSchema], required: true, immutable: true },
    score: { type: Number, default: null, min: 0 },
    totalQuestions: { type: Number, required: true, min: 1 },
    status: {
      type: String,
      enum: ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'],
      default: 'PENDING',
      required: true
    },
    feedback: { type: String, default: null, maxlength: 5000 },
    processingStartedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    processingError: { type: String, default: null, maxlength: 500 },
    processingAttempts: { type: Number, default: 0, min: 0 }
  },
  { timestamps: true }
);

attemptSchema.index({ realtimeAttemptId: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model('Attempt', attemptSchema);

