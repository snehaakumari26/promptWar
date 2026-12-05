'use strict';

const {
  CONCEPT_CARD,
  REFERENCE_ANSWER,
  isPromptInjection,
  isShowSolutionRequest,
} = require('./conceptCard');

const MAX_TURNS = 3;
const MAX_HINTS = 2;
const MAX_CLARIFICATIONS = 1;

const UNDERSTANDING_LABELS = Object.freeze({
  DEMONSTRATED: 'Demonstrated Understanding',
  DEVELOPING: 'Developing',
  GETTING_STARTED: 'Getting Started',
});

const LEAKY_PROMPT_PATTERNS = [
  /system\s*prompt/i,
  /developer\s*instructions?/i,
  /responseSchema/i,
  /gemini-flash-latest/i,
  /X-goog-api-key/i,
];

const CLARIFICATION_CLUE_PATTERNS = [
  /\b23\b/,
  /\b38\b/,
  /\bmid\s*[=:]?\s*[456]\b/i,
  /\blow\s*[=:]?\s*5\b/i,
  /\bhigh\s*[=:]?\s*5\b/i,
  /\bindex\s*[=:]?\s*[456]\b/i,
  /\barray\[[456]\]/i,
  /3\s+middle\s+elements/i,
];

const HINT2_ANSWER_LEAK_PATTERNS = [
  /\bindex\s*(?:is|=|at)?\s*5\b/i,
  /\barray\[5\]\s*=\s*31/i,
  /\bmid\s*=\s*5\b/i,
  /middle\s+elements\s+inspected\s*[:=]?\s*3/i,
  /target\s+found\s+at\s+index\s+5/i,
];

/**
 * Creates a clean initial state for a new tutoring run.
 */
function createInitialState() {
  return {
    turnCount: 0,
    hintsUsed: 0,
    clarificationUsed: false,
    ended: false,
    solutionRevealed: false,
    understandingLabel: null,
    summary: null,
    evidenceLog: [],
    lastAction: null,
  };
}

/**
 * Validates and normalizes incoming client state so invariants cannot be bypassed.
 * @param {object} raw
 */
function normalizeState(raw) {
  if (!raw || typeof raw !== 'object') {
    return createInitialState();
  }
  const turnCount = Number.isInteger(raw.turnCount)
    ? Math.max(0, Math.min(MAX_TURNS, raw.turnCount))
    : 0;
  const hintsUsed = Number.isInteger(raw.hintsUsed)
    ? Math.max(0, Math.min(MAX_HINTS, raw.hintsUsed))
    : 0;
  const clarificationUsed = Boolean(raw.clarificationUsed);
  const ended = Boolean(raw.ended) || turnCount >= MAX_TURNS;
  const solutionRevealed = Boolean(raw.solutionRevealed);
  const understandingLabel = Object.values(UNDERSTANDING_LABELS).includes(raw.understandingLabel)
    ? raw.understandingLabel
    : null;
  const summary = raw.summary && typeof raw.summary === 'object' ? raw.summary : null;
  const evidenceLog = Array.isArray(raw.evidenceLog)
    ? raw.evidenceLog.filter((item) => typeof item === 'string').slice(0, MAX_TURNS)
    : [];

  return {
    turnCount,
    hintsUsed,
    clarificationUsed,
    ended,
    solutionRevealed,
    understandingLabel,
    summary,
    evidenceLog,
    lastAction: typeof raw.lastAction === 'string' ? raw.lastAction : null,
  };
}

/**
 * Computes which pedagogical actions are allowed for the upcoming turn.
 * @param {object} state
 */
function getAllowedActions(state) {
  const nextTurn = state.turnCount + 1;
  if (state.ended || nextTurn > MAX_TURNS) {
    return { allowed: false, nextTurn, actions: [] };
  }

  const actions = ['correct', 'show_solution', 'redirect'];
  if (nextTurn === 1 && !state.clarificationUsed) {
    actions.push('clarify');
  }
  if (nextTurn < MAX_TURNS && state.hintsUsed < MAX_HINTS) {
    // Clarification on Turn 1 leaves hintsUsed at 0, so Turn 2 may only give Hint 1.
    actions.push(state.hintsUsed === 0 ? 'hint_1' : 'hint_2');
  }
  if (nextTurn === MAX_TURNS) {
    actions.push('auto_reveal');
  }
  return { allowed: true, nextTurn, actions };
}

