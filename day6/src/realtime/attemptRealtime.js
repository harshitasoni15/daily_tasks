const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const Attempt = require('../models/Attempt');
const Exam = require('../models/Exam');
const RealtimeAttempt = require('../models/RealtimeAttempt');
const AppError = require('../errors/AppError');
const { getJwtSecret } = require('../utils/token');
const { enqueueQuizResult } = require('../queue/quizResultQueue');

const CLIENT_EVENTS = {
  join: new Set(['examId', 'attemptId', 'eventId']),
  answer: new Set(['examId', 'attemptId', 'questionId', 'answer', 'eventId', 'sequenceNumber']),
  navigate: new Set(['examId', 'attemptId', 'questionId', 'eventId', 'sequenceNumber']),
  submit: new Set(['examId', 'attemptId', 'eventId', 'sequenceNumber'])
};

function createAuditEvent({
  eventId = crypto.randomUUID(),
  eventType,
  studentId,
  examId,
  attemptId,
  timestamp = new Date(),
  sequenceNumber,
  metadata = {}
}) {
  return {
    eventId,
    eventType,
    studentId: new mongoose.Types.ObjectId(studentId),
    examId: new mongoose.Types.ObjectId(examId),
    attemptId: new mongoose.Types.ObjectId(attemptId),
    timestamp,
    sequenceNumber,
    metadata
  };
}

function validatePayload(payload, allowedFields, requireSequence = false) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
      Object.keys(payload).some((field) => !allowedFields.has(field)) ||
      !mongoose.isObjectIdOrHexString(payload.examId) ||
      typeof payload.eventId !== 'string' ||
      payload.eventId.length < 1 ||
      payload.eventId.length > 128) {
    throw new AppError(400, 'Invalid realtime event payload');
  }
  if (payload.attemptId !== undefined && !mongoose.isObjectIdOrHexString(payload.attemptId)) {
    throw new AppError(400, 'Invalid attempt ID');
  }
  if (requireSequence) {
    if (!mongoose.isObjectIdOrHexString(payload.attemptId)) {
      throw new AppError(400, 'Attempt ID is required');
    }
    if (!Number.isSafeInteger(payload.sequenceNumber) || payload.sequenceNumber < 1) {
      throw new AppError(400, 'A positive sequenceNumber is required');
    }
    if ((allowedFields === CLIENT_EVENTS.answer || allowedFields === CLIENT_EVENTS.navigate) &&
        !mongoose.isObjectIdOrHexString(payload.questionId)) {
      throw new AppError(400, 'A valid questionId is required');
    }
    if (allowedFields === CLIENT_EVENTS.answer &&
        (typeof payload.answer !== 'string' || !payload.answer.trim() || payload.answer.trim().length > 10)) {
      throw new AppError(400, 'Answer must be a valid option key');
    }
  }
}

function toQuestion(question) {
  return {
    questionId: question._id.toString(),
    prompt: question.prompt,
    options: question.options.map((option) => ({ key: option.key, text: option.text }))
  };
}

function getQuestion(exam, questionId) {
  return exam.questions.find((question) => question._id.toString() === questionId.toString());
}

function attemptRoom(attemptId, studentId) {
  return `attempt:${attemptId}:student:${studentId}`;
}

function updatedAttemptPipeline(event, changes) {
  const values = {
    lastSequenceNumber: event.sequenceNumber,
    auditTrail: {
      $concatArrays: [
        { $ifNull: ['$auditTrail', []] },
        [{ $literal: event }]
      ]
    },
    updatedAt: { $literal: event.timestamp }
  };

  if (changes.currentQuestionId !== undefined) {
    values.currentQuestionId = { $literal: changes.currentQuestionId };
  }
  if (changes.status !== undefined) {
    values.status = { $literal: changes.status };
  }
  if (changes.submittedAt !== undefined) {
    values.submittedAt = { $literal: changes.submittedAt };
  }
  if (changes.answer) {
    const questionId = changes.answer.questionId;
    const selectedOption = changes.answer.selectedOption;
    values.answers = {
      $let: {
        vars: {
          existing: {
            $filter: {
              input: { $ifNull: ['$answers', []] },
              as: 'answer',
              cond: { $eq: ['$$answer.questionId', questionId] }
            }
          }
        },
        in: {
          $cond: [
            { $gt: [{ $size: '$$existing' }, 0] },
            {
              $map: {
                input: { $ifNull: ['$answers', []] },
                as: 'answer',
                in: {
                  $cond: [
                    { $eq: ['$$answer.questionId', questionId] },
                    {
                      $mergeObjects: [
                        '$$answer',
                        { selectedOption: { $literal: selectedOption } }
                      ]
                    },
                    '$$answer'
                  ]
                }
              }
            },
            {
              $concatArrays: [
                { $ifNull: ['$answers', []] },
                [{ $literal: { questionId, selectedOption } }]
              ]
            }
          ]
        }
      }
    };
  }

  return [{ $set: values }];
}

