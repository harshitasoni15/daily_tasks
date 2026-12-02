# daily_tasks

## Day-7: CI Pipeline

### Objective

The GitHub Actions workflow at `.github/workflows/ci.yml` checks the existing JavaScript projects on every push and pull request. It installs dependencies, runs ESLint, and executes each project's existing test scripts. The repository has several separate Node.js/React exercises rather than one combined app, so tests run in a matrix with the matching package directory and lockfile.

### Tools and workflow

- GitHub Actions provides `push` and `pull_request` triggers, checks out the repository, and sets up Node.js 22.
- `actions/setup-node` caches npm packages using each project's `package-lock.json`.
- The lint job installs root-only ESLint tooling with `npm ci` and runs `npm run lint`.
- The test matrix runs `npm ci`, `npm test`, and `npm run test:integration --if-present` separately for `day-2-rest-api`, `day-3-mongodb-schemas`, `day-4-express-middleware-validation`, `day5`, and `day6`. The Day 5 React app also runs its production build.
- Any non-zero lint, test, install, or build exit code fails that job and marks the workflow run as failed.

Relevant learning-platform behavior already has tests: Day 4 verifies quiz submission validation and API responses; Day 6 verifies authenticated quiz attempt ownership and server-side scoring; Day 2 tests feedback creation and validation. There is no course-progress feature or corresponding test in the current repository, so this workflow does not claim to test course progress.

### Local commands

From the repository root, install the lint toolchain and check all JavaScript files:

```powershell
npm ci
npm run lint
```

In each project directory, install its dependencies and run the project's tests:

```powershell
Set-Location .\day6
npm ci
npm test
npm run test:integration
```

Repeat with `day-2-rest-api`, `day-3-mongodb-schemas`, `day-4-express-middleware-validation`, or `day5`. Integration tests that start a local MongoDB or HTTP server need permission to bind a local socket. Day 5 provides `npm run build` in addition to its test script.

### Failing-test demonstration

For the local demonstration, I temporarily changed the expected quiz score in the existing Day 6 attempt-controller unit test from `1` to `2`, ran `npm test`, and restored the original expectation. Jest reported the score assertion failure because the controller calculated one correct answer out of one. After restoration, the same test passed. The intentional failing assertion is not present in the final tree.

This was a local test-run demonstration, not a GitHub Actions run. No push was made, so I cannot report a remote workflow result. A real GitHub run will be created after the branch is pushed or a pull request is opened.

### Blocking bad changes and trade-offs

GitHub detects pushes and pull requests using the workflow's `on` triggers. It runs lint and tests before reporting a green or failed check. In repository settings, enable branch protection or a ruleset for the target branch and mark the **CI / Lint** and **CI / Test ...** status checks as required. Then GitHub can block merging until all required checks pass.

Lint catches common code problems early; tests protect quiz submission, score, feedback, and related behavior from regressions. Running checks for each change gives quick feedback to both authors and reviewers. The trade-off is CI runtime: this workflow installs dependencies and runs test suites for five projects, and integration tests take longer than unit tests. Separate matrix jobs and npm caching help keep the feedback parallel and reduce repeated downloads. Starting with existing, behavior-focused tests keeps the pipeline practical; adding a course-progress test requires implementing that currently missing feature rather than inventing a passing test.

### Verification evidence for this task

- Dependency installation completed for the five project packages with `npm ci`; root ESLint tooling installed with `npm install` and reported zero vulnerabilities. A later root `npm ci` attempt was blocked by `EPERM` while creating a directory under root `node_modules`.
- Passing unit suites: Day 3, **6 tests**; Day 4, **14 tests**; Day 5, **6 tests** plus its production build; Day 6, **15 tests**.
- The Day 2 test suite and the Day 3, Day 4, and Day 6 integration suites were attempted. They could not complete because this sandbox denies local MongoDB or HTTP socket binds (`EACCES`); Day 2's MongoDB setup exceeded Jest's hook timeout.
- The controlled failure was reproduced in Day 6's score assertion: expected score **2**, received **1**. After restoring the correct expected value of **1**, the Day 6 suite passed again. No intentional failing assertion remains.
- The workflow YAML parsed successfully and its push/PR triggers, lint/test jobs, and five-project matrix were checked. An initial ESLint run found JSX-import/global/catch-binding configuration issues; the config was adjusted and an unused test helper removed. Final ESLint execution is **unverified locally**: the subsequent root clean install was blocked, and afterward the `eslint` executable was unavailable. The workflow installs this dependency afresh on GitHub runners.
- No GitHub Actions run or screenshot is available because this branch was not pushed. Workflow YAML and job structure are checked before handoff; remote results must be confirmed after push/PR.