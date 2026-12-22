# Structured trips, part 1: the planner fills in a form

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The model returns each trip as typed days, stops, meals and transport legs. The app still receives the same kind of text, now written by our code.

**Architecture:** The model answers with one JSON object held to a JSON schema. The server cuts complete days out of the stream, checks and cleans each one, asks once more for a bad day, and writes that day as markdown to the client. Parts 2 (saving) and 3 (cards) reuse the same types.

**Tech Stack:** TypeScript, OpenAI and Anthropic SDKs already installed, vitest. No new packages.

**Spec:** https://claude.ai/artifact/7BCsCuFFsJYnCyuH3KXsLJ (approved by Michele, December 22, 2026)

## Global Constraints

- The town is required on every stop, meal and end of a transport leg.
- "Checked" times are only ever set by our code; the model has no field for it.
- One retry for a bad day. After that the good days stay and the bad one says to use "New plan for this day".
- `eval:facts` over 20 trips x 3: at least 35 of 60 without mistakes, median 25 s or less, at least 99% of days valid after the retry.
- Schemas use only `type`, `enum`, `anyOf`, `properties`, `required`, `additionalProperties` and `description`, because providers refuse different extras.

## Review Focus

1. The answer is cut off mid-day (token limit): the finished days arrive and the missing ones are asked for. Test in task 3.
2. A venue name with `|`, `(`, `)` or `]`: the text link still parses. Test in task 1.
3. A `{` or `"` inside a description: days are still cut in the right place. Test in task 2.
4. The model skips or repeats a day number: no day is lost or shown twice. Test in task 3.
5. The model wraps the JSON in a code fence (providers without schemas): still read. Test in task 2.

---

### Task 1: The form, its check, and its text

**Files:** Create `api/lib/tripPlan.ts`, `api/lib/tripPlanText.ts`; Test `tests/unit/tripPlan.test.ts`

**Interfaces (produces):**
- Types `TripPlan {version: 1, title, summary, currency, days, tips}`, `TripDay {day, date, title, sleepIn?, warning?, items}`, `TripItem = StopItem | MealItem | TransportItem | HopItem`.
- `TRIP_SCHEMA`, `DAY_SCHEMA` (a `{days: [day]}` object): plain JSON schema objects.
- `checkDay(raw: unknown, day: number, date: string): {day: TripDay} | {problems: string[]}`
- `dateOfDay(arrival: string, day: number): string` (ISO dates)
- `dayCost(day: TripDay): {food, transport, activities, total}` from the picks' prices
- `dayMarkdown(day, currency)`, `failedDayMarkdown(day, date)`, `introMarkdown(head, currency…)`, `tipsMarkdown(tips)`

- [ ] Tests: a valid day passes with "9:00" becoming "09:00"; each missing town or bad time is named in `problems`; prices below zero or not numbers become unknown; the markdown of a day gives back the same places through `parseTripPlaces` and the same stops through `parseStops`, including awkward names; costs add up; transport lines say the time is estimated.
- [ ] Implement, run `npx vitest run tests/unit/tripPlan.test.ts`, commit.

### Task 2: Cut days out of a stream

**Files:** Create `api/lib/dayStream.ts`; Test `tests/unit/dayStream.test.ts`

**Interfaces (produces):** `createDayStream(): { push(delta): unknown[]; head(): object; whole(): object }`. `push` returns every day object that was completed by that delta.

- [ ] Tests: the same JSON fed whole and one character at a time gives the same days; braces, quotes and escapes inside strings; a code fence around it; a cut-off answer gives only finished days and no tips.
- [ ] Implement, run, commit.

### Task 3: The planner uses the form

**Files:** Modify `api/lib/llm.ts` (`StreamOptions.schema?: {name, schema}`), `api/lib/openai.ts`, `api/lib/prompts.ts`, `api/lib/regenerateDay.ts`, `api/lib/itineraryBudget.ts`, `api/lib/communityPins.ts` (keep the pin id), `api/lib/itineraryStyle.ts` (drop the token filter, whole strings are fixed instead), `api/itinerary.ts`; Test `tests/unit/planTrip.test.ts`, `tests/unit/llm.test.ts`, `tests/unit/itineraryStyle.test.ts`, `tests/unit/regenerateDay.test.ts`

**Interfaces (produces):** `generateItinerary(input, options): Promise<{plan: TripPlan, markdown: string, retriedDays: number[], failedDays: number[]}>`; `options.onToken` still receives markdown.

- [ ] Tests, with the model stubbed: days arrive one by one through `onToken`; a bad day is asked for once and lands in its own place; a second failure leaves the other days and the "New plan for this day" note; a cut-off answer has its missing days asked for; repeated and extra days are ignored; no valid day at all throws; a rewritten day starts with its `## Day N` header; nook pins get their id by exact name; both providers receive the schema.
- [ ] Rewrite the output-format parts of the prompt. Keep the planning rules. List every day with its weekday and date.
- [ ] Implement, run the unit tests, commit.

### Task 4: Evals

**Files:** Modify `tests/evals/facts.ts` (save `<trip>.json`, count retried and failed days), `tests/evals/runner.ts` (call the real `generateItinerary`), `README.md`

- [ ] Implement, `npx tsc -b`, `npm run lint`, commit.
- [ ] Run `npm run eval:facts -- --repeat 3` and `npm run eval` on Michele's laptop in a temporary worktree. Read every flagged line. Fix the prompt until the constraints above hold.
- [ ] Open the pull request with the new score next to the old one.
