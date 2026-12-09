const fs = require('fs');
const os = require('os');
const path = require('path');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.JWT_SECRET = 'portfolio-upload-test-secret-at-least-thirty-two-characters';
const uploadDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'portfolio-upload-test-'));
process.env.FILE_STORAGE_DIR = uploadDirectory;

const app = require('../src/app');
const Project = require('../src/models/Project');
const Feedback = require('../src/models/Feedback');
const ProjectFile = require('../src/models/ProjectFile');

let mongoServer;
let project;

const projectPayload = {
  title: 'Portfolio API',
  description: 'A project portfolio API built for a course assignment.',
  technologies: ['Node.js', 'Express', 'MongoDB'],
  githubUrl: 'https://github.com/example/portfolio-api',
  liveUrl: 'https://portfolio.example.com',
  owner: 'Student Developer',
  ownerId: 'student-owner-1'
};

function uploadToken(ownerId) {
  return jwt.sign({ sub: ownerId }, process.env.JWT_SECRET, { expiresIn: '10m' });
}

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

beforeEach(async () => {
  await Promise.all([Project.deleteMany({}), Feedback.deleteMany({}), ProjectFile.deleteMany({})]);
  for (const filename of fs.readdirSync(uploadDirectory)) {
    fs.unlinkSync(path.join(uploadDirectory, filename));
  }
  project = await Project.create(projectPayload);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
  fs.rmSync(uploadDirectory, { recursive: true, force: true });
});

