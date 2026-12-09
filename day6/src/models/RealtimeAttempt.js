const mongoose = require('mongoose');

const answerSchema = new mongoose.Schema(
  {
    questionId: { type: mongoose.Schema.Types.ObjectId, required: true },
    selectedOption: { type: String, required: true, trim: true }
  },
  { _id: false }
);

const auditEventSchema = new mongoose.Schema(
  {
    eventId: { type: String, required: true, maxlength: 128 },
    eventType: {
      type: String,
      required: true,
      enum: [
        'exam_started',
        'student_joined',
        'student_reconnected',
        'student_disconnected',
        'question_viewed',
        'answer_submitted',
        'exam_submitted'
      ]
    },
    studentId: { type: mongoose.Schema.Types.ObjectId, required: true },
    examId: { type: mongoose.Schema.Types.ObjectId, required: true },
    attemptId: { type: mongoose.Schema.Types.ObjectId, required: true },
    timestamp: { type: Date, required: true },
    sequenceNumber: { type: Number, required: true, min: 0 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} }
  },
  { _id: false }
);

const realtimeAttemptSchema = new mongoose.Schema(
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
    status: {
      type: String,
      enum: ['in_progress', 'submitted'],
      default: 'in_progress'
    },
    submittedAt: { type: Date, default: null },
    answers: { type: [answerSchema], default: [] },
    currentQuestionId: { type: mongoose.Schema.Types.ObjectId, default: null },
    lastSequenceNumber: { type: Number, min: 0, default: 0 },
    auditTrail: { type: [auditEventSchema], default: [] },
    finalAttemptId: { type: mongoose.Schema.Types.ObjectId, ref: 'Attempt', default: null }
  },
  { timestamps: true }
);

realtimeAttemptSchema.index(
  { studentId: 1, examId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'in_progress' }
  }
);

module.exports = mongoose.model('RealtimeAttempt', realtimeAttemptSchema);
