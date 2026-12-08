jest.mock('socket.io-client', () => ({
  io: jest.fn()
}));

const { io } = require('socket.io-client');
const { createExamSocket } = require('../src/realtime/client');

function fakeSocket() {
  const handlers = new Map();
  const socket = {
    connected: false,
    handlers,
    on: jest.fn((event, handler) => handlers.set(event, handler)),
    emit: jest.fn(),
    disconnect: jest.fn()
  };
  io.mockReturnValue(socket);
  return socket;
}

describe('realtime exam client reconnect behavior', () => {
  beforeEach(() => jest.clearAllMocks());

  test('uses Socket.IO reconnection and rejoins with the same attempt after reconnect', () => {
    const socket = fakeSocket();
    const client = createExamSocket({
      url: 'http://localhost:3000',
      token: 'test-token',
      examId: 'exam-1'
    });

    expect(io).toHaveBeenCalledWith('http://localhost:3000', expect.objectContaining({
      auth: { token: 'test-token' },
      reconnection: true,
      reconnectionAttempts: Infinity
    }));

    socket.handlers.get('connect')();
    const initialJoin = socket.emit.mock.calls[0];
    expect(initialJoin[0]).toBe('exam:join');
    expect(initialJoin[1]).toMatchObject({ examId: 'exam-1' });
    expect(initialJoin[1].eventId).toBeTruthy();

    socket.handlers.get('exam:joined')({
      examId: 'exam-1',
      attemptId: 'attempt-1',
      sequenceNumber: 3,
      answers: []
    });
    expect(client.getState()).toMatchObject({ attemptId: 'attempt-1', sequenceNumber: 3 });

    client.navigate('question-2');
    const navigation = socket.emit.mock.calls[1][1];
    expect(socket.emit.mock.calls[1][0]).toBe('question:navigate');
    expect(navigation).toMatchObject({
      examId: 'exam-1',
      attemptId: 'attempt-1',
      questionId: 'question-2',
      sequenceNumber: 4
    });
    expect(navigation.eventId).toBeTruthy();

    socket.handlers.get('connect')();
    const reconnectJoin = socket.emit.mock.calls[2][1];
    expect(reconnectJoin).toMatchObject({
      examId: 'exam-1',
      attemptId: 'attempt-1'
    });
  });

  test('sends an event only after the server has joined an attempt', () => {
    fakeSocket();
    const client = createExamSocket({
      url: 'http://localhost:3000',
      token: 'test-token',
      examId: 'exam-1'
    });

    expect(() => client.submitExam()).toThrow(/Join an exam/);
  });
});
