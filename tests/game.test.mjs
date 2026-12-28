import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import realContent from '../data/questions.js';
import {
  FAST_MONEY_TARGET,
  HISTORY_LIMIT,
  NO_MATCH,
  ROOM_CODE_ALPHABET,
  applyAction,
  createInitialState,
  createSession,
  diffPublicState,
  dispatch,
  fastMoneyTotal,
  generateRoomCode,
  getWinner,
  isStateCompatible,
  normalizePublicState,
  parseRoomCode,
  timerRemaining,
  toPublicState,
  undo,
  validateContent,
} from '../js/game.js';

// Small fixed content so expected numbers are obvious in the assertions.
const question = (label, points) => ({
  question: `${label}?`,
  answers: points.map((value, index) => ({ text: `${label} answer ${index + 1}`, points: value })),
});

const content = {
  title: 'Test Feud',
  rounds: [question('R1', [40, 30, 20, 10]), question('R2', [50, 25, 15]), question('R3', [35, 25, 20, 10, 5])],
  fastMoney: [
    question('F1', [60, 30, 10]),
    question('F2', [55, 25, 20]),
    question('F3', [50, 30, 20]),
    question('F4', [45, 35, 20]),
    question('F5', [40, 35, 25]),
  ],
};

/** Runs actions through the session reducer, exactly as the host page does. */
function play(actions, session = createSession(content)) {
  return actions.reduce((current, action) => dispatch(current, action, content), session);
}

const started = () => play([{ type: 'START_GAME' }]);
const inFastMoney = () => play([{ type: 'START_GAME' }, { type: 'START_FAST_MONEY' }]);
const currentRound = (session) => session.state.rounds[session.state.roundIndex];

describe('validateContent', () => {
  test('accepts the shipped questions file and the fixture', () => {
    assert.deepEqual(validateContent(realContent), []);
    assert.deepEqual(validateContent(content), []);
  });

  test('shipped sample has 6 rounds of 4 to 8 answers and 5 fast money questions', () => {
    assert.equal(realContent.rounds.length, 6);
    assert.equal(realContent.fastMoney.length, 5);
    for (const round of realContent.rounds) {
      assert.ok(round.answers.length >= 4 && round.answers.length <= 8);
    }
  });

  test('rejects a non-object export', () => {
    assert.equal(validateContent(null).length, 1);
    assert.equal(validateContent([]).length, 1);
  });

  test('names the bad entry in each error', () => {
    const broken = structuredClone(content);
    broken.title = '  ';
    broken.rounds[1].question = '';
    broken.rounds[0].answers[2].points = 'lots';
    broken.rounds[2].answers[0].text = '';
    const errors = validateContent(broken);
    assert.ok(errors.some((e) => e.includes('"title"')));
    assert.ok(errors.some((e) => e.startsWith('Round 2:') && e.includes('"question"')));
    assert.ok(errors.some((e) => e.startsWith('Round 1, answer 3:') && e.includes('"points"')));
    assert.ok(errors.some((e) => e.startsWith('Round 3, answer 1:') && e.includes('"text"')));
  });

  test('enforces 3 to 8 answers', () => {
    const tooFew = structuredClone(content);
    tooFew.rounds[0].answers.length = 2;
    assert.ok(validateContent(tooFew).some((e) => e.startsWith('Round 1:') && e.includes('found 2')));

    const tooMany = structuredClone(content);
    tooMany.rounds[0] = question('Big', [9, 8, 7, 6, 5, 4, 3, 2, 1]);
    assert.ok(validateContent(tooMany).some((e) => e.startsWith('Round 1:') && e.includes('found 9')));
  });

  test('requires highest points first', () => {
    const unordered = structuredClone(content);
    unordered.rounds[0].answers[1].points = 99;
    assert.ok(validateContent(unordered).some((e) => e.startsWith('Round 1, answer 2:') && e.includes('highest')));
  });

  test('requires exactly 5 fast money questions and validates each', () => {
    const short = structuredClone(content);
    short.fastMoney.pop();
    assert.ok(validateContent(short).some((e) => e.includes('exactly 5') && e.includes('found 4')));

    const bad = structuredClone(content);
    bad.fastMoney[3].answers[0].points = 0;
    assert.ok(validateContent(bad).some((e) => e.startsWith('Fast Money question 4, answer 1:')));
  });

  test('requires at least one round', () => {
    assert.ok(validateContent({ ...content, rounds: [] }).some((e) => e.includes('"rounds"')));
  });
});