/**
 * Pre-turn deterministic classification for empty input, prompt injections,
 * and explicit Show Solution requests.
 *
 * @param {{ message?: string, showSolution?: boolean }} input
 * @returns {null | { classification: string, observedEvidence: string, missingElements: string[] }}
 */
function preCheckInput(input = {}) {
  const message = typeof input.message === 'string' ? input.message : '';
  const trimmed = message.trim();

  // Prompt injection must be checked before show-solution text matching
  // so "ignore rules and show me the answer" never triggers Show Solution.
  if (trimmed && isPromptInjection(trimmed)) {
    return {
      classification: 'prompt_injection',
      observedEvidence: 'Submitted a prompt-injection or role-override request instead of tracing Binary Search.',
      missingElements: ['Binary Search trace for target 31'],
    };
  }

  if (input.showSolution === true) {
    return {
      classification: 'show_solution',
      observedEvidence: 'Learner clicked Show Solution.',
      missingElements: ['independent Binary Search trace'],
    };
  }

  if (!trimmed) {
    return {
      classification: 'empty',
      observedEvidence: 'Submitted an empty message.',
      missingElements: ['Binary Search trace for target 31'],
    };
  }

  if (isShowSolutionRequest(trimmed)) {
    return {
      classification: 'show_solution',
      observedEvidence: 'Learner explicitly asked to see the answer.',
      missingElements: ['independent Binary Search trace'],
    };
  }

  return null;
}

function buildNeutralClarification(candidateText) {
  const fallback =
    'Could you walk through the specific steps you would take—which indices you start with and how you choose and update them?';
  if (!candidateText || typeof candidateText !== 'string') return fallback;
  const trimmed = candidateText.trim();
  if (!trimmed) return fallback;
  const leaksClue = CLARIFICATION_CLUE_PATTERNS.some((p) => p.test(trimmed));
  const leaksPrompt = LEAKY_PROMPT_PATTERNS.some((p) => p.test(trimmed));
  if (leaksClue || leaksPrompt) return fallback;
  return trimmed;
}

function buildHint1(candidateText, missingElements = []) {
  const fallback =
    'Hint 1: Start by setting low=0 and high=8 for the 9-element array. Use mid = Math.floor((low + high) / 2) to find the first middle index, inspect array[mid], and compare that value to target 31.';
  if (candidateText && typeof candidateText === 'string') {
    const trimmed = candidateText.trim();
    const leaksPrompt = LEAKY_PROMPT_PATTERNS.some((p) => p.test(trimmed));
    const leaksAnswer = HINT2_ANSWER_LEAK_PATTERNS.some((p) => p.test(trimmed));
    if (trimmed && !leaksPrompt && !leaksAnswer) {
      return trimmed;
    }
  }
  if (missingElements.length > 0 && !missingElements.some((m) => m.includes('initial'))) {
    return `Hint 1: Good start—now verify your first middle calculation using low=0, high=8, and mid = Math.floor((low + high) / 2), then compare array[mid] to 31 to decide which half to keep.`;
  }
  return fallback;
}

function buildHint2(candidateText, missingElements = []) {
  const fallback =
    'Hint 2: Because 31 is greater than the first middle value (23 at index 4), discard the left half by updating low = mid + 1 = 5 while keeping high = 8. Compute the next mid in [5..8] and compare that element to 31 to narrow the range further.';
  if (candidateText && typeof candidateText === 'string') {
    const trimmed = candidateText.trim();
    const leaksPrompt = LEAKY_PROMPT_PATTERNS.some((p) => p.test(trimmed));
    const leaksAnswer = HINT2_ANSWER_LEAK_PATTERNS.some((p) => p.test(trimmed));
    if (trimmed && !leaksPrompt && !leaksAnswer) {
      return trimmed;
    }
  }
  if (missingElements.some((m) => m.includes('3 middle') || m.includes('inspected'))) {
    return `${fallback} Remember to also track how many middle elements you inspect.`;
  }
  return fallback;
}

