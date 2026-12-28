// Pure game logic. No DOM, no network, no clock reads: anything time-based
// arrives inside the action (`action.now`). This keeps every rule unit-testable
// under `node --test` and lets the host persist/restore state as plain JSON.

export const MAX_STRIKES = 3;
export const MIN_ANSWERS = 3;
export const MAX_ANSWERS = 8;
export const FAST_MONEY_QUESTIONS = 5;
export const FAST_MONEY_TARGET = 200;
export const FAST_MONEY_SECONDS = [20, 25];
export const HISTORY_LIMIT = 30;
export const NO_MATCH = -1;
export const MAX_NAME_LENGTH = 24;
export const MAX_ENTRY_LENGTH = 40;
// No I or O: they are misread as 1 and 0 when shouted across a room.
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const ROOM_CODE_LENGTH = 4;

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isFilledString = (value) => typeof value === 'string' && value.trim().length > 0;
const isTeam = (value) => value === 0 || value === 1;

// ---------------------------------------------------------------------------
// Room codes
// ---------------------------------------------------------------------------

export function generateRoomCode(random = Math.random) {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    code += ROOM_CODE_ALPHABET[Math.floor(random() * ROOM_CODE_ALPHABET.length) % ROOM_CODE_ALPHABET.length];
  }
  return code;
}

/** Cleans typed input into a candidate room code; returns '' when it cannot be one. */
export function parseRoomCode(input) {
  const code = String(input ?? '').toUpperCase().replace(/[^A-Z]/g, '');
  const valid = code.length === ROOM_CODE_LENGTH && [...code].every((c) => ROOM_CODE_ALPHABET.includes(c));
  return valid ? code : '';
}

// ---------------------------------------------------------------------------
// Question file validation
// ---------------------------------------------------------------------------

function validateQuestion(entry, label, errors) {
  if (!isObject(entry)) {
    errors.push(`${label}: must be an object with "question" and "answers".`);
    return;
  }
  if (!isFilledString(entry.question)) {
    errors.push(`${label}: "question" must be non-empty text.`);
  }
  // Optional short label shown beside the round number on the board.
  if (entry.name !== undefined && !isFilledString(entry.name)) {
    errors.push(`${label}: "name" is optional, but when present it must be non-empty text.`);
  }
  if (!Array.isArray(entry.answers)) {
    errors.push(`${label}: "answers" must be a list.`);
    return;
  }
  if (entry.answers.length < MIN_ANSWERS || entry.answers.length > MAX_ANSWERS) {
    errors.push(`${label}: needs ${MIN_ANSWERS} to ${MAX_ANSWERS} answers (found ${entry.answers.length}).`);
  }
  let previousPoints = Infinity;
  entry.answers.forEach((answer, index) => {
    const answerLabel = `${label}, answer ${index + 1}`;
    if (!isObject(answer)) {
      errors.push(`${answerLabel}: must be an object with "text" and "points".`);
      return;
    }
    if (!isFilledString(answer.text)) {
      errors.push(`${answerLabel}: "text" must be non-empty text.`);
    }
    if (!Number.isInteger(answer.points) || answer.points <= 0) {
      errors.push(`${answerLabel}: "points" must be a whole number above 0.`);
      return;
    }
    if (answer.points > previousPoints) {
      errors.push(`${answerLabel}: answers must be listed highest points first.`);
    }
    previousPoints = answer.points;
  });
}

/** Returns a list of readable problems; an empty list means the file is usable. */
export function validateContent(content) {
  if (!isObject(content)) {
    return ['The questions file must export an object with "title", "rounds" and "fastMoney".'];
  }
  const errors = [];
  if (!isFilledString(content.title)) {
    errors.push('"title" must be non-empty text.');
  }
  if (!Array.isArray(content.rounds) || content.rounds.length === 0) {
    errors.push('"rounds" must be a list with at least one round.');
  } else {
    content.rounds.forEach((round, index) => validateQuestion(round, `Round ${index + 1}`, errors));
  }
  if (!Array.isArray(content.fastMoney) || content.fastMoney.length !== FAST_MONEY_QUESTIONS) {
    const found = Array.isArray(content.fastMoney) ? content.fastMoney.length : 0;
    errors.push(`"fastMoney" must contain exactly ${FAST_MONEY_QUESTIONS} questions (found ${found}).`);
  } else {
    content.fastMoney.forEach((entry, index) => validateQuestion(entry, `Fast Money question ${index + 1}`, errors));
  }
  return errors;
}

