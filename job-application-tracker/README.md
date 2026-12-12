# Day 17 – Job Application Tracker Prompt Engineering

This folder contains a beginner-friendly GenAI prompt workflow for the existing Job Application Tracker.

## Objective

The workflow analyzes a job application and returns a structured recommendation for the next action, follow-up date, and optional professional follow-up message. It is prompt-based: it does not require changes to the React application or an external API integration.

## Files

- `prompts/system_prompt.md` – system instructions, constraints, JSON schema, and two few-shot examples.
- `tests/prompt_test_cases.md` – three test prompts, expected JSON, result evaluation, and the rejected-stage edge case.
- `implementation/implementation_note.md` – compact explanation of the design and future improvements.

## How to test the workflow

1. Copy the system prompt into a supported AI chat or model playground.
2. Add one input prompt from `tests/prompt_test_cases.md`.
3. Check that the model returns valid JSON with no extra text.
4. Compare the returned JSON against the expected JSON.
5. Verify:
   - missing information becomes `null`,
   - stages use the allowed values,
   - follow-up dates are ISO `YYYY-MM-DD`,
   - a rejected application does not produce an interview follow-up,
   - no company, role, interview, or response information was invented.

No live model or API was executed for this assignment submission. Mark tests Pass only after comparing an actual model response.

## Structured stages

The prompt accepts:

- `Applied`
- `Assessment`
- `Interview`
- `Offer`
- `Rejected`

The stage may be `null` when evidence is insufficient.

## GitHub submission

Suggested commit message:

```text
feat: add Day 17 job tracker prompt workflow
```

Before committing, confirm that no API keys or private user application data are present.
