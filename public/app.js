(() => {
  'use strict';

  const MAX_TURNS = 3;
  const MAX_HINTS = 2;

  const INITIAL_WELCOME =
    'Walk me through how Binary Search finds 31 in [3, 8, 12, 17, 23, 31, 38, 42, 56]. Include your initial low/high, each mid index & value, low/high updates, final index, and how many middle elements are inspected.';

  const ACTION_LABELS = {
    clarify: 'Clarification',
    hint_1: 'Hint 1',
    hint_2: 'Hint 2',
    redirect: 'Redirect',
    redirect_end: 'Run Ended',
    correct: 'Solved',
    show_solution: 'Solution Revealed',
    auto_reveal: 'Turn 3 Solution',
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

  const chatLogEl = document.getElementById('chatLog');
  const tutorFormEl = document.getElementById('tutorForm');
  const learnerInputEl = document.getElementById('learnerInput');
  const sendBtnEl = document.getElementById('sendBtn');
  const showSolutionBtnEl = document.getElementById('showSolutionBtn');
  const newRunBtnEl = document.getElementById('newRunBtn');

  const turnStatusEl = document.getElementById('turnStatus');
  const hintsStatusEl = document.getElementById('hintsStatus');
  const clarificationStatusEl = document.getElementById('clarificationStatus');
  const runStateStatusEl = document.getElementById('runStateStatus');
  const providerBadgeEl = document.getElementById('providerBadge');

  const summaryPanelEl = document.getElementById('summaryPanel');
  const summaryLabelBadgeEl = document.getElementById('summaryLabelBadge');
  const summaryExplanationEl = document.getElementById('summaryExplanation');
  const summaryNextStepEl = document.getElementById('summaryNextStep');
  const workedSolutionBoxEl = document.getElementById('workedSolutionBox');
  const workedSolutionTextEl = document.getElementById('workedSolutionText');

  function appendMessage(role, content, actionTag) {
    const wrapper = document.createElement('article');
    wrapper.className = `message ${role}`;

    const meta = document.createElement('div');
    meta.className = 'message-meta';
    const speaker = document.createElement('span');
    speaker.textContent = role === 'learner' ? 'You' : 'Learning Companion';
    meta.appendChild(speaker);

    if (actionTag && ACTION_LABELS[actionTag]) {
      const tag = document.createElement('span');
      tag.className = 'action-tag';
      tag.textContent = ACTION_LABELS[actionTag];
      meta.appendChild(tag);
    }

    const body = document.createElement('div');
    body.textContent = content;

    wrapper.appendChild(meta);
    wrapper.appendChild(body);
    chatLogEl.appendChild(wrapper);
    chatLogEl.scrollTop = chatLogEl.scrollHeight;
  }

  function updateProviderBadge(provider) {
    providerBadgeEl.classList.remove('is-gemini', 'is-fallback');
    if (provider === 'gemini') {
      providerBadgeEl.textContent = 'Gemini Tutor';
      providerBadgeEl.classList.add('is-gemini');
    } else if (provider === 'fallback') {
      providerBadgeEl.textContent = 'Rule-Based Fallback';
      providerBadgeEl.classList.add('is-fallback');
    } else if (provider === 'state-machine') {
      providerBadgeEl.textContent = 'Rule Guard';
    } else {
      providerBadgeEl.textContent = 'Ready';
    }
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
    appendMessage('learner', displayMessage);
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
        appendMessage('tutor', data.tutorMessage, data.action);
      }

      if (data.state) {
        runState = data.state;
      }

      if (data.provider) {
        updateProviderBadge(data.provider);
      }

      if (runState.ended) {
        renderSummary(data.summary || runState.summary, data.workedSolution);
      }
    } catch (err) {
      appendMessage(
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
    chatLogEl.innerHTML = '';
    learnerInputEl.value = '';
    renderSummary(null, null);
    updateProviderBadge(null);
    appendMessage('tutor', INITIAL_WELCOME, null);
    updateStatusUI();
    learnerInputEl.focus();
  }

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
