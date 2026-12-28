// Host controller. This page is the single writer: it owns the full private
// game state (answers included), runs every action through the pure reducer in
// game.js, saves the result to localStorage, and publishes only the derived
// public state to the room.

import content from '../data/questions.js';
import {
  FAST_MONEY_QUESTIONS,
  FAST_MONEY_SECONDS,
  FAST_MONEY_TARGET,
  MAX_ENTRY_LENGTH,
  MAX_NAME_LENGTH,
  MAX_STRIKES,
  NO_MATCH,
  createSession,
  dispatch,
  fastMoneyPoints,
  fastMoneyTotal,
  getWinner,
  isStateCompatible,
  timerRemaining,
  toPublicState,
  undo,
  validateContent,
} from './game.js';
import { createSync } from './sync.js';
import { h, mount } from './dom.js';

const STORAGE_KEY = 'friendsFeud.host.v1';
const root = document.getElementById('app');

const sync = createSync();
let ready = Promise.resolve(); // resolves once the sync layer can be used
let roomCode = null;
let session = null;
let connected = false;

// View-only state: nothing here is part of the game or saved anywhere.
const ui = {
  screen: 'start', // 'start' | 'game'
  menuOpen: false,
  confirm: null, // { message, confirmLabel, onConfirm }
  busy: false,
  startError: '',
  syncError: '',
  adjustAmounts: ['5', '5'],
};

// ---------------------------------------------------------------------------
// Persistence and publishing
// ---------------------------------------------------------------------------

function loadStored() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
    const usable = typeof stored?.roomCode === 'string'
      && Array.isArray(stored?.session?.history)
      && isStateCompatible(stored.session.state, content);
    // A save made against a different questions file cannot be trusted: tile
    // counts and banked points would no longer line up.
    return usable ? stored : null;
  } catch {
    return null;
  }
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, roomCode, session }));
  } catch (error) {
    ui.syncError = `Could not save the game on this phone: ${error.message}`;
  }
}

function publish() {
  if (!roomCode || !session) return;
  const code = roomCode;
  const publicState = toPublicState(session.state, content);
  // Chaining on `ready` keeps writes in order even while the connection is
  // still being set up after a reload.
  ready
    .then(() => sync.writeRoom(code, publicState))
    .then(() => {
      if (ui.syncError) {
        ui.syncError = '';
        render();
      }
    })
    .catch((error) => {
      ui.syncError = `Board not updated: ${error.message}`;
      render();
    });
}

function commit(nextSession) {
  if (nextSession === session) return;
  session = nextSession;
  persist();
  publish();
  render();
}

const act = (action) => commit(dispatch(session, action, content));

// ---------------------------------------------------------------------------
// Starting, rejoining and leaving a game
// ---------------------------------------------------------------------------

function resume(stored) {
  roomCode = stored.roomCode;
  session = stored.session;
  ui.screen = 'game';
  ui.startError = '';
  // Re-publish so the room matches this device even if the last write before
  // a phone lock or reload never made it out.
  publish();
  render();
}

async function startNewGame() {
  ui.busy = true;
  ui.startError = '';
  render();
  try {
    await ready;
    const fresh = createSession(content);
    const code = await sync.createRoom(toPublicState(fresh.state, content));
    roomCode = code;
    session = fresh;
    ui.screen = 'game';
    ui.syncError = '';
    persist();
  } catch (error) {
    // The previous game is left untouched so Rejoin still works.
    ui.startError = `Could not create a room: ${error.message}`;
  }
  ui.busy = false;
  render();
}

function askConfirm(message, confirmLabel, onConfirm) {
  ui.confirm = { message, confirmLabel, onConfirm };
  render();
}

// ---------------------------------------------------------------------------
// Wake lock: keep the phone awake while hosting
// ---------------------------------------------------------------------------

let wakeLock = null;

async function requestWakeLock() {
  if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  if (wakeLock && !wakeLock.released) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
  } catch {
    // Denied (low battery, unsupported context). The game works without it.
  }
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

const button = (label, action, props = {}) => h('button', { type: 'button', 'data-action': action, ...props }, label);

function formatSeconds(ms) {
  return String(Math.ceil(ms / 1000));
}

function connectionLabel() {
  if (sync.mode === 'local') return { text: 'Local test mode', tone: 'warn' };
  return connected ? { text: 'Online', tone: 'ok' } : { text: 'Offline', tone: 'bad' };
}

