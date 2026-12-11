require('dotenv').config();
const { Worker } = require('bullmq');
const connectDatabase = require('../config/database');
const { createRedisConnection } = require('./redisConnection');
const { processQuizResult } = require('./processQuizResult');
const { QUIZ_RESULT_QUEUE_NAME, getDeadLetterQueue } = require('./quizResultQueue');
const { handleQuizJobFailure } = require('./quizJobFailure');
const mongoose = require('mongoose');

async function startWorker() {
  await connectDatabase();

  const worker = new Worker(QUIZ_RESULT_QUEUE_NAME, processQuizResult, {
    connection: createRedisConnection(),
    concurrency: 5
  });

  worker.on('active', (job) => {
    console.log(JSON.stringify({
      event: 'quiz_job_active',
      jobId: job.id,
      quizAttemptId: job.data.quizAttemptId
    }));
  });

  worker.on('failed', async (job, error) => {
    if (!job) return;
    console.error(JSON.stringify({
      event: 'quiz_job_failed',
      jobId: job.id,
      quizAttemptId: job.data.quizAttemptId,
      attempt: job.attemptsMade,
      reason: error.message
    }));

    await handleQuizJobFailure(job, error);
  });

  worker.on('completed', (job, result) => {
    console.log(JSON.stringify({
      event: 'quiz_job_completed',
      jobId: job.id,
      quizAttemptId: job.data.quizAttemptId,
      duplicate: result.duplicate
    }));
  });

  worker.on('error', (error) => {
    console.error(JSON.stringify({
      event: 'quiz_worker_error',
      reason: error.message
    }));
  });

  async function shutdown() {
    await worker.close();
    await getDeadLetterQueue().close();
    await mongoose.disconnect();
  }
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

startWorker().catch((error) => {
  console.error(JSON.stringify({
    event: 'quiz_worker_start_failed',
    reason: error.message
  }));
  process.exitCode = 1;
});