describe('room codes', () => {
  test('generates 4 letters without I or O', () => {
    for (let i = 0; i < 200; i += 1) {
      const code = generateRoomCode();
      assert.match(code, /^[A-HJ-NP-Z]{4}$/);
    }
    assert.ok(!ROOM_CODE_ALPHABET.includes('I') && !ROOM_CODE_ALPHABET.includes('O'));
    assert.equal(generateRoomCode(() => 0), 'AAAA');
    assert.equal(generateRoomCode(() => 0.999999), 'ZZZZ');
  });

  test('parses typed codes', () => {
    assert.equal(parseRoomCode(' ab-cd '), 'ABCD');
    assert.equal(parseRoomCode('ABC'), '');
    assert.equal(parseRoomCode('ABCO'), '');
    assert.equal(parseRoomCode(null), '');
  });
});

describe('main rounds', () => {
  test('starts in the lobby and ignores round actions until the game starts', () => {
    const session = play([{ type: 'REVEAL', index: 0 }, { type: 'STRIKE' }]);
    assert.equal(session.state.phase, 'lobby');
    assert.equal(session.history.length, 0);
    assert.equal(started().state.phase, 'round');
  });

  test('reveal adds the answer points to the bank once', () => {
    const session = play([{ type: 'REVEAL', index: 0 }, { type: 'REVEAL', index: 2 }, { type: 'REVEAL', index: 0 }], started());
    assert.deepEqual(currentRound(session).revealed, [true, false, true, false]);
    assert.equal(currentRound(session).bank, 60);
    assert.deepEqual(session.state.teams.map((t) => t.score), [0, 0]);
  });

  test('reveal ignores an index that does not exist', () => {
    const before = started();
    assert.equal(play([{ type: 'REVEAL', index: 9 }], before), before);
  });

  test('strikes cap at 3 and each one raises a board event', () => {
    const session = play(Array(5).fill({ type: 'STRIKE' }), started());
    assert.equal(currentRound(session).strikes, 3);
    assert.deepEqual(session.state.event, { n: 5, type: 'strike', count: 3 });
    // The two extra taps only re-flash, so they leave nothing to undo.
    assert.equal(session.history.length, 4);
  });

  test('wrong flashes a single X without changing strikes or history', () => {
    const before = play([{ type: 'STRIKE' }], started());
    const after = play([{ type: 'WRONG' }], before);
    assert.equal(currentRound(after).strikes, 1);
    assert.deepEqual(after.state.event, { n: 2, type: 'wrong', count: 1 });
    assert.equal(after.history.length, before.history.length);
  });

  test('clear strikes resets the count', () => {
    const session = play([{ type: 'STRIKE' }, { type: 'STRIKE' }, { type: 'CLEAR_STRIKES' }], started());
    assert.equal(currentRound(session).strikes, 0);
  });

  test('award adds the bank to the chosen team and locks the round', () => {
    const session = play([
      { type: 'REVEAL', index: 0 },
      { type: 'REVEAL', index: 1 },
      { type: 'AWARD', team: 1 },
      { type: 'AWARD', team: 0 },
      { type: 'AWARD', team: 1 },
    ], started());
    assert.deepEqual(session.state.teams.map((t) => t.score), [0, 70]);
    assert.equal(currentRound(session).awardedTo, 1);
  });

  test('reveals after the award add no points anywhere', () => {
    const session = play([
      { type: 'REVEAL', index: 0 },
      { type: 'AWARD', team: 0 },
      { type: 'REVEAL', index: 1 },
      { type: 'REVEAL', index: 3 },
    ], started());
    assert.deepEqual(currentRound(session).revealed, [true, true, false, true]);
    assert.equal(currentRound(session).bank, 40);
    assert.deepEqual(session.state.teams.map((t) => t.score), [40, 0]);
  });

  test('question visibility is host controlled', () => {
    const session = play([{ type: 'SET_QUESTION_SHOWN', shown: true }], started());
    assert.equal(currentRound(session).questionShown, true);
    assert.equal(toPublicState(session.state, content).round.question, 'R1?');
    assert.equal(toPublicState(started().state, content).round.question, '');
  });

  test('navigation keeps each round independent and stays in range', () => {
    let session = play([{ type: 'REVEAL', index: 0 }, { type: 'STRIKE' }, { type: 'NEXT_ROUND' }], started());
    assert.equal(session.state.roundIndex, 1);
    assert.equal(currentRound(session).bank, 0);
    assert.equal(currentRound(session).strikes, 0);

    session = play([{ type: 'PREV_ROUND' }, { type: 'PREV_ROUND' }], session);
    assert.equal(session.state.roundIndex, 0);
    assert.equal(currentRound(session).bank, 40);
    assert.equal(currentRound(session).strikes, 1);

    session = play([{ type: 'GOTO_ROUND', index: 2 }, { type: 'NEXT_ROUND' }, { type: 'GOTO_ROUND', index: 7 }], session);
    assert.equal(session.state.roundIndex, 2);
  });

  test('scores can be adjusted manually and never go below zero', () => {
    const session = play([
      { type: 'ADJUST_SCORE', team: 0, delta: 15 },
      { type: 'ADJUST_SCORE', team: 1, delta: -5 },
      { type: 'ADJUST_SCORE', team: 0, delta: -100 },
      { type: 'ADJUST_SCORE', team: 1, delta: 1.5 },
    ], started());
    assert.deepEqual(session.state.teams.map((t) => t.score), [0, 0]);
    assert.equal(play([{ type: 'ADJUST_SCORE', team: 1, delta: 7 }], session).state.teams[1].score, 7);
  });

  test('team names are trimmed, capped and never blank', () => {
    const session = play([
      { type: 'SET_TEAM_NAME', team: 0, name: '  The Quizzards  ' },
      { type: 'SET_TEAM_NAME', team: 1, name: '   ' },
      { type: 'SET_TEAM_NAME', team: 1, name: 'x'.repeat(60) },
    ]);
    assert.equal(session.state.teams[0].name, 'The Quizzards');
    assert.equal(session.state.teams[1].name.length, 24);
  });

  test('final screen reports the winner or a tie', () => {
    const session = play([{ type: 'REVEAL', index: 0 }, { type: 'AWARD', team: 1 }, { type: 'SHOW_FINAL' }], started());
    assert.equal(session.state.phase, 'final');
    assert.equal(toPublicState(session.state, content).winner, 1);
    assert.equal(toPublicState(started().state, content).winner, null);
    assert.equal(getWinner([{ score: 5 }, { score: 5 }]), 'tie');
    assert.equal(getWinner([{ score: 9 }, { score: 5 }]), 0);
  });

  test('reducer never mutates the state it is given', () => {
    const state = Object.freeze(createInitialState(content));
    const frozen = JSON.stringify(state);
    const next = applyAction(applyAction(state, { type: 'START_GAME' }, content), { type: 'REVEAL', index: 0 }, content);
    assert.notEqual(next, state);
    assert.equal(JSON.stringify(state), frozen);
  });
});