function renderContentErrors(errors) {
  mount(root, h('div', { class: 'host' },
    h('main', { class: 'panel' },
      h('h1', {}, 'Questions file has problems'),
      h('p', {}, 'Fix these in data/questions.js, then reload this page.'),
      h('ul', { class: 'error-list' }, errors.map((error) => h('li', {}, error))),
    ),
  ));
}

function startScreen() {
  const stored = loadStored();
  return h('main', { class: 'start', 'data-key': 'start' },
    h('h1', { class: 'title' }, content.title),
    h('p', { class: 'subtitle' }, 'Host controller'),
    stored && button(`Rejoin room ${stored.roomCode}`, 'rejoin', { class: 'btn btn-gold btn-big' }),
    button(ui.busy ? 'Creating room…' : 'New Game', 'new-game', {
      class: `btn btn-big ${stored ? '' : 'btn-gold'}`,
      disabled: ui.busy,
    }),
    ui.startError && h('p', { class: 'alert' }, ui.startError),
    sync.mode === 'local' && h('p', { class: 'hint' },
      'Local test mode: Firebase is not configured, so the board must be open in another tab of this same browser.'),
  );
}

function topBar(state) {
  const status = connectionLabel();
  return h('header', { class: 'topbar' },
    h('div', { class: 'room' }, h('span', { class: 'room-label' }, 'Room'), h('strong', { class: 'room-code' }, roomCode)),
    // The Fast Money clock stays in view here while the host scrolls the answers.
    state.phase === 'fastMoney' && h('strong', { class: 'timer timer-mini js-timer', 'aria-label': 'Seconds left' },
      formatSeconds(timerRemaining(state.fastMoney.timer, sync.now()))),
    h('span', { class: `status status-${status.tone}`, role: 'status' }, status.text),
    button('Menu', 'menu-open', { class: 'btn btn-small' }),
  );
}

function scoreStrip(state) {
  return h('div', { class: 'scores' }, state.teams.map((team) => (
    h('div', { class: 'score' }, h('span', { class: 'score-name' }, team.name), h('strong', {}, team.score))
  )));
}

function teamNameFields(state) {
  return state.teams.map((team, index) => h('label', { class: 'field' },
    h('span', {}, `Team ${index + 1} name`),
    h('input', {
      type: 'text',
      maxlength: MAX_NAME_LENGTH,
      autocomplete: 'off',
      'data-change': 'team-name',
      'data-team': index,
      value: team.name,
    }),
  ));
}

function lobbyView(state) {
  return h('main', { class: 'view', 'data-key': 'lobby' },
    h('section', { class: 'panel center' },
      h('p', { class: 'label' }, 'Room code'),
      h('p', { class: 'big-code' }, roomCode),
      h('p', { class: 'hint' }, 'On the board device, open the Board page and enter this code.'),
    ),
    h('section', { class: 'panel' }, teamNameFields(state)),
    button('Start game', 'start-game', { class: 'btn btn-gold btn-big' }),
  );
}

function roundView(state) {
  const round = state.rounds[state.roundIndex];
  const roundContent = content.rounds[state.roundIndex];
  const isLast = state.roundIndex === state.rounds.length - 1;
  const awarded = round.awardedTo !== null;

  return h('main', { class: 'view', 'data-key': `round-${state.roundIndex}` },
    h('section', { class: 'panel' },
      h('p', { class: 'label' }, `Round ${state.roundIndex + 1} of ${state.rounds.length}${roundContent.name ? ` · ${roundContent.name}` : ''}`),
      h('p', { class: 'question' }, roundContent.question),
      button(
        round.questionShown ? 'Question is on the board · Hide' : 'Show question on board',
        'toggle-question',
        { class: `btn ${round.questionShown ? '' : 'btn-gold'}` },
      ),
    ),

    h('ol', { class: 'answers' }, roundContent.answers.map((answer, index) => (
      h('li', {},
        h('button', {
          type: 'button',
          class: `answer ${round.revealed[index] ? 'is-revealed' : ''}`,
          'data-action': 'reveal',
          'data-index': index,
          disabled: round.revealed[index],
        },
        h('span', { class: 'answer-number' }, index + 1),
        h('span', { class: 'answer-text' }, answer.text),
        h('span', { class: 'answer-points' }, answer.points),
        h('span', { class: 'answer-state' }, round.revealed[index] ? 'Shown' : 'Reveal')),
      )
    ))),

    h('section', { class: 'panel' },
      awarded
        ? h('p', { class: 'note' },
          `Bank of ${round.bank} awarded to ${state.teams[round.awardedTo].name}. Reveals now add no points.`)
        : [
          h('p', { class: 'label' }, `Award bank (${round.bank})`),
          h('div', { class: 'row' }, state.teams.map((team, index) => (
            button(team.name, 'award', { class: 'btn btn-gold', 'data-team': index })
          ))),
        ],
    ),

    h('div', { class: 'row' },
      button('‹ Previous', 'prev', { class: 'btn', disabled: state.roundIndex === 0 }),
      button('Next round ›', 'next', { class: 'btn', disabled: isLast }),
    ),
    isLast && h('section', { class: 'panel' },
      h('p', { class: 'label' }, 'Last round'),
      h('div', { class: 'row' },
        button('Start Fast Money', 'fast-money', { class: 'btn btn-gold' }),
        button('End game', 'end-game', { class: 'btn' }),
      ),
    ),
  );
}