// ---------------------------------------------------------------------------
// State construction
// ---------------------------------------------------------------------------

function createTimer(player) {
  const durationMs = FAST_MONEY_SECONDS[player] * 1000;
  // endsAt is a wall-clock timestamp while running, null while stopped. Screens
  // count down locally from it, so a running timer costs zero extra writes.
  return { durationMs, remainingMs: durationMs, endsAt: null };
}

function createFastMoneyEntries() {
  return Array.from({ length: FAST_MONEY_QUESTIONS }, () => ({
    text: '',
    match: null, // null = not judged yet, NO_MATCH = judged as zero, else answer index
    textShown: false,
    pointsShown: false,
  }));
}

export function createInitialState(content) {
  return {
    phase: 'lobby', // lobby -> round -> fastMoney (optional) -> final
    teams: [
      { name: 'Team 1', score: 0 },
      { name: 'Team 2', score: 0 },
    ],
    roundIndex: 0,
    // Per-round progress is kept for every round so Previous/Jump never loses it.
    rounds: content.rounds.map((round) => ({
      questionShown: false,
      revealed: round.answers.map(() => false),
      strikes: 0,
      bank: 0,
      awardedTo: null,
    })),
    fastMoney: {
      player: 0,
      hideP1: false,
      entries: [createFastMoneyEntries(), createFastMoneyEntries()],
      timer: createTimer(0),
    },
    // Transient board effects (X flashes, duplicate buzzer) leave no trace in the
    // rest of the state, so they are announced by bumping this counter.
    event: { n: 0, type: null, count: 0 },
  };
}

/** True when a restored state still lines up with the questions file. */
export function isStateCompatible(state, content) {
  if (!isObject(state) || !Array.isArray(state.rounds) || !isObject(state.fastMoney) || !isObject(state.event)) {
    return false;
  }
  if (!['lobby', 'round', 'fastMoney', 'final'].includes(state.phase)) return false;
  if (!Array.isArray(state.teams) || state.teams.length !== 2) return false;
  if (state.rounds.length !== content.rounds.length) return false;
  if (!Number.isInteger(state.roundIndex) || !state.rounds[state.roundIndex]) return false;
  const roundsMatch = state.rounds.every(
    (round, index) => Array.isArray(round?.revealed) && round.revealed.length === content.rounds[index].answers.length,
  );
  const entries = state.fastMoney.entries;
  const entriesMatch = Array.isArray(entries)
    && entries.length === 2
    && entries.every((list) => Array.isArray(list) && list.length === FAST_MONEY_QUESTIONS);
  return roundsMatch && entriesMatch && isObject(state.fastMoney.timer);
}

// ---------------------------------------------------------------------------
// Selectors
// ---------------------------------------------------------------------------

export function timerRemaining(timer, now) {
  if (timer.endsAt === null) return timer.remainingMs;
  return Math.max(0, timer.endsAt - now);
}

/** Points a Fast Money entry is worth according to the survey. */
export function fastMoneyPoints(content, questionIndex, match) {
  if (match === null || match === NO_MATCH) return 0;
  return content.fastMoney[questionIndex]?.answers[match]?.points ?? 0;
}

/** Sum of Fast Money points. `shownOnly` limits it to what the room has seen. */
export function fastMoneyTotal(state, content, { shownOnly = false } = {}) {
  let total = 0;
  for (const list of state.fastMoney.entries) {
    list.forEach((entry, index) => {
      if (!shownOnly || entry.pointsShown) total += fastMoneyPoints(content, index, entry.match);
    });
  }
  return total;
}

