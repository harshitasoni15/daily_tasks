const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const Attempt = require('../src/models/Attempt');
const Exam = require('../src/models/Exam');
const RealtimeAttempt = require('../src/models/RealtimeAttempt');
const { attachAttemptRealtime } = require('../src/realtime/attemptRealtime');
const RealtimeAttemptSchema = jest.requireActual('../src/models/RealtimeAttempt').schema;

jest.mock('../src/models/Attempt', () => ({
  findOneAndUpdate: jest.fn()
}));
jest.mock('../src/models/Exam', () => ({
  findOne: jest.fn()
}));
jest.mock('../src/models/RealtimeAttempt', () => ({
  create: jest.fn(),
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
  findById: jest.fn(),
  updateOne: jest.fn()
}));
jest.mock('../src/queue/quizResultQueue', () => ({
  enqueueQuizResult: jest.fn().mockResolvedValue({ id: 'job-id' })
}));

const JWT_SECRET = 'realtime-test-secret-with-at-least-thirty-two-characters';
const studentId = new mongoose.Types.ObjectId();
const examId = new mongoose.Types.ObjectId();
const questionId = new mongoose.Types.ObjectId();
const attemptId = new mongoose.Types.ObjectId();

function examDocument() {
  return {
    _id: examId,
    questions: [{
      _id: questionId,
      prompt: 'Which protocol is encrypted?',
      options: [{ key: 'A', text: 'HTTP' }, { key: 'B', text: 'HTTPS' }],
      correctOption: 'B'
    }]
  };
}

function query(value) {
  return {
    select: jest.fn().mockResolvedValue(value),
    then(resolve, reject) {
      return Promise.resolve(value).then(resolve, reject);
    }
  };
}

function session(overrides = {}) {
  return {
    _id: attemptId,
    examId,
    studentId,
    status: 'in_progress',
    answers: [],
    currentQuestionId: questionId,
    lastSequenceNumber: 0,
    auditTrail: [],
    updatedAt: new Date(),
    ...overrides
  };
}

function createRealtimeHarness(role = 'student', token = jwt.sign(
  { sub: studentId.toString(), role },
  JWT_SECRET,
  { expiresIn: '1h' }
)) {
  let middleware;
  let connectionHandler;
  const roomEmitter = { emit: jest.fn() };
  const io = {
    use: jest.fn((handler) => { middleware = handler; }),
    on: jest.fn((event, handler) => {
      if (event === 'connection') connectionHandler = handler;
    }),
    to: jest.fn(() => roomEmitter)
  };
  const handlers = new Map();
  const socket = {
    handshake: { auth: { token } },
    data: {},
    on: jest.fn((event, handler) => handlers.set(event, handler)),
    emit: jest.fn(),
    join: jest.fn().mockResolvedValue(undefined)
  };

  attachAttemptRealtime(io, { jwtSecret: JWT_SECRET });

  return {
    io,
    socket,
    handlers,
    roomEmitter,
    async connect() {
      const error = await new Promise((resolve) => middleware(socket, resolve));
      if (error) return error;
      connectionHandler(socket);
      return null;
    }
  };
}

function emitted(socket, eventName) {
  const call = socket.emit.mock.calls.find(([event]) => event === eventName);
  return call && call[1];
}