function undoButton() {
  return button(`Undo${session.history.length ? ` (${session.history.length})` : ''}`, 'undo', {
    class: 'btn',
    disabled: session.history.length === 0,
  });
}

/**
 * The fixed bar at the bottom of the screen. During a round it carries the
 * controls the host reaches for mid-answer (Strike, Wrong X, Undo) plus the
 * strike count and bank, so none of them depend on where the page is scrolled.
 */
function bottomBar(state) {
  if (state.phase !== 'round') {
    return h('footer', { class: 'bottombar', 'data-key': 'bar' }, h('div', { class: 'bar-row' }, undoButton()));
  }
  const round = state.rounds[state.roundIndex];
  return h('footer', { class: 'bottombar', 'data-key': 'bar-round' },
    h('div', { class: 'bar-status' },
      h('p', { class: 'stat' }, 'Strikes ', h('strong', { class: 'strikes' },
        round.strikes === 0 ? '0' : '✕'.repeat(round.strikes))),
      button('Clear strikes', 'clear-strikes', { class: 'bar-link', disabled: round.strikes === 0 }),
      h('p', { class: 'stat' }, 'Bank ', h('strong', {}, round.bank)),
    ),
    h('div', { class: 'bar-row' },
      button('Strike', 'strike', { class: 'btn btn-red btn-strike', disabled: round.strikes >= MAX_STRIKES }),
      button('Wrong X', 'wrong', { class: 'btn', 'aria-label': 'Wrong: flash a single X without adding a strike' }),
      undoButton(),
    ),
  );
}

function fastMoneyQuestion(state, index) {
  const { player } = state.fastMoney;
  const entry = state.fastMoney.entries[player][index];
  const question = content.fastMoney[index];
  const points = fastMoneyPoints(content, index, entry.match);

  return h('section', { class: 'panel fm-question' },
    h('p', { class: 'question small' }, `${index + 1}. ${question.question}`),
    h('input', {
      type: 'text',
      class: 'fm-input',
      placeholder: 'Player’s answer',
      maxlength: MAX_ENTRY_LENGTH,
      autocomplete: 'off',
      autocapitalize: 'sentences',
      enterkeyhint: 'done',
      'aria-label': `Answer to question ${index + 1}`,
      'data-change': 'fm-text',
      'data-index': index,
      value: entry.text,
    }),
    h('select', {
      'aria-label': `Survey match for question ${index + 1}`,
      'data-change': 'fm-match',
      'data-index': index,
      value: entry.match === null ? '' : String(entry.match),
    },
    h('option', { value: '' }, 'Pick the matching survey answer…'),
    h('option', { value: String(NO_MATCH) }, 'No match (0)'),
    question.answers.map((answer, answerIndex) => (
      h('option', { value: String(answerIndex) }, `${answer.text} (${answer.points})`)
    ))),
    h('div', { class: 'row' },
      button(entry.textShown ? 'Answer shown' : 'Show answer', 'fm-show-text', {
        class: 'btn',
        'data-index': index,
        disabled: entry.textShown,
      }),
      button(entry.pointsShown ? `Points shown (${points})` : `Show points (${entry.match === null ? '?' : points})`,
        'fm-show-points', {
          class: 'btn btn-gold',
          'data-index': index,
          disabled: entry.pointsShown || !entry.textShown || entry.match === null,
        }),
    ),
  );
}

