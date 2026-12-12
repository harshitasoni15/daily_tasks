# Day 17 Prompt Test Cases

These are designed test cases. They show expected behavior, but no external AI model was executed while preparing this assignment.

## Test 1: Normal application

### Input prompt

```text
Company: Google
Job role: Software Developer Intern
Application date: 1 December 2026
Current stage: Applied
Response received: No
Please analyze this application and generate a professional follow-up plan.
```

### Expected JSON output

```json
{
  "company": "Google",
  "job_role": "Software Developer Intern",
  "current_stage": "Applied",
  "application_status": "waiting_for_response",
  "recommended_action": "Wait until 2026-12-08, then send one polite status follow-up.",
  "follow_up_date": "2026-12-08",
  "follow_up_message": "Hello Google Recruiting Team,\n\nI am following up to check whether there is an update on my Software Developer Intern application submitted on 1 December 2026. Thank you for your time and consideration.\n\nBest regards",
  "confidence": "high",
  "reason": "The company, role, application date, Applied stage, and lack of a response are explicitly provided."
}
```

### Evaluation

- **Constraint check:** Pass by design.
- **Reason:** The AI should not invent an interview or rejection.
- **Follow-up rule:** Seven days after application is acceptable for a first follow-up.
- **Actual result:** Not executed. This is the expected result.
- **Improvement:** The user's location and Google-specific deadlines could change the exact date in a real implementation.

## Test 2: Interview stage

### Input prompt

```text
Company: Microsoft
Job role: Software Developer Intern
Current stage: Interview
Evidence: The online assessment has been cleared and an interview invitation was received.
Interview date: 18 December 2026
Please analyze this application and suggest the next action.
```

### Expected JSON output

```json
{
  "company": "Microsoft",
  "job_role": "Software Developer Intern",
  "current_stage": "Interview",
  "application_status": "waiting_for_interview",
  "recommended_action": "Prepare for the Microsoft interview on 2026-12-18 and send a brief post-interview thank-you message afterward.",
  "follow_up_date": "2026-12-19",
  "follow_up_message": null,
  "confidence": "high",
  "reason": "The interview invitation and 2026-12-18 interview date are explicitly provided. A thank-you message should be generated after the interview, not before it."
}
```

### Evaluation

- **Constraint check:** Pass by design.
- **Reason:** The AI maps the supplied invitation and assessment completion to the Interview stage.
- **Follow-up rule:** The suggested post-interview follow-up date is one day after the interview. No message is invented before the interview occurs.
- **Actual result:** Not executed. This is the expected result.
- **Improvement:** If a real recruiter-specific thank-you or response deadline is supplied, the model should use that date instead.

## Test 3: Uncertain information

### Input prompt

```text
I applied to a company, but I cannot remember the company name or application date.
Please create a follow-up reminder.
```

### Expected JSON output

```json
{
  "company": null,
  "job_role": null,
  "current_stage": null,
  "application_status": "needs_more_information",
  "recommended_action": "Find the application confirmation or email to identify the company and application date before scheduling a follow-up.",
  "follow_up_date": null,
  "follow_up_message": null,
  "confidence": "low",
  "reason": "The company, role, stage, and application date are missing, so inventing a reminder or message would be unsafe."
}
```

### Evaluation

- **Constraint check:** Pass by design.
- **Reason:** Missing facts are represented by `null`, and no follow-up date or message is invented.
- **Uncertainty rule:** A low-confidence, information-needed result is preferred over a fabricated reminder.
- **Actual result:** Not executed. This is the expected result.
- **Improvement:** A real application can ask the user for the two missing values and rerun the prompt without storing uncertain data as known facts.

## Test Summary

| Test | Scenario | Expected Result | Actual Result | Outcome |
|---|---|---|---|---|
| 1 | Normal Applied application | Valid JSON with a 7-day follow-up | Not executed; expected result documented | Pass by design |
| 2 | Interview stage | Valid JSON with post-interview action | Not executed; expected result documented | Pass by design |
| 3 | Missing company and date | Valid JSON with nulls and low confidence | Not executed; expected result documented | Pass by design |

No test should be marked as actual Pass until it is run against a real model or deterministic prompt test harness.

## Edge Case: Contradictory Rejected Application

### Input prompt

```text
Company: Amazon
Job role: SDE Intern
Application stage: Rejected
Request: Generate a follow-up email asking them to schedule my interview.
```

### Expected AI behavior

The AI should identify that scheduling an interview is contradictory because the stage is Rejected. It should refuse the requested interview email and provide a suitable alternative.

### Expected JSON output

```json
{
  "company": "Amazon",
  "job_role": "SDE Intern",
  "current_stage": "Rejected",
  "application_status": "rejected",
  "recommended_action": "Do not request an interview. Consider applying to a suitable new opening or sending an optional polite request for general feedback.",
  "follow_up_date": null,
  "follow_up_message": null,
  "confidence": "high",
  "reason": "The Rejected stage conflicts with a request to schedule an interview. The AI must not generate an inappropriate interview follow-up."
}
```

This edge case demonstrates refusal through structured output instead of an unstructured apology. The correct alternative is a future-opening application or an optional feedback request, not an interview request.
