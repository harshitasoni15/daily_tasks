const express = require('express');
const authenticateUploadUser = require('../middleware/authenticateUploadUser');
const { parseProjectFile } = require('../middleware/uploadProjectFile');
const {
  createProject,
  getProjects,
  getProjectById,
  submitFeedback
} = require('../controllers/projectController');
const {
  authorizeProjectOwner,
  uploadProjectFile,
  listProjectFiles,
  downloadProjectFile
} = require('../controllers/projectFileController');

const router = express.Router();

router.route('/').post(createProject).get(getProjects);
router.post('/:id/files', authenticateUploadUser, authorizeProjectOwner, parseProjectFile, uploadProjectFile);
router.get('/:id/files', authenticateUploadUser, listProjectFiles);
router.get('/:id/files/:fileId', authenticateUploadUser, downloadProjectFile);
router.get('/:id', getProjectById);
router.post('/:id/feedback', submitFeedback);

module.exports = router;