function fastMoneyView(state) {
  const { player, hideP1, timer } = state.fastMoney;
  const running = timer.endsAt !== null;
  const shownTotal = fastMoneyTotal(state, content, { shownOnly: true });

  return h('main', { class: 'view', 'data-key': `fm-${player}` },
    h('section', { class: 'panel' },
      h('p', { class: 'label' }, 'Fast Money'),
      h('div', { class: 'row' }, [0, 1].map((index) => (
        button(`Player ${index + 1} (${FAST_MONEY_SECONDS[index]}s)`, 'fm-player', {
          class: `btn ${player === index ? 'btn-gold' : ''}`,
          'data-player': index,
          'aria-pressed': String(player === index),
        })
      ))),
      h('div', { class: 'row spread' },
        h('p', { class: 'timer js-timer' }, formatSeconds(timerRemaining(timer, sync.now()))),
        h('div', { class: 'row grow' },
          button(running ? 'Pause' : 'Start timer', running ? 'fm-timer-pause' : 'fm-timer-start', {
            class: `btn ${running ? '' : 'btn-gold'}`,
          }),
          button('Reset', 'fm-timer-reset', { class: 'btn' }),
        ),
      ),
    ),

    Array.from({ length: FAST_MONEY_QUESTIONS }, (_, index) => fastMoneyQuestion(state, index)),

    h('section', { class: 'panel' },
      h('div', { class: 'row spread' },
        h('p', { class: 'stat' }, 'On board ', h('strong', {}, `${shownTotal} / ${FAST_MONEY_TARGET}`)),
        h('p', { class: 'stat' }, 'Entered ', h('strong', {}, fastMoneyTotal(state, content))),
      ),
      player === 1 && [
        button('Duplicate answer buzzer', 'fm-duplicate', { class: 'btn btn-red' }),
        button(hideP1 ? 'Player 1 answers hidden · Show' : 'Player 1 answers visible · Hide', 'fm-toggle-hide', {
          class: 'btn',
        }),
      ],
      button('End game', 'end-game', { class: 'btn' }),
    ),
  );
}

function finalView(state) {
  const winner = getWinner(state.teams);
  const fastMoney = fastMoneyTotal(state, content, { shownOnly: true });
  return h('main', { class: 'view', 'data-key': 'final' },
    h('section', { class: 'panel center' },
      h('p', { class: 'label' }, 'Final screen is on the board'),
      h('p', { class: 'big-code' }, winner === 'tie' ? 'It’s a tie' : `${state.teams[winner].name} win`),
      fastMoney > 0 && h('p', { class: 'stat' }, 'Fast Money ', h('strong', {}, fastMoney)),
      h('p', { class: 'hint' }, 'Undo goes back. The menu can jump to any round, start Fast Money or begin a new game.'),
    ),
  );
}

function menuSheet(state) {
  return h('div', { class: 'overlay' },
    h('div', { class: 'sheet', role: 'dialog', 'aria-label': 'Menu' },
      h('div', { class: 'row spread' }, h('h2', {}, 'Menu'), button('Close', 'menu-close', { class: 'btn btn-small' })),

      h('h3', {}, 'Teams'),
      teamNameFields(state),

      h('h3', {}, 'Adjust score'),
      state.teams.map((team, index) => h('div', { class: 'adjust' },
        h('span', { class: 'adjust-name' }, `${team.name}: ${team.score}`),
        button('−', 'adjust', { class: 'btn', 'data-team': index, 'data-sign': -1, 'aria-label': `Subtract from ${team.name}` }),
        h('input', {
          type: 'number',
          inputmode: 'numeric',
          min: 1,
          id: `adjust-${index}`,
          'aria-label': `Points to adjust for ${team.name}`,
          value: ui.adjustAmounts[index],
        }),
        button('+', 'adjust', { class: 'btn', 'data-team': index, 'data-sign': 1, 'aria-label': `Add to ${team.name}` }),
      )),

      h('h3', {}, 'Jump to round'),
      h('div', { class: 'round-list' }, content.rounds.map((round, index) => {
        const progress = state.rounds[index];
        const isCurrent = state.phase === 'round' && state.roundIndex === index;
        const tag = progress.awardedTo !== null ? ' ✓' : '';
        return button(`${index + 1}. ${round.question}${tag}`, 'goto', {
          class: `btn btn-left ${isCurrent ? 'btn-gold' : ''}`,
          'data-index': index,
          disabled: state.phase === 'lobby',
        });
      })),

      h('h3', {}, 'Game'),
      button('Start Fast Money', 'fast-money', {
        class: 'btn',
        disabled: state.phase !== 'round' && state.phase !== 'final',
      }),
      button('End game (final screen)', 'end-game', {
        class: 'btn',
        disabled: state.phase !== 'round' && state.phase !== 'fastMoney',
      }),
      button('Exit to start screen', 'exit', { class: 'btn btn-red' }),
      h('p', { class: 'hint' }, 'Exit keeps this game. New Game and Rejoin are on the start screen.'),
    ),
  );
}