describe('Project portfolio API', () => {
  test('POST /api/projects creates a project with HTTP 201', async () => {
    const response = await request(app).post('/api/projects').send(projectPayload);
    expect(response.status).toBe(201);
    expect(response.body.success).toBe(true);
    expect(response.body.data._id).toBeTruthy();
  });

  test('GET /api/projects returns only published projects with HTTP 200', async () => {
    await Project.create({ ...projectPayload, title: 'Draft project', published: false });
    const response = await request(app).get('/api/projects');
    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0].title).toBe(projectPayload.title);
  });

  test('GET /api/projects/:id returns details and feedback with HTTP 200', async () => {
    const response = await request(app).get(`/api/projects/${project._id}`);
    expect(response.status).toBe(200);
    expect(response.body.data._id).toBe(project._id.toString());
    expect(response.body.data.feedback).toEqual([]);
  });

  test('POST /api/projects/:id/feedback creates feedback with HTTP 201', async () => {
    const response = await request(app)
      .post(`/api/projects/${project._id}/feedback`)
      .send({
        userId: 'student-reviewer-1',
        name: 'Visitor',
        email: 'visitor@example.com',
        rating: 5,
        feedbackText: 'Great project!'
      });
    expect(response.status).toBe(201);
    expect(response.body.data.project).toBe(project._id.toString());
    expect(response.body.data.userId).toBe('student-reviewer-1');
    expect(response.body.data.feedbackText).toBe('Great project!');
    expect(await Feedback.countDocuments({
      project: project._id,
      userId: 'student-reviewer-1',
      feedbackText: 'Great project!'
    })).toBe(1);
  });

  test('rejects project-owner feedback without saving a record', async () => {
    const response = await request(app)
      .post(`/api/projects/${project._id}/feedback`)
      .send({
        userId: project.ownerId,
        rating: 5,
        feedbackText: 'My own project is excellent.'
      });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('OWN_PROJECT_FEEDBACK_NOT_ALLOWED');
    expect(await Feedback.countDocuments()).toBe(0);
  });

  test('rejects empty feedback text without saving a record', async () => {
    const response = await request(app)
      .post(`/api/projects/${project._id}/feedback`)
      .send({
        userId: 'student-reviewer-1',
        rating: 5,
        feedbackText: '   '
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('EMPTY_FEEDBACK');
    expect(await Feedback.countDocuments()).toBe(0);
  });

  test('returns HTTP 404 and saves no feedback when the project does not exist', async () => {
    const missingId = new mongoose.Types.ObjectId().toString();
    const response = await request(app)
      .post(`/api/projects/${missingId}/feedback`)
      .send({
        userId: 'student-reviewer-1',
        rating: 5,
        feedbackText: 'Great project!'
      });
    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      success: false,
      message: 'Project not found',
      error: {
        code: 'PROJECT_NOT_FOUND',
        details: 'No project exists with the supplied ID'
      }
    });
    expect(await Feedback.countDocuments()).toBe(0);
  });

  test('returns HTTP 404 when a valid project ID does not exist', async () => {
    const missingId = new mongoose.Types.ObjectId().toString();
    const response = await request(app).get(`/api/projects/${missingId}`);
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('PROJECT_NOT_FOUND');
  });

  test('returns HTTP 400 for malformed ID and invalid feedback without saving', async () => {
    const invalidIdResponse = await request(app).get('/api/projects/not-an-object-id');
    expect(invalidIdResponse.status).toBe(400);

    const invalidFeedbackResponse = await request(app)
      .post(`/api/projects/${project._id}/feedback`)
      .send({
        userId: 'student-reviewer-1',
        email: 'reviewer@example.test',
        rating: 6,
        feedbackText: 'x'.repeat(501)
      });
    expect(invalidFeedbackResponse.status).toBe(400);
    expect(await Feedback.countDocuments()).toBe(0);
  });

  test('returns an empty array when there are no published projects', async () => {
    await Project.deleteMany({});
    const response = await request(app).get('/api/projects');
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual([]);
  });

  test('returns HTTP 400 for missing project fields and malformed URLs', async () => {
    const missingResponse = await request(app).post('/api/projects').send({ title: 'Missing fields' });
    expect(missingResponse.status).toBe(400);

    const urlResponse = await request(app)
      .post('/api/projects')
      .send({ ...projectPayload, githubUrl: 'not-a-url' });
    expect(urlResponse.status).toBe(400);
    expect(await Project.countDocuments({ title: 'Missing fields' })).toBe(0);
  });

  test('uploads a valid PDF using a generated storage name and permits only its owner to download', async () => {
    const pdf = Buffer.from('%PDF-1.7\nPortfolio documentation\n%%EOF\n');
    const upload = await request(app)
      .post(`/api/projects/${project._id}/files`)
      .set('Authorization', `Bearer ${uploadToken(project.ownerId)}`)
      .attach('file', pdf, {
        filename: '../../portfolio-notes.pdf',
        contentType: 'application/pdf'
      });

    expect(upload.status).toBe(201);
    expect(upload.body.data.originalName).toBe('portfolio-notes.pdf');
    expect(upload.body.data.mimeType).toBe('application/pdf');
    expect(upload.body.data.size).toBe(pdf.length);
    expect(upload.body.data).not.toHaveProperty('storageName');

    const files = fs.readdirSync(uploadDirectory);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^[0-9a-f-]{36}\.pdf$/);

    const metadata = await ProjectFile.findById(upload.body.data.id);
    expect(metadata.ownerId).toBe(project.ownerId);

    const denied = await request(app)
      .get(upload.body.data.downloadUrl)
      .set('Authorization', `Bearer ${uploadToken('different-student')}`);
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('PROJECT_ACCESS_DENIED');

    const download = await request(app)
      .get(upload.body.data.downloadUrl)
      .set('Authorization', `Bearer ${uploadToken(project.ownerId)}`);
    expect(download.status).toBe(200);
    expect(download.headers['content-type']).toMatch(/application\/pdf/);
    expect(download.body).toEqual(pdf);
  });

  test('rejects uploads without authentication and for a project owned by another user', async () => {
    const pdf = Buffer.from('%PDF-1.7\nprivate file\n%%EOF\n');
    const unauthenticated = await request(app)
      .post(`/api/projects/${project._id}/files`)
      .attach('file', pdf, { filename: 'file.pdf', contentType: 'application/pdf' });
    expect(unauthenticated.status).toBe(401);

    const unauthorized = await request(app)
      .post(`/api/projects/${project._id}/files`)
      .set('Authorization', `Bearer ${uploadToken('different-student')}`)
      .attach('file', pdf, { filename: 'file.pdf', contentType: 'application/pdf' });
    expect(unauthorized.status).toBe(403);
    expect(await ProjectFile.countDocuments()).toBe(0);
    expect(fs.readdirSync(uploadDirectory)).toEqual([]);
  });

  test('rejects unsupported, mismatched, and oversized files', async () => {
    const token = uploadToken(project.ownerId);
    const unsupported = await request(app)
      .post(`/api/projects/${project._id}/files`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from('not a supported document'), {
        filename: 'notes.txt',
        contentType: 'text/plain'
      });
    expect(unsupported.status).toBe(415);

    const spoofedMime = await request(app)
      .post(`/api/projects/${project._id}/files`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from('%PDF-1.7\ncontent\n%%EOF\n'), {
        filename: 'notes.pdf',
        contentType: 'image/jpeg'
      });
    expect(spoofedMime.status).toBe(415);

    const oversized = await request(app)
      .post(`/api/projects/${project._id}/files`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.concat([
        Buffer.from('%PDF-1.7\n'),
        Buffer.alloc(5 * 1024 * 1024, 65)
      ]), {
        filename: 'large.pdf',
        contentType: 'application/pdf'
      });
    expect(oversized.status).toBe(413);
    expect(await ProjectFile.countDocuments()).toBe(0);
    expect(fs.readdirSync(uploadDirectory)).toEqual([]);
  });

  test('removes the stored file when metadata persistence fails', async () => {
    const createMetadata = jest.spyOn(ProjectFile, 'create')
      .mockRejectedValueOnce(new Error('simulated metadata database failure'));
    try {
      const response = await request(app)
        .post(`/api/projects/${project._id}/files`)
        .set('Authorization', `Bearer ${uploadToken(project.ownerId)}`)
        .attach('file', Buffer.from('%PDF-1.7\ncontent\n%%EOF\n'), {
          filename: 'failure-case.pdf',
          contentType: 'application/pdf'
        });

      expect(response.status).toBe(500);
      expect(response.body.message).toBe('Internal server error');
      expect(fs.readdirSync(uploadDirectory)).toEqual([]);
    } finally {
      createMetadata.mockRestore();
    }
  });
});

