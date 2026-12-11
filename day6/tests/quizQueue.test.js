const mongoose = require('mongoose');

jest.mock('../src/models/Attempt', () => ({
  findOne: jest.fn(),
  updateOne: jest.fn(),
  findOneAndUpdate: jest.fn()
}));
jest.mock('../src/models/Exam', () => ({
  findById: jest.fn()
}));

const Attempt = require('../src/models/Attempt');
const Exam = require('../src/models/Exam');
const { processQuizResult } = require('../src/queue/processQuizResult');
const { handleQuizJobFailure } = require('../src/queue/quizJobFailure');

const attemptId = new mongoose.Types.ObjectId();
const studentId = new mongoose.Types.ObjectId();
const examId = new mongoose.Types.ObjectId();
const payload = {
  quizAttemptId: attemptId.toString(),
  studentId: studentId.toString(),
  quizId: examId.toString(),
  submittedAt: '2026-01-01T00:00:00.000Z'
};

beforeEach(() => {
  jest.clearAllMocks();
  Attempt.findOne.mockReturnValue({
    select: jest.fn().mockResolvedValue({
      _id: attemptId,
      studentId,
      examId,
      status: 'PENDING',
      answers: [{ questionId: '507f191e810c19729de860ea', selectedOption: 'B' }]
    })
  });
  Attempt.updateOne.mockResolvedValue({ acknowledged: true, modifiedCount: 1 });
  Attempt.findOneAndUpdate.mockResolvedValue({ _id: attemptId, status: 'COMPLETED' });
  Exam.findById.mockReturnValue({
    select: jest.fn().mockResolvedValue({
      _id: examId,
      questions: [{
        _id: new mongoose.Types.ObjectId('507f191e810c19729de860ea'),
        correctOption: 'B'
      }]
    })
  });
});

describe('asynchronous quiz result processing', () => {
  test('creates PENDING then completed result and feedback', async () => {
    const result = await processQuizResult({ data: payload });

    expect(result).toEqual({
      duplicate: false,
      quizAttemptId: attemptId.toString(),
      score: 1,
      feedback: 'Excellent work. Keep using this strong understanding.'
    });
    expect(Attempt.updateOne).toHaveBeenCalledWith(
      { _id: attemptId, status: { $ne: 'COMPLETED' } },
      expect.objectContaining({
        $set: expect.objectContaining({ status: 'PROCESSING' }),
        $inc: { processingAttempts: 1 }
      })
    );
  });

  test('an already completed attempt is returned without a second update', async () => {
    Attempt.findOne.mockReturnValue({
      select: jest.fn().mockResolvedValue({
        _id: attemptId,
        status: 'COMPLETED'
      })
    });

    await expect(processQuizResult({ data: payload }))
      .resolves.toMatchObject({ duplicate: true });
    expect(Attempt.updateOne).not.toHaveBeenCalled();
    expect(Exam.findById).not.toHaveBeenCalled();
  });

  test('first failed attempt is marked for retry and not permanently failed', async () => {
    const AttemptModel = { updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }) };
    const deadLetterQueue = { add: jest.fn() };
    const job = { id: attemptId.toString(), attemptsMade: 1, data: payload };

    await expect(handleQuizJobFailure(job, new Error('temporary failure'), {
      Attempt: AttemptModel,
      deadLetterQueue
    })).resolves.toEqual({ deadLettered: false });

    expect(AttemptModel.updateOne).toHaveBeenCalledWith(
      { _id: attemptId.toString(), status: { $ne: 'COMPLETED' } },
      expect.objectContaining({
        $set: expect.objectContaining({ status: 'PENDING' })
      })
    );
    expect(deadLetterQueue.add).not.toHaveBeenCalled();
  });

  test('job is marked FAILED and stored in the dead-letter queue after 3 attempts', async () => {
    const AttemptModel = { updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }) };
    const deadLetterQueue = { add: jest.fn().mockResolvedValue({ id: 'dead-letter-job' }) };
    const job = { id: attemptId.toString(), attemptsMade: 3, data: payload };

    await expect(handleQuizJobFailure(job, new Error('database unavailable'), {
      Attempt: AttemptModel,
      deadLetterQueue
    })).resolves.toEqual({ deadLettered: true });

    expect(AttemptModel.updateOne).toHaveBeenCalledWith(
      { _id: attemptId.toString(), status: { $ne: 'COMPLETED' } },
      expect.objectContaining({
        $set: expect.objectContaining({ status: 'FAILED' })
      })
    );
    expect(deadLetterQueue.add).toHaveBeenCalledWith(
      'dead-letter',
      expect.objectContaining({
        jobId: attemptId.toString(),
        payload,
        failureReason: 'database unavailable',
        attemptsMade: 3,
        timestamp: expect.any(String)
      }),
      { jobId: `dead-letter:${attemptId.toString()}` }
    );
  });
});