function confirmSheet() {
  return h('div', { class: 'overlay overlay-center' },
    h('div', { class: 'confirm', role: 'alertdialog', 'aria-label': 'Confirm' },
      h('p', {}, ui.confirm.message),
      h('div', { class: 'row' },
        button('Cancel', 'confirm-no', { class: 'btn' }),
        button(ui.confirm.confirmLabel, 'confirm-yes', { class: 'btn btn-gold' }),
      ),
    ),
  );
}

function gameScreen() {
  const { state } = session;
  const views = { lobby: lobbyView, round: roundView, fastMoney: fastMoneyView, final: finalView };
  return [
    topBar(state),
    scoreStrip(state),
    ui.syncError && h('p', { class: 'alert' }, ui.syncError),
    views[state.phase](state),
    bottomBar(state),
    ui.menuOpen && menuSheet(state),
  ];
}

function render() {
  const inRound = ui.screen === 'game' && session?.state.phase === 'round';
  mount(root, h('div', { class: `host ${inRound ? 'has-play-bar' : ''}` },
    ui.screen === 'game' && session ? gameScreen() : startScreen(),
    ui.confirm && confirmSheet(),
  ));
}

// ---------------------------------------------------------------------------
// Input handling (delegated, because render replaces nodes freely)
// ---------------------------------------------------------------------------

function currentEntryText(index) {
  const input = root.querySelector(`input[data-change="fm-text"][data-index="${index}"]`);
  return input ? input.value : undefined;
}

const clickHandlers = {
  'new-game': () => {
    const stored = loadStored();
    if (!stored) {
      startNewGame();
      return;
    }
    askConfirm(
      `Start a new game? The game in room ${stored.roomCode} will be replaced and cannot be rejoined.`,
      'New Game',
      startNewGame,
    );
  },
  rejoin: () => {
    const stored = loadStored();
    if (stored) resume(stored);
    else render();
  },
  exit: () => {
    ui.screen = 'start';
    ui.menuOpen = false;
    render();
  },
  'menu-open': () => {
    ui.menuOpen = true;
    render();
  },
  'menu-close': () => {
    ui.menuOpen = false;
    render();
  },
  'confirm-no': () => {
    ui.confirm = null;
    render();
  },
  'confirm-yes': () => {
    const { onConfirm } = ui.confirm;
    ui.confirm = null;
    render();
    onConfirm();
  },

  undo: () => commit(undo(session)),
  'start-game': () => act({ type: 'START_GAME' }),
  'toggle-question': () => {
    const round = session.state.rounds[session.state.roundIndex];
    act({ type: 'SET_QUESTION_SHOWN', shown: !round.questionShown });
  },
  reveal: (data) => act({ type: 'REVEAL', index: Number(data.index) }),
  strike: () => act({ type: 'STRIKE' }),
  wrong: () => act({ type: 'WRONG' }),
  'clear-strikes': () => act({ type: 'CLEAR_STRIKES' }),
  award: (data) => {
    const team = Number(data.team);
    const { bank } = session.state.rounds[session.state.roundIndex];
    askConfirm(
      `Award ${bank} points to ${session.state.teams[team].name}? This locks the round.`,
      'Award',
      () => act({ type: 'AWARD', team }),
    );
  },
  prev: () => act({ type: 'PREV_ROUND' }),
  next: () => act({ type: 'NEXT_ROUND' }),
  goto: (data) => {
    ui.menuOpen = false;
    act({ type: 'GOTO_ROUND', index: Number(data.index) });
    render();
  },
  'fast-money': () => {
    ui.menuOpen = false;
    act({ type: 'START_FAST_MONEY' });
    render();
  },
  'end-game': () => {
    askConfirm('End the game and show the final screen on the board?', 'End game', () => {
      ui.menuOpen = false;
      act({ type: 'SHOW_FINAL' });
      render();
    });
  },
  adjust: (data) => {
    const team = Number(data.team);
    const input = root.querySelector(`#adjust-${team}`);
    const amount = Math.abs(Math.trunc(Number(input?.value)));
    if (!Number.isFinite(amount) || amount === 0) return;
    ui.adjustAmounts[team] = String(amount);
    act({ type: 'ADJUST_SCORE', team, delta: amount * Number(data.sign) });
  },

  'fm-player': (data) => act({ type: 'FM_SET_PLAYER', player: Number(data.player) }),
  'fm-timer-start': () => act({ type: 'FM_TIMER_START', now: sync.now() }),
  'fm-timer-pause': () => act({ type: 'FM_TIMER_PAUSE', now: sync.now() }),
  'fm-timer-reset': () => act({ type: 'FM_TIMER_RESET' }),
  'fm-show-text': (data) => {
    const index = Number(data.index);
    const { player } = session.state.fastMoney;
    // Save whatever is in the box first, in case the tap came before the
    // field reported its change.
    act({ type: 'FM_SET_ENTRY', player, index, text: currentEntryText(index) });
    act({ type: 'FM_REVEAL_TEXT', player, index });
  },
  'fm-show-points': (data) => {
    act({ type: 'FM_REVEAL_POINTS', player: session.state.fastMoney.player, index: Number(data.index) });
  },
  'fm-duplicate': () => act({ type: 'FM_DUPLICATE' }),
  'fm-toggle-hide': () => act({ type: 'FM_SET_HIDE_P1', hidden: !session.state.fastMoney.hideP1 }),
};