function emitAttemptUpdate(io, session, event, eventType) {
  const payload = {
    eventId: event.eventId,
    eventType,
    examId: session.examId.toString(),
    attemptId: session._id.toString(),
    studentId: session.studentId.toString(),
    status: session.status,
    sequenceNumber: session.lastSequenceNumber,
    currentQuestionId: session.currentQuestionId ? session.currentQuestionId.toString() : null,
    timestamp: event.timestamp.toISOString()
  };
  if (event.submittedAttemptId) {
    payload.submittedAttemptId = event.submittedAttemptId;
  }
  io.to(attemptRoom(session._id.toString(), session.studentId.toString())).emit('exam:updated', payload);
}

async function emitLatestAttemptState(io, session, eventId) {
  const latest = await RealtimeAttempt.findOne({
    _id: session._id,
    studentId: session.studentId,
    examId: session.examId
  });
  if (latest) {
    emitAttemptUpdate(io, latest, {
      eventId,
      timestamp: new Date()
    }, 'state_sync');
  }
}

async function findExam(examId, includeAnswerKeys = false) {
  let query = Exam.findOne({ _id: examId, published: true });
  if (includeAnswerKeys) {
    query = query.select('+questions.correctOption');
  }
  const exam = await query;
  if (!exam) {
    throw new AppError(404, 'Exam not found');
  }
  return exam;
}

async function appendJoinAudit(session, event) {
  if (session.auditTrail.some((auditEvent) => auditEvent.eventId === event.eventId)) {
    return session;
  }
  const questionId = session.currentQuestionId || null;
  const auditEvents = [
    createAuditEvent({
      eventId: event.eventId,
      eventType: 'student_reconnected',
      studentId: session.studentId,
      examId: session.examId,
      attemptId: session._id,
      timestamp: event.timestamp,
      sequenceNumber: session.lastSequenceNumber,
      metadata: {}
    })
  ];
  if (questionId) {
    auditEvents.push(createAuditEvent({
      eventType: 'question_viewed',
      studentId: session.studentId,
      examId: session.examId,
      attemptId: session._id,
      timestamp: event.timestamp,
      sequenceNumber: session.lastSequenceNumber,
      metadata: { questionId: questionId.toString() }
    }));
  }

  const updated = await RealtimeAttempt.findOneAndUpdate(
    {
      _id: session._id,
      studentId: session.studentId,
      'auditTrail.eventId': { $ne: event.eventId }
    },
    { $push: { auditTrail: { $each: auditEvents } } },
    { new: true }
  );
  return updated || RealtimeAttempt.findById(session._id);
}

async function restoreSubmittedAttempt(session, exam) {
  const answers = session.answers.map((answer) => ({
    questionId: answer.questionId,
    selectedOption: answer.selectedOption
  }));
  const attempt = await Attempt.findOneAndUpdate(
    { realtimeAttemptId: session._id },
    {
      $setOnInsert: {
        realtimeAttemptId: session._id,
        studentId: session.studentId,
        examId: session.examId,
        answers,
        totalQuestions: exam.questions.length,
        submittedAt: session.submittedAt || session.updatedAt || new Date(),
        status: 'PENDING',
        score: null,
        feedback: null
      }
    },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );

  if (!session.finalAttemptId || session.finalAttemptId.toString() !== attempt._id.toString()) {
    await RealtimeAttempt.updateOne(
      { _id: session._id, studentId: session.studentId },
      { $set: { finalAttemptId: attempt._id } }
    );
    session.finalAttemptId = attempt._id;
  }
  if (attempt.status !== 'COMPLETED') {
    try {
      await enqueueQuizResult({
        quizAttemptId: attempt._id.toString(),
        studentId: session.studentId.toString(),
        quizId: session.examId.toString(),
        submittedAt: attempt.submittedAt.toISOString()
      });
    } catch (error) {
      console.error(JSON.stringify({
        event: 'quiz_job_enqueue_failed',
        quizAttemptId: attempt._id.toString()
      }));
    }
  }
  return attempt;
}