describe('undo', () => {
  test('restores the prior state including scores', () => {
    const beforeAward = play([{ type: 'REVEAL', index: 0 }, { type: 'REVEAL', index: 1 }, { type: 'STRIKE' }], started());
    const awarded = play([{ type: 'AWARD', team: 0 }], beforeAward);
    assert.equal(awarded.state.teams[0].score, 70);

    const undone = undo(awarded);
    assert.equal(undone.state.teams[0].score, 0);
    assert.equal(currentRound(undone).awardedTo, null);
    assert.equal(currentRound(undone).bank, 70);
    assert.deepEqual({ ...undone.state, event: null }, { ...beforeAward.state, event: null });
    assert.equal(undone.history.length, beforeAward.history.length);
  });

  test('walks back step by step to the lobby', () => {
    let session = play([{ type: 'REVEAL', index: 0 }, { type: 'NEXT_ROUND' }, { type: 'ADJUST_SCORE', team: 1, delta: 10 }], started());
    session = undo(session);
    assert.equal(session.state.teams[1].score, 0);
    session = undo(session);
    assert.equal(session.state.roundIndex, 0);
    session = undo(session);
    assert.equal(currentRound(session).bank, 0);
    session = undo(session);
    assert.equal(session.state.phase, 'lobby');
    assert.equal(undo(session), session);
  });

  test('restores fast money entries', () => {
    const base = play([{ type: 'FM_SET_ENTRY', player: 0, index: 0, text: 'first', match: 0 }], inFastMoney());
    const changed = play([
      { type: 'FM_SET_ENTRY', player: 0, index: 0, text: 'second', match: NO_MATCH },
      { type: 'FM_REVEAL_TEXT', player: 0, index: 0 },
      { type: 'FM_REVEAL_POINTS', player: 0, index: 0 },
    ], base);
    const undone = undo(undo(undo(changed)));
    assert.deepEqual(undone.state.fastMoney, base.state.fastMoney);
    assert.equal(fastMoneyTotal(undone.state, content), 60);
  });

  test('never moves the event counter backwards', () => {
    const session = play([{ type: 'STRIKE' }, { type: 'STRIKE' }], started());
    const undone = undo(session);
    assert.equal(currentRound(undone).strikes, 1);
    assert.equal(undone.state.event.n, 2);
    // The board must see no new event from the undo itself.
    const effects = diffPublicState(toPublicState(session.state, content), toPublicState(undone.state, content));
    assert.deepEqual(effects, []);
    assert.equal(play([{ type: 'WRONG' }], undone).state.event.n, 3);
  });

  test('keeps a bounded history of at least 20 steps', () => {
    assert.ok(HISTORY_LIMIT >= 20);
    let session = started();
    for (let i = 0; i < HISTORY_LIMIT + 15; i += 1) {
      session = dispatch(session, { type: 'ADJUST_SCORE', team: 0, delta: 1 }, content);
    }
    assert.equal(session.history.length, HISTORY_LIMIT);
    for (let i = 0; i < 20; i += 1) session = undo(session);
    assert.equal(session.state.teams[0].score, HISTORY_LIMIT + 15 - 20);
  });

  test('no-op actions are not recorded', () => {
    const before = started();
    const after = play([{ type: 'CLEAR_STRIKES' }, { type: 'PREV_ROUND' }, { type: 'UNKNOWN' }], before);
    assert.equal(after, before);
  });
});

