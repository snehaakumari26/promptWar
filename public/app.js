(() => {
  'use strict';

  const DEFAULT_ARRAY = [3, 8, 12, 17, 23, 31, 38, 42, 56];
  const DEFAULT_TARGET = 31;
  const MIN_ARRAY_LENGTH = 2;
  const MAX_ARRAY_LENGTH = 100;
  const SUPPORTED_THEMES = ['light', 'dark', 'read'];
  const THEME_STORAGE_KEY = 'binarylab-theme';
  const VISIT_COUNT_STORAGE_KEY = 'binarylab-visit-count';
  const SESSION_VISIT_STORAGE_KEY = 'binarylab-session-visits';
  const FEEDBACK_EMAIL = 'snehaakumari26@gmail.com';
  const FEEDBACK_SUBJECT = 'BinaryLab Feedback';

  function safeParsePositiveInt(raw) {
    const num = Number.parseInt(String(raw || ''), 10);
    return Number.isFinite(num) && num > 0 ? num : 0;
  }

  function readStorageCount(storage, key) {
    if (!storage || typeof storage.getItem !== 'function') return 0;
    try {
      return safeParsePositiveInt(storage.getItem(key));
    } catch {
      return 0;
    }
  }

  function writeStorageCount(storage, key, value) {
    if (!storage || typeof storage.setItem !== 'function') return;
    try {
      storage.setItem(key, String(value));
    } catch {
      // Ignore storage quota or private-mode restrictions
    }
  }

  /**
   * Records an anonymous aggregate visit using local storage/session storage,
   * with optional remote endpoint fallback that fails silently when offline/blocked.
   */
  async function recordVisit({ storage = null, session = null, endpoint = null, fetchImpl = null } = {}) {
    const localTotal = readStorageCount(storage, VISIT_COUNT_STORAGE_KEY) + 1;
    const localSession = readStorageCount(session, SESSION_VISIT_STORAGE_KEY) + 1;
    writeStorageCount(storage, VISIT_COUNT_STORAGE_KEY, localTotal);
    writeStorageCount(session, SESSION_VISIT_STORAGE_KEY, localSession);

    if (endpoint && typeof fetchImpl === 'function') {
      try {
        const res = await fetchImpl(endpoint, { method: 'POST' });
        if (res && res.ok) {
          const payload = await res.json();
          const remoteCount = safeParsePositiveInt(payload && (payload.totalVisits ?? payload.count ?? payload.value));
          if (remoteCount > 0) {
            return {
              totalVisits: Math.max(remoteCount, localTotal),
              sessionVisits: localSession,
              source: 'remote',
            };
          }
        }
      } catch {
        // Offline or blocked network requests fall back cleanly to local counts
      }
    }

    return {
      totalVisits: localTotal,
      sessionVisits: localSession,
      source: 'local',
    };
  }

  function buildFeedbackMailto({ name = '', message = '' } = {}) {
    const cleanName = String(name || '').trim();
    const cleanMessage = String(message || '').trim();
    const body = cleanName ? `From: ${cleanName}\n\n${cleanMessage}` : cleanMessage;
    return `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(FEEDBACK_SUBJECT)}&body=${encodeURIComponent(body)}`;
  }

  function normalizeTheme(rawTheme) {
    if (typeof rawTheme !== 'string') return 'light';
    const cleaned = rawTheme.trim().toLowerCase();
    return SUPPORTED_THEMES.includes(cleaned) ? cleaned : 'light';
  }

  function toBase64Url(str) {
    const bytes = new TextEncoder().encode(str);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  function fromBase64Url(b64url) {
    const cleaned = String(b64url || '').trim();
    if (!cleaned) return '';
    const padded = cleaned
      .replace(/-/g, '+')
      .replace(/_/g, '/')
      .padEnd(Math.ceil(cleaned.length / 4) * 4, '=');
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  }

  function encodeSharePayload(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return '';
    const safeArray = Array.isArray(snapshot.array) &&
      snapshot.array.length >= MIN_ARRAY_LENGTH &&
      snapshot.array.length <= MAX_ARRAY_LENGTH &&
      snapshot.array.every((n) => typeof n === 'number' && Number.isFinite(n))
      ? [...snapshot.array].sort((a, b) => a - b)
      : [...DEFAULT_ARRAY];
    const safeTarget =
      typeof snapshot.target === 'number' && Number.isFinite(snapshot.target)
        ? snapshot.target
        : DEFAULT_TARGET;

    const payload = {
      v: 1,
      array: safeArray,
      target: safeTarget,
      learnerPrompt: typeof snapshot.learnerPrompt === 'string' ? snapshot.learnerPrompt.slice(0, 3000) : '',
      tutorResponse: typeof snapshot.tutorResponse === 'string' ? snapshot.tutorResponse.slice(0, 3000) : '',
      actionTag: typeof snapshot.actionTag === 'string' ? snapshot.actionTag.slice(0, 40) : null,
      language: typeof snapshot.language === 'string' ? snapshot.language.slice(0, 16) : 'en',
      codeLanguage: typeof snapshot.codeLanguage === 'string' ? snapshot.codeLanguage.slice(0, 16) : null,
      customQuestion: typeof snapshot.customQuestion === 'string' ? snapshot.customQuestion.slice(0, 600) : '',
      understandingLabel: typeof snapshot.understandingLabel === 'string' ? snapshot.understandingLabel.slice(0, 60) : null,
      workedSolution: typeof snapshot.workedSolution === 'string' ? snapshot.workedSolution.slice(0, 2000) : null,
    };

    return toBase64Url(JSON.stringify(payload));
  }

  function extractShareToken(rawInput) {
    if (typeof rawInput !== 'string') return '';
    const trimmed = rawInput.trim();
    if (!trimmed) return '';
    const hashMatch = trimmed.match(/#(?:.*&)?share=([A-Za-z0-9_-]+)/);
    if (hashMatch) return hashMatch[1];
    const queryMatch = trimmed.match(/[?&]share=([A-Za-z0-9_-]+)/);
    if (queryMatch) return queryMatch[1];
    if (/^[A-Za-z0-9_-]+$/.test(trimmed)) return trimmed;
    return '';
  }

  function decodeSharePayload(rawInput) {
    try {
      const token = extractShareToken(rawInput);
      if (!token || token.length > 16000) return null;
      const jsonStr = fromBase64Url(token);
      if (!jsonStr) return null;
      const parsed = JSON.parse(jsonStr);
      if (!parsed || typeof parsed !== 'object' || typeof parsed.tutorResponse !== 'string') {
        return null;
      }

      const validArray =
        Array.isArray(parsed.array) &&
        parsed.array.length >= MIN_ARRAY_LENGTH &&
        parsed.array.length <= MAX_ARRAY_LENGTH &&
        parsed.array.every((n) => typeof n === 'number' && Number.isFinite(n))
          ? [...parsed.array].sort((a, b) => a - b)
          : [...DEFAULT_ARRAY];
      const validTarget =
        typeof parsed.target === 'number' && Number.isFinite(parsed.target)
          ? parsed.target
          : DEFAULT_TARGET;

      return {
        v: 1,
        array: validArray,
        target: validTarget,
        learnerPrompt: typeof parsed.learnerPrompt === 'string' ? parsed.learnerPrompt : '',
        tutorResponse: parsed.tutorResponse,
        actionTag: typeof parsed.actionTag === 'string' ? parsed.actionTag : null,
        language: typeof parsed.language === 'string' ? parsed.language : 'en',
        codeLanguage: typeof parsed.codeLanguage === 'string' ? parsed.codeLanguage : null,
        customQuestion: typeof parsed.customQuestion === 'string' ? parsed.customQuestion : '',
        understandingLabel: typeof parsed.understandingLabel === 'string' ? parsed.understandingLabel : null,
        workedSolution: typeof parsed.workedSolution === 'string' ? parsed.workedSolution : null,
      };
    } catch {
      return null;
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      encodeSharePayload,
      decodeSharePayload,
      normalizeTheme,
      recordVisit,
    };
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  const MAX_TURNS = 3;
  const MAX_HINTS = 2;

  const ACTION_META = {
    clarify: { label: 'Clarification', className: 'tag-clarify' },
    hint_1: { label: 'Hint 1', className: 'tag-hint' },
    hint_2: { label: 'Hint 2', className: 'tag-hint' },
    redirect: { label: 'Redirect', className: '' },
    redirect_end: { label: 'Run Ended', className: 'tag-solution' },
    correct: { label: 'Solved', className: 'tag-solved' },
    show_solution: { label: 'Solution Revealed', className: 'tag-solution' },
    auto_reveal: { label: 'Turn 3 Solution', className: 'tag-solution' },
  };

  const CODE_LANGUAGE_LABELS = {
    python: 'Python',
    java: 'Java',
    c: 'C',
    cpp: 'C++',
  };

  function buildStarterTemplate(codeLang, problem) {
    const arrLiteral = problem.array.join(', ');
    const target = problem.target;

    if (codeLang === 'java') {
      return [
        'public class BinarySearch {',
        '    public static int binarySearch(int[] arr, int target) {',
        '        // TODO: initialize low and high bounds',
        '        // TODO: loop while low <= high, compute mid, narrow half, return mid or -1',
        '        return -1;',
        '    }',
        '',
        '    public static void main(String[] args) {',
        `        int[] arr = {${arrLiteral}};`,
        `        int target = ${target};`,
        '        System.out.println(binarySearch(arr, target));',
        '    }',
        '}',
      ].join('\n');
    }

    if (codeLang === 'c') {
      return [
        '#include <stdio.h>',
        '',
        'int binary_search(const int arr[], int n, int target) {',
        '    // TODO: initialize low and high bounds',
        '    // TODO: loop while low <= high, compute mid, narrow half, return mid or -1',
        '    return -1;',
        '}',
        '',
        'int main(void) {',
        `    int arr[] = {${arrLiteral}};`,
        '    int n = (int)(sizeof(arr) / sizeof(arr[0]));',
        `    int target = ${target};`,
        '    printf("%d\\n", binary_search(arr, n, target));',
        '    return 0;',
        '}',
      ].join('\n');
    }

    if (codeLang === 'cpp') {
      return [
        '#include <iostream>',
        '#include <vector>',
        '',
        'int binarySearch(const std::vector<int>& arr, int target) {',
        '    // TODO: initialize low and high bounds',
        '    // TODO: loop while low <= high, compute mid, narrow half, return mid or -1',
        '    return -1;',
        '}',
        '',
        'int main() {',
        `    std::vector<int> arr = {${arrLiteral}};`,
        `    int target = ${target};`,
        '    std::cout << binarySearch(arr, target) << "\\n";',
        '    return 0;',
        '}',
      ].join('\n');
    }

    return [
      'def binary_search(arr, target):',
      '    # TODO: initialize low and high bounds',
      '    # TODO: loop while low <= high, compute integer mid, narrow half, return mid or -1',
      '    return -1',
      '',
      `arr = [${arrLiteral}]`,
      `target = ${target}`,
      'print(binary_search(arr, target))',
    ].join('\n');
  }

  function createDefaultProblem() {
    return {
      array: [...DEFAULT_ARRAY],
      target: DEFAULT_TARGET,
      isCustom: false,
    };
  }

  function parseNumericArrayInput(rawArrayStr) {
    const cleanedArray = String(rawArrayStr || '')
      .trim()
      .replace(/^\[/, '')
      .replace(/\]$/, '')
      .trim();
    if (!cleanedArray) return null;

    const tokens = cleanedArray.split(/[\s,]+/).filter(Boolean);
    if (tokens.length < MIN_ARRAY_LENGTH || tokens.length > MAX_ARRAY_LENGTH) {
      return null;
    }

    const parsedNums = [];
    for (const token of tokens) {
      const num = Number(token);
      if (!Number.isFinite(num)) return null;
      parsedNums.push(num);
    }

    let isSorted = true;
    for (let i = 1; i < parsedNums.length; i += 1) {
      if (parsedNums[i] < parsedNums[i - 1]) {
        isSorted = false;
        break;
      }
    }

    const sortedArray = isSorted
      ? parsedNums
      : [...parsedNums].sort((a, b) => a - b);

    return { parsedNums, sortedArray, wasUnsorted: !isSorted };
  }

  function parseCustomProblemInputs(rawArrayStr, rawTargetStr) {
    const cleanedArray = String(rawArrayStr || '')
      .trim()
      .replace(/^\[/, '')
      .replace(/\]$/, '')
      .trim();
    const cleanedTarget = String(rawTargetStr || '').trim();

    if (!cleanedArray && !cleanedTarget) {
      return {
        ...createDefaultProblem(),
        sortedArray: [...DEFAULT_ARRAY],
        wasUnsorted: false,
        usedFallback: true,
        reason: 'Inputs were blank; using the default problem ([3, 8, 12, 17, 23, 31, 38, 42, 56], target 31).',
      };
    }

    const arrayResult = parseNumericArrayInput(rawArrayStr);
    const parsedTarget = cleanedTarget === '' ? NaN : Number(cleanedTarget);
    const targetValid = Number.isFinite(parsedTarget);

    if (!arrayResult || !targetValid) {
      let reason = 'Custom input was invalid; fell back to the default problem.';
      if (!arrayResult) {
        reason = `Array must contain ${MIN_ARRAY_LENGTH}–${MAX_ARRAY_LENGTH} valid numbers; fell back to default.`;
      } else if (!targetValid) {
        reason = 'Target must be a valid number; fell back to default.';
      }
      return {
        ...createDefaultProblem(),
        sortedArray: [...DEFAULT_ARRAY],
        wasUnsorted: false,
        usedFallback: true,
        reason,
      };
    }

    const sortedArray = arrayResult.sortedArray;
    const matchesDefault =
      parsedTarget === DEFAULT_TARGET &&
      sortedArray.length === DEFAULT_ARRAY.length &&
      sortedArray.every((val, idx) => val === DEFAULT_ARRAY[idx]);

    let reason;
    if (arrayResult.wasUnsorted) {
      reason = `Binary Search requires a sorted array — automatically sorted your ${sortedArray.length} numbers in ascending order.`;
    } else if (matchesDefault) {
      reason = 'Matched the default problem ([3, 8, 12, 17, 23, 31, 38, 42, 56], target 31).';
    } else {
      reason = `Custom problem applied (${sortedArray.length} elements, target ${parsedTarget}).`;
    }

    return {
      array: sortedArray,
      sortedArray,
      target: parsedTarget,
      isCustom: !matchesDefault,
      wasUnsorted: arrayResult.wasUnsorted,
      usedFallback: false,
      reason,
    };
  }

  function computeVisualTraceSteps(array, target) {
    let low = 0;
    let high = array.length - 1;
    const steps = {};
    let iter = 1;

    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      const midVal = array[mid];
      const discarded = [];
      for (let i = 0; i < array.length; i += 1) {
        if (i < low || i > high) discarded.push(i);
      }

      if (midVal === target) {
        const foundDiscarded = [];
        for (let i = 0; i < array.length; i += 1) {
          if (i !== mid) foundDiscarded.push(i);
        }
        steps[iter] = {
          low,
          mid,
          high,
          nextLow: low,
          nextHigh: high,
          discarded: foundDiscarded,
          found: true,
          caption: `Iter ${iter}: low=${low}, high=${high}, mid=${mid}, array[${mid}]=${midVal} -> Target found at index ${mid} (return ${mid}; ${iter} middle element${iter === 1 ? '' : 's'} inspected).`,
        };
        break;
      }

      if (target > midVal) {
        const nextLow = mid + 1;
        const loopEnds = nextLow > high;
        steps[iter] = {
          low,
          mid,
          high,
          nextLow,
          nextHigh: high,
          discarded,
          found: false,
          caption: loopEnds
            ? `Iter ${iter}: low=${low}, high=${high}, mid=${mid}, array[${mid}]=${midVal} -> ${target} > ${midVal}, set low=${nextLow}. Loop ends (low=${nextLow} > high=${high}) -> Target not found, return -1.`
            : `Iter ${iter}: low=${low}, high=${high}, mid=${mid}, array[${mid}]=${midVal} -> ${target} > ${midVal}, set low=${nextLow}.`,
        };
        low = nextLow;
      } else {
        const nextHigh = mid - 1;
        const loopEnds = low > nextHigh;
        steps[iter] = {
          low,
          mid,
          high,
          nextLow: low,
          nextHigh,
          discarded,
          found: false,
          caption: loopEnds
            ? `Iter ${iter}: low=${low}, high=${high}, mid=${mid}, array[${mid}]=${midVal} -> ${target} < ${midVal}, set high=${nextHigh}. Loop ends (low=${low} > high=${nextHigh}) -> Target not found, return -1.`
            : `Iter ${iter}: low=${low}, high=${high}, mid=${mid}, array[${mid}]=${midVal} -> ${target} < ${midVal}, set high=${nextHigh}.`,
        };
        high = nextHigh;
      }
      iter += 1;
    }

    return steps;
  }

  function buildWelcomePrompt(problem) {
    return `Walk me through how Binary Search locates ${problem.target} in ${JSON.stringify(problem.array)}. Include your initial low/high, each mid index & value, low/high updates, final outcome (index or -1 if absent), and how many middle elements are inspected.`;
  }

  function createFreshState() {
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

  let activeProblem = createDefaultProblem();
  let visualTraceSteps = computeVisualTraceSteps(activeProblem.array, activeProblem.target);
  let selectedLanguage = 'en';
  let runState = createFreshState();
  let chatHistory = [];
  let isSubmitting = false;

  // Local Scratchpad state (visual only)
  let scratchpadEnabled = false;
  let activeBrush = 'L';
  let scratchpadMarks = { L: null, M: null, H: null };

  // Post-reveal Visual Trace state
  let activeTraceIter = null;
  let latestShareSnapshot = null;

  const navTabEls = Array.from(document.querySelectorAll('.nav-tab'));
  const switchViewBtnEls = Array.from(document.querySelectorAll('[data-switch-view]'));
  const presetLoadBtnEls = Array.from(document.querySelectorAll('.preset-load-btn'));
  const viewSectionEls = {
    dashboard: document.getElementById('dashboardView'),
    modules: document.getElementById('modulesView'),
    practice: document.getElementById('practiceView'),
    feedback: document.getElementById('feedbackView'),
  };
  const dashRunSummaryEl = document.getElementById('dashRunSummary');
  const totalVisitCountEl = document.getElementById('totalVisitCount');
  const sessionVisitCountEl = document.getElementById('sessionVisitCount');
  const visualizerNoticeEl = document.getElementById('visualizerNotice');

  const chatLogEl = document.getElementById('chatLog');
  const tutorFormEl = document.getElementById('tutorForm');
  const learnerInputEl = document.getElementById('learnerInput');
  const sendBtnEl = document.getElementById('sendBtn');
  const showSolutionBtnEl = document.getElementById('showSolutionBtn');
  const newRunBtnEl = document.getElementById('newRunBtn');

  const turnDotsEl = document.getElementById('turnDots');
  const turnStatusEl = document.getElementById('turnStatus');
  const hintsStatusEl = document.getElementById('hintsStatus');
  const clarificationStatusEl = document.getElementById('clarificationStatus');
  const runStateStatusEl = document.getElementById('runStateStatus');
  const tutorEngineCellEl = document.getElementById('tutorEngineCell');
  const tutorEngineStatusEl = document.getElementById('tutorEngineStatus');
  const themeBtnEls = Array.from(document.querySelectorAll('.theme-btn'));
  const langBtnEls = Array.from(document.querySelectorAll('.lang-btn'));
  const feedbackFormEl = document.getElementById('feedbackForm');
  const feedbackNameInputEl = document.getElementById('feedbackNameInput');
  const feedbackMessageInputEl = document.getElementById('feedbackMessageInput');
  const feedbackStatusEl = document.getElementById('feedbackStatus');
  const feedbackEmailLinkEl = document.getElementById('feedbackEmailLink');

  const problemKickerEl = document.getElementById('problemKicker');
  const targetBadgeEl = document.getElementById('targetBadge');
  const arrayCaptionEl = document.getElementById('arrayCaption');
  const taskPromptEl = document.getElementById('taskPrompt');
  const arrayGridEl = document.getElementById('arrayGrid');
  const refArraySizeEl = document.getElementById('refArraySize');
  const refMaxChecksEl = document.getElementById('refMaxChecks');
  let tileEls = [];

  const customProblemFormEl = document.getElementById('customProblemForm');
  const customArrayInputEl = document.getElementById('customArrayInput');
  const customTargetInputEl = document.getElementById('customTargetInput');
  const sortArrayBtnEl = document.getElementById('sortArrayBtn');
  const resetDefaultBtnEl = document.getElementById('resetDefaultBtn');
  const customProblemFeedbackEl = document.getElementById('customProblemFeedback');

  const scratchpadToggleBtnEl = document.getElementById('scratchpadToggleBtn');
  const scratchpadToolbarEl = document.getElementById('scratchpadToolbar');
  const brushBtnEls = Array.from(document.querySelectorAll('.brush-btn'));
  const clearScratchpadBtnEl = document.getElementById('clearScratchpadBtn');

  const visualTracePanelEl = document.getElementById('visualTracePanel');
  const visualTracePathEl = document.getElementById('visualTracePath');
  const traceButtonsEl = document.getElementById('traceButtons');
  const visualTraceCaptionEl = document.getElementById('visualTraceCaption');

  const summaryPanelEl = document.getElementById('summaryPanel');
  const summaryLabelBadgeEl = document.getElementById('summaryLabelBadge');
  const summaryExplanationEl = document.getElementById('summaryExplanation');
  const summaryNextStepEl = document.getElementById('summaryNextStep');
  const workedSolutionBoxEl = document.getElementById('workedSolutionBox');
  const workedSolutionTextEl = document.getElementById('workedSolutionText');

  const codeLanguageSelectEl = document.getElementById('codeLanguageSelect');
  const insertTemplateBtnEl = document.getElementById('insertTemplateBtn');
  const customQuestionInputEl = document.getElementById('customQuestionInput');
  const codeEditorEl = document.getElementById('codeEditor');
  const checkCodeBtnEl = document.getElementById('checkCodeBtn');

  const shareToastEl = document.getElementById('shareToast');
  const shareToastTextEl = document.getElementById('shareToastText');
  const shareUrlOutputEl = document.getElementById('shareUrlOutput');
  const dismissShareToastBtnEl = document.getElementById('dismissShareToastBtn');
  const shareCurrentBtnEl = document.getElementById('shareCurrentBtn');

  const sharedBannerEl = document.getElementById('sharedBanner');
  const sharedBannerMetaEl = document.getElementById('sharedBannerMeta');
  const exitShareBtnEl = document.getElementById('exitShareBtn');

  function showVisualizerNotice(text, isWarning = false) {
    if (!visualizerNoticeEl) return;
    if (!text) {
      visualizerNoticeEl.textContent = '';
      visualizerNoticeEl.classList.add('hidden');
      visualizerNoticeEl.classList.remove('is-warning');
      return;
    }
    visualizerNoticeEl.textContent = text;
    visualizerNoticeEl.classList.toggle('is-warning', isWarning);
    visualizerNoticeEl.classList.remove('hidden');
  }

  function showCustomFeedback(text, isWarning = false) {
    if (!text) {
      customProblemFeedbackEl.textContent = '';
      customProblemFeedbackEl.classList.add('hidden');
      customProblemFeedbackEl.classList.remove('is-warning');
      return;
    }
    customProblemFeedbackEl.textContent = text;
    customProblemFeedbackEl.classList.toggle('is-warning', isWarning);
    customProblemFeedbackEl.classList.remove('hidden');
  }

  function renderProblemCard() {
    const arr = activeProblem.array;
    const target = activeProblem.target;
    const maxIdx = arr.length - 1;

    problemKickerEl.textContent = activeProblem.isCustom
      ? 'Practice Problem · Custom'
      : 'Practice Problem · Default';
    targetBadgeEl.textContent = String(target);
    arrayCaptionEl.textContent = `Sorted Array (0-based indices 0–${maxIdx})`;

    if (refArraySizeEl) {
      refArraySizeEl.textContent = `${arr.length} items`;
    }
    if (refMaxChecksEl) {
      refMaxChecksEl.textContent = String(Math.floor(Math.log2(arr.length)) + 1);
    }

    taskPromptEl.textContent = `Explain how Binary Search locates ${target}: include initial low and high (0 and ${maxIdx}), each mid index and value, every low/high update, the final outcome (index or -1 if absent), and the number of middle elements inspected.`;
    learnerInputEl.placeholder = `Trace how Binary Search locates ${target} (initial low/high, each mid index & value, updates, final outcome or -1 if absent, middle elements inspected)...`;

    const isCompact = arr.length > 15;
    arrayGridEl.classList.toggle('is-compact', isCompact);
    if (isCompact) {
      arrayGridEl.style.gridTemplateColumns = '';
    } else {
      const cols = Math.min(arr.length, 9);
      arrayGridEl.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
    }
    arrayGridEl.innerHTML = '';

    tileEls = arr.map((val, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'array-tile';
      btn.dataset.index = String(idx);
      btn.setAttribute('role', 'cell');
      btn.setAttribute('aria-label', `Index ${idx}, value ${val}`);

      const valSpan = document.createElement('span');
      valSpan.className = 'tile-val';
      valSpan.textContent = String(val);

      const idxSpan = document.createElement('span');
      idxSpan.className = 'tile-idx';
      idxSpan.textContent = String(idx);

      const markers = document.createElement('span');
      markers.className = 'tile-markers';
      markers.setAttribute('aria-hidden', 'true');

      btn.appendChild(valSpan);
      btn.appendChild(idxSpan);
      btn.appendChild(markers);

      btn.addEventListener('click', () => {
        if (!scratchpadEnabled || (runState.ended && runState.solutionRevealed)) {
          return;
        }
        scratchpadMarks[activeBrush] = scratchpadMarks[activeBrush] === idx ? null : idx;
        renderArrayTiles();
      });

      arrayGridEl.appendChild(btn);
      return btn;
    });

    visualTraceSteps = computeVisualTraceSteps(arr, target);
    const iterKeys = Object.keys(visualTraceSteps).map(Number);
    const midPath = iterKeys.map((k) => visualTraceSteps[k].mid).join(' → ');
    const lastStep = iterKeys.length > 0 ? visualTraceSteps[iterKeys[iterKeys.length - 1]] : null;
    const outcomeTag = lastStep && lastStep.found ? `return ${lastStep.mid}` : 'return -1 (not found)';
    visualTracePathEl.textContent = midPath ? `mid = ${midPath} · ${outcomeTag}` : '';

    traceButtonsEl.innerHTML = '';
    iterKeys.forEach((iterNum) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'trace-btn';
      btn.dataset.iter = String(iterNum);
      btn.textContent = `Iter ${iterNum}`;
      btn.addEventListener('click', () => {
        if (!(runState.ended && runState.solutionRevealed)) return;
        activeTraceIter = iterNum;
        updateVisualTraceUI();
      });
      traceButtonsEl.appendChild(btn);
    });
  }

  function hideShareToast() {
    shareToastEl.classList.add('hidden');
    shareToastTextEl.textContent = '';
    shareUrlOutputEl.value = '';
    shareUrlOutputEl.classList.add('hidden');
  }

  function showShareToast(message, shareUrl, showFallbackInput = false) {
    shareToastTextEl.textContent = message;
    if (showFallbackInput && shareUrl) {
      shareUrlOutputEl.value = shareUrl;
      shareUrlOutputEl.classList.remove('hidden');
    } else {
      shareUrlOutputEl.value = '';
      shareUrlOutputEl.classList.add('hidden');
    }
    shareToastEl.classList.remove('hidden');
  }

  async function copyShareSnapshot(snapshot, triggerBtn) {
    const encoded = encodeSharePayload(snapshot);
    const shareUrl = `${window.location.origin}${window.location.pathname}#share=${encoded}`;

    let copied = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(shareUrl);
        copied = true;
      } catch {
        copied = false;
      }
    }

    if (copied) {
      if (triggerBtn) {
        const origText = triggerBtn.textContent;
        triggerBtn.textContent = 'Copied!';
        setTimeout(() => {
          triggerBtn.textContent = origText;
        }, 1600);
      }
      showShareToast('Shareable Q&A link copied to clipboard.', shareUrl, false);
    } else {
      showShareToast('Clipboard unavailable — copy this Q&A link:', shareUrl, true);
      shareUrlOutputEl.focus({ preventScroll: true });
      shareUrlOutputEl.select();
    }
  }

  function appendLogEntry(role, content, actionTag, shareSnapshot = null) {
    const entry = document.createElement('article');
    entry.className = `log-entry ${role}`;

    const head = document.createElement('div');
    head.className = 'log-entry-head';

    const speaker = document.createElement('span');
    speaker.className = 'log-role';
    speaker.textContent = role === 'learner' ? 'Learner' : 'Logic Coach';
    head.appendChild(speaker);

    const headActions = document.createElement('div');
    headActions.className = 'log-head-actions';

    if (actionTag && ACTION_META[actionTag]) {
      const tag = document.createElement('span');
      tag.className = `log-tag ${ACTION_META[actionTag].className}`.trim();
      tag.textContent = ACTION_META[actionTag].label;
      headActions.appendChild(tag);
    }

    if (role === 'tutor' && shareSnapshot) {
      latestShareSnapshot = shareSnapshot;
      const shareBtn = document.createElement('button');
      shareBtn.type = 'button';
      shareBtn.className = 'share-link-btn';
      shareBtn.textContent = 'Share Link';
      shareBtn.setAttribute('aria-label', 'Copy shareable link for this Logic Coach response');
      shareBtn.addEventListener('click', () => {
        copyShareSnapshot(shareSnapshot, shareBtn);
      });
      headActions.appendChild(shareBtn);
    }

    if (headActions.childNodes.length > 0) {
      head.appendChild(headActions);
    }

    const body = document.createElement('div');
    body.className = 'log-entry-body';
    body.textContent = content;

    entry.appendChild(head);
    entry.appendChild(body);
    chatLogEl.appendChild(entry);
    chatLogEl.scrollTop = chatLogEl.scrollHeight;
  }

  function updateTutorEngineStatus(provider) {
    if (!provider) {
      tutorEngineCellEl.classList.add('hidden');
      tutorEngineStatusEl.textContent = '';
      return;
    }
    if (provider === 'gemini') {
      tutorEngineStatusEl.textContent = 'Gemini Coach';
    } else if (provider === 'fallback') {
      tutorEngineStatusEl.textContent = 'Fallback';
    } else {
      tutorEngineStatusEl.textContent = 'Rule Guard';
    }
    tutorEngineCellEl.classList.remove('hidden');
  }

  function updateTurnSegments() {
    const segments = turnDotsEl.querySelectorAll('.turn-seg');
    segments.forEach((seg) => {
      const segTurn = Number(seg.dataset.turn);
      seg.classList.remove('is-used', 'is-current');
      if (segTurn <= runState.turnCount) {
        seg.classList.add('is-used');
      } else if (!runState.ended && segTurn === runState.turnCount + 1) {
        seg.classList.add('is-current');
      }
    });
  }

  function updateStatusUI() {
    if (runState.ended) {
      turnStatusEl.textContent = `Turn ${runState.turnCount} / ${MAX_TURNS}`;
      runStateStatusEl.textContent = 'Complete';
    } else {
      const upcomingTurn = Math.min(MAX_TURNS, runState.turnCount + 1);
      turnStatusEl.textContent = `Turn ${upcomingTurn} / ${MAX_TURNS}`;
      runStateStatusEl.textContent = isSubmitting ? 'Reviewing...' : 'Active';
    }

    updateTurnSegments();
    hintsStatusEl.textContent = `${runState.hintsUsed} / ${MAX_HINTS}`;

    if (runState.clarificationUsed) {
      clarificationStatusEl.textContent = 'Used';
    } else if (runState.turnCount === 0 && !runState.ended) {
      clarificationStatusEl.textContent = 'Available';
    } else {
      clarificationStatusEl.textContent = 'Not Used';
    }

    const disabled = isSubmitting || runState.ended;
    learnerInputEl.disabled = disabled;
    sendBtnEl.disabled = disabled;
    showSolutionBtnEl.disabled = disabled;
    customQuestionInputEl.disabled = disabled;
    codeEditorEl.disabled = disabled;
    insertTemplateBtnEl.disabled = disabled;
    checkCodeBtnEl.disabled = disabled;

    if (dashRunSummaryEl) {
      const len = activeProblem.array.length;
      const tgt = activeProblem.target;
      const activeTurn = runState.ended ? runState.turnCount : Math.min(MAX_TURNS, runState.turnCount + 1);
      const statusText = runState.ended
        ? `Run complete (${runState.understandingLabel || 'Assessed'}).`
        : `Turn ${activeTurn} of ${MAX_TURNS} active (${MAX_HINTS - runState.hintsUsed} hints left).`;
      dashRunSummaryEl.textContent = `${statusText} Active array has ${len} sorted items with target ${tgt}.`;
    }
  }

  const MARKER_TITLES = {
    L: 'Low pointer',
    M: 'Mid pointer',
    H: 'High pointer',
  };

  function renderTileMarkers(tileEl, markers) {
    const container = tileEl.querySelector('.tile-markers');
    container.innerHTML = '';
    for (const marker of markers) {
      const pill = document.createElement('span');
      pill.className = `marker-pill marker-${marker}`;
      pill.textContent = marker;
      pill.title = MARKER_TITLES[marker] || marker;
      container.appendChild(pill);
    }
  }

  function renderArrayTiles() {
    const showVisualTrace = Boolean(
      runState.ended && runState.solutionRevealed && activeTraceIter && visualTraceSteps[activeTraceIter]
    );

    arrayGridEl.classList.toggle('is-scratchpad', scratchpadEnabled && !showVisualTrace);

    if (showVisualTrace) {
      const step = visualTraceSteps[activeTraceIter];
      tileEls.forEach((tile) => {
        const idx = Number(tile.dataset.index);
        const isDiscarded = step.discarded.includes(idx);
        const isMid = idx === step.mid;
        const isFound = step.found && isMid;

        tile.classList.toggle('is-discarded', isDiscarded);
        tile.classList.toggle('is-in-range', !isDiscarded && idx >= step.low && idx <= step.high);
        tile.classList.toggle('is-mid', isMid && !isFound);
        tile.classList.toggle('is-found', isFound);

        const markers = [];
        if (idx === step.low) markers.push('L');
        if (idx === step.mid) markers.push('M');
        if (idx === step.high) markers.push('H');
        renderTileMarkers(tile, markers);
      });
      const midTile = tileEls[step.mid];
      if (midTile && typeof midTile.scrollIntoView === 'function') {
        midTile.scrollIntoView({ block: 'nearest' });
      }
      return;
    }

    tileEls.forEach((tile) => {
      const idx = Number(tile.dataset.index);
      tile.classList.remove('is-discarded', 'is-in-range', 'is-mid', 'is-found');

      const markers = [];
      if (scratchpadMarks.L === idx) markers.push('L');
      if (scratchpadMarks.M === idx) markers.push('M');
      if (scratchpadMarks.H === idx) markers.push('H');
      renderTileMarkers(tile, markers);
    });
  }

  function updateScratchpadUI() {
    const traceUnlocked = Boolean(runState.ended && runState.solutionRevealed);
    scratchpadToggleBtnEl.disabled = traceUnlocked;

    if (traceUnlocked && scratchpadEnabled) {
      scratchpadEnabled = false;
    }

    scratchpadToggleBtnEl.setAttribute('aria-pressed', String(scratchpadEnabled));
    scratchpadToggleBtnEl.textContent = scratchpadEnabled
      ? 'Scratchpad: On'
      : 'Scratchpad: Off';
    scratchpadToolbarEl.classList.toggle('hidden', !scratchpadEnabled || traceUnlocked);

    brushBtnEls.forEach((btn) => {
      btn.classList.toggle('is-selected', btn.dataset.marker === activeBrush);
    });

    renderArrayTiles();
  }

  function updateVisualTraceUI() {
    const hasSteps = Object.keys(visualTraceSteps).length > 0;
    const showPanel = Boolean(runState.ended && runState.solutionRevealed && hasSteps);
    visualTracePanelEl.classList.toggle('hidden', !showPanel);

    const traceBtns = Array.from(traceButtonsEl.querySelectorAll('.trace-btn'));

    if (!showPanel) {
      activeTraceIter = null;
      visualTraceCaptionEl.textContent = '';
      traceBtns.forEach((btn) => btn.classList.remove('is-active'));
      renderArrayTiles();
      return;
    }

    if (!activeTraceIter || !visualTraceSteps[activeTraceIter]) {
      activeTraceIter = 1;
    }

    const step = visualTraceSteps[activeTraceIter];
    visualTraceCaptionEl.textContent = step.caption;
    traceBtns.forEach((btn) => {
      btn.classList.toggle('is-active', Number(btn.dataset.iter) === activeTraceIter);
    });

    updateScratchpadUI();
    renderArrayTiles();
  }

  function renderSummary(summary, workedSolution) {
    if (!summary) {
      summaryPanelEl.classList.add('hidden');
      workedSolutionBoxEl.classList.add('hidden');
      return;
    }

    summaryLabelBadgeEl.textContent = summary.understandingLabel;
    summaryLabelBadgeEl.classList.remove(
      'label-demonstrated',
      'label-developing',
      'label-getting-started'
    );

    if (summary.understandingLabel === 'Demonstrated Understanding') {
      summaryLabelBadgeEl.classList.add('label-demonstrated');
    } else if (summary.understandingLabel === 'Developing') {
      summaryLabelBadgeEl.classList.add('label-developing');
    } else {
      summaryLabelBadgeEl.classList.add('label-getting-started');
    }

    summaryExplanationEl.textContent = summary.explanation;
    summaryNextStepEl.textContent = summary.nextStep;

    if (workedSolution) {
      workedSolutionTextEl.textContent = workedSolution;
      workedSolutionBoxEl.classList.remove('hidden');
    } else {
      workedSolutionTextEl.textContent = '';
      workedSolutionBoxEl.classList.add('hidden');
    }

    summaryPanelEl.classList.remove('hidden');
  }

  async function submitTurn({ message, showSolution = false, code = '', codeLanguage = null, customQuestion = '' }) {
    if (isSubmitting || runState.ended) return;

    const hasCode = typeof code === 'string' && code.trim().length > 0;
    const trimmedQuestion = typeof customQuestion === 'string' ? customQuestion.trim() : '';
    const codeLangLabel = codeLanguage ? (CODE_LANGUAGE_LABELS[codeLanguage] || codeLanguage) : '';
    const displayMessage = showSolution
      ? 'Show Solution'
      : hasCode
      ? `[${codeLangLabel} Code Review]${trimmedQuestion ? `\nQuestion: ${trimmedQuestion}` : ''}\n${code.trim()}`
      : codeLanguage && trimmedQuestion
      ? `[${codeLangLabel} Question]\n${trimmedQuestion}`
      : codeLanguage
      ? `(empty ${codeLangLabel} code)`
      : message.trim()
      ? message
      : '(empty message)';

    const requestBody = {
      message,
      showSolution,
      state: runState,
      history: chatHistory,
      language: selectedLanguage,
      problem: {
        array: activeProblem.array,
        target: activeProblem.target,
      },
    };
    if (codeLanguage) {
      requestBody.code = code;
      requestBody.codeLanguage = codeLanguage;
    }
    if (trimmedQuestion) {
      requestBody.customQuestion = trimmedQuestion;
    }

    isSubmitting = true;
    appendLogEntry('learner', displayMessage);
    if (!showSolution && message.trim()) {
      learnerInputEl.value = '';
    }
    updateStatusUI();

    try {
      const response = await fetch('/api/tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
      });

      const data = await response.json();
      if (!response.ok && !data.state) {
        throw new Error(data.error || 'Request failed');
      }

      chatHistory.push({ role: 'learner', content: displayMessage });
      if (data.tutorMessage) {
        chatHistory.push({ role: 'tutor', content: data.tutorMessage });
        const snapshot = {
          array: activeProblem.array,
          target: activeProblem.target,
          learnerPrompt: displayMessage,
          tutorResponse: data.tutorMessage,
          actionTag: data.action || null,
          language: selectedLanguage,
          codeLanguage: codeLanguage || null,
          customQuestion: trimmedQuestion || '',
          understandingLabel: (data.summary && data.summary.understandingLabel) || null,
          workedSolution: data.workedSolution || null,
        };
        appendLogEntry('tutor', data.tutorMessage, data.action, snapshot);
      }

      if (data.state) {
        runState = data.state;
      }

      if (data.provider) {
        updateTutorEngineStatus(data.provider);
      }

      if (runState.ended) {
        renderSummary(data.summary || runState.summary, data.workedSolution);
        updateVisualTraceUI();
      }
    } catch (err) {
      appendLogEntry(
        'tutor',
        `Unable to reach the Logic Coach service right now (${err.message}). Please try again.`,
        null
      );
    } finally {
      isSubmitting = false;
      updateStatusUI();
      if (!runState.ended && !codeLanguage) {
        learnerInputEl.focus({ preventScroll: true });
      }
    }
  }

  function clearShareHashFromUrl() {
    if (window.location.hash && window.location.hash.includes('share=')) {
      if (window.history && typeof window.history.replaceState === 'function') {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
      } else {
        window.location.hash = '';
      }
    }
  }

  function startNewRun(options = {}) {
    if (options.clearShareHash !== false) {
      clearShareHashFromUrl();
    }
    sharedBannerEl.classList.add('hidden');
    sharedBannerMetaEl.textContent = '';
    hideShareToast();

    runState = createFreshState();
    chatHistory = [];
    isSubmitting = false;
    scratchpadMarks = { L: null, M: null, H: null };
    activeTraceIter = null;
    latestShareSnapshot = null;

    renderProblemCard();
    chatLogEl.innerHTML = '';
    learnerInputEl.value = '';
    renderSummary(null, null);
    updateTutorEngineStatus(null);
    appendLogEntry('tutor', buildWelcomePrompt(activeProblem), null);
    updateVisualTraceUI();
    updateScratchpadUI();
    updateStatusUI();
    if (options.autoFocus !== false) {
      learnerInputEl.focus({ preventScroll: true });
    }
  }

  function loadSharedSnapshot(snapshot) {
    const matchesDefault =
      snapshot.target === DEFAULT_TARGET &&
      snapshot.array.length === DEFAULT_ARRAY.length &&
      snapshot.array.every((val, idx) => val === DEFAULT_ARRAY[idx]);

    activeProblem = {
      array: snapshot.array,
      target: snapshot.target,
      isCustom: !matchesDefault,
    };
    if (snapshot.language === 'en' || snapshot.language === 'hinglish' || snapshot.language === 'hi') {
      selectedLanguage = snapshot.language;
      updateLanguageUI();
    }

    runState = createFreshState();
    chatHistory = [];
    isSubmitting = false;
    scratchpadMarks = { L: null, M: null, H: null };
    activeTraceIter = null;
    latestShareSnapshot = null;

    renderProblemCard();
    chatLogEl.innerHTML = '';
    renderSummary(null, null);
    hideShareToast();

    const metaParts = [`Array (${snapshot.array.length} items)`, `Target ${snapshot.target}`];
    if (snapshot.understandingLabel) {
      metaParts.push(snapshot.understandingLabel);
    }
    sharedBannerMetaEl.textContent = metaParts.join(' · ');
    sharedBannerEl.classList.remove('hidden');

    if (snapshot.learnerPrompt) {
      appendLogEntry('learner', snapshot.learnerPrompt);
    }
    appendLogEntry('tutor', snapshot.tutorResponse, snapshot.actionTag, snapshot);

    if (snapshot.workedSolution) {
      renderSummary(
        {
          understandingLabel: snapshot.understandingLabel || 'Getting Started',
          explanation: 'Shared worked solution snapshot from BinaryLab.',
          nextStep: 'Click "Start Fresh Run" to try tracing or coding this problem yourself.',
        },
        snapshot.workedSolution
      );
    }

    updateVisualTraceUI();
    updateScratchpadUI();
    updateStatusUI();
  }

  // Theme switcher with localStorage persistence
  function loadSavedTheme() {
    try {
      return normalizeTheme(window.localStorage.getItem(THEME_STORAGE_KEY));
    } catch {
      return 'light';
    }
  }

  function persistTheme(theme) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }

  let selectedTheme = loadSavedTheme();

  function applyTheme(theme) {
    selectedTheme = normalizeTheme(theme);
    document.documentElement.setAttribute('data-theme', selectedTheme);
    themeBtnEls.forEach((btn) => {
      const isSelected = btn.dataset.themeChoice === selectedTheme;
      btn.classList.toggle('is-active', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
    });
  }

  themeBtnEls.forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextTheme = normalizeTheme(btn.dataset.themeChoice);
      applyTheme(nextTheme);
      persistTheme(nextTheme);
    });
  });

  applyTheme(selectedTheme);

  // Language switcher
  function updateLanguageUI() {
    langBtnEls.forEach((btn) => {
      const isSelected = btn.dataset.lang === selectedLanguage;
      btn.classList.toggle('is-active', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
    });
  }

  langBtnEls.forEach((btn) => {
    btn.addEventListener('click', () => {
      const lang = btn.dataset.lang;
      if (lang === 'en' || lang === 'hinglish' || lang === 'hi') {
        selectedLanguage = lang;
        updateLanguageUI();
      }
    });
  });

  // Custom problem controls
  sortArrayBtnEl.addEventListener('click', () => {
    const parsedArr = parseNumericArrayInput(customArrayInputEl.value);
    if (!parsedArr) {
      showCustomFeedback(
        `Enter ${MIN_ARRAY_LENGTH}–${MAX_ARRAY_LENGTH} valid numbers to sort.`,
        true
      );
      return;
    }
    customArrayInputEl.value = parsedArr.sortedArray.join(', ');
    if (parsedArr.wasUnsorted) {
      showCustomFeedback(
        `Binary Search requires a sorted array — sorted your ${parsedArr.sortedArray.length} numbers in ascending order. Click "Apply Custom Problem" to use it.`,
        true
      );
    } else {
      showCustomFeedback(
        `Your ${parsedArr.sortedArray.length}-element array is already sorted in ascending order.`,
        false
      );
    }
  });

  customProblemFormEl.addEventListener('submit', (event) => {
    event.preventDefault();
    const parsed = parseCustomProblemInputs(
      customArrayInputEl.value,
      customTargetInputEl.value
    );
    if (parsed.wasUnsorted && parsed.sortedArray) {
      customArrayInputEl.value = parsed.sortedArray.join(', ');
    }
    activeProblem = {
      array: parsed.array,
      target: parsed.target,
      isCustom: parsed.isCustom,
    };
    showCustomFeedback(parsed.reason, parsed.usedFallback || parsed.wasUnsorted);
    showVisualizerNotice(parsed.reason, parsed.usedFallback || parsed.wasUnsorted);
    startNewRun();
  });

  resetDefaultBtnEl.addEventListener('click', () => {
    activeProblem = createDefaultProblem();
    customArrayInputEl.value = '';
    customTargetInputEl.value = '';
    const resetMsg = 'Reset to default problem ([3, 8, 12, 17, 23, 31, 38, 42, 56], target 31).';
    showCustomFeedback(resetMsg, false);
    showVisualizerNotice(resetMsg, false);
    startNewRun();
  });

  // Scratchpad controls
  scratchpadToggleBtnEl.addEventListener('click', () => {
    if (runState.ended && runState.solutionRevealed) return;
    scratchpadEnabled = !scratchpadEnabled;
    updateScratchpadUI();
  });

  brushBtnEls.forEach((btn) => {
    btn.addEventListener('click', () => {
      activeBrush = btn.dataset.marker;
      updateScratchpadUI();
    });
  });

  clearScratchpadBtnEl.addEventListener('click', () => {
    scratchpadMarks = { L: null, M: null, H: null };
    renderArrayTiles();
  });

  function isPrimarySubmitShortcut(event) {
    return (
      !event.isComposing &&
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.altKey &&
      (event.metaKey || event.ctrlKey)
    );
  }

  function triggerCodeCheck() {
    submitTurn({
      message: learnerInputEl.value,
      showSolution: false,
      code: codeEditorEl.value,
      codeLanguage: codeLanguageSelectEl.value,
      customQuestion: customQuestionInputEl.value,
    });
  }

  function handleCodeWorkbenchShortcut(event) {
    if (!isPrimarySubmitShortcut(event)) return false;
    if (isSubmitting || runState.ended || checkCodeBtnEl.disabled) return false;
    const hasCode = codeEditorEl.value.trim().length > 0;
    const hasQuestion = customQuestionInputEl.value.trim().length > 0;
    if (!hasCode && !hasQuestion) return false;
    event.preventDefault();
    triggerCodeCheck();
    return true;
  }

  // Trace form & run controls
  tutorFormEl.addEventListener('submit', (event) => {
    event.preventDefault();
    submitTurn({ message: learnerInputEl.value, showSolution: false });
  });

  learnerInputEl.addEventListener('keydown', (event) => {
    if (event.isComposing || event.key !== 'Enter' || event.shiftKey || event.altKey) {
      return;
    }
    if (isSubmitting || runState.ended || learnerInputEl.disabled) {
      return;
    }
    if (isPrimarySubmitShortcut(event) || (!event.metaKey && !event.ctrlKey)) {
      event.preventDefault();
      submitTurn({ message: learnerInputEl.value, showSolution: false });
    }
  });

  showSolutionBtnEl.addEventListener('click', () => {
    submitTurn({ message: 'Show Solution', showSolution: true });
  });

  newRunBtnEl.addEventListener('click', () => {
    startNewRun();
  });

  // Code workbench controls
  insertTemplateBtnEl.addEventListener('click', () => {
    if (runState.ended || isSubmitting) return;
    codeEditorEl.value = buildStarterTemplate(codeLanguageSelectEl.value, activeProblem);
    codeEditorEl.focus({ preventScroll: true });
  });

  customQuestionInputEl.addEventListener('keydown', (event) => {
    handleCodeWorkbenchShortcut(event);
  });

  codeEditorEl.addEventListener('keydown', (event) => {
    if (handleCodeWorkbenchShortcut(event)) {
      return;
    }
    if (event.key === 'Tab' && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      const start = codeEditorEl.selectionStart;
      const end = codeEditorEl.selectionEnd;
      const val = codeEditorEl.value;
      codeEditorEl.value = `${val.slice(0, start)}    ${val.slice(end)}`;
      codeEditorEl.selectionStart = start + 4;
      codeEditorEl.selectionEnd = start + 4;
    }
  });

  checkCodeBtnEl.addEventListener('click', () => {
    triggerCodeCheck();
  });

  function switchView(viewName) {
    const targetView = viewSectionEls[viewName] ? viewName : 'practice';
    Object.entries(viewSectionEls).forEach(([name, el]) => {
      if (!el) return;
      el.classList.toggle('hidden', name !== targetView);
    });
    navTabEls.forEach((tab) => {
      const isSelected = tab.dataset.view === targetView;
      tab.classList.toggle('is-active', isSelected);
      tab.setAttribute('aria-pressed', String(isSelected));
    });
  }

  navTabEls.forEach((tab) => {
    tab.addEventListener('click', () => {
      switchView(tab.dataset.view);
    });
  });

  switchViewBtnEls.forEach((btn) => {
    btn.addEventListener('click', () => {
      switchView(btn.dataset.switchView);
    });
  });

  presetLoadBtnEls.forEach((btn) => {
    btn.addEventListener('click', () => {
      const rawArr = btn.dataset.presetArray || '';
      const rawTgt = btn.dataset.presetTarget || '';
      const presetQuestion = btn.dataset.presetQuestion || '';
      const presetNote = btn.dataset.presetNote || '';
      const presetLang = btn.dataset.presetLang || '';
      const presetCodeLang = btn.dataset.presetCodeLang || '';

      const parsed = parseCustomProblemInputs(rawArr, rawTgt);
      if (customArrayInputEl) {
        customArrayInputEl.value = parsed.sortedArray ? parsed.sortedArray.join(', ') : rawArr;
      }
      if (customTargetInputEl) {
        customTargetInputEl.value = rawTgt;
      }
      if (customQuestionInputEl) {
        customQuestionInputEl.value = presetQuestion;
      }

      if (presetLang === 'en' || presetLang === 'hinglish' || presetLang === 'hi') {
        selectedLanguage = presetLang;
        updateLanguageUI();
      }

      activeProblem = {
        array: parsed.array,
        target: parsed.target,
        isCustom: parsed.isCustom,
      };

      if (presetCodeLang && codeLanguageSelectEl && codeEditorEl) {
        codeLanguageSelectEl.value = presetCodeLang;
        codeEditorEl.value = buildStarterTemplate(codeLanguageSelectEl.value, activeProblem);
      }

      const noticeText = presetNote || parsed.reason;
      const isWarn = parsed.usedFallback || parsed.wasUnsorted;
      showCustomFeedback(noticeText, isWarn);
      showVisualizerNotice(noticeText, isWarn);
      switchView('practice');
      startNewRun();
    });
  });

  if (shareCurrentBtnEl) {
    shareCurrentBtnEl.addEventListener('click', () => {
      const snapshotToShare = latestShareSnapshot || {
        array: activeProblem.array,
        target: activeProblem.target,
        learnerPrompt: '',
        tutorResponse: buildWelcomePrompt(activeProblem),
        actionTag: null,
        language: selectedLanguage,
        codeLanguage: null,
        customQuestion: '',
        understandingLabel: null,
        workedSolution: null,
      };
      copyShareSnapshot(snapshotToShare, shareCurrentBtnEl);
    });
  }

  dismissShareToastBtnEl.addEventListener('click', () => {
    hideShareToast();
  });

  exitShareBtnEl.addEventListener('click', () => {
    activeProblem = createDefaultProblem();
    startNewRun({ clearShareHash: true });
  });

  if (feedbackFormEl) {
    feedbackFormEl.addEventListener('submit', (event) => {
      event.preventDefault();
      const senderName = feedbackNameInputEl ? feedbackNameInputEl.value.trim() : '';
      const feedbackMsg = feedbackMessageInputEl ? feedbackMessageInputEl.value.trim() : '';

      if (!feedbackMsg) {
        if (feedbackStatusEl) {
          feedbackStatusEl.className = 'feedback-status is-warning';
          feedbackStatusEl.textContent = `Please enter a feedback message first, or email ${FEEDBACK_EMAIL}.`;
        }
        if (feedbackMessageInputEl) {
          feedbackMessageInputEl.focus({ preventScroll: true });
        }
        return;
      }

      const mailtoUrl = buildFeedbackMailto({ name: senderName, message: feedbackMsg });
      if (feedbackEmailLinkEl) {
        feedbackEmailLinkEl.href = mailtoUrl;
      }
      if (feedbackStatusEl) {
        feedbackStatusEl.className = 'feedback-status is-success';
        feedbackStatusEl.textContent = `Email draft ready for ${FEEDBACK_EMAIL} — if your mail app did not open, click the email address above.`;
      }

      try {
        window.location.href = mailtoUrl;
      } catch (_err) {
        // Fallback mailto link remains populated above
      }
    });
  }

  async function initVisitCounter() {
    let localStorageRef = null;
    let sessionStorageRef = null;
    try {
      localStorageRef = window.localStorage;
    } catch {
      localStorageRef = null;
    }
    try {
      sessionStorageRef = window.sessionStorage;
    } catch {
      sessionStorageRef = null;
    }

    const endpoint =
      typeof window.__BINARYLAB_VISIT_ENDPOINT__ === 'string' && window.__BINARYLAB_VISIT_ENDPOINT__.trim()
        ? window.__BINARYLAB_VISIT_ENDPOINT__.trim()
        : null;
    const fetchRef = endpoint && typeof window.fetch === 'function' ? window.fetch.bind(window) : null;

    const counts = await recordVisit({
      storage: localStorageRef,
      session: sessionStorageRef,
      endpoint,
      fetchImpl: fetchRef,
    });

    if (totalVisitCountEl) {
      totalVisitCountEl.textContent = String(counts.totalVisits);
    }
    if (sessionVisitCountEl) {
      sessionVisitCountEl.textContent = String(counts.sessionVisits);
    }
  }

  initVisitCounter();

  const initialShared = decodeSharePayload(window.location.hash || window.location.search);
  if (initialShared) {
    loadSharedSnapshot(initialShared);
  } else {
    startNewRun({ clearShareHash: false, autoFocus: false });
  }
})();
