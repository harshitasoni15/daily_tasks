const fs = require('fs/promises');
const mongoose = require('mongoose');
const path = require('path');
const Project = require('../models/Project');
const ProjectFile = require('../models/ProjectFile');
const {
  MIME_TYPES,
  safeOriginalName,
  storeBuffer,
  removeStoredFile,
  getStoredFilePath
} = require('../services/projectFileStorage');

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const SUPPLIED_MIME_TYPES = new Map([
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.png', 'image/png'],
  ['.webp', 'image/webp'],
  ['.pdf', 'application/pdf']
]);

function detectMimeType(buffer) {
  if (buffer.length >= 3 &&
      buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (buffer.length >= 8 &&
      buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (buffer.length >= 12 &&
      buffer.toString('ascii', 0, 4) === 'RIFF' &&
      buffer.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  if (buffer.length >= 5 && buffer.toString('ascii', 0, 5) === '%PDF-') {
    return 'application/pdf';
  }
  return null;
}

class FileRequestError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function uploadError(res, status, message, code) {
  return res.status(status).json({
    success: false,
    message,
    error: { code }
  });
}

async function findOwnedProject(projectId, ownerId) {
  if (!mongoose.isObjectIdOrHexString(projectId)) {
    throw new FileRequestError(400, 'INVALID_PROJECT_ID', 'Invalid project ID');
  }
  const project = await Project.findById(projectId).select('_id ownerId');
  if (!project) {
    throw new FileRequestError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }
  if (project.ownerId !== ownerId) {
    throw new FileRequestError(403, 'PROJECT_ACCESS_DENIED', 'You cannot access files for this project');
  }
  return project;
}

async function authorizeProjectOwner(req, res, next) {
  try {
    req.project = await findOwnedProject(req.params.id, req.user.id);
    return next();
  } catch (error) {
    return next(error);
  }
}

async function uploadProjectFile(req, res, next) {
  let storedFile;
  try {
    if (!req.file || !Buffer.isBuffer(req.file.buffer)) {
      return uploadError(res, 400, 'Select one file to upload', 'FILE_REQUIRED');
    }
    if (req.file.size > MAX_FILE_SIZE) {
      return uploadError(res, 413, 'File exceeds the 5 MB upload limit', 'FILE_TOO_LARGE');
    }

    const detectedMimeType = detectMimeType(req.file.buffer);
    const extension = detectedMimeType && MIME_TYPES.get(detectedMimeType);
    const suppliedExtension = path.extname(req.file.originalname || '').toLowerCase();
    const expectedSuppliedMime = SUPPLIED_MIME_TYPES.get(suppliedExtension);

    if (!detectedMimeType || !extension || suppliedExtension === '' ||
        !expectedSuppliedMime || expectedSuppliedMime !== detectedMimeType ||
        req.file.mimetype !== detectedMimeType) {
      return uploadError(res, 415, 'File content does not match an allowed JPEG, PNG, WEBP, or PDF type', 'UNSUPPORTED_FILE_TYPE');
    }

    storedFile = await storeBuffer(req.file.buffer, detectedMimeType);
    const metadata = await ProjectFile.create({
      project: req.project._id,
      ownerId: req.project.ownerId,
      originalName: safeOriginalName(req.file.originalname),
      storageName: storedFile.storageName,
      mimeType: detectedMimeType,
      size: req.file.size
    });
    storedFile = null;

    return res.status(201).json({
      success: true,
      data: {
        id: metadata._id,
        projectId: metadata.project,
        originalName: metadata.originalName,
        mimeType: metadata.mimeType,
        size: metadata.size,
        createdAt: metadata.createdAt,
        downloadUrl: `/api/projects/${metadata.project}/files/${metadata._id}`
      }
    });
  } catch (error) {
    if (storedFile) {
      try {
        await removeStoredFile(storedFile.storageName);
      } catch (cleanupError) {
        error.cleanupError = cleanupError;
      }
    }
    return next(error);
  }
}

async function listProjectFiles(req, res, next) {
  try {
    const project = await findOwnedProject(req.params.id, req.user.id);

    const files = await ProjectFile.find({
      project: project._id,
      ownerId: req.user.id
    }).select('_id project originalName mimeType size createdAt').sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      data: files.map((file) => ({
        id: file._id,
        projectId: file.project,
        originalName: file.originalName,
        mimeType: file.mimeType,
        size: file.size,
        createdAt: file.createdAt,
        downloadUrl: `/api/projects/${file.project}/files/${file._id}`
      }))
    });
  } catch (error) {
    return next(error);
  }
}

async function downloadProjectFile(req, res, next) {
  try {
    const project = await findOwnedProject(req.params.id, req.user.id);
    if (!mongoose.isObjectIdOrHexString(req.params.fileId)) {
      return uploadError(res, 400, 'Invalid file ID', 'INVALID_FILE_ID');
    }

    const metadata = await ProjectFile.findOne({
      _id: req.params.fileId,
      project: project._id,
      ownerId: req.user.id
    });
    if (!metadata) {
      return uploadError(res, 404, 'File not found', 'FILE_NOT_FOUND');
    }

    const filePath = getStoredFilePath(metadata.storageName);
    if (!filePath) {
      return uploadError(res, 404, 'File not found', 'FILE_NOT_FOUND');
    }
    await fs.access(filePath);
    res.set('Cache-Control', 'private, no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.type(metadata.mimeType);
    return res.download(filePath, metadata.originalName, (error) => {
      if (error && !res.headersSent) next(error);
    });
  } catch (error) {
    if (error.code === 'ENOENT') {
      return uploadError(res, 404, 'File not found', 'FILE_NOT_FOUND');
    }
    return next(error);
  }
}

module.exports = {
  FileRequestError,
  authorizeProjectOwner,
  uploadProjectFile,
  listProjectFiles,
  downloadProjectFile,
  detectMimeType
};