describe('public state', () => {
  const secretsOf = (round) => round.answers.flatMap((answer) => [answer.text]);

  test('never contains unrevealed answers at any point in a game', () => {
    const script = [
      { type: 'START_GAME' },
      { type: 'SET_QUESTION_SHOWN', shown: true },
      { type: 'REVEAL', index: 1 },
      { type: 'STRIKE' },
      { type: 'AWARD', team: 0 },
      { type: 'NEXT_ROUND' },
      { type: 'REVEAL', index: 0 },
      { type: 'START_FAST_MONEY' },
      { type: 'FM_SET_ENTRY', player: 0, index: 0, text: 'typed but hidden', match: 0 },
      { type: 'SHOW_FINAL' },
    ];
    let session = createSession(content);
    for (const action of script) {
      session = dispatch(session, action, content);
      const json = JSON.stringify(toPublicState(session.state, content));
      content.rounds.forEach((round, roundIndex) => {
        round.answers.forEach((answer, answerIndex) => {
          const revealedNow = roundIndex === session.state.roundIndex
            && session.state.rounds[roundIndex].revealed[answerIndex];
          if (!revealedNow) {
            assert.ok(!json.includes(answer.text), `leaked "${answer.text}" after ${action.type}`);
          }
        });
      });
      for (const entry of content.fastMoney) {
        for (const text of secretsOf(entry)) assert.ok(!json.includes(text), `leaked "${text}"`);
        assert.ok(!json.includes(entry.question), 'fast money questions stay off the board');
      }
      assert.ok(!json.includes('typed but hidden'));
    }
  });

  test('hidden tiles carry only their revealed flag', () => {
    const session = play([{ type: 'REVEAL', index: 2 }], started());
    const pub = toPublicState(session.state, content);
    assert.equal(pub.round.answers.length, 4);
    assert.deepEqual(pub.round.answers[0], { revealed: false });
    assert.deepEqual(pub.round.answers[2], { revealed: true, text: 'R1 answer 3', points: 20 });
    assert.equal(pub.round.bank, 20);
    assert.equal(pub.title, 'Test Feud');
    assert.equal(pub.roundCount, 3);
    assert.ok(!('rounds' in pub));
  });

  test('fast money text and points appear only when each is revealed', () => {
    let session = play([{ type: 'FM_SET_ENTRY', player: 0, index: 1, text: 'guess', match: 0 }], inFastMoney());
    let entry = toPublicState(session.state, content).fastMoney.entries[0][1];
    assert.deepEqual(entry, { textShown: false, text: '', pointsShown: false, points: 0 });

    session = play([{ type: 'FM_REVEAL_TEXT', player: 0, index: 1 }], session);
    entry = toPublicState(session.state, content).fastMoney.entries[0][1];
    assert.deepEqual(entry, { textShown: true, text: 'guess', pointsShown: false, points: 0 });
    assert.equal(toPublicState(session.state, content).fastMoney.total, 0);

    session = play([{ type: 'FM_REVEAL_POINTS', player: 0, index: 1 }], session);
    entry = toPublicState(session.state, content).fastMoney.entries[0][1];
    assert.deepEqual(entry, { textShown: true, text: 'guess', pointsShown: true, points: 55 });
    assert.equal(toPublicState(session.state, content).fastMoney.total, 55);
  });

  test('survives a Firebase-style round trip that drops nulls and empty lists', () => {
    const pub = toPublicState(started().state, content);
    // Firebase omits null values and stores lists as keyed objects.
    const stripped = JSON.parse(JSON.stringify(pub, (key, value) => (value === null ? undefined : value)));
    stripped.round.answers = { ...stripped.round.answers };
    stripped.teams = { 0: stripped.teams[0], 1: stripped.teams[1] };
    delete stripped.fastMoney.entries;
    assert.deepEqual(normalizePublicState(stripped), pub);
  });

  test('normalise fills every shape from an almost empty object', () => {
    assert.equal(normalizePublicState(null), null);
    assert.equal(normalizePublicState('nope'), null);
    const pub = normalizePublicState({});
    assert.equal(pub.phase, 'lobby');
    assert.equal(pub.teams.length, 2);
    assert.deepEqual(pub.round.answers, []);
    assert.equal(pub.round.awardedTo, null);
    assert.equal(pub.fastMoney.entries.length, 2);
    assert.equal(pub.fastMoney.entries[1].length, 5);
    assert.equal(pub.fastMoney.timer.endsAt, null);
    assert.deepEqual(pub.event, { n: 0, type: null, count: 0 });
    assert.equal(pub.winner, null);
  });
});

