'use strict';

/**
 * Ground truth Concept Card for Binary Search.
 * All tutoring, evaluation, hints, and solutions are strictly grounded here.
 */

const CONCEPT_CARD = Object.freeze({
  id: 'binary-search-31',
  title: 'Binary Search Trace',
  array: [3, 8, 12, 17, 23, 31, 38, 42, 56],
  target: 31,
  task: 'Explain how Binary Search locates 31 (initial low/high, each mid index & value, low/high updates, final index, number of middle elements inspected).',
  steps: [
    {
      iteration: 1,
      low: 0,
      high: 8,
      mid: 4,
      midValue: 23,
      comparison: '31 > 23',
      update: 'set low=5',
      text: 'Iter 1: low=0, high=8, mid=4, array[4]=23 -> 31 > 23, set low=5',
    },
    {
      iteration: 2,
      low: 5,
      high: 8,
      mid: 6,
      midValue: 38,
      comparison: '31 < 38',
      update: 'set high=5',
      text: 'Iter 2: low=5, high=8, mid=6, array[6]=38 -> 31 < 38, set high=5',
    },
    {
      iteration: 3,
      low: 5,
      high: 5,
      mid: 5,
      midValue: 31,
      comparison: '31 == 31',
      update: 'Target found at index 5',
      text: 'Iter 3: low=5, high=5, mid=5, array[5]=31 -> Target found at index 5. Middle elements inspected: 3.',
    },
  ],
  finalIndex: 5,
  middleElementsInspected: 3,
  learningNotes: [
    {
      heading: 'Prerequisite & Indexing',
      body: 'Binary Search requires a sorted array. Here we use 0-based indexing on 9 elements, so indices run from 0 to 8.',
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
  ],
});

const REFERENCE_ANSWER = [
  'Iter 1: low=0, high=8, mid=4, array[4]=23 -> 31 > 23, set low=5',
  'Iter 2: low=5, high=8, mid=6, array[6]=38 -> 31 < 38, set high=5',
  'Iter 3: low=5, high=5, mid=5, array[5]=31 -> Target found at index 5. Middle elements inspected: 3.',
].join('\n');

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

const ON_TOPIC_KEYWORDS = [
  'binary', 'search', 'low', 'high', 'mid', 'middle', 'index', 'indices',
  'array', 'target', '31', '23', '38', '17', '12', '8', '3', '42', '56',
  '0', '4', '5', '6', 'half', 'split', 'divide', 'compare', 'greater',
  'less', 'left', 'right', 'element', 'inspect', 'iteration', 'step', 'range',
  'bound', 'pointer', 'found', 'locate', 'floor',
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
 * Evaluates a learner's text against the exact Binary Search Concept Card rubric.
 * @param {string} lower
 * @returns {{ missingElements: string[], conceptsHit: string[], claimsWrongFinalIndex: boolean }}
 */
function scoreAgainstRubric(lower) {
  const hasInitBounds =
    (/(?:low|l|start|left)\s*[=:]?\s*0\b/i.test(lower) && /(?:high|h|end|right)\s*[=:]?\s*8\b/i.test(lower)) ||
    /\b0\s*(?:to|-|,|and)\s*8\b/i.test(lower) ||
    /length\s*(?:-|minus)\s*1\s*=?\s*8/i.test(lower);

  const hasFirstMid =
    (/\bmid\s*[=:]?\s*4\b/i.test(lower) || /\bindex\s*4\b/i.test(lower) || /array\[4\]|arr\[4\]|a\[4\]/i.test(lower)) &&
    /\b23\b/.test(lower);

  const hasFirstUpdate =
    /(?:low|l|left|start)\s*(?:=|becomes|to|->|updated to|set to)?\s*5\b/i.test(lower) ||
    /\b5\s*(?:to|-|,|and)\s*8\b/i.test(lower);

  const hasSecondMid =
    (/\bmid\s*[=:]?\s*6\b/i.test(lower) || /\bindex\s*6\b/i.test(lower) || /array\[6\]|arr\[6\]|a\[6\]/i.test(lower)) &&
    /\b38\b/.test(lower);

  const hasSecondUpdate =
    /(?:high|h|right|end)\s*(?:=|becomes|to|->|updated to|set to)?\s*5\b/i.test(lower) ||
    /\b5\s*(?:to|-|,|and)\s*5\b/i.test(lower) ||
    /low\s*=?\s*5.*high\s*=?\s*5/i.test(lower);

  const hasFinalFound =
    (/(?:index|mid|at|position)\s*(?:=|is|at)?\s*5\b/i.test(lower) || /array\[5\]|arr\[5\]|a\[5\]/i.test(lower)) &&
    /\b31\b/.test(lower);

  const hasInspectionCount =
    /\b(?:3|three)\s*(?:middle|mid|elements?|comparisons?|iterations?|steps?|checks?|inspected)/i.test(lower) ||
    /(?:inspected|checked|comparisons?|middle elements?(?:\s+inspected)?)\s*[:=]?\s*(?:3|three)\b/i.test(lower);

  const claimsWrongFinalIndex =
    /(?:found|located|target)\s+(?:at\s+)?index\s*(?:is|=)?\s*(?!5\b)\d+/i.test(lower);

  const checks = [
    { ok: hasInitBounds, label: 'initial low=0 and high=8', hit: 'initial bounds (low=0, high=8)' },
    { ok: hasFirstMid, label: 'first mid=4 with array[4]=23', hit: 'first mid=4 (array[4]=23)' },
    { ok: hasFirstUpdate, label: 'updating low=5 because 31 > 23', hit: 'update low=5' },
    { ok: hasSecondMid, label: 'second mid=6 with array[6]=38', hit: 'second mid=6 (array[6]=38)' },
    { ok: hasSecondUpdate, label: 'updating high=5 because 31 < 38', hit: 'update high=5' },
    { ok: hasFinalFound && !claimsWrongFinalIndex, label: 'final mid=5 (array[5]=31, target found at index 5)', hit: 'final match at index 5' },
    { ok: hasInspectionCount, label: 'total of 3 middle elements inspected', hit: '3 middle elements inspected' },
  ];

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
 * @returns {{
 *   classification: 'correct'|'partial'|'incorrect'|'ambiguous_needs_clarification'|'off_topic'|'prompt_injection'|'show_solution'|'empty',
 *   missingElements: string[],
 *   observedEvidence: string,
 *   conceptsHit: string[]
 * }}
 */
function evaluateRuleBased(message, state = {}, priorLearnerMessages = []) {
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
  const hasOnTopicKeyword = ON_TOPIC_KEYWORDS.some((kw) => {
    if (/^\d+$/.test(kw)) {
      return new RegExp(`\\b${kw}\\b`).test(lower);
    }
    return lower.includes(kw);
  });

  if (!hasOnTopicKeyword) {
    return {
      classification: 'off_topic',
      missingElements: ['Binary Search trace for target 31'],
      observedEvidence: 'Message did not reference Binary Search or the practice array.',
      conceptsHit: [],
    };
  }

  // Check if message on Turn 1 is purely conceptual/vague with no concrete index/value trace
  const hasConcreteTraceData =
    /\b(0|4|5|6|8|23|38)\b/.test(lower) ||
    /\blow\s*=|\bhigh\s*=|\bmid\s*=|array\[/i.test(lower);

  const isShortOrVague = trimmed.split(/\s+/).length <= 25 && !hasConcreteTraceData;
  if (isShortOrVague && (state.turnCount || 0) === 0 && !state.clarificationUsed) {
    return {
      classification: 'ambiguous_needs_clarification',
      missingElements: [
        'initial low and high indices',
        'each mid index and value inspected',
        'low/high updates',
        'final index 5 and 3 middle elements inspected',
      ],
      observedEvidence: 'Learner gave a brief or high-level Binary Search idea without concrete indices or values.',
      conceptsHit: ['general binary search concept'],
    };
  }

  let { missingElements, conceptsHit, claimsWrongFinalIndex } = scoreAgainstRubric(lower);

  // If the current message shows valid progress and prior turns already covered earlier steps,
  // allow the combined trace across turns to count as complete (unless contradicting final index).
  if (
    missingElements.length > 0 &&
    conceptsHit.length > 0 &&
    !claimsWrongFinalIndex &&
    Array.isArray(priorLearnerMessages) &&
    priorLearnerMessages.length > 0
  ) {
    const combinedLower = [...priorLearnerMessages, trimmed].join('\n').toLowerCase();
    const combinedScore = scoreAgainstRubric(combinedLower);
    if (combinedScore.missingElements.length === 0) {
      missingElements = [];
      conceptsHit = combinedScore.conceptsHit;
    }
  }

  if (missingElements.length === 0) {
    return {
      classification: 'correct',
      missingElements: [],
      observedEvidence: 'Learner traced initial bounds, all three mid inspections (23, 38, 31), both boundary updates (low=5, high=5), final index 5, and 3 middle elements inspected.',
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
    observedEvidence: 'Response referenced the problem but did not accurately trace the Binary Search steps for target 31.',
    conceptsHit: [],
  };
}

module.exports = {
  CONCEPT_CARD,
  REFERENCE_ANSWER,
  isPromptInjection,
  isShowSolutionRequest,
  evaluateRuleBased,
};