/** 0 or 1 for the leading team, 'tie' when level. */
export function getWinner(teams) {
  if (teams[0].score === teams[1].score) return 'tie';
  return teams[0].score > teams[1].score ? 0 : 1;
}

// ---------------------------------------------------------------------------
// Reducer
// ---------------------------------------------------------------------------

function withEvent(state, type, count = 0) {
  return { ...state, event: { n: state.event.n + 1, type, count } };
}

function patchRound(state, patch) {
  const rounds = state.rounds.slice();
  rounds[state.roundIndex] = { ...rounds[state.roundIndex], ...patch };
  return { ...state, rounds };
}

function patchFastMoney(state, patch) {
  return { ...state, fastMoney: { ...state.fastMoney, ...patch } };
}

function patchEntry(state, player, index, patch) {
  const entries = state.fastMoney.entries.map((list) => list.slice());
  entries[player][index] = { ...entries[player][index], ...patch };
  return patchFastMoney(state, { entries });
}

function getEntry(state, action) {
  if (!isTeam(action.player)) return null;
  return state.fastMoney.entries[action.player][action.index] ?? null;
}

function reduceRound(state, action, content) {
  const round = state.rounds[state.roundIndex];
  const answers = content.rounds[state.roundIndex].answers;

  switch (action.type) {
    case 'SET_QUESTION_SHOWN': {
      const shown = Boolean(action.shown);
      return shown === round.questionShown ? state : patchRound(state, { questionShown: shown });
    }
    case 'REVEAL': {
      const answer = answers[action.index];
      if (!answer || round.revealed[action.index]) return state;
      const revealed = round.revealed.slice();
      revealed[action.index] = true;
      // Once the bank has been awarded, further reveals are just for the room.
      const bank = round.awardedTo === null ? round.bank + answer.points : round.bank;
      return patchRound(state, { revealed, bank });
    }
    case 'STRIKE': {
      const strikes = Math.min(MAX_STRIKES, round.strikes + 1);
      const next = strikes === round.strikes ? state : patchRound(state, { strikes });
      // Still flash at the cap so the host can re-show the three X marks.
      return withEvent(next, 'strike', strikes);
    }
    case 'WRONG':
      return withEvent(state, 'wrong', 1);
    case 'CLEAR_STRIKES':
      return round.strikes === 0 ? state : patchRound(state, { strikes: 0 });
    case 'AWARD': {
      if (!isTeam(action.team) || round.awardedTo !== null) return state;
      const teams = state.teams.map((team, index) => (
        index === action.team ? { ...team, score: team.score + round.bank } : team
      ));
      return patchRound({ ...state, teams }, { awardedTo: action.team });
    }
    case 'NEXT_ROUND':
      return state.roundIndex >= state.rounds.length - 1 ? state : { ...state, roundIndex: state.roundIndex + 1 };
    case 'PREV_ROUND':
      return state.roundIndex <= 0 ? state : { ...state, roundIndex: state.roundIndex - 1 };
    default:
      return state;
  }
}

