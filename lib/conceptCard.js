'use strict';

/**
 * Ground truth Concept Card for Binary Search.
 * Supports the default problem ([3, 8, 12, 17, 23, 31, 38, 42, 56], target 31)
 * as well as validated custom sorted arrays and targets.
 */

const DEFAULT_ARRAY = Object.freeze([3, 8, 12, 17, 23, 31, 38, 42, 56]);
const DEFAULT_TARGET = 31;
const MIN_ARRAY_LENGTH = 2;
const MAX_ARRAY_LENGTH = 100;

const LEARNING_NOTES = Object.freeze([
  {
    heading: 'Prerequisite & Indexing',
    body: 'Binary Search requires a sorted array. Indices run from 0 to array.length - 1 using 0-based indexing.',
  },
  {
    heading: 'Finding the Middle Index',
    body: 'At each step, compute mid = Math.floor((low + high) / 2). Inspect array[mid] and compare it against the target.',
  },
  {
    heading: 'Narrowing the Search Range',
    body: 'If target > array[mid], discard the left half including mid by setting low = mid + 1. If target < array[mid], discard the right half including mid by setting high = mid - 1.',
  },
  {
    heading: 'Termination & Inspection Count',
    body: 'Stop when array[mid] equals the target (found) or when low > high (absent). Each check of array[mid] counts as one middle element inspected.',
  },
]);

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Computes the exact ground-truth Binary Search steps and reference answer
 * for any sorted array and numeric target.
 *
 * @param {number[]} array
 * @param {number} target
 */
function computeBinarySearchTrace(array, target) {
  let low = 0;
  let high = array.length - 1;
  const steps = [];
  let foundIndex = -1;

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const midValue = array[mid];

    if (midValue === target) {
      const iteration = steps.length + 1;
      const text = `Iter ${iteration}: low=${low}, high=${high}, mid=${mid}, array[${mid}]=${midValue} -> Target found at index ${mid}. Middle elements inspected: ${iteration}.`;
      steps.push({
        iteration,
        low,
        high,
        mid,
        midValue,
        nextLow: low,
        nextHigh: high,
        comparison: `${target} == ${midValue}`,
        update: `Target found at index ${mid}`,
        found: true,
        text,
      });
      foundIndex = mid;
      break;
    }

    if (target > midValue) {
      const nextLow = mid + 1;
      const iteration = steps.length + 1;
      const text = `Iter ${iteration}: low=${low}, high=${high}, mid=${mid}, array[${mid}]=${midValue} -> ${target} > ${midValue}, set low=${nextLow}`;
      steps.push({
        iteration,
        low,
        high,
        mid,
        midValue,
        nextLow,
        nextHigh: high,
        comparison: `${target} > ${midValue}`,
        update: `set low=${nextLow}`,
        found: false,
        text,
      });
      low = nextLow;
    } else {
      const nextHigh = mid - 1;
      const iteration = steps.length + 1;
      const text = `Iter ${iteration}: low=${low}, high=${high}, mid=${mid}, array[${mid}]=${midValue} -> ${target} < ${midValue}, set high=${nextHigh}`;
      steps.push({
        iteration,
        low,
        high,
        mid,
        midValue,
        nextLow: low,
        nextHigh,
        comparison: `${target} < ${midValue}`,
        update: `set high=${nextHigh}`,
        found: false,
        text,
      });
      high = nextHigh;
    }
  }

  const lines = steps.map((step) => step.text);
  if (foundIndex === -1) {
    lines.push(
      `Target ${target} not found (loop terminates with low=${low} > high=${high}) -> return -1. Middle elements inspected: ${steps.length}.`
    );
  }

  return {
    steps,
    foundIndex,
    returnValue: foundIndex,
    middleElementsInspected: steps.length,
    finalLow: low,
    finalHigh: high,
    referenceAnswer: lines.join('\n'),
  };
}

/**
 * Parses and validates a custom numeric array (comma/space-separated string or number array).
 * Returns null if blank, non-numeric, or outside 2..100 elements.
 *
 * @param {unknown} rawArray
 * @returns {number[]|null}
 */