describe('Socket.IO real-time exam tracking', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('allows one active attempt per student and exam', () => {
    expect(RealtimeAttemptSchema.indexes()).toContainEqual([
      { studentId: 1, examId: 1 },
      {
        unique: true,
        partialFilterExpression: { status: 'in_progress' },
        background: true
      }
    ]);
  });

  test('requires a valid student JWT before accepting a socket connection', async () => {
    const missingToken = createRealtimeHarness('student', '');
    expect((await missingToken.connect()).message).toBe('Authentication required');

    const invalidToken = createRealtimeHarness('student', 'invalid.token.value');
    expect((await invalidToken.connect()).message).toBe('Invalid or expired token');

    const adminToken = jwt.sign({ sub: studentId.toString(), role: 'admin' }, JWT_SECRET);
    const admin = createRealtimeHarness('admin', adminToken);
    expect((await admin.connect()).message).toBe('Student authentication required');
  });

  test('joins an exam and delivers projected questions without the answer key', async () => {
    const harness = createRealtimeHarness();
    expect(await harness.connect()).toBeNull();
    Exam.findOne.mockReturnValue(query(examDocument()));
    RealtimeAttempt.create.mockImplementation(async (data) => ({
      ...data,
      status: 'in_progress',
      answers: [],
      lastSequenceNumber: 0
    }));

    await harness.handlers.get('exam:join')({
      examId: examId.toString(),
      eventId: 'join-event-1'
    });

    const joined = emitted(harness.socket, 'exam:joined');
    const delivered = emitted(harness.socket, 'question:deliver');
    expect(joined.status).toBe('in_progress');
    expect(joined.studentId).toBe(studentId.toString());
    expect(delivered.questionId).toBe(questionId.toString());
    expect(delivered.options).toHaveLength(2);
    expect(JSON.stringify(delivered)).not.toContain('correctOption');
    const stored = RealtimeAttempt.create.mock.calls[0][0];
    expect(stored.auditTrail.map((event) => event.eventType)).toEqual([
      'exam_started',
      'student_joined',
      'question_viewed'
    ]);
  });

  test('saves an answer once with a server audit entry and broadcasts attempt status', async () => {
    const harness = createRealtimeHarness();
    await harness.connect();
    const active = session();
    const updated = session({
      answers: [{ questionId, selectedOption: 'B' }],
      lastSequenceNumber: 1
    });
    RealtimeAttempt.findOne.mockResolvedValue(active);
    Exam.findOne.mockReturnValue(query(examDocument()));
    RealtimeAttempt.findOneAndUpdate.mockResolvedValue(updated);

    await harness.handlers.get('answer:submit')({
      examId: examId.toString(),
      attemptId: attemptId.toString(),
      questionId: questionId.toString(),
      answer: 'B',
      eventId: 'answer-event-1',
      sequenceNumber: 1
    });

    const [filter, pipeline] = RealtimeAttempt.findOneAndUpdate.mock.calls[0];
    const auditExpression = pipeline[0].$set.auditTrail.$concatArrays[1][0].$literal;
    expect(filter.lastSequenceNumber).toEqual({ $lt: 1 });
    expect(filter['auditTrail.eventId']).toEqual({ $ne: 'answer-event-1' });
    expect(auditExpression).toMatchObject({
      eventId: 'answer-event-1',
      eventType: 'answer_submitted',
      studentId,
      examId,
      attemptId,
      sequenceNumber: 1,
      metadata: { questionId: questionId.toString(), answer: 'B' }
    });
    expect(emitted(harness.socket, 'answer:saved')).toMatchObject({
      eventId: 'answer-event-1',
      answer: 'B',
      duplicate: false,
      sequenceNumber: 1
    });
    expect(harness.roomEmitter.emit).toHaveBeenCalledWith(
      'exam:updated',
      expect.objectContaining({ status: 'in_progress', sequenceNumber: 1 })
    );
  });

  test('acknowledges a duplicate event without a second write and rejects stale sequence numbers', async () => {
    const harness = createRealtimeHarness();
    await harness.connect();
    const priorEvent = {
      eventId: 'same-answer',
      eventType: 'answer_submitted',
      sequenceNumber: 1,
      timestamp: new Date(),
      metadata: { questionId: questionId.toString(), answer: 'B' }
    };
    RealtimeAttempt.findOne.mockResolvedValue(session({
      lastSequenceNumber: 2,
      auditTrail: [priorEvent]
    }));
    Exam.findOne.mockReturnValue(query(examDocument()));

    const duplicatePayload = {
      examId: examId.toString(),
      attemptId: attemptId.toString(),
      questionId: questionId.toString(),
      answer: 'B',
      eventId: 'same-answer',
      sequenceNumber: 1
    };
    await harness.handlers.get('answer:submit')(duplicatePayload);
    expect(emitted(harness.socket, 'answer:saved').duplicate).toBe(true);
    expect(RealtimeAttempt.findOneAndUpdate).not.toHaveBeenCalled();

    RealtimeAttempt.findOne.mockResolvedValue(session({ lastSequenceNumber: 4 }));
    await harness.handlers.get('question:navigate')({
      examId: examId.toString(),
      attemptId: attemptId.toString(),
      questionId: questionId.toString(),
      eventId: 'old-navigation',
      sequenceNumber: 4
    });
    expect(emitted(harness.socket, 'exam:error').message).toBe('Stale event rejected');
    expect(RealtimeAttempt.findOneAndUpdate).not.toHaveBeenCalled();
  });

  test('rejects spoofed identity fields and invalid answer options', async () => {
    const harness = createRealtimeHarness();
    await harness.connect();
    const invalidPayload = {
      examId: examId.toString(),
      attemptId: attemptId.toString(),
      questionId: questionId.toString(),
      answer: 'B',
      studentId: new mongoose.Types.ObjectId().toString(),
      eventId: 'spoofed-user',
      sequenceNumber: 1
    };

    await harness.handlers.get('answer:submit')(invalidPayload);
    expect(emitted(harness.socket, 'exam:error').message).toBe('Invalid realtime event payload');
    expect(RealtimeAttempt.findOne).not.toHaveBeenCalled();

    harness.socket.emit.mockClear();
    RealtimeAttempt.findOne.mockResolvedValue(session());
    Exam.findOne.mockReturnValue(query(examDocument()));
    await harness.handlers.get('answer:submit')({
      examId: examId.toString(),
      attemptId: attemptId.toString(),
      questionId: questionId.toString(),
      answer: 'Z',
      eventId: 'invalid-option',
      sequenceNumber: 1
    });
    expect(emitted(harness.socket, 'exam:error').message)
      .toBe('Answer is not a valid option for this question');
    expect(RealtimeAttempt.findOneAndUpdate).not.toHaveBeenCalled();
  });

  test('does not load or mutate an attempt owned by a different student', async () => {
    const harness = createRealtimeHarness();
    await harness.connect();
    RealtimeAttempt.findOne.mockResolvedValue(null);

    await harness.handlers.get('answer:submit')({
      examId: examId.toString(),
      attemptId: attemptId.toString(),
      questionId: questionId.toString(),
      answer: 'B',
      eventId: 'foreign-attempt',
      sequenceNumber: 1
    });

    expect(RealtimeAttempt.findOne).toHaveBeenCalledWith({
      _id: attemptId.toString(),
      examId: examId.toString(),
      studentId: studentId.toString()
    });
    expect(emitted(harness.socket, 'exam:error').message).toBe('Attempt not found');
    expect(RealtimeAttempt.findOneAndUpdate).not.toHaveBeenCalled();
  });

  test('submits the current server answers once and saves a completed Attempt', async () => {
    const harness = createRealtimeHarness();
    await harness.connect();
    const active = session({
      answers: [{ questionId, selectedOption: 'B' }],
      lastSequenceNumber: 1
    });
    const submitted = session({
      answers: active.answers,
      status: 'submitted',
      lastSequenceNumber: 2,
      submittedAt: new Date()
    });
    RealtimeAttempt.findOne.mockResolvedValue(active);
    RealtimeAttempt.findOneAndUpdate.mockResolvedValue(submitted);
    Exam.findOne.mockReturnValue(query(examDocument()));
    Attempt.findOneAndUpdate.mockResolvedValue({ _id: new mongoose.Types.ObjectId() });
    RealtimeAttempt.updateOne.mockResolvedValue({ acknowledged: true });

    await harness.handlers.get('exam:submit')({
      examId: examId.toString(),
      attemptId: attemptId.toString(),
      eventId: 'submit-event',
      sequenceNumber: 2
    });

    expect(RealtimeAttempt.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'in_progress', lastSequenceNumber: { $lt: 2 } }),
      expect.any(Array),
      { new: true }
    );
    const finalAttemptUpdate = Attempt.findOneAndUpdate.mock.calls[0];
    expect(finalAttemptUpdate[0]).toEqual({ realtimeAttemptId: attemptId });
    expect(finalAttemptUpdate[1].$setOnInsert).toMatchObject({
      studentId,
      examId,
      score: null,
      status: 'PENDING',
      feedback: null,
      totalQuestions: 1,
      answers: [{ questionId, selectedOption: 'B' }]
    });
    expect(finalAttemptUpdate[2]).toMatchObject({ upsert: true, new: true });
    expect(RealtimeAttempt.updateOne).toHaveBeenCalled();
  });
});
