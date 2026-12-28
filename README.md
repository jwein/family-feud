# Friends Feud

A survey-style party game for one in-person game night. The host drives the game from a phone; a laptop or iPad shows the board to the room. Static files only: plain HTML, CSS and JavaScript modules, no build step.

- `index.html` — landing page with two buttons: Host and Board
- `host.html` — phone controller (sees every answer, drives the game)
- `board.html` — room display (read-only, plays sounds)

## Run locally

```sh
python3 -m http.server 8080
```

Open <http://localhost:8080/>. Until a Firebase config is pasted in, the app runs in **local test mode**: open `host.html` and `board.html` in two tabs of the *same browser* and they sync with each other. Both pages show a "Local test mode" label while this is the case.

Run the unit tests (Node 22, no dependencies):

```sh
node --test tests/
```

## Firebase setup (needed for phone + laptop play)

1. Go to the [Firebase console](https://console.firebase.google.com/) and **create a project** (Analytics is not needed).
2. **Authentication → Sign-in method → Anonymous → Enable.**
3. **Realtime Database → Create database.** Pick a location and start in locked mode.
4. **Realtime Database → Rules:** paste the contents of `database.rules.json` and press **Publish**.
5. **Project settings → General → Your apps → Web (`</>`)**: register an app, copy the `firebaseConfig` object, and paste it over the placeholder in `js/firebase-config.js`. Check that `databaseURL` is present. This config is safe to commit.

Nothing else changes. Once the placeholders are gone the app uses Firebase automatically and the "Local test mode" label disappears.

How the rules protect the game: anyone can read a room, only the device that created it can write to it, and answers are written to the room only when the host reveals them.

## Deploy

The site is served by GitHub Pages from the `main` branch at `https://jwein.github.io/family-feud/`. Pushing to `main` deploys. All URLs in the project are relative, so the `/family-feud/` subpath needs no configuration.

## Edit the questions

All content lives in `data/questions.js`. The file ships with content marked `[SAMPLE]`; replace it with the real set.

```js
export default {
  title: 'Friends Feud',          // shown on every screen
  rounds: [
    {
      question: 'Name something people do on New Year\'s Eve',
      answers: [
        { text: 'Kiss at midnight', points: 32 },
        { text: 'Drink champagne', points: 27 },
        { text: 'Watch fireworks', points: 18 },
      ],
    },
  ],
  fastMoney: [ /* exactly 5 questions, same shape as a round */ ],
};
```

Rules the host page checks on load (it names the bad entry if one fails):

- Each question has 3 to 8 answers, listed highest points first.
- `points` are whole numbers above 0; `text` and `question` are not blank.
- `fastMoney` has exactly 5 questions.

After editing, run `node --test tests/` (it validates the shipped file) and reload the host page. A game already in progress on the host phone is discarded if the number of rounds or answers changed, because saved progress would no longer line up.

Known limitation: the questions file sits in a public repo, so a determined guest could read it on GitHub.

## How it fits together

```mermaid
flowchart LR
  Q[data/questions.js] --> H[host.html + js/host.js]
  H -->|action| G[js/game.js pure reducer]
  G -->|public state only| S[js/sync.js]
  S -->|write room| F[(Firebase Realtime Database<br/>or local adapter)]
  F -->|subscribe| B[board.html + js/board.js]
  B --> A[js/sounds.js Web Audio]
```

- `js/game.js` — pure rules: validation, reducer, undo history, public-state derivation, board effect diffing. Unit tested in `tests/game.test.mjs`.
- `js/sync.js` — one interface, two adapters (Firebase, and BroadcastChannel + localStorage for local testing).
- `js/dom.js` — small element builder and DOM patcher shared by both pages; all text is rendered as text, never HTML.
- The host saves the full game and undo history to `localStorage` on every change, so a reload or phone lock resumes the same room.
