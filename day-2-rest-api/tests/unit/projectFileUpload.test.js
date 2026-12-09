const fs = require('fs');
const os = require('os');
const path = require('path');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'project-file-test-secret-at-least-thirty-two-characters';
const uploadDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'portfolio-file-unit-'));
process.env.FILE_STORAGE_DIR = uploadDirectory;

jest.mock('../../src/models/Project', () => ({
  findById: jest.fn()
}));
jest.mock('../../src/models/ProjectFile', () => ({
  create: jest.fn()
}));

const Project = require('../../src/models/Project');
const ProjectFile = require('../../src/models/ProjectFile');
const authenticateUploadUser = require('../../src/middleware/authenticateUploadUser');
const { uploadProjectFile } = require('../../src/controllers/projectFileController');

const projectId = '507f1f77bcf86cd799439011';
const ownerId = 'student-owner-1';
const pdf = Buffer.from('%PDF-1.7\nportfolio document\n%%EOF\n');

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };
}

function requestFile(overrides = {}) {
  return {
    user: { id: ownerId },
    project: { _id: projectId, ownerId },
    file: {
      buffer: pdf,
      size: pdf.length,
      originalname: '../../portfolio-report.pdf',
      mimetype: 'application/pdf',
      ...overrides
    }
  };
}

describe('secure project file upload helpers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    for (const filename of fs.readdirSync(uploadDirectory)) {
      fs.unlinkSync(path.join(uploadDirectory, filename));
    }
  });

  afterAll(() => {
    fs.rmSync(uploadDirectory, { recursive: true, force: true });
  });

  test('authenticates upload requests from signed token subjects only', () => {
    const token = jwt.sign({ sub: ownerId }, process.env.JWT_SECRET, { expiresIn: '5m' });
    const req = {
      get: () => `Bearer ${token}`
    };
    const res = response();
    const next = jest.fn();

    authenticateUploadUser(req, res, next);

    expect(next).toHaveBeenCalledWith();
    expect(req.user).toEqual({ id: ownerId });

    const unauthenticatedResponse = response();
    authenticateUploadUser({ get: () => undefined }, unauthenticatedResponse, jest.fn());
    expect(unauthenticatedResponse.statusCode).toBe(401);
  });

  test('detects content and stores a UUID name, never the supplied path', async () => {
    const metadata = {
      _id: 'file-id',
      project: projectId,
      originalName: 'portfolio-report.pdf',
      mimeType: 'application/pdf',
      size: pdf.length,
      createdAt: new Date('2026-01-01T00:00:00.000Z')
    };
    ProjectFile.create.mockResolvedValue(metadata);
    const res = response();

    await uploadProjectFile(requestFile(), res, jest.fn());

    expect(res.statusCode).toBe(201);
    expect(res.body.data.originalName).toBe('portfolio-report.pdf');
    expect(res.body.data).not.toHaveProperty('storageName');
    const filenames = fs.readdirSync(uploadDirectory);
    expect(filenames).toHaveLength(1);
    expect(filenames[0]).toMatch(/^[0-9a-f-]{36}\.pdf$/);
    expect(filenames[0]).not.toContain('portfolio-report');
    expect(fs.readFileSync(path.join(uploadDirectory, filenames[0]))).toEqual(pdf);
  });

  test('rejects spoofed MIME and extension even if the client claims an allowed format', async () => {
    const res = response();
    const next = jest.fn();

    await uploadProjectFile(requestFile({
      originalname: 'renamed-image.png',
      mimetype: 'image/png'
    }), res, next);

    expect(res.statusCode).toBe(415);
    expect(res.body.error.code).toBe('UNSUPPORTED_FILE_TYPE');
    expect(ProjectFile.create).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
    expect(fs.readdirSync(uploadDirectory)).toEqual([]);
  });

  test('cleans the stored bytes when metadata persistence fails', async () => {
    ProjectFile.create.mockRejectedValue(new Error('simulated database failure'));
    const next = jest.fn();

    await uploadProjectFile(requestFile(), response(), next);

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: 'simulated database failure' }));
    expect(fs.readdirSync(uploadDirectory)).toEqual([]);
  });
});
