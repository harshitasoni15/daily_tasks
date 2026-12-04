const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const {
  createCorsMiddleware,
  createHandlers,
  createInitialState,
  EXAM_ID,
  QUESTION_ID,
} = require("../src/app");

const allowedOrigin = "http://localhost:5173";
let state;
let handlers;

function createResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    vary(value) {
      this.headers.Vary = value;
      return this;
    },
    set(name, value) {
      this.headers[name] = value;
      return this;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
    sendStatus(code) {
      this.statusCode = code;
      return this;
    },
  };
}

before(() => {
  state = createInitialState();
  handlers = createHandlers({ state, logger: () => {} });
});

test("delivers an exam's questions without its answer key", () => {
  const res = createResponse();
  handlers.getQuestions({ params: { examId: EXAM_ID } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.questions[0].id, QUESTION_ID);
  assert.equal(JSON.stringify(res.body).includes("correctAnswer"), false);
});

test("rejects a wrong CORS origin and allows the configured origin", () => {
  const cors = createCorsMiddleware(allowedOrigin, () => {});
  const deniedResponse = createResponse();
  let deniedNext = false;
  cors(
    { get: () => "http://localhost:5174", method: "OPTIONS", path: "/api/exams" },
    deniedResponse,
    () => {
      deniedNext = true;
    },
  );

  const allowedResponse = createResponse();
  let allowedNext = false;
  cors(
    { get: () => allowedOrigin, method: "OPTIONS", path: "/api/exams" },
    allowedResponse,
    () => {
      allowedNext = true;
    },
  );

  assert.equal(deniedResponse.statusCode, 403);
  assert.equal(deniedResponse.headers["Access-Control-Allow-Origin"], undefined);
  assert.equal(deniedNext, false);
  assert.equal(allowedResponse.statusCode, 204);
  assert.equal(allowedResponse.headers["Access-Control-Allow-Origin"], allowedOrigin);
  assert.equal(allowedNext, false);
});

test("accepts an answer and records all required audit fields", () => {
  const res = createResponse();
  handlers.submitAttempt(
    {
      params: { examId: EXAM_ID },
      body: {
        studentId: "student-42",
        answers: [{ questionId: QUESTION_ID, answer: "HTTPS" }],
      },
    },
    res,
  );

  const audit = res.body.auditTrail[0];
  assert.equal(res.statusCode, 201);
  assert.equal(audit.action, "answer_submitted");
  assert.equal(audit.studentId, "student-42");
  assert.equal(audit.examId, EXAM_ID);
  assert.equal(audit.questionId, QUESTION_ID);
  assert.equal(audit.submittedAnswer, "HTTPS");
  assert.ok(Number.isFinite(Date.parse(audit.timestamp)));
  assert.equal(state.auditTrail.length, 1);
});

test("retrieves a submitted attempt and its audit trail", () => {
  const submitResponse = createResponse();
  handlers.submitAttempt(
    {
      params: { examId: EXAM_ID },
      body: {
        studentId: "student-99",
        answers: [{ questionId: QUESTION_ID, answer: "HTTPS" }],
      },
    },
    submitResponse,
  );

  const retrieveResponse = createResponse();
  handlers.getAttempt(
    {
      params: {
        examId: EXAM_ID,
        attemptId: submitResponse.body.attemptId,
      },
    },
    retrieveResponse,
  );

  assert.equal(retrieveResponse.statusCode, 200);
  assert.equal(retrieveResponse.body.attemptId, submitResponse.body.attemptId);
  assert.equal(retrieveResponse.body.auditTrail[0].studentId, "student-99");
});

test("returns 400 for malformed exam IDs and invalid answers", () => {
  const malformedId = createResponse();
  handlers.getQuestions({ params: { examId: "not-an-id" } }, malformedId);

  const invalidAnswer = createResponse();
  handlers.submitAttempt(
    {
      params: { examId: EXAM_ID },
      body: {
        studentId: "student-42",
        answers: [{ questionId: QUESTION_ID, answer: " " }],
      },
    },
    invalidAnswer,
  );

  assert.equal(malformedId.statusCode, 400);
  assert.equal(invalidAnswer.statusCode, 400);
});

test("returns 404 for an unknown but well-formed exam ID", () => {
  const res = createResponse();
  handlers.getQuestions(
    { params: { examId: "64f000000000000000000099" } },
    res,
  );

  assert.equal(res.statusCode, 404);
});
