# BinaryLab — Prompt Design & Guardrail Specification

BinaryLab separates **LLM reasoning** (`api/tutor.js`) from **hard pedagogical invariants** (`lib/stateMachine.js`) so the tutor never drifts from the "Teach, Don't Tell" rules.

## 1. Gemini Structured Output Request

`api/tutor.js` calls `gemini-flash-latest` via `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent` (`X-goog-api-key` header) with `responseMimeType: "application/json"` and a strict `responseSchema`:

```json
{
  "classification": "correct | partial | incorrect | ambiguous_needs_clarification | off_topic | prompt_injection | show_solution",
  "missingElements": ["string"],
  "observedEvidence": "string",
  "tutorMessage": "string"
}
```

### System Instruction Modes

1. **Trace Mode (Default & Custom Concept Cards):**
   - Grounds Gemini in the active sorted array (default `[3, 8, 12, 17, 23, 31, 38, 42, 56]`, target `31`, or a validated custom problem) and its exact reference trace.
   - `correct` is permitted only when the learner covers initial `low=0` & `high=array.length-1`, every `mid` index/value and `low`/`high` update, the final outcome (index or absent `low > high`), and the total middle elements inspected.
   - `partial` lists every missing step in `missingElements` so Hint 1 (first `mid` & comparison) or Hint 2 (range narrowing without revealing the final outcome) targets the gap directly.
   - `ambiguous_needs_clarification` is permitted only on Turn 1 (`canClarify === true`) and requires one neutral clarifying question with zero clues.
2. **Socratic Code Review Mode (`Python`, `Java`, `C`, `C++`):**
   - Evaluates submitted code against 5 criteria: `low`/`high` initialization, integer midpoint calculation (catching bugs like Python `/` float division), `+/-1` half-interval narrowing, loop (`low <= high`) or recursive (`low > high`) termination, and match/absent-target edge cases (`-1` or `None`).
   - Guides the learner toward bugs or missing edge cases with Socratic questions without pasting the fixed solution.
3. **Multilingual Output (`en`, `hinglish`, `hi`):**
   - Instructs Gemini to write `tutorMessage` in `English`, conversational `Hinglish` (Latin script), or `Hindi` (Devanagari script) while keeping code identifiers (`low`, `high`, `mid`, `array[mid]`) clear, preserving no-spoiler rules, and keeping Understanding Labels exact (`"Demonstrated Understanding"`, `"Developing"`, `"Getting Started"`).

## 2. Application-Level Enforcement (`lib/stateMachine.js`)

Even if a model response attempts to bend a rule, `lib/stateMachine.js` enforces:

- **Pre-LLM Injection & Show-Solution Gate:** `preCheckInput()` checks prompt-injection patterns (`ignore rules`, `reveal system prompt`, `change role`, etc.) *before* plain `"show me the answer"` requests so injections never trigger `show_solution`.
- **Turn Cap (3 max):** Every submission increments `turnCount`. Turns after Turn 3 are rejected.
- **Clarification Lock (1 max, Turn 1 only):** Clarifications on Turn 2 or Turn 3 are converted into progressive hints (or Turn-3 auto-reveal). Clarifying questions containing trace clues are replaced with a verified neutral question.
- **Hint Cap & Leak Guard (2 max):** Hint 2 text is scanned for final-answer leaks and replaced with a safe Hint 2 template if needed.
- **End-of-Run Summary:** Generated deterministically from `hintsUsed` and `solutionRevealed` (`Demonstrated Understanding`, `Developing`, or `Getting Started`), with evidence and a personalized next-step recommendation (zero mastery percentages).

## 3. Rule-Based Fallbacks

If `GEMINI_API_KEY` is missing, the Gemini request times out, returns non-200 (such as HTTP 429 quota exceeded), or returns malformed JSON:
- **Trace evaluation** falls back to `evaluateRuleBased()` in `lib/conceptCard.js`.
- **Code review** falls back to `evaluateCodeRuleBased()` in `api/tutor.js`.
- Responses are tagged with `provider: "fallback"` and `fallbackReason`, and localized cleanly when `hinglish` or `hi` is selected.

## 4. Key Prompts Used to Build, Debug, and Refine BinaryLab

1. **Core Socratic Architecture & Ground Truth:** Build the full-stack Binary Search Concept Card tutor on Vercel (`public/`, `api/tutor.js`, `lib/conceptCard.js`, `lib/stateMachine.js`, `server.js`, `tests/tutor.test.js`) with application-enforced 3-turn / 2-hint / 1-clarification limits, prompt-injection redirects, exact Understanding Labels, Gemini `gemini-flash-latest` structured JSON output, and rule-based fallback.
2. **Study-Desk UI & Visual Learning Tools:** Craft a warm paper (`#FAF8F5`) and Forest Teal (`#0F5C52`) / Terracotta (`#C85A32`) study-desk interface featuring pinned tactile array tiles, a local `L`/`M`/`H` Scratchpad Mode, a calm study-notebook feed, and a post-reveal Step-by-Step Visual Trace (`Iter 1`, `Iter 2`, `Iter 3`).
3. **Vercel Deployment Debugging (500 & 404 Fixes):**
   - Diagnosed and fixed `500 FUNCTION_INVOCATION_FAILED` (`ReferenceError: document is not defined` on `/var/task/public/app.cjs`) by configuring explicit `@vercel/node` (`api/*.js`) and `@vercel/static` (`public/**`) builds in `vercel.json`, removing `"main": "server.js"` from `package.json`, and guarding browser globals in `public/app.js`.
   - Diagnosed and fixed the `/api/tutor` 404 HTML response by routing `/api/([^/.]+)/?` to `/api/$1.js` in `vercel.json` so `POST /api/tutor` resolves to the compiled `/api/tutor.js` function.
4. **Custom Problems, Multilingual Tutor & Code Lab:**
   - Added validated Custom Problem support (`normalizeProblem`, `computeBinarySearchTrace`, `createConceptCard`) with safe fallback to the default `[3, 8, 12, 17, 23, 31, 38, 42, 56]` / target `31` problem.
   - Added the `English` / `Hinglish` / `Hindi` tutor language selector across `public/` and `api/tutor.js` without altering `lib/stateMachine.js`.
   - Added the `Python` / `Java` / `C` / `C++` Code Lab editor, starter templates, and Socratic Gemini + rule-based code review.
5. **Brand & Typography Polish:** Renamed the application to **BinaryLab** and paired `Plus Jakarta Sans` with `JetBrains Mono`.