function reduceFastMoney(state, action, content) {
  const { fastMoney } = state;
  const { timer } = fastMoney;

  switch (action.type) {
    case 'FM_SET_PLAYER': {
      if (!isTeam(action.player) || action.player === fastMoney.player) return state;
      // Player 2 must not see player 1's answers, so they hide by default.
      return patchFastMoney(state, {
        player: action.player,
        hideP1: action.player === 1,
        timer: createTimer(action.player),
      });
    }
    case 'FM_SET_ENTRY': {
      const entry = getEntry(state, action);
      if (!entry) return state;
      const patch = {};
      if (typeof action.text === 'string') {
        patch.text = action.text.trim().slice(0, MAX_ENTRY_LENGTH);
      }
      if (action.match !== undefined) {
        const answers = content.fastMoney[action.index].answers;
        const valid = action.match === null || action.match === NO_MATCH
          || (Number.isInteger(action.match) && action.match >= 0 && action.match < answers.length);
        if (!valid) return state;
        patch.match = action.match;
      }
      const changed = Object.keys(patch).some((key) => patch[key] !== entry[key]);
      return changed ? patchEntry(state, action.player, action.index, patch) : state;
    }
    case 'FM_REVEAL_TEXT': {
      const entry = getEntry(state, action);
      if (!entry || entry.textShown) return state;
      return patchEntry(state, action.player, action.index, { textShown: true });
    }
    case 'FM_REVEAL_POINTS': {
      const entry = getEntry(state, action);
      // Points only follow the answer text, and only once the host has judged it.
      if (!entry || entry.pointsShown || !entry.textShown || entry.match === null) return state;
      return patchEntry(state, action.player, action.index, { pointsShown: true });
    }
    case 'FM_SET_HIDE_P1': {
      const hidden = Boolean(action.hidden);
      return hidden === fastMoney.hideP1 ? state : patchFastMoney(state, { hideP1: hidden });
    }
    case 'FM_DUPLICATE':
      return withEvent(state, 'duplicate', 0);
    case 'FM_TIMER_START': {
      if (!Number.isFinite(action.now) || timer.endsAt !== null || timer.remainingMs <= 0) return state;
      return patchFastMoney(state, { timer: { ...timer, endsAt: action.now + timer.remainingMs } });
    }
    case 'FM_TIMER_PAUSE': {
      if (!Number.isFinite(action.now) || timer.endsAt === null) return state;
      return patchFastMoney(state, {
        timer: { ...timer, remainingMs: Math.max(0, timer.endsAt - action.now), endsAt: null },
      });
    }
    case 'FM_TIMER_RESET': {
      if (timer.endsAt === null && timer.remainingMs === timer.durationMs) return state;
      return patchFastMoney(state, { timer: { ...timer, remainingMs: timer.durationMs, endsAt: null } });
    }
    default:
      return state;
  }
}

/**
 * Returns the next state, or the SAME object when the action changes nothing.
 * Callers rely on that identity to avoid recording no-ops in the undo history.
 */
export function applyAction(state, action, content) {
  switch (action.type) {
    case 'SET_TEAM_NAME': {
      if (!isTeam(action.team) || typeof action.name !== 'string') return state;
      const name = action.name.trim().slice(0, MAX_NAME_LENGTH);
      if (!name || name === state.teams[action.team].name) return state;
      return { ...state, teams: state.teams.map((team, i) => (i === action.team ? { ...team, name } : team)) };
    }
    case 'ADJUST_SCORE': {
      if (!isTeam(action.team) || !Number.isInteger(action.delta)) return state;
      const current = state.teams[action.team].score;
      const score = Math.max(0, current + action.delta);
      if (score === current) return state;
      return { ...state, teams: state.teams.map((team, i) => (i === action.team ? { ...team, score } : team)) };
    }
    case 'START_GAME':
      return state.phase === 'lobby' ? { ...state, phase: 'round', roundIndex: 0 } : state;
    case 'GOTO_ROUND': {
      if (state.phase === 'lobby' || !state.rounds[action.index]) return state;
      if (state.phase === 'round' && state.roundIndex === action.index) return state;
      return { ...state, phase: 'round', roundIndex: action.index };
    }
    case 'START_FAST_MONEY': {
      const available = Array.isArray(content.fastMoney) && content.fastMoney.length === FAST_MONEY_QUESTIONS;
      if (!available || (state.phase !== 'round' && state.phase !== 'final')) return state;
      return { ...state, phase: 'fastMoney' };
    }
    case 'SHOW_FINAL':
      return state.phase === 'round' || state.phase === 'fastMoney' ? { ...state, phase: 'final' } : state;
    default:
      if (state.phase === 'round') return reduceRound(state, action, content);
      if (state.phase === 'fastMoney') return reduceFastMoney(state, action, content);
      return state;
  }
}

// ---------------------------------------------------------------------------
// Session = current state + undo history (host only)
// ---------------------------------------------------------------------------

export function createSession(content) {
  return { state: createInitialState(content), history: [] };
}