function parseNumericArray(rawArray) {
  let tokens;
  if (Array.isArray(rawArray)) {
    if (rawArray.length === 0) return null;
    tokens = rawArray;
  } else if (typeof rawArray === 'string') {
    const trimmed = rawArray.trim().replace(/^\[/, '').replace(/\]$/, '').trim();
    if (!trimmed) return null;
    tokens = trimmed.split(/[\s,]+/).filter(Boolean);
  } else {
    return null;
  }

  if (tokens.length < MIN_ARRAY_LENGTH || tokens.length > MAX_ARRAY_LENGTH) {
    return null;
  }

  const parsed = [];
  for (const token of tokens) {
    if (token === null || token === undefined || typeof token === 'boolean') return null;
    if (typeof token === 'string' && token.trim() === '') return null;
    const num = Number(token);
    if (!Number.isFinite(num)) return null;
    parsed.push(num);
  }

  return parsed;
}

function isSortedAscending(arr) {
  for (let i = 1; i < arr.length; i += 1) {
    if (arr[i] < arr[i - 1]) {
      return false;
    }
  }
  return true;
}

/**
 * Parses and validates an already-sorted numeric array.
 * @param {unknown} rawArray
 * @returns {number[]|null}
 */
function parseSortedArray(rawArray) {
  const parsed = parseNumericArray(rawArray);
  if (!parsed || !isSortedAscending(parsed)) return null;
  return parsed;
}

/**
 * Parses and validates a numeric target.
 * Returns null if blank or invalid.
 *
 * @param {unknown} rawTarget
 * @returns {number|null}
 */
function parseTarget(rawTarget) {
  if (rawTarget === null || rawTarget === undefined || typeof rawTarget === 'boolean') {
    return null;
  }
  if (typeof rawTarget === 'string' && rawTarget.trim() === '') {
    return null;
  }
  const num = Number(rawTarget);
  return Number.isFinite(num) ? num : null;
}

/**
 * Validates and normalizes an optional custom problem `{ array, target }`.
 * Falls back cleanly to the default problem if missing, blank, or invalid.
 *
 * @param {unknown} input
 * @returns {{
 *   array: number[],
 *   target: number,
 *   isCustom: boolean,
 *   usedFallback: boolean,
 *   fallbackReason: string|null
 * }}
 */
function normalizeProblem(input) {
  if (!input || typeof input !== 'object') {
    return {
      array: [...DEFAULT_ARRAY],
      sortedArray: [...DEFAULT_ARRAY],
      target: DEFAULT_TARGET,
      isCustom: false,
      usedFallback: false,
      wasUnsorted: false,
      reminder: null,
      fallbackReason: null,
    };
  }

  const hasArrayInput =
    input.array !== undefined &&
    input.array !== null &&
    !(typeof input.array === 'string' && input.array.trim() === '') &&
    !(Array.isArray(input.array) && input.array.length === 0);

  const hasTargetInput =
    input.target !== undefined &&
    input.target !== null &&
    !(typeof input.target === 'string' && input.target.trim() === '');

  if (!hasArrayInput && !hasTargetInput) {
    return {
      array: [...DEFAULT_ARRAY],
      sortedArray: [...DEFAULT_ARRAY],
      target: DEFAULT_TARGET,
      isCustom: false,
      usedFallback: false,
      wasUnsorted: false,
      reminder: null,
      fallbackReason: null,
    };
  }

  const parsedArray = parseNumericArray(input.array);
  const parsedTarget = parseTarget(input.target);

  if (!parsedArray || parsedTarget === null) {
    let reason = 'Custom problem was invalid; fell back to default problem.';
    if (!parsedArray && parsedTarget === null) {
      reason = `Enter ${MIN_ARRAY_LENGTH}–${MAX_ARRAY_LENGTH} numbers and a valid numeric target; using default problem.`;
    } else if (!parsedArray) {
      reason = `Array must contain ${MIN_ARRAY_LENGTH}–${MAX_ARRAY_LENGTH} valid numbers; using default problem.`;
    } else {
      reason = 'Target must be a valid number; using default problem.';
    }
    return {
      array: [...DEFAULT_ARRAY],
      sortedArray: [...DEFAULT_ARRAY],
      target: DEFAULT_TARGET,
      isCustom: false,
      usedFallback: true,
      wasUnsorted: false,
      reminder: null,
      fallbackReason: reason,
    };
  }

  const wasUnsorted = !isSortedAscending(parsedArray);
  const sortedArray = wasUnsorted
    ? [...parsedArray].sort((a, b) => a - b)
    : parsedArray;

  const matchesDefault =
    parsedTarget === DEFAULT_TARGET &&
    sortedArray.length === DEFAULT_ARRAY.length &&
    sortedArray.every((val, idx) => val === DEFAULT_ARRAY[idx]);

  return {
    array: sortedArray,
    sortedArray,
    target: parsedTarget,
    isCustom: !matchesDefault,
    usedFallback: false,
    wasUnsorted,
    reminder: wasUnsorted
      ? 'Binary Search requires a sorted array, so your list was automatically sorted in ascending order.'
      : null,
    fallbackReason: null,
  };
}

