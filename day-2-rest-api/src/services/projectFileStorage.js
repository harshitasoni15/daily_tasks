const fs = require('fs/promises');
const path = require('path');
const { randomUUID } = require('crypto');

const MIME_TYPES = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['application/pdf', 'pdf']
]);
const STORAGE_ROOT = path.resolve(
  process.env.FILE_STORAGE_DIR || path.join(__dirname, '..', '..', 'private-uploads')
);

function safeOriginalName(filename) {
  const basename = path.basename(String(filename || '').replace(/\\/g, '/'));
  const cleaned = basename.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 255);
  return cleaned || 'upload';
}

async function ensureStorageDirectory() {
  await fs.mkdir(STORAGE_ROOT, { recursive: true, mode: 0o700 });
}

async function storeBuffer(buffer, mimeType) {
  const extension = MIME_TYPES.get(mimeType);
  if (!extension) {
    throw new Error('Unsupported detected MIME type');
  }
  await ensureStorageDirectory();
  const storageName = `${randomUUID()}.${extension}`;
  const absolutePath = path.join(STORAGE_ROOT, storageName);
  try {
    await fs.writeFile(absolutePath, buffer, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    try {
      await fs.unlink(absolutePath);
    } catch (cleanupError) {
      if (cleanupError.code !== 'ENOENT') {
        error.cleanupError = cleanupError;
      }
    }
    throw error;
  }
  return { storageName, absolutePath };
}

async function removeStoredFile(storageName) {
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/.test(storageName)) {
    throw new Error('Refusing to remove an invalid storage reference');
  }
  await fs.unlink(path.join(STORAGE_ROOT, storageName));
}

function getStoredFilePath(storageName) {
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/.test(storageName)) {
    return null;
  }
  return path.join(STORAGE_ROOT, storageName);
}

module.exports = {
  MIME_TYPES,
  STORAGE_ROOT,
  safeOriginalName,
  storeBuffer,
  removeStoredFile,
  getStoredFilePath
};