function onlyEventChanged(before, after) {
  return Object.keys(after).every((key) => key === 'event' || before[key] === after[key]);
}

export function dispatch(session, action, content) {
  const next = applyAction(session.state, action, content);
  if (next === session.state) return session;
  // A lone X flash or buzzer has nothing to revert; recording it would make
  // the next Undo tap appear to do nothing.
  if (onlyEventChanged(session.state, next)) return { ...session, state: next };
  return { state: next, history: [...session.history, session.state].slice(-HISTORY_LIMIT) };
}

export function undo(session) {
  if (session.history.length === 0) return session;
  const previous = session.history[session.history.length - 1];
  // Keep the event counter moving forward only, otherwise the board would see
  // an "old" number return and later replay a flash it has already shown.
  return {
    state: { ...previous, event: session.state.event },
    history: session.history.slice(0, -1),
  };
}

// ---------------------------------------------------------------------------
// Public state: the ONLY thing written to the room
// ---------------------------------------------------------------------------

/**
 * Builds the board-facing snapshot. Unrevealed answers are reduced to
 * `{ revealed: false }` so their text and points never leave the host device.
 */
export function toPublicState(state, content) {
  const round = state.rounds[state.roundIndex];
  const roundContent = content.rounds[state.roundIndex];
  const hasFastMoney = Array.isArray(content.fastMoney) && content.fastMoney.length === FAST_MONEY_QUESTIONS;

  return {
    v: 1,
    title: content.title,
    phase: state.phase,
    teams: state.teams.map((team) => ({ name: team.name, score: team.score })),
    roundIndex: state.roundIndex,
    roundCount: state.rounds.length,
    round: {
      // The name is a category label, not a spoiler, so it shows from the start.
      name: isFilledString(roundContent.name) ? roundContent.name.trim() : '',
      questionShown: round.questionShown,
      question: round.questionShown ? roundContent.question : '',
      answers: roundContent.answers.map((answer, index) => (
        round.revealed[index]
          ? { revealed: true, text: answer.text, points: answer.points }
          : { revealed: false }
      )),
      strikes: round.strikes,
      bank: round.bank,
      awardedTo: round.awardedTo,
    },
    fastMoney: {
      player: state.fastMoney.player,
      hideP1: state.fastMoney.hideP1,
      target: FAST_MONEY_TARGET,
      total: hasFastMoney ? fastMoneyTotal(state, content, { shownOnly: true }) : 0,
      entries: state.fastMoney.entries.map((list) => list.map((entry, index) => ({
        textShown: entry.textShown,
        text: entry.textShown ? entry.text : '',
        pointsShown: entry.pointsShown,
        points: entry.pointsShown ? fastMoneyPoints(content, index, entry.match) : 0,
      }))),
      timer: { ...state.fastMoney.timer },
    },
    winner: state.phase === 'final' ? getWinner(state.teams) : null,
    event: { ...state.event },
  };
}

// Firebase returns lists as objects when they have gaps, and omits empty lists.
function toList(value) {
  if (Array.isArray(value)) return Array.from(value);
  if (isObject(value)) {
    const list = [];
    for (const key of Object.keys(value)) {
      if (/^\d+$/.test(key)) list[Number(key)] = value[key];
    }
    return Array.from(list);
  }
  return [];
}

const toNumber = (value, fallback = 0) => (Number.isFinite(value) ? value : fallback);
const toText = (value, fallback = '') => (typeof value === 'string' ? value : fallback);

/**
 * Rebuilds a complete public state from whatever the transport delivered.
 * Firebase drops nulls and empty arrays, so every field gets a default here
 * and the board never has to guard against missing shapes.
 */
