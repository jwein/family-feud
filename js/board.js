// Board display. Read-only: it subscribes to a room, draws whatever public
// state arrives, and works out sounds and flashes by comparing each new state
// with the one before it. It never sees hidden answers, because the host never
// writes them to the room.

import { diffPublicState, parseRoomCode, timerRemaining, ROOM_CODE_LENGTH } from './game.js';
import { createSync } from './sync.js';
import { h, mount } from './dom.js';
import * as sounds from './sounds.js';

const root = document.getElementById('app');
const effectsLayer = document.getElementById('effects');
const sync = createSync();

const FLASH_MS = 1500;
const TICK_FROM_SECONDS = 5;

let roomCode = null;
let publicState = null;
let connected = true;
let unsubscribe = null;

// View-only state.
const ui = {
  soundPrompt: true,
  joining: false,
  joinError: '',
  roomMissing: false,
};

// ---------------------------------------------------------------------------
// Joining
// ---------------------------------------------------------------------------

function handleRoomState(nextState) {
  if (!nextState) {
    ui.roomMissing = true;
    render();
    return;
  }
  ui.roomMissing = false;
  // On the first snapshot `publicState` is null, so the diff is empty: a board
  // that refreshes or joins late shows the current state without replaying it.
  const effects = diffPublicState(publicState, nextState);
  publicState = nextState;
  render();
  effects.forEach(playEffect);
}

async function join(input) {
  const code = parseRoomCode(input);
  if (!code) {
    ui.joinError = `Enter the ${ROOM_CODE_LENGTH}-letter code shown on the host’s phone.`;
    render();
    return;
  }
  ui.joining = true;
  ui.joinError = '';
  render();
  try {
    if (await sync.roomExists(code)) {
      roomCode = code;
      // Put the code in the address so a refresh rejoins without typing.
      const url = new URL(window.location.href);
      url.searchParams.set('room', code);
      window.history.replaceState(null, '', url);
      unsubscribe?.();
      unsubscribe = sync.subscribeRoom(code, handleRoomState);
    } else {
      ui.joinError = `No game found with code ${code}. Check the code and try again.`;
    }
  } catch (error) {
    ui.joinError = `Could not reach the game: ${error.message}`;
  }
  ui.joining = false;
  render();
}

// ---------------------------------------------------------------------------
// Effects: sounds and flashes
// ---------------------------------------------------------------------------

let flashTimeout = null;

/** Shows large marks over the whole board for a moment (strike X marks). */
function flash(marks, caption = '') {
  clearTimeout(flashTimeout);
  const overlay = h('div', { class: 'flash' },
    h('div', { class: 'flash-marks' }, marks.map((mark) => h('span', { class: 'flash-mark' }, mark))),
    caption && h('p', { class: 'flash-caption' }, caption),
  );
  effectsLayer.replaceChildren(overlay);
  flashTimeout = setTimeout(() => effectsLayer.replaceChildren(), FLASH_MS);
}

function playEffect(effect) {
  switch (effect.type) {
    case 'reveal':
      sounds.ding();
      break;
    case 'strike':
    case 'wrong':
      flash(Array(Math.max(1, effect.count)).fill('✕'));
      sounds.buzzer();
      break;
    case 'duplicate':
      flash(['✕'], 'Already said');
      sounds.buzzer();
      break;
    case 'award':
      sounds.fanfare();
      break;
    case 'fmText':
      sounds.blip();
      break;
    case 'fmPoints':
      if (effect.points > 0) sounds.ding();
      else sounds.buzzer();
      break;
    case 'fmWin':
      // Let the ding for the winning points land before the celebration.
      setTimeout(sounds.win, 500);
      break;
    default:
      break;
  }
}

// ---------------------------------------------------------------------------
// Fast Money countdown (local, driven by the end timestamp in the state)
// ---------------------------------------------------------------------------

let lastSecond = null;

const secondsLeft = (timer) => Math.ceil(timerRemaining(timer, sync.now()) / 1000);