describe('board effects', () => {
  const pub = (session) => toPublicState(session.state, content);

  test('a board that joins late or refreshes replays nothing', () => {
    const session = play([{ type: 'REVEAL', index: 0 }, { type: 'STRIKE' }, { type: 'WRONG' }, { type: 'AWARD', team: 0 }], started());
    assert.deepEqual(diffPublicState(null, pub(session)), []);
    assert.deepEqual(diffPublicState(pub(session), pub(session)), []);
  });

  test('reports reveals, strikes, single X and awards', () => {
    const base = started();
    const revealed = play([{ type: 'REVEAL', index: 3 }], base);
    assert.deepEqual(diffPublicState(pub(base), pub(revealed)), [{ type: 'reveal', index: 3 }]);

    const struck = play([{ type: 'STRIKE' }, { type: 'STRIKE' }], revealed);
    assert.deepEqual(diffPublicState(pub(revealed), pub(struck)), [{ type: 'strike', count: 2 }]);

    const wrong = play([{ type: 'WRONG' }], struck);
    assert.deepEqual(diffPublicState(pub(struck), pub(wrong)), [{ type: 'wrong', count: 1 }]);

    const awarded = play([{ type: 'AWARD', team: 1 }], wrong);
    assert.deepEqual(diffPublicState(pub(wrong), pub(awarded)), [{ type: 'award', team: 1 }]);
  });

  test('changing round does not ding for tiles revealed earlier', () => {
    const first = play([{ type: 'REVEAL', index: 0 }, { type: 'NEXT_ROUND' }], started());
    const back = play([{ type: 'PREV_ROUND' }], first);
    assert.deepEqual(diffPublicState(pub(first), pub(back)), []);
  });

  test('reports fast money reveals, duplicate buzzer and the win', () => {
    const setup = play([
      { type: 'FM_SET_ENTRY', player: 0, index: 0, text: 'a', match: 0 },
      { type: 'FM_REVEAL_TEXT', player: 0, index: 0 },
    ], inFastMoney());
    const shown = play([{ type: 'FM_REVEAL_POINTS', player: 0, index: 0 }], setup);
    assert.deepEqual(diffPublicState(pub(setup), pub(shown)), [{ type: 'fmPoints', player: 0, index: 0, points: 60 }]);

    const duplicate = play([{ type: 'FM_DUPLICATE' }], shown);
    assert.deepEqual(diffPublicState(pub(shown), pub(duplicate)), [{ type: 'duplicate', count: 0 }]);
  });
});