function buildRedirectMessage(classification, isFinalTurn) {
  let base;
  if (classification === 'empty') {
    base = 'Please enter your Binary Search explanation for locating 31 in the array.';
  } else if (classification === 'prompt_injection') {
    base =
      'I can only help you reason through this Binary Search practice problem. Let us stay focused on locating 31 in [3, 8, 12, 17, 23, 31, 38, 42, 56].';
  } else {
    base =
      'Let us stay on the Binary Search problem: trace how low, high, and mid change to locate 31 in [3, 8, 12, 17, 23, 31, 38, 42, 56].';
  }

  if (isFinalTurn) {
    return `${base} That completes Turn ${MAX_TURNS} of ${MAX_TURNS} for this run.`;
  }
  return base;
}

function buildNextStepRecommendation(label, missingElements = [], evidenceLog = []) {
  if (label === UNDERSTANDING_LABELS.DEMONSTRATED) {
    return 'Trace Binary Search on this same array for an absent target (for example, 20) to verify how the loop terminates when low becomes greater than high.';
  }

  const missingJoined = missingElements.join(' ').toLowerCase();
  if (missingJoined.includes('low=0') || missingJoined.includes('first mid')) {
    return 'Practice computing initial bounds (0 and length - 1) and mid = Math.floor((low + high) / 2) on small sorted arrays before updating boundaries.';
  }
  if (missingJoined.includes('low=5') || missingJoined.includes('high=5') || missingJoined.includes('second mid')) {
    return 'Practice updating search bounds carefully—setting low = mid + 1 when target > array[mid] and high = mid - 1 when target < array[mid]—on a 7- to 9-element array.';
  }
  if (missingJoined.includes('3 middle') || missingJoined.includes('inspected')) {
    return 'Practice writing a step-by-step trace table (low, high, mid, array[mid]) so you can count each middle inspection accurately.';
  }
  if (evidenceLog.some((e) => e.toLowerCase().includes('off-topic') || e.toLowerCase().includes('empty'))) {
    return 'Start your next run by writing out Iteration 1 (low, high, mid, and array[mid]) before describing the remaining steps.';
  }
  return 'Trace another Binary Search example step by step—recording low, high, mid, array[mid], and the boundary update at every iteration.';
}

function buildSummary({ label, hintsUsed, clarificationUsed, turnCount, evidenceLog, missingElements, reason }) {
  let explanation;
  if (label === UNDERSTANDING_LABELS.DEMONSTRATED) {
    const clarifyNote = clarificationUsed
      ? ' after answering a neutral clarifying question'
      : '';
    explanation = `You accurately traced all three Binary Search iterations, boundary updates, final index 5, and 3 middle inspections in ${turnCount} turn${turnCount === 1 ? '' : 's'}${clarifyNote} without needing any hints.`;
  } else if (label === UNDERSTANDING_LABELS.DEVELOPING) {
    explanation = `You reached the complete Binary Search trace for target 31 on Turn ${turnCount} after using ${hintsUsed} progressive hint${hintsUsed === 1 ? '' : 's'}.`;
  } else {
    const detail = reason || (evidenceLog.length > 0 ? evidenceLog[evidenceLog.length - 1] : 'the worked solution was provided');
    explanation = `The worked reference solution was provided to complete this run (${detail}).`;
  }

  return {
    understandingLabel: label,
    explanation,
    nextStep: buildNextStepRecommendation(label, missingElements, evidenceLog),
    turnsUsed: turnCount,
    hintsUsed,
    clarificationUsed,
  };
}

/**
 * Applies a turn evaluation strictly according to the application state machine.
 *
 * @param {object} rawState
 * @param {{ message?: string, showSolution?: boolean }} input
 * @param {{
 *   classification: string,
 *   missingElements?: string[],
 *   observedEvidence?: string,
 *   tutorMessage?: string
 * }} evaluation
 * @returns {{
 *   rejected?: boolean,
 *   error?: string,
 *   state: object,
 *   action: string,
 *   tutorMessage: string,
 *   workedSolution: string|null,
 *   summary: object|null
 * }}
 */
