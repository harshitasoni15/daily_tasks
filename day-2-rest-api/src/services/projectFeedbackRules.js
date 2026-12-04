class BusinessRuleError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function isHttpUrl(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    return false;
  }

  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function validateProjectSubmission(project) {
  if (!project || typeof project !== 'object' || Array.isArray(project)) {
    throw new BusinessRuleError(400, 'INVALID_PROJECT', 'A project object is required');
  }
  if (typeof project.title !== 'string' || !project.title.trim()) {
    throw new BusinessRuleError(400, 'INVALID_PROJECT_TITLE', 'Project title is required');
  }
  if (typeof project.description !== 'string' || !project.description.trim()) {
    throw new BusinessRuleError(400, 'INVALID_PROJECT_DESCRIPTION', 'Project description is required');
  }
  if (!isHttpUrl(project.githubUrl)) {
    throw new BusinessRuleError(400, 'INVALID_GITHUB_URL', 'A valid GitHub URL is required');
  }
  if (!isHttpUrl(project.liveUrl)) {
    throw new BusinessRuleError(400, 'INVALID_LIVE_URL', 'A valid live demo URL is required');
  }
  return true;
}

function validateFeedbackRating(rating) {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new BusinessRuleError(400, 'INVALID_RATING', 'Rating must be a whole number from 1 to 5');
  }
  return true;
}

function validateFeedbackSubmission({ projectOwnerId, userId, feedbackText, rating }) {
  if (typeof userId !== 'string' || !userId.trim()) {
    throw new BusinessRuleError(400, 'INVALID_USER_ID', 'User ID is required');
  }
  if (typeof feedbackText !== 'string' || !feedbackText.trim()) {
    throw new BusinessRuleError(400, 'EMPTY_FEEDBACK', 'Feedback text is required');
  }
  validateFeedbackRating(rating);

  if (projectOwnerId === userId.trim()) {
    throw new BusinessRuleError(
      403,
      'OWN_PROJECT_FEEDBACK_NOT_ALLOWED',
      'Project owners cannot submit feedback on their own projects'
    );
  }
  return true;
}

module.exports = {
  BusinessRuleError,
  validateProjectSubmission,
  validateFeedbackRating,
  validateFeedbackSubmission
};