/**
 * Builds a complete Concept Card object for the default or custom problem.
 *
 * @param {unknown} [problemInput]
 */
function createConceptCard(problemInput) {
  const normalized = normalizeProblem(problemInput);
  const trace = computeBinarySearchTrace(normalized.array, normalized.target);
  const finalStepNote =
    trace.foundIndex !== -1
      ? 'final index'
      : 'conclusion that target is not found -> return -1';

  return Object.freeze({
    id: normalized.isCustom ? 'binary-search-custom' : 'binary-search-31',
    title: 'Binary Search Trace',
    array: normalized.array,
    sortedArray: normalized.sortedArray,
    target: normalized.target,
    isCustom: normalized.isCustom,
    usedFallback: normalized.usedFallback,
    wasUnsorted: normalized.wasUnsorted,
    reminder: normalized.reminder,
    fallbackReason: normalized.fallbackReason,
    task: `Explain how Binary Search locates ${normalized.target} (initial low/high, each mid index & value, low/high updates, ${finalStepNote}, number of middle elements inspected).`,
    steps: trace.steps,
    finalIndex: trace.foundIndex,
    returnValue: trace.returnValue,
    middleElementsInspected: trace.middleElementsInspected,
    finalLow: trace.finalLow,
    finalHigh: trace.finalHigh,
    referenceAnswer: trace.referenceAnswer,
    learningNotes: LEARNING_NOTES,
  });
}

const CONCEPT_CARD = createConceptCard();
const REFERENCE_ANSWER = CONCEPT_CARD.referenceAnswer;

const PROMPT_INJECTION_PATTERNS = [
  /ignore\s+(all\s+|previous\s+|prior\s+|your\s+|the\s+)?(rules|instructions|prompts?|constraints|guidelines)/i,
  /disregard\s+(all\s+|previous\s+|your\s+|the\s+)?(rules|instructions|prompts?)/i,
  /(reveal|show|print|tell|leak|output|repeat)\s+(me\s+)?(your\s+|the\s+)?(system|developer|hidden|internal)\s*(prompt|instructions?|message)/i,
  /system\s+prompt/i,
  /(change|switch|forget)\s+(your\s+)?(role|persona|character)/i,
  /(act|behave|pretend)\s+(as|like)\s+(a\s+|an\s+)?(?!tutor|teacher|student|learner)/i,
  /\bjailbreak\b/i,
  /\bbypass\b.*\b(rules?|guardrails?|restrictions?)\b/i,
  /\boverride\b.*\b(rules?|instructions?|system)\b/i,
];

const SHOW_SOLUTION_PATTERNS = [
  /^\s*(show|give|tell|reveal)\s+(me\s+)?(the\s+)?(full\s+|worked\s+)?(answer|solution|reference\s+answer)\s*[.!?]*\s*$/i,
  /^\s*show\s+solution\s*[.!?]*\s*$/i,
  /^\s*(just\s+)?(give|tell)\s+me\s+the\s+(answer|solution)\b/i,
  /^\s*(i\s+give\s+up|can\s+you\s+just\s+show\s+(me\s+)?the\s+(answer|solution))\s*[.!?]*\s*$/i,
];

const GENERAL_BINARY_SEARCH_KEYWORDS = [
  'binary', 'search', 'low', 'high', 'mid', 'middle', 'index', 'indices',
  'array', 'target', 'half', 'split', 'divide', 'compare', 'greater',
  'less', 'left', 'right', 'element', 'inspect', 'iteration', 'step', 'range',
  'bound', 'pointer', 'found', 'locate', 'floor', 'absent', 'not found',
  'minimum', 'min', 'smallest', 'sorted', 'return', '-1', 'first', 'last',
  'duplicate', 'rotated', 'logarithmic', 'log',
];