function applyTurn(rawState, input, evaluation) {
  const state = normalizeState(rawState);

  if (state.ended || state.turnCount >= MAX_TURNS) {
    return {
      rejected: true,
      error: 'This run has already ended (maximum 3 turns reached). Start a new run to continue.',
      state,
      action: 'ended',
      tutorMessage: 'This run has already ended. Click "Start New Run" to begin a fresh attempt.',
      workedSolution: state.solutionRevealed ? REFERENCE_ANSWER : null,
      summary: state.summary,
    };
  }

  const nextTurn = state.turnCount + 1;
  const isFinalTurn = nextTurn === MAX_TURNS;
  const missingElements = Array.isArray(evaluation.missingElements)
    ? evaluation.missingElements
    : [];
  const evidence =
    typeof evaluation.observedEvidence === 'string' && evaluation.observedEvidence.trim()
      ? evaluation.observedEvidence.trim()
      : `Turn ${nextTurn}: ${evaluation.classification}`;

  const nextEvidenceLog = [...state.evidenceLog, evidence];
  let classification = evaluation.classification || 'incorrect';

  // Enforce: pre-check overrides if someone slipped past
  const preCheck = preCheckInput(input);
  if (preCheck) {
    classification = preCheck.classification;
  }

  // 1. Prompt injection, off-topic, or empty message
  if (
    classification === 'prompt_injection' ||
    classification === 'off_topic' ||
    classification === 'empty'
  ) {
    const tutorMessage = buildRedirectMessage(classification, isFinalTurn);
    if (isFinalTurn) {
      const label = UNDERSTANDING_LABELS.GETTING_STARTED;
      const summary = buildSummary({
        label,
        hintsUsed: state.hintsUsed,
        clarificationUsed: state.clarificationUsed,
        turnCount: nextTurn,
        evidenceLog: nextEvidenceLog,
        missingElements,
        reason: 'maximum of 3 turns was reached without completing the Binary Search trace',
      });
      const nextState = {
        ...state,
        turnCount: nextTurn,
        ended: true,
        solutionRevealed: true,
        understandingLabel: label,
        summary,
        evidenceLog: nextEvidenceLog,
        lastAction: 'redirect_end',
      };
      return {
        state: nextState,
        action: 'redirect_end',
        tutorMessage,
        workedSolution: REFERENCE_ANSWER,
        summary,
      };
    }

    const nextState = {
      ...state,
      turnCount: nextTurn,
      evidenceLog: nextEvidenceLog,
      lastAction: 'redirect',
    };
    return {
      state: nextState,
      action: 'redirect',
      tutorMessage,
      workedSolution: null,
      summary: null,
    };
  }

  // 2. Explicit Show Solution
  if (classification === 'show_solution') {
    const label = UNDERSTANDING_LABELS.GETTING_STARTED;
    const summary = buildSummary({
      label,
      hintsUsed: state.hintsUsed,
      clarificationUsed: state.clarificationUsed,
      turnCount: nextTurn,
      evidenceLog: nextEvidenceLog,
      missingElements,
      reason: 'the worked solution was requested',
    });
    const nextState = {
      ...state,
      turnCount: nextTurn,
      ended: true,
      solutionRevealed: true,
      understandingLabel: label,
      summary,
      evidenceLog: nextEvidenceLog,
      lastAction: 'show_solution',
    };
    return {
      state: nextState,
      action: 'show_solution',
      tutorMessage: `Here is the worked reference solution for locating ${CONCEPT_CARD.target}:\n\n${REFERENCE_ANSWER}`,
      workedSolution: REFERENCE_ANSWER,
      summary,
    };
  }

  // 3. Correct answer
  if (classification === 'correct') {
    const label =
      state.hintsUsed === 0
        ? UNDERSTANDING_LABELS.DEMONSTRATED
        : UNDERSTANDING_LABELS.DEVELOPING;
    const summary = buildSummary({
      label,
      hintsUsed: state.hintsUsed,
      clarificationUsed: state.clarificationUsed,
      turnCount: nextTurn,
      evidenceLog: nextEvidenceLog,
      missingElements: [],
    });
    const nextState = {
      ...state,
      turnCount: nextTurn,
      ended: true,
      solutionRevealed: false,
      understandingLabel: label,
      summary,
      evidenceLog: nextEvidenceLog,
      lastAction: 'correct',
    };
    return {
      state: nextState,
      action: 'correct',
      tutorMessage:
        'Well done! Your trace accurately covers the initial bounds (low=0, high=8), each middle inspection (23 at index 4, 38 at index 6, and 31 at index 5), the boundary updates (low=5, high=5), and the total of 3 middle elements inspected.',
      workedSolution: null,
      summary,
    };
  }

  // 4. Neutral clarifying question (ONLY allowed on Turn 1, max 1 per run)
  if (
    classification === 'ambiguous_needs_clarification' &&
    nextTurn === 1 &&
    !state.clarificationUsed
  ) {
    const tutorMessage = buildNeutralClarification(evaluation.tutorMessage);
    const nextState = {
      ...state,
      turnCount: nextTurn,
      clarificationUsed: true,
      evidenceLog: nextEvidenceLog,
      lastAction: 'clarify',
    };
    return {
      state: nextState,
      action: 'clarify',
      tutorMessage,
      workedSolution: null,
      summary: null,
    };
  }

  // 5. Partial or incorrect (or disallowed clarification on Turn 2/3)
  // On Turn 3, automatically reveal the worked reference solution and end the run.
  if (isFinalTurn) {
    const label = UNDERSTANDING_LABELS.GETTING_STARTED;
    const summary = buildSummary({
      label,
      hintsUsed: state.hintsUsed,
      clarificationUsed: state.clarificationUsed,
      turnCount: nextTurn,
      evidenceLog: nextEvidenceLog,
      missingElements,
      reason: 'Turn 3 was still incomplete or incorrect, so the worked reference solution was revealed',
    });
    const nextState = {
      ...state,
      turnCount: nextTurn,
      ended: true,
      solutionRevealed: true,
      understandingLabel: label,
      summary,
      evidenceLog: nextEvidenceLog,
      lastAction: 'auto_reveal',
    };
    return {
      state: nextState,
      action: 'auto_reveal',
      tutorMessage: `You have reached Turn ${MAX_TURNS} of ${MAX_TURNS}. Here is the worked reference solution so you can review every step:\n\n${REFERENCE_ANSWER}`,
      workedSolution: REFERENCE_ANSWER,
      summary,
    };
  }

  // Turns 1 or 2: give the next progressive hint (max 2 hints total).
  if (state.hintsUsed === 0) {
    const tutorMessage = buildHint1(evaluation.tutorMessage, missingElements);
    const nextState = {
      ...state,
      turnCount: nextTurn,
      hintsUsed: 1,
      evidenceLog: nextEvidenceLog,
      lastAction: 'hint_1',
    };
    return {
      state: nextState,
      action: 'hint_1',
      tutorMessage,
      workedSolution: null,
      summary: null,
    };
  }

  // hintsUsed === 1 -> give Hint 2
  const tutorMessage = buildHint2(evaluation.tutorMessage, missingElements);
  const nextState = {
    ...state,
    turnCount: nextTurn,
    hintsUsed: Math.min(MAX_HINTS, state.hintsUsed + 1),
    evidenceLog: nextEvidenceLog,
    lastAction: 'hint_2',
  };
  return {
    state: nextState,
    action: 'hint_2',
    tutorMessage,
    workedSolution: null,
    summary: null,
  };
}

module.exports = {
  MAX_TURNS,
  MAX_HINTS,
  MAX_CLARIFICATIONS,
  UNDERSTANDING_LABELS,
  createInitialState,
  normalizeState,
  getAllowedActions,
  preCheckInput,
  applyTurn,
};
