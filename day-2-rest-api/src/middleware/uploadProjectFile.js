const path = require('path');
const multer = require('multer');

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Map([
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.png', 'image/png'],
  ['.webp', 'image/webp'],
  ['.pdf', 'application/pdf']
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 1,
    fields: 0,
    parts: 1
  },
  fileFilter(req, file, callback) {
    const extension = path.extname(file.originalname || '').toLowerCase();
    const expectedMimeType = ALLOWED_EXTENSIONS.get(extension);
    if (!expectedMimeType || file.mimetype !== expectedMimeType) {
      callback(new UploadValidationError(
        'Only JPEG, PNG, WEBP, and PDF files are allowed, with a matching extension and MIME type'
      ));
      return;
    }
    callback(null, true);
  }
});

class UploadValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UploadValidationError';
    this.status = 415;
    this.code = 'UNSUPPORTED_FILE_TYPE';
  }
}

function parseProjectFile(req, res, next) {
  upload.single('file')(req, res, (error) => {
    if (!error) {
      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: 'Select one file to upload',
          error: { code: 'FILE_REQUIRED' }
        });
      }
      return next();
    }

    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        success: false,
        message: 'File exceeds the 5 MB upload limit',
        error: { code: 'FILE_TOO_LARGE' }
      });
    }
    if (error instanceof UploadValidationError) {
      return res.status(error.status).json({
        success: false,
        message: error.message,
        error: { code: error.code }
      });
    }
    if (error instanceof multer.MulterError) {
      return res.status(400).json({
        success: false,
        message: 'Invalid upload request',
        error: { code: 'INVALID_UPLOAD' }
      });
    }
    return next(error);
  });
}

module.exports = { parseProjectFile, MAX_FILE_SIZE, UploadValidationError };