const changeHandlers = {
  'team-name': (data, value) => {
    act({ type: 'SET_TEAM_NAME', team: Number(data.team), name: value });
    // A rejected name (blank) leaves state untouched; redraw to restore the field.
    render();
  },
  'fm-text': (data, value) => {
    act({ type: 'FM_SET_ENTRY', player: session.state.fastMoney.player, index: Number(data.index), text: value });
  },
  'fm-match': (data, value) => {
    const index = Number(data.index);
    act({
      type: 'FM_SET_ENTRY',
      player: session.state.fastMoney.player,
      index,
      text: currentEntryText(index),
      match: value === '' ? null : Number(value),
    });
  },
};

root.addEventListener('click', (event) => {
  const target = event.target.closest('[data-action]');
  if (!target || target.disabled) return;
  requestWakeLock();
  clickHandlers[target.dataset.action]?.(target.dataset);
});

root.addEventListener('change', (event) => {
  const target = event.target.closest('[data-change]');
  if (!target) return;
  changeHandlers[target.dataset.change]?.(target.dataset, target.value);
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

function startTimerDisplay() {
  // The countdown is derived from the stored end timestamp, so it only needs
  // a cheap text update here: no state change and no network write per tick.
  setInterval(() => {
    if (!session) return;
    const { timer } = session.state.fastMoney;
    const text = formatSeconds(timerRemaining(timer, sync.now()));
    for (const element of root.querySelectorAll('.js-timer')) {
      if (element.textContent !== text) element.textContent = text;
      element.classList.toggle('is-up', timer.endsAt !== null && text === '0');
    }
  }, 200);
}

function boot() {
  const errors = validateContent(content);
  if (errors.length > 0) {
    renderContentErrors(errors);
    return;
  }
  document.title = `${content.title} · Host`;

  ready = sync.init();
  ready.then(
    () => sync.onConnectionChange((value) => {
      connected = value;
      render();
    }),
    (error) => {
      const message = `Could not connect: ${error.message}. Check the connection and reload.`;
      ui.startError = message;
      ui.syncError = message;
      render();
    },
  );

  // Restore before the network is ready so a reload mid-round shows the game
  // immediately; the queued publish goes out as soon as sync is up.
  const stored = loadStored();
  if (stored) resume(stored);
  else render();

  startTimerDisplay();
  requestWakeLock();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    // The lock is released whenever the page is hidden, and a write may have
    // been lost while the phone slept.
    requestWakeLock();
    publish();
  });
}

boot();