function updateCountdown() {
  if (publicState?.phase !== 'fastMoney') {
    lastSecond = null;
    return;
  }
  const { timer } = publicState.fastMoney;
  const seconds = secondsLeft(timer);
  const element = document.getElementById('timer');
  if (element) {
    if (element.textContent !== String(seconds)) element.textContent = String(seconds);
    element.classList.toggle('is-urgent', timer.endsAt !== null && seconds <= TICK_FROM_SECONDS);
  }

  const running = timer.endsAt !== null;
  // Only a second this board actually watched tick over makes a sound, so
  // joining after the clock ran out stays quiet.
  if (running && lastSecond !== null && seconds < lastSecond) {
    if (seconds === 0) sounds.timeUp();
    else if (seconds <= TICK_FROM_SECONDS) sounds.tick();
  }
  lastSecond = running ? seconds : null;
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

const button = (label, action, props = {}) => h('button', { type: 'button', 'data-action': action, ...props }, label);

function joinView() {
  return h('main', { class: 'screen join', 'data-key': 'join' },
    h('h1', { class: 'logo' }, 'Join the game'),
    h('form', { class: 'join-form', 'data-submit': 'join', autocomplete: 'off' },
      h('label', { for: 'code' }, 'Room code from the host’s phone'),
      h('input', {
        id: 'code',
        name: 'code',
        type: 'text',
        maxlength: ROOM_CODE_LENGTH,
        autocapitalize: 'characters',
        autocorrect: 'off',
        spellcheck: 'false',
        placeholder: 'ABCD',
        'aria-label': 'Room code',
      }),
      h('button', { type: 'submit', class: 'join-button', disabled: ui.joining }, ui.joining ? 'Joining…' : 'Join'),
    ),
    ui.joinError && h('p', { class: 'join-error', role: 'alert' }, ui.joinError),
  );
}

function waitingView() {
  return h('main', { class: 'screen', 'data-key': 'waiting' },
    h('p', { class: 'room-code' }, roomCode),
    h('p', { class: 'tagline' }, ui.roomMissing ? 'Waiting for the host’s game…' : 'Connecting…'),
  );
}

function lobbyView(state) {
  return h('main', { class: 'screen lobby', 'data-key': 'lobby' },
    h('h1', { class: 'logo' }, state.title),
    h('p', { class: 'versus' },
      h('span', {}, state.teams[0].name), h('span', { class: 'versus-mark' }, 'vs'), h('span', {}, state.teams[1].name)),
    h('p', { class: 'room-label' }, 'Room code'),
    h('p', { class: 'room-code' }, roomCode),
    h('p', { class: 'tagline' }, 'Waiting for the host to start the game'),
  );
}

function teamBox(state, index) {
  const team = state.teams[index];
  const justAwarded = state.phase === 'round' && state.round.awardedTo === index;
  return h('div', { class: `team ${justAwarded ? 'is-awarded' : ''}` },
    h('p', { class: 'team-name' }, team.name),
    h('p', { class: 'team-score' }, team.score),
  );
}

function tile(answer, index) {
  return h('div', { class: `tile ${answer.revealed ? 'is-revealed' : ''}` },
    h('div', { class: 'tile-inner' },
      h('div', { class: 'tile-face tile-front' }, h('span', { class: 'tile-number' }, index + 1)),
      h('div', { class: 'tile-face tile-back' },
        h('span', { class: 'tile-text' }, answer.revealed ? answer.text : ''),
        h('span', { class: 'tile-points' }, answer.revealed ? answer.points : ''),
      ),
    ),
  );
}

function roundView(state) {
  const { round } = state;
  const count = round.answers.length;
  // Up to four answers sit in one column; more fill two columns top to bottom,
  // the way a survey board reads.
  const columns = count <= 4 ? 1 : 2;
  const rows = Math.ceil(count / columns);

  return h('main', { class: 'screen round', 'data-key': 'round' },
    h('header', { class: 'top' },
      teamBox(state, 0),
      h('div', { class: 'center' },
        h('p', { class: 'title' }, state.title),
        h('p', { class: 'round-label' }, `Round ${state.roundIndex + 1}`),
        // Always rendered (and hidden by CSS when empty) so the siblings keep
        // their positions when the view is patched between rounds.
        h('p', { class: 'round-name' }, round.name || null),
        h('p', { class: 'bank' }, round.bank),
      ),
      teamBox(state, 1),
    ),
    h('p', { class: `question ${round.questionShown ? '' : 'is-hidden'}` }, round.question),
    h('div', {
      class: `tiles tiles-${columns}`,
      style: `--rows: ${rows}`,
      // Another round is another set of tiles: swap them outright rather than
      // flipping the old ones back.
      'data-key': `tiles-${state.roundIndex}`,
    }, round.answers.map(tile)),
    h('div', { class: 'strikes', 'aria-label': `${round.strikes} strikes` },
      [0, 1, 2].map((index) => h('span', { class: `strike ${index < round.strikes ? 'is-on' : ''}` }, '✕'))),
  );
}

function fastMoneyColumn(state, player) {
  const masked = player === 0 && state.fastMoney.hideP1;
  return h('div', { class: `fm-column ${masked ? 'is-masked' : ''}` },
    state.fastMoney.entries[player].map((entry) => h('div', { class: 'fm-row' },
      h('span', { class: `fm-text ${entry.textShown && !masked ? 'is-shown' : ''}` },
        entry.textShown && !masked ? (entry.text || '—') : ''),
      h('span', { class: `fm-points ${entry.pointsShown && !masked ? 'is-shown' : ''}` },
        entry.pointsShown && !masked ? entry.points : ''),
    )),
  );
}

function fastMoneyView(state) {
  const { total, target, timer } = state.fastMoney;
  const won = total >= target;
  return h('main', { class: 'screen fast-money', 'data-key': 'fastMoney' },
    h('header', { class: 'fm-header' },
      h('p', { class: 'title' }, state.title),
      h('h1', { class: 'fm-title' }, 'Fast Money'),
    ),
    h('div', { class: 'fm-grid' }, fastMoneyColumn(state, 0), fastMoneyColumn(state, 1)),
    h('footer', { class: 'fm-footer' },
      h('div', { class: 'fm-stat' }, h('p', { class: 'fm-stat-label' }, 'Time'), h('p', { class: 'fm-stat-value', id: 'timer' }, secondsLeft(timer))),
      h('div', { class: `fm-stat fm-total ${won ? 'is-won' : ''}` },
        h('p', { class: 'fm-stat-label' }, 'Total'), h('p', { class: 'fm-stat-value' }, total)),
      h('div', { class: 'fm-stat' }, h('p', { class: 'fm-stat-label' }, 'Target'), h('p', { class: 'fm-stat-value' }, target)),
    ),
    won && h('p', { class: 'win-banner', role: 'status' }, `${target} points! Winner!`),
  );
}

function finalView(state) {
  const tie = state.winner === 'tie' || state.winner === null;
  return h('main', { class: 'screen final', 'data-key': 'final' },
    h('p', { class: 'title' }, state.title),
    h('p', { class: 'final-label' }, tie ? 'Final score' : 'Winner'),
    h('h1', { class: 'logo' }, tie ? 'It’s a tie!' : state.teams[state.winner].name),
    h('div', { class: 'final-scores' }, state.teams.map((team, index) => (
      h('div', { class: `team ${state.winner === index ? 'is-awarded' : ''}` },
        h('p', { class: 'team-name' }, team.name),
        h('p', { class: 'team-score' }, team.score))
    ))),
  );
}

function controls() {
  const canFullscreen = Boolean(document.documentElement.requestFullscreen ?? document.documentElement.webkitRequestFullscreen);
  return h('div', { class: 'controls' },
    !connected && h('span', { class: 'badge badge-bad', role: 'status' }, 'Offline · reconnecting'),
    sync.mode === 'local' && h('span', { class: 'badge' }, 'Local test mode'),
    button(sounds.isMuted() ? 'Unmute' : 'Mute', 'mute', { class: 'control', 'aria-pressed': String(sounds.isMuted()) }),
    canFullscreen && button('Fullscreen', 'fullscreen', { class: 'control' }),
  );
}

function soundPrompt() {
  return h('button', { type: 'button', class: 'sound-prompt', 'data-action': 'enable-sound' },
    h('span', { class: 'sound-prompt-title' }, 'Tap to enable sound'),
    h('span', { class: 'sound-prompt-hint' }, 'Browsers keep pages silent until someone taps.'),
  );
}

function currentView() {
  if (!roomCode) return joinView();
  if (!publicState) return waitingView();
  const views = { lobby: lobbyView, round: roundView, fastMoney: fastMoneyView, final: finalView };
  return views[publicState.phase](publicState);
}

function render() {
  if (publicState?.title) document.title = `${publicState.title} · Board`;
  mount(root, h('div', { class: 'board' }, currentView(), controls(), ui.soundPrompt && soundPrompt()));
}

// ---------------------------------------------------------------------------
// Input handling
// ---------------------------------------------------------------------------

function toggleFullscreen() {
  const element = document.documentElement;
  const active = document.fullscreenElement ?? document.webkitFullscreenElement;
  const request = element.requestFullscreen ?? element.webkitRequestFullscreen;
  const exit = document.exitFullscreen ?? document.webkitExitFullscreen;
  // Safari's prefixed versions return nothing rather than a promise.
  const result = active ? exit?.call(document) : request?.call(element);
  result?.catch?.(() => {});
}

const clickHandlers = {
  'enable-sound': () => {
    sounds.unlock();
    ui.soundPrompt = false;
    render();
  },
  mute: () => {
    sounds.setMuted(!sounds.isMuted());
    render();
  },
  fullscreen: toggleFullscreen,
};

root.addEventListener('click', (event) => {
  const target = event.target.closest('[data-action]');
  if (target) clickHandlers[target.dataset.action]?.();
});

root.addEventListener('submit', (event) => {
  event.preventDefault();
  if (event.target.dataset.submit === 'join') join(event.target.elements.code.value);
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

async function boot() {
  render();
  setInterval(updateCountdown, 100);

  try {
    await sync.init();
  } catch (error) {
    ui.joinError = `Could not connect: ${error.message}. Check the connection and reload.`;
    render();
    return;
  }
  sync.onConnectionChange((value) => {
    connected = value;
    render();
  });

  const requested = new URLSearchParams(window.location.search).get('room');
  if (requested) join(requested);
}

boot();
