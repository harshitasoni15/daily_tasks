const mongoose = require('mongoose');
const Attempt = require('../models/Attempt');
const Exam = require('../models/Exam');

function generateFeedback(score, totalQuestions) {
  if (totalQuestions === 0) return 'No questions were available for this quiz.';
  const ratio = score / totalQuestions;
  if (ratio >= 0.8) return 'Excellent work. Keep using this strong understanding.';
  if (ratio >= 0.5) return 'Good effort. Review the missed topics and try again.';
  return 'Keep practicing. Review the quiz topics before attempting again.';
}

async function processQuizResult(job) {
  const payload = job && job.data;
  if (!payload ||
      !mongoose.isObjectIdOrHexString(payload.quizAttemptId) ||
      !mongoose.isObjectIdOrHexString(payload.studentId) ||
      !mongoose.isObjectIdOrHexString(payload.quizId)) {
    throw new Error('Invalid quiz result job payload');
  }

  const attempt = await Attempt.findOne({
    _id: payload.quizAttemptId,
    examId: payload.quizId,
    studentId: payload.studentId
  }).select('+questions.correctOption');
  if (!attempt) {
    throw new Error('Quiz attempt not found');
  }
  if (attempt.status === 'COMPLETED') {
    return { duplicate: true, quizAttemptId: payload.quizAttemptId };
  }

  await Attempt.updateOne(
    { _id: attempt._id, status: { $ne: 'COMPLETED' } },
    {
      $set: {
        status: 'PROCESSING',
        processingStartedAt: new Date(),
        processingError: null
      },
      $inc: { processingAttempts: 1 }
    }
  );

  const exam = await Exam.findById(payload.quizId).select('+questions.correctOption');
  if (!exam) {
    throw new Error('Quiz not found');
  }

  const answerByQuestion = new Map(attempt.answers.map((answer) => [
    answer.questionId.toString(),
    answer.selectedOption
  ]));
  const score = exam.questions.reduce((total, question) => (
    total + (answerByQuestion.get(question._id.toString()) === question.correctOption ? 1 : 0)
  ), 0);
  const feedback = generateFeedback(score, exam.questions.length);

  const completed = await Attempt.findOneAndUpdate(
    { _id: attempt._id, status: { $ne: 'COMPLETED' } },
    {
      $set: {
        status: 'COMPLETED',
        score,
        totalQuestions: exam.questions.length,
        feedback,
        completedAt: new Date(),
        processingError: null
      }
    },
    { new: true }
  );

  if (!completed) {
    return { duplicate: true, quizAttemptId: payload.quizAttemptId };
  }
  return {
    duplicate: false,
    quizAttemptId: payload.quizAttemptId,
    score,
    feedback
  };
}

module.exports = {
  generateFeedback,
  processQuizResult
};
