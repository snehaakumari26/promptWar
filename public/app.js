(() => {
  'use strict';

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  const MAX_TURNS = 3;
  const MAX_HINTS = 2;

  const INITIAL_WELCOME =
    'Walk me through how Binary Search finds 31 in [3, 8, 12, 17, 23, 31, 38, 42, 56]. Include your initial low/high, each mid index & value, low/high updates, final index, and how many middle elements are inspected.';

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

  // Exact ground truth steps for the post-reveal Step-by-Step Visual Trace
  const VISUAL_TRACE_STEPS = {
    1: {
      low: 0,
      mid: 4,
      high: 8,
      discarded: [],
      found: false,
      caption: 'Iter 1: low=0, high=8, mid=4, array[4]=23 -> 31 > 23, set low=5.',
    },
    2: {
      low: 5,
      mid: 6,
      high: 8,
      discarded: [0, 1, 2, 3, 4],
      found: false,
      caption: 'Iter 2: low=5, high=8, mid=6, array[6]=38 -> 31 < 38, set high=5.',
    },
    3: {
      low: 5,
      mid: 5,
      high: 5,
      discarded: [0, 1, 2, 3, 4, 6, 7, 8],
      found: true,
      caption: 'Iter 3: low=5, high=5, mid=5, array[5]=31 -> Target found at index 5 (3 middle elements inspected).',
    },
  };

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

  let runState = createFreshState();
  let chatHistory = [];
  let isSubmitting = false;

  // Local Scratchpad state (visual only)
  let scratchpadEnabled = false;
  let activeBrush = 'L';
  let scratchpadMarks = { L: null, M: null, H: null };

  // Post-reveal Visual Trace state
  let activeTraceIter = null;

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
  const providerBadgeEl = document.getElementById('providerBadge');

  const arrayGridEl = document.getElementById('arrayGrid');
  const tileEls = Array.from(arrayGridEl.querySelectorAll('.array-tile'));
  const scratchpadToggleBtnEl = document.getElementById('scratchpadToggleBtn');
  const scratchpadToolbarEl = document.getElementById('scratchpadToolbar');
  const brushBtnEls = Array.from(document.querySelectorAll('.brush-btn'));
  const clearScratchpadBtnEl = document.getElementById('clearScratchpadBtn');

  const visualTracePanelEl = document.getElementById('visualTracePanel');
  const traceBtnEls = Array.from(document.querySelectorAll('.trace-btn'));
  const visualTraceCaptionEl = document.getElementById('visualTraceCaption');

  const summaryPanelEl = document.getElementById('summaryPanel');
  const summaryLabelBadgeEl = document.getElementById('summaryLabelBadge');
  const summaryExplanationEl = document.getElementById('summaryExplanation');
  const summaryNextStepEl = document.getElementById('summaryNextStep');
  const workedSolutionBoxEl = document.getElementById('workedSolutionBox');
  const workedSolutionTextEl = document.getElementById('workedSolutionText');

  function appendNotebookEntry(role, content, actionTag) {
    const entry = document.createElement('article');
    entry.className = `entry ${role}`;

    const meta = document.createElement('div');
    meta.className = 'entry-meta';

    const speaker = document.createElement('span');
    speaker.className = 'entry-speaker';
    speaker.textContent = role === 'learner' ? 'Learner Note' : 'Tutor';
    meta.appendChild(speaker);

    if (actionTag && ACTION_META[actionTag]) {
      const tag = document.createElement('span');
      tag.className = `entry-tag ${ACTION_META[actionTag].className}`.trim();
      tag.textContent = ACTION_META[actionTag].label;
      meta.appendChild(tag);
    }

    const body = document.createElement('div');
    body.textContent = content;

    entry.appendChild(meta);
    entry.appendChild(body);
    chatLogEl.appendChild(entry);
    chatLogEl.scrollTop = chatLogEl.scrollHeight;
  }

  function updateProviderBadge(provider) {
    providerBadgeEl.classList.remove('is-gemini', 'is-fallback');
    if (provider === 'gemini') {
      providerBadgeEl.textContent = 'Gemini Tutor';
      providerBadgeEl.classList.add('is-gemini');
    } else if (provider === 'fallback') {
      providerBadgeEl.textContent = 'Fallback';
      providerBadgeEl.classList.add('is-fallback');
    } else if (provider === 'state-machine') {
      providerBadgeEl.textContent = 'Rule Guard';
    } else {
      providerBadgeEl.textContent = 'Ready';
    }
  }

  function updateTurnDots() {
    const dots = turnDotsEl.querySelectorAll('.turn-dot');
    dots.forEach((dot) => {
      const dotTurn = Number(dot.dataset.turn);
      dot.classList.remove('is-used', 'is-current');
      if (dotTurn <= runState.turnCount) {
        dot.classList.add('is-used');
      } else if (!runState.ended && dotTurn === runState.turnCount + 1) {
        dot.classList.add('is-current');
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
      runStateStatusEl.textContent = isSubmitting ? 'Thinking...' : 'Active';
    }

    updateTurnDots();
    hintsStatusEl.textContent = `${runState.hintsUsed} / ${MAX_HINTS}`;

    if (runState.clarificationUsed) {
      clarificationStatusEl.textContent = 'Used (Turn 1)';
    } else if (runState.turnCount === 0 && !runState.ended) {
      clarificationStatusEl.textContent = 'Available (Turn 1)';
    } else {
      clarificationStatusEl.textContent = 'Not Used';
    }

    const disabled = isSubmitting || runState.ended;
    learnerInputEl.disabled = disabled;
    sendBtnEl.disabled = disabled;
    showSolutionBtnEl.disabled = disabled;
  }

  function renderTileMarkers(tileEl, markers) {
    const container = tileEl.querySelector('.tile-markers');
    container.innerHTML = '';
    for (const marker of markers) {
      const pill = document.createElement('span');
      pill.className = `marker-pill marker-${marker}`;
      pill.textContent = marker;
      container.appendChild(pill);
    }
  }

  function renderArrayTiles() {
    const showVisualTrace = Boolean(
      runState.ended && runState.solutionRevealed && activeTraceIter
    );

    arrayGridEl.classList.toggle('is-scratchpad', scratchpadEnabled && !showVisualTrace);

    if (showVisualTrace) {
      const step = VISUAL_TRACE_STEPS[activeTraceIter];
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
      return;
    }

    // Scratchpad or default clean view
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
      ? 'Scratchpad Mode: On'
      : 'Scratchpad Mode: Off';
    scratchpadToolbarEl.classList.toggle('hidden', !scratchpadEnabled || traceUnlocked);

    brushBtnEls.forEach((btn) => {
      btn.classList.toggle('is-selected', btn.dataset.marker === activeBrush);
    });

    renderArrayTiles();
  }

  function updateVisualTraceUI() {
    const showPanel = Boolean(runState.ended && runState.solutionRevealed);
    visualTracePanelEl.classList.toggle('hidden', !showPanel);

    if (!showPanel) {
      activeTraceIter = null;
      visualTraceCaptionEl.textContent = '';
      traceBtnEls.forEach((btn) => btn.classList.remove('is-active'));
      renderArrayTiles();
      return;
    }

    if (!activeTraceIter) {
      activeTraceIter = 1;
    }

    const step = VISUAL_TRACE_STEPS[activeTraceIter];
    visualTraceCaptionEl.textContent = step.caption;
    traceBtnEls.forEach((btn) => {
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

  async function submitTurn({ message, showSolution = false }) {
    if (isSubmitting || runState.ended) return;

    const displayMessage = showSolution
      ? 'Show Solution'
      : message.trim()
      ? message
      : '(empty message)';

    isSubmitting = true;
    appendNotebookEntry('learner', displayMessage);
    if (!showSolution) {
      learnerInputEl.value = '';
    }
    updateStatusUI();

    try {
      const response = await fetch('/api/tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message,
          showSolution,
          state: runState,
          history: chatHistory,
        }),
      });

      const data = await response.json();
      if (!response.ok && !data.state) {
        throw new Error(data.error || 'Request failed');
      }

      chatHistory.push({ role: 'learner', content: displayMessage });
      if (data.tutorMessage) {
        chatHistory.push({ role: 'tutor', content: data.tutorMessage });
        appendNotebookEntry('tutor', data.tutorMessage, data.action);
      }

      if (data.state) {
        runState = data.state;
      }

      if (data.provider) {
        updateProviderBadge(data.provider);
      }

      if (runState.ended) {
        renderSummary(data.summary || runState.summary, data.workedSolution);
        updateVisualTraceUI();
      }
    } catch (err) {
      appendNotebookEntry(
        'tutor',
        `Unable to reach the tutor service right now (${err.message}). Please try again.`,
        null
      );
    } finally {
      isSubmitting = false;
      updateStatusUI();
      if (!runState.ended) {
        learnerInputEl.focus();
      }
    }
  }

  function startNewRun() {
    runState = createFreshState();
    chatHistory = [];
    isSubmitting = false;
    scratchpadMarks = { L: null, M: null, H: null };
    activeTraceIter = null;

    chatLogEl.innerHTML = '';
    learnerInputEl.value = '';
    renderSummary(null, null);
    updateProviderBadge(null);
    appendNotebookEntry('tutor', INITIAL_WELCOME, null);
    updateVisualTraceUI();
    updateScratchpadUI();
    updateStatusUI();
    learnerInputEl.focus();
  }

  // Scratchpad events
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

  tileEls.forEach((tile) => {
    tile.addEventListener('click', () => {
      if (!scratchpadEnabled || (runState.ended && runState.solutionRevealed)) {
        return;
      }
      const idx = Number(tile.dataset.index);
      scratchpadMarks[activeBrush] = scratchpadMarks[activeBrush] === idx ? null : idx;
      renderArrayTiles();
    });
  });

  // Visual Trace controller events (only active when unlocked)
  traceBtnEls.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!(runState.ended && runState.solutionRevealed)) return;
      activeTraceIter = Number(btn.dataset.iter);
      updateVisualTraceUI();
    });
  });

  // Form & action button events
  tutorFormEl.addEventListener('submit', (event) => {
    event.preventDefault();
    submitTurn({ message: learnerInputEl.value, showSolution: false });
  });

  learnerInputEl.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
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

  startNewRun();
})();
