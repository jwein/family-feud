# Phase Progress

Last updated: 2026-12-29

## Phase 1 — Foundation

- [x] Decisions confirmed with Josh: Firebase sync, questions supplied in chat, sounds and Fast Money in scope
- [x] Local project created at `~/Projects/family-feud`
- [x] `PRD.md` written
- [x] GitHub repo `jwein/family-feud` created and Pages enabled
- [x] Firebase project `parkfued` created by Josh, config in `js/firebase-config.js`, rules published and verified against the live database (host-only writes, public room read)

## Phase 2 — Core game

- [x] Pure game logic in `js/game.js` with unit tests (52 tests, `node --test tests/`)
- [x] Sync layer with Firebase and local adapters (local adapter exercised in a browser; Firebase adapter written but NOT yet run against a real project)
- [x] Host controller for main rounds
- [x] Board display for main rounds
- [x] Fast Money on host and board
- [x] Sounds (synthesized; code runs without errors, not yet heard by a person)
- [x] `database.rules.json`, sample content in `data/questions.js`, `README.md`

## Phase 3 — Verification and polish

- [ ] Two-tab local test of a full game (an automated headless-Chrome run with the local adapter passed during Phase 2; a hands-on pass is still needed)
- [ ] Live test: phone on cellular, board on laptop
- [ ] Phone lock and board refresh recovery confirmed

## Phase 4 — Content

- [x] Five main rounds loaded into `data/questions.js` and validated at 100 points each
- [ ] Dry run

## Planned change — Cut Fast Money

For now, choose **End game** after awarding Parkfield to show the final scores.

- [ ] Keep the last round's reveal and award controls, then go straight to the existing final screen when the host ends the game. Remove both Fast Money entry points.
- [ ] Remove the Fast Money questions and validation requirement together, then retire the bonus-round state, timer, board display and sounds.
- [ ] Replace the six-round sample test with checks for five 100-point rounds. Update the rules and verify the final scores, ties and undo on the host and board.

## Future tasks

- Run the Firebase adapter against the real project once the config is pasted (create room, board join, rule denial for a non-host write).
- Listen to the sounds on the actual board device and adjust volumes if needed.
- Check the host page on a real iPhone (wake lock, safe-area padding).
