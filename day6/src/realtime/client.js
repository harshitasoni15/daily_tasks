const { io } = require('socket.io-client');
const crypto = require('crypto');

function createExamSocket({
  url,
  token,
  examId,
  attemptId = null,
  onEvent = () => {}
}) {
  if (!url || !token || !examId) {
    throw new Error('Socket URL, JWT, and exam ID are required');
  }

  let activeAttemptId = attemptId;
  let lastSequenceNumber = 0;
  const pendingEvents = new Map();
  const socket = io(url, {
    auth: { token },
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 500,
    reconnectionDelayMax: 5000,
    timeout: 10000
  });

  socket.on('connect', () => {
    socket.emit('exam:join', {
      examId,
      ...(activeAttemptId ? { attemptId: activeAttemptId } : {}),
      eventId: crypto.randomUUID()
    });
  });

  socket.on('exam:joined', (payload) => {
    activeAttemptId = payload.attemptId;
    lastSequenceNumber = payload.sequenceNumber;
    onEvent('exam:joined', payload);
  });

  socket.on('exam:updated', (payload) => {
    lastSequenceNumber = Math.max(lastSequenceNumber, payload.sequenceNumber);
    onEvent('exam:updated', payload);
  });

  for (const eventName of ['question:deliver', 'answer:saved', 'exam:error']) {
    socket.on(eventName, (payload) => onEvent(eventName, payload));
  }

  function send(eventName, payload) {
    if (!activeAttemptId) {
      throw new Error('Join an exam before sending attempt events');
    }

    const event = {
      examId,
      attemptId: activeAttemptId,
      ...payload,
      eventId: crypto.randomUUID(),
      sequenceNumber: ++lastSequenceNumber
    };
    pendingEvents.set(event.eventId, event);
    socket.emit(eventName, event, (result) => {
      pendingEvents.delete(event.eventId);
      if (!result || !result.success) {
        onEvent('exam:error', result || {
          success: false,
          message: 'The server did not acknowledge the event'
        });
      }
    });
    return event.eventId;
  }

  return {
    socket,
    getState() {
      return {
        attemptId: activeAttemptId,
        sequenceNumber: lastSequenceNumber,
        pendingEventCount: pendingEvents.size
      };
    },
    submitAnswer(questionId, answer) {
      return send('answer:submit', { questionId, answer });
    },
    navigate(questionId) {
      return send('question:navigate', { questionId });
    },
    submitExam() {
      return send('exam:submit', {});
    },
    disconnect() {
      socket.disconnect();
    }
  };
}

module.exports = { createExamSocket };
