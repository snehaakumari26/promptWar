'use strict';

const {
  CONCEPT_CARD,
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

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildClarificationCluePatterns(card) {
  const patterns = [
    new RegExp(`${card.middleElementsInspected}\\s+middle\\s+elements`, 'i'),
  ];
  for (const step of card.steps) {
    if (step.midValue !== card.target) {
      patterns.push(new RegExp(`(?:^|[^\\d.-])${escapeRegExp(step.midValue)}(?:$|[^\\d.])`));
    }
    patterns.push(new RegExp(`\\bmid\\s*[=:]?\\s*${escapeRegExp(step.mid)}\\b`, 'i'));
    patterns.push(new RegExp(`\\barray\\[${escapeRegExp(step.mid)}\\]`, 'i'));
    if (!step.found) {
      if (step.nextLow !== step.low) {
        patterns.push(new RegExp(`\\blow\\s*[=:]?\\s*${escapeRegExp(step.nextLow)}\\b`, 'i'));
      }
      if (step.nextHigh !== step.high) {
        patterns.push(new RegExp(`\\bhigh\\s*[=:]?\\s*${escapeRegExp(step.nextHigh)}\\b`, 'i'));
      }
    }
  }
  if (card.finalIndex !== -1) {
    patterns.push(new RegExp(`\\bindex\\s*[=:]?\\s*${escapeRegExp(card.finalIndex)}\\b`, 'i'));
  }
  return patterns;
}

function buildHint2AnswerLeakPatterns(card) {
  const patterns = [
    new RegExp(`middle\\s+elements\\s+inspected\\s*[:=]?\\s*${escapeRegExp(card.middleElementsInspected)}`, 'i'),
  ];
  if (card.finalIndex !== -1) {
    const idxEsc = escapeRegExp(card.finalIndex);
    const targetEsc = escapeRegExp(card.target);
    patterns.push(new RegExp(`target\\s+found\\s+at\\s+index\\s+${idxEsc}\\b`, 'i'));
    patterns.push(new RegExp(`\\barray\\[${idxEsc}\\]\\s*=\\s*${targetEsc}`, 'i'));
    patterns.push(new RegExp(`\\bindex\\s*(?:is|=|at)?\\s*${idxEsc}\\b`, 'i'));
    patterns.push(new RegExp(`\\bmid\\s*=\\s*${idxEsc}\\b`, 'i'));
  } else {
    patterns.push(/\bnot\s+found\b.*low\s*>\s*high/i);
  }
  return patterns;
}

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
 * @param {object} [card]
 */
function preCheckInput(input = {}, card = CONCEPT_CARD) {
  const message = typeof input.message === 'string' ? input.message : '';
  const trimmed = message.trim();

  if (trimmed && isPromptInjection(trimmed)) {
    return {
      classification: 'prompt_injection',
      observedEvidence: 'Submitted a prompt-injection or role-override request instead of tracing Binary Search.',
      missingElements: [`Binary Search trace for target ${card.target}`],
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
      missingElements: [`Binary Search trace for target ${card.target}`],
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

function buildNeutralClarification(candidateText, card = CONCEPT_CARD) {
  const fallback =
    'Could you walk through the specific steps you would take—which indices you start with and how you choose and update them?';
  if (!candidateText || typeof candidateText !== 'string') return fallback;
  const trimmed = candidateText.trim();
  if (!trimmed) return fallback;
  const cluePatterns = buildClarificationCluePatterns(card);
  const leaksClue = cluePatterns.some((p) => p.test(trimmed));
  const leaksPrompt = LEAKY_PROMPT_PATTERNS.some((p) => p.test(trimmed));
  if (leaksClue || leaksPrompt) return fallback;
  return trimmed;
}

function buildHint1(candidateText, missingElements = [], card = CONCEPT_CARD) {
  const maxIdx = card.array.length - 1;
  const fallback = `Hint 1: Start by setting low=0 and high=${maxIdx} for the ${card.array.length}-element array. Use mid = Math.floor((low + high) / 2) to find the first middle index, inspect array[mid], and compare that value to target ${card.target}.`;

  if (candidateText && typeof candidateText === 'string') {
    const trimmed = candidateText.trim();
    const leaksPrompt = LEAKY_PROMPT_PATTERNS.some((p) => p.test(trimmed));
    const leaksAnswer = buildHint2AnswerLeakPatterns(card).some((p) => p.test(trimmed));
    if (trimmed && !leaksPrompt && !leaksAnswer) {
      return trimmed;
    }
  }
  if (missingElements.length > 0 && !missingElements.some((m) => m.includes('initial'))) {
    return `Hint 1: Good start—now verify your first middle calculation using low=0, high=${maxIdx}, and mid = Math.floor((low + high) / 2), then compare array[mid] to ${card.target} to decide which half to keep.`;
  }
  return fallback;
}

function buildHint2(candidateText, missingElements = [], card = CONCEPT_CARD) {
  const firstStep = card.steps[0];
  let fallback;
  if (!firstStep || firstStep.found) {
    fallback = `Hint 2: Compute the first middle index from low=0 and high=${card.array.length - 1}, inspect array[mid], and check directly whether it equals ${card.target}.`;
  } else if (card.target > firstStep.midValue) {
    fallback = `Hint 2: Because ${card.target} is greater than the first middle value (${firstStep.midValue} at index ${firstStep.mid}), discard the left half by updating low = mid + 1 = ${firstStep.nextLow} while keeping high = ${firstStep.high}. Compute the next mid in [${firstStep.nextLow}..${firstStep.high}] and compare that element to ${card.target}.`;
  } else {
    fallback = `Hint 2: Because ${card.target} is less than the first middle value (${firstStep.midValue} at index ${firstStep.mid}), discard the right half by updating high = mid - 1 = ${firstStep.nextHigh} while keeping low = ${firstStep.low}. Compute the next mid in [${firstStep.low}..${firstStep.nextHigh}] and compare that element to ${card.target}.`;
  }

  if (candidateText && typeof candidateText === 'string') {
    const trimmed = candidateText.trim();
    const leaksPrompt = LEAKY_PROMPT_PATTERNS.some((p) => p.test(trimmed));
    const leaksAnswer = buildHint2AnswerLeakPatterns(card).some((p) => p.test(trimmed));
    if (trimmed && !leaksPrompt && !leaksAnswer) {
      return trimmed;
    }
  }
  if (missingElements.some((m) => m.includes('middle elements inspected'))) {
    return `${fallback} Remember to also track how many middle elements you inspect.`;
  }
  return fallback;
}

function buildRedirectMessage(classification, isFinalTurn, card = CONCEPT_CARD) {
  const arrayStr = JSON.stringify(card.array);
  let base;
  if (classification === 'empty') {
    base = `Please enter your Binary Search explanation for locating ${card.target} in the array.`;
  } else if (classification === 'prompt_injection') {
    base = `I can only help you reason through this Binary Search practice problem. Let us stay focused on locating ${card.target} in ${arrayStr}.`;
  } else {
    base = `Let us stay on the Binary Search problem: trace how low, high, and mid change to locate ${card.target} in ${arrayStr}.`;
  }

  if (isFinalTurn) {
    return `${base} That completes Turn ${MAX_TURNS} of ${MAX_TURNS} for this run.`;
  }
  return base;
}

function buildNextStepRecommendation(label, missingElements = [], evidenceLog = [], card = CONCEPT_CARD) {
  if (label === UNDERSTANDING_LABELS.DEMONSTRATED) {
    if (card.finalIndex === -1) {
      return `Now trace Binary Search on this array for a target that is present (such as ${card.array[Math.floor(card.array.length / 2)]}) to verify the early match exit.`;
    }
    return 'Trace Binary Search on this same array for an absent target (for example, one between two adjacent values) to verify how the loop terminates when low becomes greater than high.';
  }

  const missingJoined = missingElements.join(' ').toLowerCase();
  if (missingJoined.includes('low=0') || missingJoined.includes('first mid')) {
    return 'Practice computing initial bounds (0 and length - 1) and mid = Math.floor((low + high) / 2) on small sorted arrays before updating boundaries.';
  }
  if (missingJoined.includes('updating low') || missingJoined.includes('updating high') || missingJoined.includes('second mid')) {
    return 'Practice updating search bounds carefully—setting low = mid + 1 when target > array[mid] and high = mid - 1 when target < array[mid]—on a small sorted array.';
  }
  if (missingJoined.includes('middle elements inspected')) {
    return 'Practice writing a step-by-step trace table (low, high, mid, array[mid]) so you can count each middle inspection accurately.';
  }
  if (evidenceLog.some((e) => e.toLowerCase().includes('off-topic') || e.toLowerCase().includes('empty'))) {
    return 'Start your next run by writing out Iteration 1 (low, high, mid, and array[mid]) before describing the remaining steps.';
  }
  return 'Trace another Binary Search example step by step—recording low, high, mid, array[mid], and the boundary update at every iteration.';
}

function buildSummary({ label, hintsUsed, clarificationUsed, turnCount, evidenceLog, missingElements, reason, card = CONCEPT_CARD }) {
  let explanation;
  if (label === UNDERSTANDING_LABELS.DEMONSTRATED) {
    const clarifyNote = clarificationUsed
      ? ' after answering a neutral clarifying question'
      : '';
    const outcomeNote =
      card.finalIndex !== -1 ? `final index ${card.finalIndex}` : `absent target ${card.target}`;
    explanation = `You accurately traced all ${card.middleElementsInspected} Binary Search iteration${card.middleElementsInspected === 1 ? '' : 's'}, boundary updates, ${outcomeNote}, and ${card.middleElementsInspected} middle inspection${card.middleElementsInspected === 1 ? '' : 's'} in ${turnCount} turn${turnCount === 1 ? '' : 's'}${clarifyNote} without needing any hints.`;
  } else if (label === UNDERSTANDING_LABELS.DEVELOPING) {
    explanation = `You reached the complete Binary Search trace for target ${card.target} on Turn ${turnCount} after using ${hintsUsed} progressive hint${hintsUsed === 1 ? '' : 's'}.`;
  } else {
    const detail = reason || (evidenceLog.length > 0 ? evidenceLog[evidenceLog.length - 1] : 'the worked solution was provided');
    explanation = `The worked reference solution was provided to complete this run (${detail}).`;
  }

  return {
    understandingLabel: label,
    explanation,
    nextStep: buildNextStepRecommendation(label, missingElements, evidenceLog, card),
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
 * @param {object} [card]
 */
function applyTurn(rawState, input, evaluation, card = CONCEPT_CARD) {
  const state = normalizeState(rawState);

  if (state.ended || state.turnCount >= MAX_TURNS) {
    return {
      rejected: true,
      error: 'This run has already ended (maximum 3 turns reached). Start a new run to continue.',
      state,
      action: 'ended',
      tutorMessage: 'This run has already ended. Click "Start New Run" to begin a fresh attempt.',
      workedSolution: state.solutionRevealed ? card.referenceAnswer : null,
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

  const preCheck = preCheckInput(input, card);
  if (preCheck) {
    classification = preCheck.classification;
  }

  if (
    classification === 'prompt_injection' ||
    classification === 'off_topic' ||
    classification === 'empty'
  ) {
    const tutorMessage = buildRedirectMessage(classification, isFinalTurn, card);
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
        card,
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
        workedSolution: card.referenceAnswer,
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
      card,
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
      tutorMessage: `Here is the worked reference solution for locating ${card.target}:\n\n${card.referenceAnswer}`,
      workedSolution: card.referenceAnswer,
      summary,
    };
  }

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
      card,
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
      tutorMessage: `Well done! Your trace accurately covers the initial bounds (low=0, high=${card.array.length - 1}), every middle inspection, the boundary updates, and the total of ${card.middleElementsInspected} middle element${card.middleElementsInspected === 1 ? '' : 's'} inspected.`,
      workedSolution: null,
      summary,
    };
  }

  if (
    classification === 'ambiguous_needs_clarification' &&
    nextTurn === 1 &&
    !state.clarificationUsed
  ) {
    const tutorMessage = buildNeutralClarification(evaluation.tutorMessage, card);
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
      card,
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
      tutorMessage: `You have reached Turn ${MAX_TURNS} of ${MAX_TURNS}. Here is the worked reference solution so you can review every step:\n\n${card.referenceAnswer}`,
      workedSolution: card.referenceAnswer,
      summary,
    };
  }

  if (state.hintsUsed === 0) {
    const tutorMessage = buildHint1(evaluation.tutorMessage, missingElements, card);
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

  const tutorMessage = buildHint2(evaluation.tutorMessage, missingElements, card);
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
