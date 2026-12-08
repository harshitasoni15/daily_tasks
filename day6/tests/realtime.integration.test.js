require('dotenv').config();
process.env.JWT_SECRET = 'realtime-integration-secret-at-least-thirty-two-characters';

const http = require('http');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { Server } = require('socket.io');
const { io: createClient } = require('socket.io-client');
const { MongoMemoryServer } = require('mongodb-memory-server');
const Attempt = require('../src/models/Attempt');
const Exam = require('../src/models/Exam');
const RealtimeAttempt = require('../src/models/RealtimeAttempt');
const { attachAttemptRealtime } = require('../src/realtime/attemptRealtime');

const JWT_SECRET = process.env.JWT_SECRET;
let mongoServer;
let httpServer;
let ioServer;
let baseUrl;
let exam;
let studentId;
let otherStudentId;
let studentToken;
let otherStudentToken;

function createToken(id) {
  return jwt.sign({ sub: id.toString(), role: 'student' }, JWT_SECRET, { expiresIn: '1h' });
}

function connectClient(token) {
  return new Promise((resolve, reject) => {
    const socket = createClient(baseUrl, {
      auth: { token },
      reconnection: false,
      timeout: 5000
    });
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

function nextEvent(socket, eventName) {
  return new Promise((resolve) => socket.once(eventName, resolve));
}

async function waitFor(predicate, message) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(message);
}

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await Promise.all([Exam.init(), Attempt.init(), RealtimeAttempt.init()]);

  studentId = new mongoose.Types.ObjectId();
  otherStudentId = new mongoose.Types.ObjectId();
  studentToken = createToken(studentId);
  otherStudentToken = createToken(otherStudentId);
  exam = await Exam.create({
    title: 'Realtime Exam',
    published: true,
    questions: [{
      prompt: 'Which protocol is encrypted?',
      options: [{ key: 'A', text: 'HTTP' }, { key: 'B', text: 'HTTPS' }],
      correctOption: 'B'
    }]
  });

  httpServer = http.createServer();
  ioServer = new Server(httpServer);
  attachAttemptRealtime(ioServer, { jwtSecret: JWT_SECRET });
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${httpServer.address().port}`;
});

beforeEach(async () => {
  await Promise.all([RealtimeAttempt.deleteMany({}), Attempt.deleteMany({})]);
});

afterAll(async () => {
  if (ioServer) await new Promise((resolve) => ioServer.close(resolve));
  if (httpServer && httpServer.listening) {
    await new Promise((resolve) => httpServer.close(resolve));
  }
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

describe('real Socket.IO exam attempt flow', () => {
  test('joins, delivers questions, saves idempotent answers, rejects stale events, reconnects, and submits', async () => {
    const socket = await connectClient(studentToken);
    const joinedPromise = nextEvent(socket, 'exam:joined');
    const questionPromise = nextEvent(socket, 'question:deliver');
    socket.emit('exam:join', { examId: exam.id, eventId: 'join-1' });
    const [joined, delivered] = await Promise.all([joinedPromise, questionPromise]);

    expect(joined.status).toBe('in_progress');
    expect(delivered.questionId).toBe(exam.questions[0]._id.toString());
    expect(JSON.stringify(delivered)).not.toContain('correctOption');

    const answerEvent = {
      examId: exam.id,
      attemptId: joined.attemptId,
      questionId: delivered.questionId,
      answer: 'A',
      eventId: 'answer-idempotency-1',
      sequenceNumber: 1
    };
    const answerSaved = nextEvent(socket, 'answer:saved');
    const answerAck = socket.emitWithAck('answer:submit', answerEvent);
    const [saved, ack] = await Promise.all([answerSaved, answerAck]);
    expect(saved.answer).toBe('A');
    expect(ack.success).toBe(true);

    const duplicateAck = await socket.emitWithAck('answer:submit', answerEvent);
    expect(duplicateAck.success).toBe(true);
    expect((await RealtimeAttempt.findById(joined.attemptId)).auditTrail
      .filter((event) => event.eventId === answerEvent.eventId)).toHaveLength(1);

    const updatedAnswerPromise = nextEvent(socket, 'answer:saved');
    const updatedAnswerAck = await socket.emitWithAck('answer:submit', {
      ...answerEvent,
      answer: 'B',
      eventId: 'answer-update-2',
      sequenceNumber: 2
    });
    expect(updatedAnswerAck.success).toBe(true);
    expect((await updatedAnswerPromise).answer).toBe('B');

    const staleError = nextEvent(socket, 'exam:error');
    const staleAck = socket.emitWithAck('question:navigate', {
      examId: exam.id,
      attemptId: joined.attemptId,
      questionId: delivered.questionId,
      eventId: 'stale-event',
      sequenceNumber: 2
    });
    expect((await staleAck).success).toBe(false);
    expect((await staleError).message).toMatch(/Stale/);

    socket.disconnect();
    await waitFor(async () => {
      const current = await RealtimeAttempt.findById(joined.attemptId);
      return current.auditTrail.some((event) => event.eventType === 'student_disconnected');
    }, 'disconnect audit event was not written');

    const reconnected = await connectClient(studentToken);
    const restoredPromise = nextEvent(reconnected, 'exam:joined');
    const restoredQuestionPromise = nextEvent(reconnected, 'question:deliver');
    reconnected.emit('exam:join', {
      examId: exam.id,
      attemptId: joined.attemptId,
      eventId: 'rejoin-1'
    });
    const [restored, restoredQuestion] = await Promise.all([
      restoredPromise,
      restoredQuestionPromise
    ]);
    expect(restored.answers).toEqual([
      expect.objectContaining({ questionId: delivered.questionId, selectedOption: 'B' })
    ]);
    expect(restoredQuestion.questionId).toBe(delivered.questionId);

    const updatedPromise = nextEvent(reconnected, 'exam:updated');
    const submittedAck = await reconnected.emitWithAck('exam:submit', {
      examId: exam.id,
      attemptId: joined.attemptId,
      eventId: 'submit-1',
      sequenceNumber: 3
    });
    expect(submittedAck.success).toBe(true);
    expect((await updatedPromise).status).toBe('submitted');

    const savedAttempt = await Attempt.findOne({ realtimeAttemptId: joined.attemptId });
    expect(savedAttempt).toMatchObject({
      studentId,
      examId: exam._id,
      score: 1,
      totalQuestions: 1
    });
    const finalSession = await RealtimeAttempt.findById(joined.attemptId);
    expect(finalSession.auditTrail.map((event) => event.eventType)).toEqual(expect.arrayContaining([
      'exam_started',
      'student_joined',
      'question_viewed',
      'answer_submitted',
      'student_disconnected',
      'student_reconnected',
      'exam_submitted'
    ]));
    expect(finalSession.finalAttemptId.toString()).toBe(savedAttempt._id.toString());
    reconnected.disconnect();
  });

  test('does not let a different authenticated student join an attempt', async () => {
    const owner = await connectClient(studentToken);
    const joinedPromise = nextEvent(owner, 'exam:joined');
    owner.emit('exam:join', { examId: exam.id, eventId: 'owner-join' });
    const joined = await joinedPromise;

    const otherStudent = await connectClient(otherStudentToken);
    const errorPromise = nextEvent(otherStudent, 'exam:error');
    const ack = await otherStudent.emitWithAck('exam:join', {
      examId: exam.id,
      attemptId: joined.attemptId,
      eventId: 'foreign-join'
    });
    expect(ack.success).toBe(false);
    expect((await errorPromise).message).toBe('Attempt not found');
    expect(await RealtimeAttempt.findById(joined.attemptId)).toMatchObject({
      studentId,
      status: 'in_progress'
    });

    owner.disconnect();
    otherStudent.disconnect();
  });
});