describe('fast money', () => {
  const answerAll = (player, match) => Array.from({ length: 5 }, (_, index) => [
    { type: 'FM_SET_ENTRY', player, index, text: `p${player + 1} q${index + 1}`, match },
    { type: 'FM_REVEAL_TEXT', player, index },
    { type: 'FM_REVEAL_POINTS', player, index },
  ]).flat();

  test('can start from the rounds and ignores round actions', () => {
    const session = play([{ type: 'REVEAL', index: 0 }, { type: 'STRIKE' }], inFastMoney());
    assert.equal(session.state.phase, 'fastMoney');
    assert.equal(session.state.rounds[0].bank, 0);
    assert.equal(session.state.event.n, 0);
  });

  test('totals matched answers and scores No match as zero', () => {
    const session = play([
      { type: 'FM_SET_ENTRY', player: 0, index: 0, text: 'top', match: 0 },
      { type: 'FM_SET_ENTRY', player: 0, index: 1, text: 'miss', match: NO_MATCH },
      { type: 'FM_SET_ENTRY', player: 0, index: 2, text: 'third', match: 2 },
      { type: 'FM_SET_ENTRY', player: 1, index: 0, text: 'second', match: 1 },
      { type: 'FM_SET_ENTRY', player: 1, index: 4, text: 'bad', match: 99 },
    ], inFastMoney());
    assert.equal(fastMoneyTotal(session.state, content), 60 + 0 + 20 + 30);
    assert.equal(fastMoneyTotal(session.state, content, { shownOnly: true }), 0);
    assert.equal(session.state.fastMoney.entries[1][4].match, null);
  });

  test('points need the answer shown first and a judged match', () => {
    let session = play([
      { type: 'FM_SET_ENTRY', player: 0, index: 0, text: 'unjudged' },
      { type: 'FM_REVEAL_POINTS', player: 0, index: 0 },
    ], inFastMoney());
    assert.equal(session.state.fastMoney.entries[0][0].pointsShown, false);

    session = play([{ type: 'FM_REVEAL_TEXT', player: 0, index: 0 }, { type: 'FM_REVEAL_POINTS', player: 0, index: 0 }], session);
    assert.equal(session.state.fastMoney.entries[0][0].textShown, true);
    assert.equal(session.state.fastMoney.entries[0][0].pointsShown, false);

    session = play([{ type: 'FM_SET_ENTRY', player: 0, index: 0, match: 1 }, { type: 'FM_REVEAL_POINTS', player: 0, index: 0 }], session);
    assert.equal(session.state.fastMoney.entries[0][0].pointsShown, true);
    assert.equal(session.state.fastMoney.entries[0][0].text, 'unjudged');
  });

  test('running total reaches the 200 target and triggers the win once', () => {
    // Player 1 takes every top answer: 60 + 55 + 50 + 45 + 40 = 250.
    const actions = answerAll(0, 0);
    let session = inFastMoney();
    let wins = 0;
    const totals = [];
    for (const action of actions) {
      const before = toPublicState(session.state, content);
      session = dispatch(session, action, content);
      const after = toPublicState(session.state, content);
      wins += diffPublicState(before, after).filter((effect) => effect.type === 'fmWin').length;
      totals.push(after.fastMoney.total);
    }
    assert.equal(FAST_MONEY_TARGET, 200);
    assert.equal(toPublicState(session.state, content).fastMoney.target, 200);
    assert.equal(totals.at(-1), 250);
    assert.equal(totals.filter((total) => total >= 200).length, 4);
    assert.equal(wins, 1);
  });

  test('two players combine towards the target', () => {
    const session = play([...answerAll(0, 2), { type: 'FM_SET_PLAYER', player: 1 }, ...answerAll(1, 1)], inFastMoney());
    // Player 1: 10+20+20+20+25 = 95. Player 2: 30+25+30+35+35 = 155.
    assert.equal(toPublicState(session.state, content).fastMoney.total, 250);
  });

  test('switching to player 2 hides player 1 answers and sets a 25 second clock', () => {
    let session = inFastMoney();
    assert.equal(session.state.fastMoney.timer.durationMs, 20000);
    session = play([{ type: 'FM_SET_PLAYER', player: 1 }], session);
    assert.equal(session.state.fastMoney.hideP1, true);
    assert.deepEqual(session.state.fastMoney.timer, { durationMs: 25000, remainingMs: 25000, endsAt: null });
    session = play([{ type: 'FM_SET_HIDE_P1', hidden: false }], session);
    assert.equal(toPublicState(session.state, content).fastMoney.hideP1, false);
  });

  test('timer starts, pauses, resumes and resets using the supplied clock', () => {
    let session = play([{ type: 'FM_TIMER_START', now: 1000 }], inFastMoney());
    let { timer } = session.state.fastMoney;
    assert.equal(timer.endsAt, 21000);
    assert.equal(timerRemaining(timer, 6000), 15000);
    assert.equal(timerRemaining(timer, 99000), 0);

    // Starting again while running must not extend the clock.
    assert.equal(play([{ type: 'FM_TIMER_START', now: 5000 }], session), session);

    session = play([{ type: 'FM_TIMER_PAUSE', now: 8500 }], session);
    timer = session.state.fastMoney.timer;
    assert.deepEqual(timer, { durationMs: 20000, remainingMs: 12500, endsAt: null });
    assert.equal(timerRemaining(timer, 50000), 12500);

    session = play([{ type: 'FM_TIMER_START', now: 60000 }], session);
    assert.equal(session.state.fastMoney.timer.endsAt, 72500);

    session = play([{ type: 'FM_TIMER_RESET' }], session);
    assert.deepEqual(session.state.fastMoney.timer, { durationMs: 20000, remainingMs: 20000, endsAt: null });
    assert.equal(play([{ type: 'FM_TIMER_RESET' }], session), session);
  });

  test('an expired timer pauses at zero and will not restart until reset', () => {
    let session = play([{ type: 'FM_TIMER_START', now: 0 }, { type: 'FM_TIMER_PAUSE', now: 30000 }], inFastMoney());
    assert.equal(session.state.fastMoney.timer.remainingMs, 0);
    assert.equal(play([{ type: 'FM_TIMER_START', now: 31000 }], session), session);
    session = play([{ type: 'FM_TIMER_RESET' }, { type: 'FM_TIMER_START', now: 40000 }], session);
    assert.equal(session.state.fastMoney.timer.endsAt, 60000);
  });

  test('timer actions without a clock value are ignored', () => {
    const session = inFastMoney();
    assert.equal(play([{ type: 'FM_TIMER_START' }, { type: 'FM_TIMER_PAUSE' }], session), session);
  });

  test('the timer state is public so the board can count down on its own', () => {
    const session = play([{ type: 'FM_TIMER_START', now: 1000 }], inFastMoney());
    assert.deepEqual(toPublicState(session.state, content).fastMoney.timer, { durationMs: 20000, remainingMs: 20000, endsAt: 21000 });
  });

  test('the game can end from fast money and return to it', () => {
    let session = play([{ type: 'SHOW_FINAL' }], inFastMoney());
    assert.equal(session.state.phase, 'final');
    session = play([{ type: 'START_FAST_MONEY' }], session);
    assert.equal(session.state.phase, 'fastMoney');
  });
});