function attachAttemptRealtime(io, { jwtSecret = getJwtSecret() } = {}) {
  io.use((socket, next) => {
    const token = socket.handshake.auth && socket.handshake.auth.token;
    if (typeof token !== 'string' || !token) {
      return next(new Error('Authentication required'));
    }

    try {
      const payload = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
      if (payload.role !== 'student' || !mongoose.isObjectIdOrHexString(payload.sub)) {
        return next(new Error('Student authentication required'));
      }
      socket.data.user = { id: payload.sub, role: payload.role };
      return next();
    } catch (error) {
      return next(new Error('Invalid or expired token'));
    }
  });

  io.on('connection', (socket) => {
    async function handle(eventName, payload, callback) {
      try {
        const result = await eventName(payload);
        if (typeof callback === 'function') callback({ success: true, data: result });
      } catch (error) {
        const response = {
          success: false,
          code: error instanceof AppError ? `HTTP_${error.statusCode}` : 'REALTIME_ERROR',
          message: error instanceof AppError ? error.message : 'Unable to process exam event',
          timestamp: new Date().toISOString()
        };
        socket.emit('exam:error', response);
        if (typeof callback === 'function') callback(response);
      }
    }

    async function joinExam(payload) {
      validatePayload(payload, CLIENT_EVENTS.join);
      const studentId = socket.data.user.id;
      const exam = await findExam(payload.examId);
      let session;

      if (payload.attemptId) {
        session = await RealtimeAttempt.findOne({
          _id: payload.attemptId,
          examId: exam._id,
          studentId
        });
        if (!session) throw new AppError(404, 'Attempt not found');
        if (session.status === 'in_progress') {
          session = await appendJoinAudit(session, {
            eventId: payload.eventId,
            timestamp: new Date()
          });
        }
      } else {
        session = await RealtimeAttempt.findOne({
          examId: exam._id,
          studentId,
          status: 'in_progress'
        });
        if (!session) {
          const now = new Date();
          const startedEvent = createAuditEvent({
            eventType: 'exam_started',
            studentId,
            examId: exam._id,
            attemptId: new mongoose.Types.ObjectId(),
            timestamp: now,
            sequenceNumber: 0
          });
          const sessionId = startedEvent.attemptId;
          const firstQuestion = exam.questions[0];
          const joinedEvent = createAuditEvent({
            eventId: payload.eventId,
            eventType: 'student_joined',
            studentId,
            examId: exam._id,
            attemptId: sessionId,
            timestamp: now,
            sequenceNumber: 0
          });
          const questionEvent = createAuditEvent({
            eventType: 'question_viewed',
            studentId,
            examId: exam._id,
            attemptId: sessionId,
            timestamp: now,
            sequenceNumber: 0,
            metadata: { questionId: firstQuestion._id.toString() }
          });
          try {
            session = await RealtimeAttempt.create({
              _id: sessionId,
              studentId,
              examId: exam._id,
              currentQuestionId: firstQuestion._id,
              auditTrail: [startedEvent, joinedEvent, questionEvent]
            });
          } catch (error) {
            if (error.code !== 11000) throw error;
            session = await RealtimeAttempt.findOne({
              examId: exam._id,
              studentId,
              status: 'in_progress'
            });
          }
        } else {
          session = await appendJoinAudit(session, {
            eventId: payload.eventId,
            timestamp: new Date()
          });
        }
      }

      if (session.status === 'submitted') {
        const finalExam = await findExam(payload.examId, true);
        const finalAttempt = await restoreSubmittedAttempt(session, finalExam);
        socket.data.attemptId = session._id.toString();
        socket.data.examId = session.examId.toString();
        socket.data.studentId = studentId;
        await socket.join(attemptRoom(session._id.toString(), studentId));
        socket.emit('exam:joined', {
          eventId: payload.eventId,
          examId: session.examId.toString(),
          attemptId: session._id.toString(),
          studentId,
          status: session.status,
          sequenceNumber: session.lastSequenceNumber,
          answers: session.answers,
          submittedAttemptId: finalAttempt._id.toString(),
          timestamp: new Date().toISOString()
        });
        return;
      }

      socket.data.attemptId = session._id.toString();
      socket.data.examId = session.examId.toString();
      socket.data.studentId = studentId;
      await socket.join(attemptRoom(session._id.toString(), studentId));
      socket.emit('exam:joined', {
        eventId: payload.eventId,
        examId: session.examId.toString(),
        attemptId: session._id.toString(),
        studentId,
        status: session.status,
        sequenceNumber: session.lastSequenceNumber,
        currentQuestionId: session.currentQuestionId.toString(),
        answers: session.answers,
        timestamp: new Date().toISOString()
      });

      const question = getQuestion(exam, session.currentQuestionId);
      if (!question) throw new AppError(409, 'Current exam question is no longer available');
      socket.emit('question:deliver', {
        eventId: crypto.randomUUID(),
        examId: exam._id.toString(),
        attemptId: session._id.toString(),
        studentId,
        sequenceNumber: session.lastSequenceNumber,
        timestamp: new Date().toISOString(),
        ...toQuestion(question)
      });
    }

    async function getOwnedSession(payload, allowedFields, requireSequence = true, allowSubmitted = false) {
      validatePayload(payload, allowedFields, requireSequence);
      const session = await RealtimeAttempt.findOne({
        _id: payload.attemptId,
        examId: payload.examId,
        studentId: socket.data.user.id
      });
      if (!session) throw new AppError(404, 'Attempt not found');
      if (!allowSubmitted && session.status !== 'in_progress') {
        throw new AppError(409, 'Exam attempt has already been submitted');
      }
      return session;
    }

    async function updateAttempt(payload, eventType, changes = {}) {
      const session = await getOwnedSession(payload, changes.allowedFields || CLIENT_EVENTS.navigate);
      const exam = await findExam(payload.examId);
      let question = null;
      if (changes.questionId) {
        question = getQuestion(exam, changes.questionId);
        if (!question) throw new AppError(400, 'Question does not belong to this exam');
      }
      if (eventType === 'answer_submitted' &&
          !question.options.some((option) => option.key === payload.answer.trim())) {
        throw new AppError(400, 'Answer is not a valid option for this question');
      }

      const priorEvent = session.auditTrail.find((entry) => entry.eventId === payload.eventId);
      if (priorEvent) {
        if (eventType === 'answer_submitted') {
          const savedQuestionId = priorEvent.metadata.questionId;
          const savedAnswer = priorEvent.metadata.answer;
          socket.emit('answer:saved', {
            eventId: priorEvent.eventId,
            examId: session.examId.toString(),
            attemptId: session._id.toString(),
            studentId: session.studentId.toString(),
            questionId: savedQuestionId,
            answer: savedAnswer,
            sequenceNumber: priorEvent.sequenceNumber,
            duplicate: true,
            timestamp: priorEvent.timestamp.toISOString()
          });
        }
        emitAttemptUpdate(io, session, priorEvent, eventType);
        return;
      }

      if (payload.sequenceNumber <= session.lastSequenceNumber) {
        await emitLatestAttemptState(io, session, payload.eventId);
        throw new AppError(409, 'Stale event rejected');
      }

      const now = new Date();
      const auditEvent = createAuditEvent({
        eventId: payload.eventId,
        eventType,
        studentId: session.studentId,
        examId: session.examId,
        attemptId: session._id,
        timestamp: now,
        sequenceNumber: payload.sequenceNumber,
        metadata: eventType === 'answer_submitted'
          ? { questionId: payload.questionId, answer: payload.answer.trim() }
          : { questionId: payload.questionId }
      });
      const updated = await RealtimeAttempt.findOneAndUpdate(
        {
          _id: session._id,
          examId: session.examId,
          studentId: session.studentId,
          status: 'in_progress',
          lastSequenceNumber: { $lt: payload.sequenceNumber },
          'auditTrail.eventId': { $ne: payload.eventId }
        },
        updatedAttemptPipeline(auditEvent, {
          currentQuestionId: question ? question._id : undefined,
          answer: eventType === 'answer_submitted'
            ? {
              questionId: question._id,
              selectedOption: payload.answer.trim()
            }
            : undefined
        }),
        { new: true }
      );
      if (!updated) {
        await emitLatestAttemptState(io, session, payload.eventId);
        throw new AppError(409, 'Stale or duplicate event rejected');
      }

      if (eventType === 'answer_submitted') {
        socket.emit('answer:saved', {
          eventId: payload.eventId,
          examId: updated.examId.toString(),
          attemptId: updated._id.toString(),
          studentId: updated.studentId.toString(),
          questionId: payload.questionId,
          answer: payload.answer.trim(),
          sequenceNumber: updated.lastSequenceNumber,
          duplicate: false,
          timestamp: now.toISOString()
        });
      } else {
        socket.emit('question:deliver', {
          eventId: crypto.randomUUID(),
          examId: exam._id.toString(),
          attemptId: updated._id.toString(),
          studentId: updated.studentId.toString(),
          sequenceNumber: updated.lastSequenceNumber,
          timestamp: now.toISOString(),
          ...toQuestion(question)
        });
      }
      emitAttemptUpdate(io, updated, auditEvent, eventType);
    }

    async function submitExam(payload) {
      const session = await getOwnedSession(payload, CLIENT_EVENTS.submit, true, true);
      const priorEvent = session.auditTrail.find((entry) => entry.eventId === payload.eventId);
      if (priorEvent) {
        const exam = await findExam(payload.examId, true);
        const finalAttempt = await restoreSubmittedAttempt(session, exam);
        socket.emit('exam:updated', {
          eventId: priorEvent.eventId,
          examId: session.examId.toString(),
          attemptId: session._id.toString(),
          studentId: session.studentId.toString(),
          status: 'submitted',
          submittedAttemptId: finalAttempt._id.toString(),
          sequenceNumber: session.lastSequenceNumber,
          timestamp: priorEvent.timestamp.toISOString()
        });
        return;
      }
      if (payload.sequenceNumber <= session.lastSequenceNumber) {
        await emitLatestAttemptState(io, session, payload.eventId);
        throw new AppError(409, 'Stale event rejected');
      }

      const now = new Date();
      const auditEvent = createAuditEvent({
        eventId: payload.eventId,
        eventType: 'exam_submitted',
        studentId: session.studentId,
        examId: session.examId,
        attemptId: session._id,
        timestamp: now,
        sequenceNumber: payload.sequenceNumber,
        metadata: {}
      });
      const updated = await RealtimeAttempt.findOneAndUpdate(
        {
          _id: session._id,
          examId: session.examId,
          studentId: session.studentId,
          status: 'in_progress',
          lastSequenceNumber: { $lt: payload.sequenceNumber },
          'auditTrail.eventId': { $ne: payload.eventId }
        },
        updatedAttemptPipeline(auditEvent, { status: 'submitted', submittedAt: now }),
        { new: true }
      );
      if (!updated) {
        await emitLatestAttemptState(io, session, payload.eventId);
        throw new AppError(409, 'Stale or duplicate event rejected');
      }

      const exam = await findExam(payload.examId, true);
      const finalAttempt = await restoreSubmittedAttempt(updated, exam);
      const responseEvent = {
        ...auditEvent,
        submittedAttemptId: finalAttempt._id.toString()
      };
      emitAttemptUpdate(io, updated, responseEvent, 'exam_submitted');
    }

    socket.on('exam:join', (payload, callback) => {
      return handle(joinExam, payload, callback);
    });
    socket.on('answer:submit', (payload, callback) => {
      return handle((data) => updateAttempt(
        data,
        'answer_submitted',
        { questionId: data.questionId, allowedFields: CLIENT_EVENTS.answer }
      ), payload, callback);
    });
    socket.on('question:navigate', (payload, callback) => {
      return handle((data) => updateAttempt(
        data,
        'question_viewed',
        { questionId: data.questionId, allowedFields: CLIENT_EVENTS.navigate }
      ), payload, callback);
    });
    socket.on('exam:submit', (payload, callback) => {
      return handle(submitExam, payload, callback);
    });

    socket.on('disconnect', () => {
      if (!socket.data.attemptId) return;
      const now = new Date();
      RealtimeAttempt.findOneAndUpdate(
        {
          _id: socket.data.attemptId,
          studentId: socket.data.studentId,
          status: 'in_progress'
        },
        {
          $push: {
            auditTrail: createAuditEvent({
              eventType: 'student_disconnected',
              studentId: socket.data.studentId,
              examId: socket.data.examId,
              attemptId: socket.data.attemptId,
              timestamp: now,
              sequenceNumber: 0,
              metadata: {}
            })
          }
        }
      ).catch(() => {
        socket.emit('exam:error', {
          code: 'AUDIT_WRITE_FAILED',
          message: 'Unable to record disconnect event',
          timestamp: new Date().toISOString()
        });
      });
    });
  });
}

module.exports = { attachAttemptRealtime, validatePayload, toQuestion };
