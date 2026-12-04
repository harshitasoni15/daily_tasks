const {
  validateProjectSubmission,
  validateFeedbackRating,
  validateFeedbackSubmission
} = require('../../src/services/projectFeedbackRules');

describe('project and feedback business rules', () => {
  test('rejects empty title and missing description, and accepts a valid project', () => {
    const validProject = {
      title: 'Course Portfolio',
      description: 'A project showcase with a clear description.',
      githubUrl: 'https://github.com/example/course-project',
      liveUrl: 'https://portfolio.example.test'
    };

    expect(() => validateProjectSubmission({ ...validProject, title: '  ' }))
      .toThrow(expect.objectContaining({ code: 'INVALID_PROJECT_TITLE' }));
    expect(() => validateProjectSubmission({
      ...validProject,
      githubUrl: 'javascript:alert(1)'
    })).toThrow(expect.objectContaining({ code: 'INVALID_GITHUB_URL' }));
    expect(() => validateProjectSubmission({
      ...validProject,
      liveUrl: 'not-a-url'
    })).toThrow(expect.objectContaining({ code: 'INVALID_LIVE_URL' }));
    expect(() => {
      const { description, ...missingDescription } = validProject;
      validateProjectSubmission(missingDescription);
    }).toThrow(expect.objectContaining({ code: 'INVALID_PROJECT_DESCRIPTION' }));
    expect(validateProjectSubmission(validProject)).toBe(true);
  });

  test('rejects ratings below one and above five, and accepts both boundaries', () => {
    expect(() => validateFeedbackRating(0))
      .toThrow(expect.objectContaining({ code: 'INVALID_RATING' }));
    expect(() => validateFeedbackRating(6))
      .toThrow(expect.objectContaining({ code: 'INVALID_RATING' }));
    expect(validateFeedbackRating(1)).toBe(true);
    expect(validateFeedbackRating(5)).toBe(true);
  });

  test('blocks feedback from the project owner and permits another student', () => {
    const ownerFeedback = {
      projectOwnerId: 'student-owner',
      userId: 'student-owner',
      feedbackText: 'Looks good.',
      rating: 5
    };
    const otherStudentFeedback = {
      ...ownerFeedback,
      userId: 'student-reviewer'
    };

    expect(() => validateFeedbackSubmission(ownerFeedback))
      .toThrow(expect.objectContaining({
        status: 403,
        code: 'OWN_PROJECT_FEEDBACK_NOT_ALLOWED'
      }));
    expect(() => validateFeedbackSubmission({
      ...otherStudentFeedback,
      feedbackText: '  '
    })).toThrow(expect.objectContaining({ code: 'EMPTY_FEEDBACK' }));
    expect(validateFeedbackSubmission(otherStudentFeedback)).toBe(true);
  });
});
