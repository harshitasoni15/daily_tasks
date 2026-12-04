const { randomUUID } = require("node:crypto");
const express = require("express");

const EXAM_ID = "64f000000000000000000001";
const QUESTION_ID = "64f000000000000000000101";
const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

function createInitialState() {
  return {
    exams: new Map([
      [
        EXAM_ID,
        {
          id: EXAM_ID,
          title: "HTTP Basics",
          questions: [
            {
              id: QUESTION_ID,
              prompt: "Which protocol encrypts web traffic?",
              options: ["HTTP", "HTTPS", "FTP"],
              correctAnswer: "HTTPS",
            },
          ],
        },
      ],
    ]),
    attempts: new Map(),
    auditTrail: [],
  };
}

function createCorsMiddleware(allowedOrigin, logger = console.info) {
  return (req, res, next) => {
    const origin = req.get("Origin");
    res.vary("Origin");
    res.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.set("Access-Control-Allow-Headers", "Content-Type");

    if (origin && origin !== allowedOrigin) {
      logger(
        JSON.stringify({
          action: "cors_origin_rejected",
          origin,
          method: req.method,
          path: req.path,
        }),
      );
      return res.status(403).json({ error: "Origin is not allowed" });
    }

    if (origin) {
      res.set("Access-Control-Allow-Origin", allowedOrigin);
    }

    if (req.method === "OPTIONS") {
      return res.sendStatus(204);
    }

    return next();
  };
}

function createHandlers({ state, logger = console.info }) {
  function getQuestions(req, res) {
    const { examId } = req.params;
    if (!OBJECT_ID_PATTERN.test(examId)) {
      return res.status(400).json({ error: "Exam ID must be a 24-character hex ID" });
    }

    const exam = state.exams.get(examId);
    if (!exam) {
      return res.status(404).json({ error: "Exam not found" });
    }

    logger(JSON.stringify({ action: "questions_requested", examId }));
    return res.status(200).json({
      examId: exam.id,
      title: exam.title,
      questions: exam.questions.map(({ id, prompt, options }) => ({
        id,
        prompt,
        options,
      })),
    });
  }

  function submitAttempt(req, res) {
    const { examId } = req.params;
    if (!OBJECT_ID_PATTERN.test(examId)) {
      return res.status(400).json({ error: "Exam ID must be a 24-character hex ID" });
    }

    const exam = state.exams.get(examId);
    if (!exam) {
      return res.status(404).json({ error: "Exam not found" });
    }

    const body = req.body;
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      typeof body.studentId !== "string" ||
      !body.studentId.trim() ||
      !Array.isArray(body.answers) ||
      body.answers.length === 0
    ) {
      return res.status(400).json({
        error: "studentId and a non-empty answers array are required",
      });
    }

    const validAnswers = [];
    for (const answer of body.answers) {
      if (
        !answer ||
        typeof answer !== "object" ||
        Array.isArray(answer) ||
        typeof answer.questionId !== "string" ||
        !OBJECT_ID_PATTERN.test(answer.questionId) ||
        typeof answer.answer !== "string" ||
        !answer.answer.trim()
      ) {
        return res.status(400).json({
          error: "Each answer requires a valid questionId and non-empty answer",
        });
      }

      if (!exam.questions.some((question) => question.id === answer.questionId)) {
        return res.status(400).json({ error: "Question does not belong to this exam" });
      }

      validAnswers.push({
        questionId: answer.questionId,
        submittedAnswer: answer.answer.trim(),
      });
    }

    const submittedAt = new Date().toISOString();
    const attemptId = randomUUID();
    const auditTrail = validAnswers.map(({ questionId, submittedAnswer }) => ({
      action: "answer_submitted",
      studentId: body.studentId.trim(),
      examId: exam.id,
      questionId,
      submittedAnswer,
      timestamp: submittedAt,
    }));

    const attempt = {
      attemptId,
      studentId: body.studentId.trim(),
      examId: exam.id,
      submittedAt,
      answers: validAnswers,
      auditTrail,
    };

    state.attempts.set(attemptId, attempt);
    state.auditTrail.push(...auditTrail);
    logger(
      JSON.stringify({
        action: "answer_submitted",
        attemptId,
        studentId: attempt.studentId,
        examId: exam.id,
        questionCount: validAnswers.length,
      }),
    );
    return res.status(201).json(attempt);
  }

  function getAttempt(req, res) {
    const { examId, attemptId } = req.params;
    if (!OBJECT_ID_PATTERN.test(examId)) {
      return res.status(400).json({ error: "Exam ID must be a 24-character hex ID" });
    }

    if (!state.exams.has(examId)) {
      return res.status(404).json({ error: "Exam not found" });
    }

    const attempt = state.attempts.get(attemptId);
    if (!attempt || attempt.examId !== examId) {
      return res.status(404).json({ error: "Attempt not found for this exam" });
    }

    logger(JSON.stringify({ action: "attempt_audit_requested", examId, attemptId }));
    return res.status(200).json(attempt);
  }

  return { getQuestions, submitAttempt, getAttempt };
}

function createApp({
  allowedOrigin = process.env.FRONTEND_ORIGIN || "http://localhost:5173",
  state = createInitialState(),
  logger = console.info,
} = {}) {
  const app = express();
  const handlers = createHandlers({ state, logger });

  app.use(createCorsMiddleware(allowedOrigin, logger));
  app.use(express.json({ limit: "16kb" }));

  app.get("/api/exams/:examId/questions", handlers.getQuestions);
  app.post("/api/exams/:examId/attempts", handlers.submitAttempt);
  app.get(
    "/api/exams/:examId/attempts/:attemptId",
    handlers.getAttempt,
  );
  app.use((req, res) => res.status(404).json({ error: "Route not found" }));

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof SyntaxError && error.status === 400 && "body" in error) {
      return res.status(400).json({ error: "Request body must be valid JSON" });
    }
    logger(
      JSON.stringify({
        action: "request_failed",
        method: req.method,
        path: req.path,
        error: error.name || "Error",
      }),
    );
    return res.status(500).json({ error: "Internal server error" });
  });

  return app;
}

module.exports = {
  createApp,
  createCorsMiddleware,
  createHandlers,
  createInitialState,
  EXAM_ID,
  QUESTION_ID,
};
