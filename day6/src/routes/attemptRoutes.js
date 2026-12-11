const express = require('express');
const { getAttempt, requeueAttempt } = require('../controllers/attemptController');
const authenticate = require('../middleware/authenticate');

const router = express.Router();

router.get('/:attemptId', authenticate, getAttempt);
router.post('/:attemptId/requeue', authenticate, requeueAttempt);

module.exports = router;

