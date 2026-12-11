const { Queue } = require('bullmq');
const { createRedisConnection } = require('./redisConnection');

const QUIZ_RESULT_QUEUE_NAME = 'quiz-result-processing';
const DEAD_LETTER_QUEUE_NAME = 'quiz-result-dead-letter';
const MAX_ATTEMPTS = 3;
const BACKOFF_DELAY_MS = 2000;

let quizQueue;
let deadLetterQueue;

function getQuizQueue() {
  if (!quizQueue) {
    quizQueue = new Queue(QUIZ_RESULT_QUEUE_NAME, {
      connection: createRedisConnection(),
      defaultJobOptions: {
        attempts: MAX_ATTEMPTS,
        backoff: {
          type: 'exponential',
          delay: BACKOFF_DELAY_MS
        },
        removeOnComplete: 100,
        removeOnFail: false
      }
    });
  }
  return quizQueue;
}

function getDeadLetterQueue() {
  if (!deadLetterQueue) {
    deadLetterQueue = new Queue(DEAD_LETTER_QUEUE_NAME, {
      connection: createRedisConnection()
    });
  }
  return deadLetterQueue;
}

async function enqueueQuizResult(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Quiz result job payload is required');
  }
  return getQuizQueue().add('process-quiz-result', payload, {
    jobId: payload.quizAttemptId,
    attempts: MAX_ATTEMPTS,
    backoff: {
      type: 'exponential',
      delay: BACKOFF_DELAY_MS
    }
  });
}

async function closeQuizQueues() {
  await Promise.all([
    quizQueue ? quizQueue.close() : Promise.resolve(),
    deadLetterQueue ? deadLetterQueue.close() : Promise.resolve()
  ]);
  quizQueue = null;
  deadLetterQueue = null;
}

module.exports = {
  QUIZ_RESULT_QUEUE_NAME,
  DEAD_LETTER_QUEUE_NAME,
  MAX_ATTEMPTS,
  BACKOFF_DELAY_MS,
  getQuizQueue,
  getDeadLetterQueue,
  enqueueQuizResult,
  closeQuizQueues
};
