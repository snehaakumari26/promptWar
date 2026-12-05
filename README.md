# BinaryLab — Teach, Don't Tell

**Live App:** `[YOUR_LIVE_VERCEL_URL]`

BinaryLab is a Socratic AI learning companion built for the PromptWars hackathon around an interactive **Binary Search Concept Card**. Instead of giving away answers prematurely, BinaryLab guides learners step by step with application-enforced turn, hint, clarification, guardrail, and mastery-assessment rules.

## Key Features

- **Application-Enforced Socratic Flow (`lib/stateMachine.js`):**
  - **Max 3 learner turns per run:** Every submitted trace, code check, custom question, empty message, off-topic message, prompt injection, or Show Solution request consumes 1 turn. No turns are allowed after Turn 3.
  - **Max 2 progressive hints:** Hint 1 guides calculating the first `mid` and comparing `array[mid]` to the target; Hint 2 guides narrowing the search bounds (`low = mid + 1` or `high = mid - 1`) without revealing the final answer.
  - **Max 1 neutral clarifying question:** Allowed only on Turn 1 when an on-topic response is vague; stripped of any trace clues. If clarification is used on Turn 1, only Hint 1 may be given on Turn 2.
  - **Partial answers & guardrails:** Partial responses target the missing steps in the next hint. Empty, off-topic, and prompt-injection submissions return a polite redirect, consume 1 turn, use 0 hints, and never leak system prompts or trigger Show Solution.
  - **Show Solution & Turn-3 Auto-Reveal:** Clicking **Show Solution** (or asking for the answer) reveals the worked reference trace immediately and ends the run. Reaching the end of Turn 3 unresolved reveals the worked reference trace automatically.
- **Exact Understanding Labels & Summary:**
  - `Demonstrated Understanding`: solved before any hint (neutral Turn-1 clarification does not lower this).
  - `Developing`: solved after 1 or more hints.
  - `Getting Started`: required the worked solution.
  - Displays an evidence-based explanation (without arbitrary mastery percentages) and 1 personalized next-step recommendation.
- **Default & Custom Arrays (2–100 Numbers) + Unsorted Auto-Sort (`lib/conceptCard.js`):**
  - Default Concept Card: sorted array `[3, 8, 12, 17, 23, 31, 38, 42, 56]`, target `31`.
  - **Custom Problem (Optional):** Supports `2–100` finite numbers and a valid numeric target, rendering compact scrollable array tiles for lists over 15 elements. Blank or invalid inputs fall back safely to the default problem without crashing.
  - **Unsorted Array Reminder + Auto-Sort:** Entering an unsorted numeric array shows a gentle reminder that Binary Search requires a sorted array and automatically sorts it ascending (`sortedArray`)—with a dedicated **Sort Array** button in the Custom Problem drawer.
- **Interactive Array Workbench (`public/`):**
  - Pinned tactile register tiles (`0`-based indices), **Scratchpad** mode (`L`, `M`, `H` local pointer markers), collapsible **Learning Notes**, and a post-reveal **Step-by-Step Visual Trace** controller (`Iter 1`, `Iter 2`, ...).
  - **Tutor Language Selector:** Switch between `English` (`en`), `Hinglish` (`hinglish`, Latin script), and `Hindi` (`hi`, Devanagari script).
  - **Code Workbench + Custom Question (`Python`, `Java`, `C`, `C++`):** Write Binary Search implementations (with optional non-spoiler starter templates), attach an optional **Custom Question / Goal** alongside your code, and request Socratic code review covering bounds, integer midpoint, `+/-1` narrowing, loop/recursion condition, and edge cases.
  - **Shareable Q&A Links:** Each tutor response includes a **Share Link** button that encodes the Q&A snapshot into a `#share=...` URL (no secrets or API keys), copies it to the clipboard (with a visible copy-input fallback toast if clipboard access is blocked), and renders a clean shared snapshot banner when opened without disrupting normal runs or **Start New Run**.
- **Gemini API + Rule-Based Fallback (`api/tutor.js`):**
  - Calls `gemini-flash-latest` via `generateContent` with `X-goog-api-key` and structured JSON output (`responseSchema`).
  - Falls back automatically to deterministic evaluators (`evaluateRuleBased` in `lib/conceptCard.js` and `evaluateCodeRuleBased` in `api/tutor.js`) tagged with `provider: "fallback"` only if the API call fails, times out, or hits quota.

## Default Ground Truth

- **Sorted array (0-based):** `[3, 8, 12, 17, 23, 31, 38, 42, 56]`
- **Target:** `31`
- **Reference trace:**
  - `Iter 1: low=0, high=8, mid=4, array[4]=23 -> 31 > 23, set low=5`
  - `Iter 2: low=5, high=8, mid=6, array[6]=38 -> 31 < 38, set high=5`
  - `Iter 3: low=5, high=5, mid=5, array[5]=31 -> Target found at index 5. Middle elements inspected: 3.`

## Architecture & Security

- `public/index.html`, `public/style.css`, `public/app.js`: Static frontend styled with `Space Grotesk`, `Plus Jakarta Sans`, and `JetBrains Mono`. Contains **zero API keys** (enforced by tests) and guards browser globals (`window`/`document`) if loaded in Node.
- `api/tutor.js`: Vercel Node.js serverless function reading `process.env.GEMINI_API_KEY` on the server side only. Never imports from `public/` or references DOM globals.
- `lib/conceptCard.js`: Dynamic Binary Search ground-truth trace builder, custom-problem normalizer (`2–100` elements, unsorted auto-sort), prompt-injection/show-solution detectors, and deterministic rubric evaluator.
- `lib/stateMachine.js`: Pure state machine enforcing turn, hint, clarification, redirect, reveal, and Understanding Label invariants.
- `server.js`: Zero-dependency local HTTP server loading `.env.local`, serving `public/`, and routing `/api/tutor` to `api/tutor.js`.
- `vercel.json`: Explicit `@vercel/node` (`api/*.js`) and `@vercel/static` (`public/**`) builds with routes mapping `/api/*` to `/api/*.js` and `/` to `/public/index.html`.
- `tests/tutor.test.js`: Automated tests using Node's built-in `node --test` runner.

## Local Setup

1. Ensure Node.js `>= 20` is installed.
2. Install dependencies (zero external runtime packages required):
   ```bash
   npm install
   ```
3. Create `.env.local` in the project root:
   ```bash
   GEMINI_API_KEY=your_gemini_api_key_here
   ```
4. Start the local server:
   ```bash
   npm start
   ```
   Open `http://localhost:3000`.
5. Run the test suite:
   ```bash
   npm test
   ```

## Deploying to Vercel

1. Add `GEMINI_API_KEY` in your Vercel Project Settings under Environment Variables.
2. Deploy from the `main` branch. `vercel.json` serves `public/` statically via `@vercel/static` and executes only `api/*.js` via `@vercel/node`.
3. Replace `[YOUR_LIVE_VERCEL_URL]` at the top of this file with your deployed URL.
