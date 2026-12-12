# Day 17 Prompt Engineering Implementation Note

## Objective

This workflow helps a Job Application Tracker analyze application details, identify the current stage, recommend a next action, suggest a follow-up date, and generate a professional follow-up message only when the facts support it.

The implementation is prompt-based and beginner-friendly. It does not require API keys or a live model to be added to the existing React application.

## How the system prompt works

The system prompt gives the model:

- A role: AI Job Application Assistant.
- Project context: applications, stages, follow-up reminders, and interview tracking.
- The allowed stages: Applied, Assessment, Interview, Offer, and Rejected.
- Rules for stage interpretation and follow-up timing.
- Strict constraints against fabricated data.
- Instructions for refusing contradictory requests.
- A JSON-only response format.

The user input supplies application facts. The model must not convert a missing fact into an assumed fact.

## Structured JSON output

The response includes company, role, stage, application status, recommended action, follow-up date, message, confidence, and reason.

The JSON format makes it easier for a future React implementation to validate fields and display the recommended action. `null` represents missing or unsafe values. A future UI can:

- display `reason` as a warning,
- hide `follow_up_message` until it is not `null`,
- show a date only in a valid ISO format,
- disable actions with low confidence.

## Hallucination prevention

The prompt uses several direct rules:

- Never invent company names, application dates, interview details, or statuses.
- Never convert silence into rejection.
- Never generate an interview request for a rejected application.
- Never generate a follow-up message if company, role, or stage is missing.
- Represent unknown values as `null`.

The confidence field also distinguishes a known fact (`high`) from missing or contradictory information (`low`).

## Few-shot examples

The system prompt includes one normal Applied example and one explicit Rejection example. Few-shot examples improve consistency by showing:

- the expected JSON shape,
- the exact stage vocabulary,
- how to calculate an initial follow-up date,
- how to refuse an inappropriate rejected-applicant action.

## Refusal and uncertainty handling

The prompt uses a two-part rule:

1. Do not generate the requested message if the stage and request conflict or required facts are missing.
2. Explain the issue and recommend a safer alternative.

The edge case for Amazon/Rejection demonstrates this behavior. The AI returns `follow_up_message: null` and suggests a future opening or general feedback instead of scheduling an interview.

## Test results

Three prompt test cases were designed:

1. **Normal Applied application:** Expected pass. The 7-day follow-up date is calculated from a known application date.
2. **Interview stage:** Expected pass. The assessment and interview evidence support Interview, and the response avoids a pre-interview message.
3. **Missing information:** Expected pass. Missing facts become `null`; no reminder or message is fabricated.

These are designed expected results, not results from an executed AI model. They should be rerun in a real model test harness before being reported as actual passes.

## Possible future improvements

- Connect the prompt to a model API using server-side environment variables.
- Add JSON schema validation before rendering the response.
- Add model retries and deterministic temperature settings.
- Create a unit test that checks required fields and allowed stage values.
- Store no sensitive application data without consent.
- Let the tracker supply a real “today” date and timezone for follow-up calculations.
- Integrate the workflow with the existing React dashboard rather than using prompt files only.
