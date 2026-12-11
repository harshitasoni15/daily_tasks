const mongoose = require('mongoose');
const Attempt = require('../models/Attempt');
const { MAX_ATTEMPTS, getDeadLetterQueue } = require('./quizResultQueue');

async function handleQuizJobFailure(job, error, dependencies = {}) {
  if (!job) return { deadLettered: false };
  const AttemptModel = dependencies.Attempt || Attempt;
  const deadLetterQueue = dependencies.deadLetterQueue || getDeadLetterQueue();
  const attemptsMade = job.attemptsMade || 0;
  const permanentlyFailed = attemptsMade >= MAX_ATTEMPTS;

  if (mongoose.isObjectIdOrHexString(job.data.quizAttemptId)) {
    await AttemptModel.updateOne(
      { _id: job.data.quizAttemptId, status: { $ne: 'COMPLETED' } },
      {
        $set: {
          status: permanentlyFailed ? 'FAILED' : 'PENDING',
          processingError: permanentlyFailed
            ? 'Quiz result processing failed after all retries'
            : 'Quiz result processing is retrying'
        }
      }
    );
  }

  if (permanentlyFailed) {
    await deadLetterQueue.add('dead-letter', {
      jobId: job.id,
      payload: job.data,
      failureReason: error.message,
      timestamp: new Date().toISOString(),
      attemptsMade
    }, {
      jobId: `dead-letter:${job.id}`
    });
  }

  return { deadLettered: permanentlyFailed };
}

module.exports = { handleQuizJobFailure };
