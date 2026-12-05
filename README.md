# The AI Learning Companion — Teach, Don't Tell

A Socratic AI learning companion built for the PromptWars hackathon around a single **Binary Search Concept Card**. Rather than giving away answers immediately, it guides learners step by step with application-enforced turn, hint, clarification, guardrail, and mastery-assessment rules.

## Practice Problem Ground Truth

- **Sorted array (0-based):** `[3, 8, 12, 17, 23, 31, 38, 42, 56]`
- **Target:** `31`
- **Reference trace:**
  - `Iter 1: low=0, high=8, mid=4, array[4]=23 -> 31 > 23, set low=5`
  - `Iter 2: low=5, high=8, mid=6, array[6]=38 -> 31 < 38, set high=5`
  - `Iter 3: low=5, high=5, mid=5, array[5]=31 -> Target found at index 5. Middle elements inspected: 3.`

## Architecture

- `public/index.html`, `public/style.css`, `public/app.js`: Responsive, accessible static UI with an always-visible Concept Card, collapsible learning notes, live Turn/Hint status bar, chat interface, Show Solution, and Start New Run. Zero API keys in frontend code.
- `api/tutor.js`: Vercel Node.js serverless function calling Gemini (`gemini-flash-latest` via `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent` with `X-goog-api-key` and structured JSON output), paired with a clearly labeled rule-based fallback (`provider: "fallback"`) triggered only if the Gemini call fails or hits quota.
- `lib/conceptCard.js`: Exact Binary Search ground truth, prompt-injection/show-solution detectors, and deterministic rubric evaluator.
- `lib/stateMachine.js`: Pure application-enforced state machine governing:
  - Maximum 3 learner turns per run (every submitted message consumes 1 turn).
  - Maximum 2 progressive hints per run (Hint 1: first `mid` & comparison to `31`; Hint 2: narrowing the range without revealing the final answer).
  - Maximum 1 neutral clarifying question (Turn 1 only, zero clues; Turn 2 may only give Hint 1 afterward).
  - Partial answers treated as incorrect for flow purposes, targeting missing steps.
  - Off-topic, empty, and prompt-injection redirects (consume 1 turn, 0 hints, never leak system prompts or trigger Show Solution).
  - Automatic worked solution reveal on Turn 3 if unresolved, or immediately via Show Solution.
  - End-of-Run Summary with exact Understanding Labels (`Demonstrated Understanding`, `Developing`, `Getting Started`), evidence-based explanation (no percentages), and 1 personalized next-step recommendation.
- `server.js`: Zero-dependency local development server that loads `.env.local`, serves `public/`, and mounts `/api/tutor`.
- `tests/tutor.test.js`: Automated Node test suite (`node --test`).

## Local Development

1. Ensure Node.js `>= 20` is installed.
2. Add your key to `.env.local`:
   ```bash
   GEMINI_API_KEY=your_gemini_api_key_here
   ```
3. Start the local server:
   ```bash
   npm start
   ```
4. Open `http://localhost:3000`.

## Running Tests

```bash
npm test
```

## Deploying to Vercel

1. Set the `GEMINI_API_KEY` environment variable in your Vercel project settings.
2. Deploy from the `main` branch. `vercel.json` serves `public/` as static assets and routes `/api/*` to serverless functions.
