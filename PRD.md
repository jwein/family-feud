# Friends Feud — Product Requirements

## Goal

A Family Feud-style party game for one in-person game night. Josh hosts from his phone. A laptop or iPad shows the board to the room. Josh supplies the categories and survey results.

## Constraints

- Hosted on public GitHub Pages at `https://jwein.github.io/family-feud/`. Static files only.
- No build step. Plain HTML, CSS, and JavaScript ES modules. Pushing to `main` deploys.
- Realtime sync through Firebase Realtime Database (free Spark plan), loaded from the Firebase CDN as ES modules.
- Must be usable this week. Favor simple and reliable over clever.
- All relative URLs, because the site is served from the `/family-feud/` subpath.
- Sounds are synthesized with the Web Audio API, except the answer ding and wrong-answer buzzer, which use recorded clips of the show's sound effects in `audio/` (Josh's decision, 2026-12-27). Visual style evokes the show without copying logos.

## Users and devices

| Role | Device | Page | Can do |
|---|---|---|---|
| Host | Phone (iOS Safari or Android Chrome), portrait | `host.html` | Sees all answers, drives the game |
| Board | Laptop or iPad, landscape, shown to the room | `board.html` | Read-only display, plays sounds |

`index.html` is a landing page with two large buttons: Host and Board.

## Pairing

1. The host opens `host.html` and taps **New Game**. The app creates a room with a 4-letter code (letters only, no I or O).
2. The board opens `board.html`, types the code, and joins. `board.html?room=ABCD` joins directly.
3. The host page stores the room code in `localStorage` and rejoins the same room after a reload or phone lock. A **Rejoin** option appears when a stored room exists.

## Security model

- Firebase Anonymous Auth signs in both pages.
- The room stores `hostUid`. Database rules allow anyone to read a room, and only the host's uid to write it.
- Hidden answers never reach the database. The host page holds the full question data and writes answer text and points into the room only when revealed.
- Rules live in `database.rules.json`.
- Known and accepted limitation: the questions file sits in a public repo, so a determined guest could read it on GitHub.

## Content format

Questions live in `data/questions.js` as a default export. Josh sends content in chat and the engineer places it in this file.

```js
export default {
  title: "Friends Feud",
  rounds: [
    {
      name: "New Year's", // optional short label shown on the board for the whole round
      question: "Name something people do on New Year's Eve",
      answers: [
        { text: "Kiss at midnight", points: 32 },
        { text: "Drink champagne", points: 27 }
        // 3 to 8 answers, highest points first
      ]
    }
  ],
  fastMoney: [
    // exactly 5 questions, same shape as rounds
  ]
};
```

The file ships with clearly labeled sample content until Josh supplies the real set. The host page validates the file on load and shows a readable error naming the bad entry.

## Main game rules

- Two teams. The host sets team names at the start. Names are editable later.
- Each round shows one question and 3 to 8 hidden answer tiles, numbered.
- The host decides when the question text appears on the board (**Show question**), so he can read it aloud first.
- **Reveal** an answer: the tile flips, shows text and points, and the points join the round bank. Ding sound.
- **Strike**: adds one strike, up to 3. The board flashes large X marks equal to the current strike count. Buzzer sound.
- **Wrong (single X)**: flashes one X without changing the strike count. Used for face-offs and steal attempts.
- **Award bank** to Team 1 or Team 2: adds the bank to that team's score and locks the round. One award per round.
- After the award, the host can reveal remaining answers for the room. These reveals add no points.
- **Next round** and **Previous round** move through the list. The host can also jump to any round from a list.
- **Undo** reverts the last action. Keep a history of at least 20 steps on the host device.
- **Adjust score**: the host can add or subtract points for either team manually.
- **Clear strikes** resets the strike count.
- After the last round the host can start Fast Money or go straight to the final screen, which shows the winner.

## Fast Money

- Five questions, two players from the winning team, one after the other.
- Timer: 20 seconds for player 1 and 25 seconds for player 2. The host starts, pauses, and resets it. The board shows the countdown. The timer stores an end timestamp so both screens count down without per-second writes.
- For each question the host types the player's answer, then picks the matching survey answer from the list or **No match (0)**.
- The host reveals each response in two steps: the answer text first, then the points. This preserves the show's suspense.
- During player 2's turn the board hides player 1's answers. The host can toggle them back on.
- **Duplicate** button: plays a buzzer when player 2 repeats player 1's answer.
- The board shows the running total. Target is 200 points. Reaching 200 triggers a win sound and banner.
- Fast Money questions are not shown as text on the board. The board shows the two columns of answers and points.

## Board display

- Fills a landscape screen. Legible from across a room. Scales with viewport units.
- Shows the game title, round number, question (when shown), answer tiles, round bank, both team names and scores, and strikes.
- Tiles flip with a 3D animation. Hidden tiles show their number.
- A lobby screen shows the room code and title until the first round starts.
- A **Tap to enable sound** overlay appears on load, because browsers block audio until a user gesture. A fullscreen button is available.
- A small connection indicator shows when the board is offline.
- Sounds: reveal ding, strike buzzer, round award fanfare, timer tick in the last 5 seconds, time-up buzzer, Fast Money win. A mute toggle exists on the board.

## Host controller

- Portrait, thumb-friendly. Tap targets at least 48px tall.
- Always shows the current question, every answer with points and revealed status, strikes, bank, and both scores.
- Destructive or game-shaping actions (New Game, Award bank, End game) ask for confirmation.
- Requests a screen wake lock where the browser supports it.
- Shows connection status.

## Architecture

```mermaid
flowchart LR
  Q[data/questions.js] --> H[host.html]
  H -->|action| G[js/game.js pure reducers]
  G -->|new public state| S[js/sync.js]
  S -->|write room| F[(Firebase Realtime Database)]
  F -->|subscribe| B[board.html]
  B --> A[js/sounds.js Web Audio]
```

- `js/game.js` — pure functions only. Takes state and an action and returns new state. No DOM, no network. Unit tested with `node --test`.
- `js/sync.js` — one interface with two adapters. The Firebase adapter runs when `js/firebase-config.js` holds a real config. A local adapter (BroadcastChannel plus `localStorage`) runs otherwise, so two tabs in one browser sync for development and testing.
- The host is the single writer. The board only subscribes and renders. The board derives sounds and animations by comparing the previous state to the new one.
- Firebase drops empty arrays and null values. The sync layer normalizes incoming state so the rest of the app always sees complete shapes.

## Out of scope

- Player buzzers on personal phones.
- Double and triple point rounds.
- An in-app question editor.
- Accounts, saved game history, multiple simultaneous hosts.

## Acceptance for game night

1. Host on a phone over cellular and board on a laptop over wifi stay in sync within about one second.
2. Locking and unlocking the phone mid-round loses no state.
3. Refreshing the board restores the exact current state.
4. A full game runs end to end: rounds, strikes, awards, Fast Money, final screen.
5. Josh's real questions are loaded and verified in a dry run.