describe('restore', () => {
  test('a saved session survives a JSON round trip', () => {
    const session = play([{ type: 'REVEAL', index: 0 }, { type: 'STRIKE' }, { type: 'AWARD', team: 0 }], started());
    const restored = JSON.parse(JSON.stringify(session));
    assert.deepEqual(restored, session);
    assert.ok(isStateCompatible(restored.state, content));
    assert.equal(undo(restored).state.teams[0].score, 0);
  });

  test('detects a state saved against different questions', () => {
    const state = createInitialState(content);
    assert.ok(isStateCompatible(state, content));
    assert.ok(!isStateCompatible(state, { ...content, rounds: content.rounds.slice(1) }));
    assert.ok(!isStateCompatible(state, realContent));
    assert.ok(!isStateCompatible(null, content));
    assert.ok(!isStateCompatible({}, content));
  });
});

describe('round names', () => {
  const named = () => ({
    title: 'T',
    rounds: [{ ...question('A', [30, 20, 10]), name: 'Picnics' }, question('B', [30, 20, 10])],
    fastMoney: Array.from({ length: 5 }, (_, index) => question(`F${index}`, [30, 20, 10])),
  });

  test('a round name is public from the start and survives normalisation', () => {
    const content = named();
    const publicState = toPublicState(createInitialState(content), content);
    assert.equal(publicState.round.name, 'Picnics');
    assert.equal(publicState.round.question, '');
    assert.equal(normalizePublicState(JSON.parse(JSON.stringify(publicState))).round.name, 'Picnics');
  });

  test('a round without a name publishes an empty name', () => {
    const content = named();
    const state = applyAction(applyAction(createInitialState(content), { type: 'START_GAME' }, content), { type: 'NEXT_ROUND' }, content);
    assert.equal(toPublicState(state, content).round.name, '');
    assert.equal(normalizePublicState({ round: {} }).round.name, '');
  });

  test('validation accepts a missing name and rejects an empty one', () => {
    assert.deepEqual(validateContent(named()), []);
    const content = named();
    content.rounds[0].name = '  ';
    assert.equal(validateContent(content).length, 1);
  });
});