export function normalizePublicState(raw) {
  if (!isObject(raw)) return null;
  const round = isObject(raw.round) ? raw.round : {};
  const fastMoney = isObject(raw.fastMoney) ? raw.fastMoney : {};
  const timer = isObject(fastMoney.timer) ? fastMoney.timer : {};
  const event = isObject(raw.event) ? raw.event : {};
  const teams = toList(raw.teams);
  const entries = toList(fastMoney.entries);
  const phase = ['lobby', 'round', 'fastMoney', 'final'].includes(raw.phase) ? raw.phase : 'lobby';
  const durationMs = toNumber(timer.durationMs, FAST_MONEY_SECONDS[0] * 1000);

  return {
    v: toNumber(raw.v, 1),
    title: toText(raw.title),
    phase,
    teams: [0, 1].map((index) => ({
      name: toText(teams[index]?.name, `Team ${index + 1}`),
      score: toNumber(teams[index]?.score),
    })),
    roundIndex: toNumber(raw.roundIndex),
    roundCount: toNumber(raw.roundCount),
    round: {
      name: toText(round.name),
      questionShown: round.questionShown === true,
      question: toText(round.question),
      answers: toList(round.answers).map((answer) => (
        answer?.revealed === true
          ? { revealed: true, text: toText(answer.text), points: toNumber(answer.points) }
          : { revealed: false }
      )),
      strikes: Math.min(MAX_STRIKES, Math.max(0, toNumber(round.strikes))),
      bank: toNumber(round.bank),
      awardedTo: isTeam(round.awardedTo) ? round.awardedTo : null,
    },
    fastMoney: {
      player: fastMoney.player === 1 ? 1 : 0,
      hideP1: fastMoney.hideP1 === true,
      target: toNumber(fastMoney.target, FAST_MONEY_TARGET),
      total: toNumber(fastMoney.total),
      entries: [0, 1].map((player) => {
        const list = toList(entries[player]);
        return Array.from({ length: FAST_MONEY_QUESTIONS }, (_, index) => ({
          textShown: list[index]?.textShown === true,
          text: toText(list[index]?.text),
          pointsShown: list[index]?.pointsShown === true,
          points: toNumber(list[index]?.points),
        }));
      }),
      timer: {
        durationMs,
        remainingMs: toNumber(timer.remainingMs, durationMs),
        endsAt: Number.isFinite(timer.endsAt) ? timer.endsAt : null,
      },
    },
    winner: isTeam(raw.winner) || raw.winner === 'tie' ? raw.winner : null,
    event: {
      n: toNumber(event.n),
      type: typeof event.type === 'string' ? event.type : null,
      count: toNumber(event.count),
    },
  };
}

// ---------------------------------------------------------------------------
// Board effects: what should flash or sound when the public state changes
// ---------------------------------------------------------------------------

/**
 * Compares two public states and lists the effects the board should play.
 * With no previous state (fresh load, refresh, late join) nothing is returned,
 * so a board never replays sounds for things that happened before it arrived.
 */
export function diffPublicState(previous, next) {
  if (!previous || !next) return [];
  const effects = [];

  if (next.event.n > previous.event.n && next.event.type) {
    effects.push({ type: next.event.type, count: next.event.count });
  }

  const sameRound = previous.phase === 'round' && next.phase === 'round' && previous.roundIndex === next.roundIndex;
  if (sameRound) {
    next.round.answers.forEach((answer, index) => {
      if (answer.revealed && !previous.round.answers[index]?.revealed) {
        effects.push({ type: 'reveal', index });
      }
    });
    if (previous.round.awardedTo === null && next.round.awardedTo !== null) {
      effects.push({ type: 'award', team: next.round.awardedTo });
    }
  }

  if (previous.phase === 'fastMoney' && next.phase === 'fastMoney') {
    next.fastMoney.entries.forEach((list, player) => {
      list.forEach((entry, index) => {
        const before = previous.fastMoney.entries[player][index];
        if (entry.textShown && !before.textShown) effects.push({ type: 'fmText', player, index });
        if (entry.pointsShown && !before.pointsShown) {
          effects.push({ type: 'fmPoints', player, index, points: entry.points });
        }
      });
    });
    const { target } = next.fastMoney;
    if (previous.fastMoney.total < target && next.fastMoney.total >= target) {
      effects.push({ type: 'fmWin' });
    }
  }

  return effects;
}
