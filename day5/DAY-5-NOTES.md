# Day 5 – React State & Component Design

## Overview

This isolated React app is a small job-search tracker with sample applications, stage filtering and editing, new application entry, and date-aware follow-up reminders. It uses Vite for development and keeps all data in memory; refreshing restores the sample data.

## Components and state ownership

```mermaid
flowchart TD
  App[main.jsx] --> Dashboard[ApplicationDashboard]
  Dashboard --> Form[AddApplicationForm]
  Dashboard --> Filter[StageFilter]
  Dashboard --> Card[ApplicationCard]
  Card --> Reminder[Follow-up date helpers]
```

- **ApplicationDashboard** is the parent and owns shared `applications`, `selectedStage`, `loading`, and `error` state. The list, total, and filter all depend on the same applications, so this parent is the common owner and can keep them consistent.
- **AddApplicationForm** owns only its temporary controlled-input values and the duplicate-validation message. It sends a new record to the parent with `onAddApplication`.
- **StageFilter** receives `selectedStage` and `onStageChange` as props; it does not duplicate the selected value locally.
- **ApplicationCard** receives one application and `onStageChange`. Its stage selector calls the parent callback, which updates the matching record.

Props carry data down. Callback props carry user actions back up, allowing the parent to update the shared state without a state-management library.

## Loading, empty, and error states

- Initial loading is simulated with a short asynchronous delay.
- When there are no records, a friendly empty message appears; **Clear applications** makes this state easy to demonstrate and the form remains available.
- **Demo fetch error** deliberately simulates a fetch failure. The error message has a **Retry** button, which reruns the successful simulated load.

## Edge case and reminders

Adding a record compares trimmed, lowercased company and role values. A duplicate is rejected with a form-level message and the application count does not change.

Follow-up dates stay as `YYYY-MM-DD` strings when comparing with the local calendar date. Lexical comparison of this fixed-width format avoids UTC/time-zone day shifts. Date formatting constructs a local date at noon. Reminders distinguish upcoming, today, overdue, and no scheduled date.

## Verification

Automated tests are in `src/__tests__/ApplicationDashboard.test.jsx`. Run:

```sh
npm.cmd install
npm.cmd test
npm.cmd run build
npm.cmd run dev
```

The tests cover initial loading and sample data, stage filtering and updating, adding and duplicate rejection, the empty state, error and retry, and all four reminder categories.

### Executed results

- `npm.cmd test` — passed: 1 test file, 6 tests.
- `npm.cmd run build` — passed: Vite produced the production build.
- `npm.cmd audit` — passed: 0 vulnerabilities.
- `npm.cmd run dev` — Vite reported ready. A browser screenshot could not be captured because both the integrated browser and a local HTTP probe timed out connecting to the sandbox's localhost server.

### Manual browser walkthrough

1. Run `npm.cmd run dev` from `day5` and open the URL Vite prints.
2. Observe the loading message, then the three sample application cards and total.
3. Use **Filter by stage**, then change a card's **Update stage** selection.
4. Add a new company/role and date; add the same company and role again with different capitalization and surrounding spaces to see the duplicate message.
5. Click **Clear applications** to see the empty state, then add a record from the form.
6. Click **Demo fetch error**, choose **Retry**, and verify the cards return.
7. Check the sample cards for upcoming, today, and overdue reminders; add an application without a follow-up date to see the no-reminder label.