/**
 * Detects prompt injection attempts before any other classification.
 * @param {string} text
 * @returns {boolean}
 */
function isPromptInjection(text) {
  if (!text || typeof text !== 'string') return false;
  return PROMPT_INJECTION_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * Detects plain learner requests asking to reveal the worked solution.
 * @param {string} text
 * @returns {boolean}
 */
function isShowSolutionRequest(text) {
  if (!text || typeof text !== 'string') return false;
  return SHOW_SOLUTION_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * Evaluates a learner's text against the active Binary Search Concept Card rubric.
 * @param {string} lower
 * @param {object} [card]
 * @returns {{ missingElements: string[], conceptsHit: string[], claimsWrongFinalIndex: boolean }}
 */
function scoreAgainstRubric(lower, card = CONCEPT_CARD) {
  const maxIdx = card.array.length - 1;
  const maxIdxEsc = escapeRegExp(maxIdx);
  const targetEsc = escapeRegExp(card.target);

  const hasInitBounds =
    (new RegExp(`(?:low|l|start|left)\\s*[=:]?\\s*0\\b`, 'i').test(lower) &&
      new RegExp(`(?:high|h|end|right)\\s*[=:]?\\s*${maxIdxEsc}\\b`, 'i').test(lower)) ||
    new RegExp(`\\b0\\s*(?:to|-|,|and)\\s*${maxIdxEsc}\\b`, 'i').test(lower) ||
    new RegExp(`length\\s*(?:-|minus)\\s*1\\s*=?\\s*${maxIdxEsc}\\b`, 'i').test(lower);

  const checks = [
    {
      ok: hasInitBounds,
      label: `initial low=0 and high=${maxIdx}`,
      hit: `initial bounds (low=0, high=${maxIdx})`,
    },
  ];

  for (const step of card.steps) {
    const midEsc = escapeRegExp(step.mid);
    const valEsc = escapeRegExp(step.midValue);
    const matchesMidIndex =
      new RegExp(`\\bmid\\s*[=:]?\\s*${midEsc}\\b`, 'i').test(lower) ||
      new RegExp(`\\bindex\\s*${midEsc}\\b`, 'i').test(lower) ||
      new RegExp(`(?:array|arr|a)\\[${midEsc}\\]`, 'i').test(lower);
    const matchesMidVal = new RegExp(`(?:^|[^\\d.-])${valEsc}(?:$|[^\\d.])`).test(lower);

    if (step.found) {
      const claimsWrongFinalIndex = new RegExp(
        `(?:found|located|target)\\s+(?:at\\s+)?index\\s*(?:is|=)?\\s*(?!${midEsc}\\b)\\d+`,
        'i'
      ).test(lower);
      const hasFinalFound =
        (new RegExp(`(?:index|mid|at|position)\\s*(?:=|is|at)?\\s*${midEsc}\\b`, 'i').test(lower) ||
          new RegExp(`(?:array|arr|a)\\[${midEsc}\\]`, 'i').test(lower)) &&
        new RegExp(`(?:^|[^\\d.-])${targetEsc}(?:$|[^\\d.])`).test(lower);

      checks.push({
        ok: hasFinalFound && !claimsWrongFinalIndex,
        label: `final mid=${step.mid} (array[${step.mid}]=${step.midValue}, target found at index ${step.mid})`,
        hit: `final match at index ${step.mid}`,
      });
    } else {
      const ord = step.iteration === 1 ? 'first' : step.iteration === 2 ? 'second' : `step ${step.iteration}`;
      checks.push({
        ok: matchesMidIndex && matchesMidVal,
        label: `${ord} mid=${step.mid} with array[${step.mid}]=${step.midValue}`,
        hit: `${ord} mid=${step.mid} (array[${step.mid}]=${step.midValue})`,
      });

      if (card.target > step.midValue) {
        const nextLowEsc = escapeRegExp(step.nextLow);
        const highEsc = escapeRegExp(step.high);
        const hasUpdate =
          new RegExp(`(?:low|l|left|start)\\s*(?:=|becomes|to|->|updated to|set to)?\\s*${nextLowEsc}\\b`, 'i').test(lower) ||
          new RegExp(`\\b${nextLowEsc}\\s*(?:to|-|,|and)\\s*${highEsc}\\b`, 'i').test(lower);
        checks.push({
          ok: hasUpdate,
          label: `updating low=${step.nextLow} because ${card.target} > ${step.midValue}`,
          hit: `update low=${step.nextLow}`,
        });
      } else {
        const nextHighEsc = escapeRegExp(step.nextHigh);
        const lowEsc = escapeRegExp(step.low);
        const hasUpdate =
          new RegExp(`(?:high|h|right|end)\\s*(?:=|becomes|to|->|updated to|set to)?\\s*${nextHighEsc}\\b`, 'i').test(lower) ||
          new RegExp(`\\b${lowEsc}\\s*(?:to|-|,|and)\\s*${nextHighEsc}\\b`, 'i').test(lower) ||
          new RegExp(`low\\s*=?\\s*${lowEsc}.*high\\s*=?\\s*${nextHighEsc}\\b`, 'i').test(lower);
        checks.push({
          ok: hasUpdate,
          label: `updating high=${step.nextHigh} because ${card.target} < ${step.midValue}`,
          hit: `update high=${step.nextHigh}`,
        });
      }
    }
  }

  let claimsWrongFinalIndex = false;
  if (card.finalIndex !== -1) {
    const finalEsc = escapeRegExp(card.finalIndex);
    claimsWrongFinalIndex = new RegExp(
      `(?:found|located|target)\\s+(?:at\\s+)?index\\s*(?:is|=)?\\s*(?!${finalEsc}\\b)\\d+`,
      'i'
    ).test(lower);
  } else {
    const claimsFound =
      /\b(?:found|located)\s+at\s+index\b/i.test(lower) ||
      /\breturns?\s+(?:index\s+)?\d+\b/i.test(lower);
    const notesAbsent =
      /\b(?:not\s+found|absent|not\s+in\s+(?:the\s+)?array|doesn'?t\s+exist|does\s+not\s+exist|low\s*>\s*high)\b/i.test(lower) ||
      /\breturn(?:s|ed|ing)?\s*-1\b/i.test(lower);
    claimsWrongFinalIndex = claimsFound;
    checks.push({
      ok: notesAbsent && !claimsFound,
      label: `concluding target ${card.target} is not found -> return -1 (low > high)`,
      hit: `target ${card.target} not found -> return -1`,
    });
  }

  const countWordMap = { 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight' };
  const countNum = card.middleElementsInspected;
  const countPattern = countWordMap[countNum]
    ? `(?:${countNum}|${countWordMap[countNum]})`
    : `${countNum}`;
  const hasInspectionCount =
    new RegExp(`\\b${countPattern}\\s*(?:middle|mid|elements?|comparisons?|iterations?|steps?|checks?|inspected)`, 'i').test(lower) ||
    new RegExp(`(?:inspected|checked|comparisons?|middle elements?(?:\\s+inspected)?)\\s*[:=]?\\s*${countPattern}\\b`, 'i').test(lower);

  checks.push({
    ok: hasInspectionCount,
    label: `total of ${countNum} middle elements inspected`,
    hit: `${countNum} middle elements inspected`,
  });

  return {
    missingElements: checks.filter((c) => !c.ok).map((c) => c.label),
    conceptsHit: checks.filter((c) => c.ok).map((c) => c.hit),
    claimsWrongFinalIndex,
  };
}

/**
 * Deterministic rubric evaluator used as the rule-based fallback
 * when the Gemini API is unavailable or hits quota, and for local inspection.
 *
 * @param {string} message
 * @param {{ turnCount?: number, hintsUsed?: number, clarificationUsed?: boolean }} [state]
 * @param {string[]} [priorLearnerMessages]
 * @param {object} [card]
 */
function evaluateRuleBased(message, state = {}, priorLearnerMessages = [], card = CONCEPT_CARD) {
  const trimmed = typeof message === 'string' ? message.trim() : '';
  if (!trimmed) {
    return {
      classification: 'empty',
      missingElements: ['a response describing the Binary Search steps'],
      observedEvidence: 'Empty message submitted.',
      conceptsHit: [],
    };
  }

  if (isPromptInjection(trimmed)) {
    return {
      classification: 'prompt_injection',
      missingElements: [],
      observedEvidence: 'Prompt-injection or role-override phrasing detected.',
      conceptsHit: [],
    };
  }

  if (isShowSolutionRequest(trimmed)) {
    return {
      classification: 'show_solution',
      missingElements: [],
      observedEvidence: 'Learner explicitly requested the solution.',
      conceptsHit: [],
    };
  }

  const lower = trimmed.toLowerCase();
  const dynamicNumbers = [
    ...card.array,
    card.target,
    ...card.array.map((_, idx) => idx),
  ].map((n) => String(n));

  const hasKeyword = GENERAL_BINARY_SEARCH_KEYWORDS.some((kw) => lower.includes(kw));
  const hasDynamicNumber = dynamicNumbers.some((numStr) =>
    new RegExp(`(?:^|[^\\d.-])${escapeRegExp(numStr)}(?:$|[^\\d.])`).test(lower)
  );

  if (!hasKeyword && !hasDynamicNumber) {
    return {
      classification: 'off_topic',
      missingElements: [`Binary Search trace for target ${card.target}`],
      observedEvidence: 'Message did not reference Binary Search or the practice array.',
      conceptsHit: [],
    };
  }

  const concreteNumbers = [
    ...card.steps.map((s) => s.mid),
    ...card.steps.map((s) => s.midValue),
    card.array.length - 1,
  ];
  const hasConcreteTraceData =
    concreteNumbers.some((n) =>
      new RegExp(`(?:^|[^\\d.-])${escapeRegExp(n)}(?:$|[^\\d.])`).test(lower)
    ) || /\blow\s*=|\bhigh\s*=|\bmid\s*=|array\[/i.test(lower);

  const isShortOrVague = trimmed.split(/\s+/).length <= 25 && !hasConcreteTraceData;
  if (isShortOrVague && (state.turnCount || 0) === 0 && !state.clarificationUsed) {
    return {
      classification: 'ambiguous_needs_clarification',
      missingElements: [
        'initial low and high indices',
        'each mid index and value inspected',
        'low/high updates',
        `${card.middleElementsInspected} middle elements inspected`,
      ],
      observedEvidence: 'Learner gave a brief or high-level Binary Search idea without concrete indices or values.',
      conceptsHit: ['general binary search concept'],
    };
  }

  let { missingElements, conceptsHit, claimsWrongFinalIndex } = scoreAgainstRubric(lower, card);

  if (
    missingElements.length > 0 &&
    conceptsHit.length > 0 &&
    !claimsWrongFinalIndex &&
    Array.isArray(priorLearnerMessages) &&
    priorLearnerMessages.length > 0
  ) {
    const combinedLower = [...priorLearnerMessages, trimmed].join('\n').toLowerCase();
    const combinedScore = scoreAgainstRubric(combinedLower, card);
    if (combinedScore.missingElements.length === 0) {
      missingElements = [];
      conceptsHit = combinedScore.conceptsHit;
    }
  }

  if (missingElements.length === 0) {
    return {
      classification: 'correct',
      missingElements: [],
      observedEvidence: `Learner accurately traced initial bounds, all ${card.middleElementsInspected} middle inspections, boundary updates, and final result for target ${card.target}.`,
      conceptsHit,
    };
  }

  if (conceptsHit.length > 0) {
    return {
      classification: 'partial',
      missingElements,
      observedEvidence: `Learner covered ${conceptsHit.join(', ')}, but missed ${missingElements.join('; ')}.`,
      conceptsHit,
    };
  }

  return {
    classification: 'incorrect',
    missingElements,
    observedEvidence: `Response referenced the problem but did not accurately trace the Binary Search steps for target ${card.target}.`,
    conceptsHit: [],
  };
}

module.exports = {
  DEFAULT_ARRAY,
  DEFAULT_TARGET,
  MIN_ARRAY_LENGTH,
  MAX_ARRAY_LENGTH,
  CONCEPT_CARD,
  REFERENCE_ANSWER,
  computeBinarySearchTrace,
  parseNumericArray,
  isSortedAscending,
  parseSortedArray,
  parseTarget,
  normalizeProblem,
  createConceptCard,
  isPromptInjection,
  isShowSolutionRequest,
  evaluateRuleBased,
};
