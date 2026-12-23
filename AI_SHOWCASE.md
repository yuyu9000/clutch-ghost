# How Clutch Ghost was built with AI

This file describes how the game was made, who did what, and what went wrong along the way. Every count in it comes from the git history, the task list in `docs/junie-tasks.md`, or a test run. Nothing is estimated.

## Who did what

| Role | Who | What they did |
|---|---|---|
| Designer | a human | Decided what the game is. Played every build on a phone and asked for changes. Approved every deploy and every account login. |
| Builder and reviewer | Claude Code (Anthropic) | Wrote the single-file prototype. Split the code into small tasks for Junie. Reviewed every Junie commit and wrote the fix tasks. |
| Task implementer | Junie (JetBrains), Lite tier, inside WebStorm 2026.3 | Did one small, typed task at a time from `docs/junie-tasks.md`, with tests. |

The designer pasted each task into Junie. Claude Code did not edit Junie's code, with one exception, noted in the table below.

## 1. The prototype

The first version was one HTML file of about 46 KB: a canvas game where you race the recorded run of a better player, the "ghost". Claude Code wrote it in a design conversation before the git history starts. In that conversation the designer played each build on a phone and asked for changes: a legend, banners, a gentler sky, difficulty levels, the designer's own recorded run as the PRO ghost, and an IMPOSSIBLE level.

That file is the first commit (`3ecbf83`). It stays the reference: every later change is compared with it.

## 2. Moving to WebStorm and a real project

- The project moved to WebStorm 2026.3 (non-commercial licence), and the `.idea` folder is committed.
- Claude Code set up a Vite + TypeScript project and moved the code into it mechanically, without changing the logic (`4fda439`, `a33a9cf`).
- The first plan was to have Junie do that split. Junie Lite could not work with the 46 KB file in one piece, so Claude Code did the mechanical move. After that the work was cut into small tasks, each one naming the SECTION headers it may touch.

## 3. Junie's tasks and what review caught

| Task | What Junie did | What review caught |
|---|---|---|
| 1. Extract the simulation | Typed `config` and `sim` modules | A missing `SAMPLE` import. `main.ts` has `@ts-nocheck`, so the build did not report it, but the comparison with the original did. Fixed in the same commit. |
| 2. Test the simulation | First Vitest suite, 8 tests | None. The tests caught 13 of 13 bugs planted on purpose in the simulation. |
| 3. Extract the audio | Typed audio module | None. All 272 sounds in two full rounds were identical to the original. |
| 4. Extract the ghosts | Ghosts and storage module | Missing `botRun` and `replayRun` imports, hidden by `@ts-nocheck`. Claude Code added the two imports itself, the only edit it made to Junie's code. |
| D1. Protocol and room rules | Shared message types and room rules, with tests | 3 rule bugs: a player who had not finished could still win, a forfeit could land after the round ended, and a join error went to the wrong seat. They became part of D2. |
| D2. Cloudflare relay | Worker and Durable Object relay | 3 relay issues: the late close of a player who had left disconnected the new player, an expired room answered "room full", and the alarm was reset on every message. They became part of D3. |
| D3. Network client | Client with reconnect | Two tabs with the same player replaced each other in a loop, and a player who was disconnected at the end of a round never got the result. Both became part of D7. |
| D4a to D6. Duel screens | Names, the booth ghost on the PRO button, the room screen, the live duel and the round end | ANOTHER ROUND ended the new round straight away with the previous scores, found by a two-browser test. Also: the timer was drawn over the DUEL tag, and the ghost ring could not be seen on a light sky. All of it became D7. |
| D7. Duel fixes | The five fixes above, plus a small follow-up | None. A three-round duel passed, including ANOTHER ROUND twice. |
| D8. Phone viewport | Canvas sized to the visible area | With a phone browser toolbar, taps landed below the finger and the bottom of the screen was cut off. This bug was already in the original prototype. |
| D9. Duel QR | Square, sharp QR | The QR filled the whole phone screen. This was a regression from D8: the CSS rule that the D8 task, written by Claude Code, told Junie to add also applied to the QR canvas. The D8 review did not look at the duel room, so it shipped to the test site and the designer found it on a phone. |

## 4. How each Junie commit was checked

Before anything was committed, Claude Code ran these checks on Junie's work:

- **Comparison with the original.** A headless browser plays the same scripted session on the original file and on the new build, with a fake clock and fixed random numbers, in landscape and portrait. Every canvas drawing call is hashed. The check covers scores, hits, the leaderboard, the operator panel, and every value sent to the sound engine.
- **Tests and build.** `npm test`, `npm run build` and, for the relay, `npm run relay:check`.
- **Duel.** Two headless browser windows play a full duel against a local relay: room, names, level, three rounds including ANOTHER ROUND twice, then leaving. After the deploy the same test ran against the live addresses.
- **Connection.** The real network client went through a proxy that drops the connection mid-round, so reconnecting, a result that arrives during a disconnect, and two tabs with the same player could be tested.
- **Phones.** Taps on targets at their visible position in all four levels. This ran on Android and iPhone sizes, with and without a browser toolbar, in landscape, and on a desktop with a mouse. It also opened the operator panel through its button and through a long press.
- **QR.** The QR was read from a screenshot by a decoder on seven screen sizes.

The suite grew from 8 tests (task 2) to 36.

## 5. What worked and what did not

**What worked**
- Small tasks, each with a list of the files it may change, a few clear points and an exact finish ("run `npm test` and `npm run build`"). Junie Lite handled these well.
- A separate reviewer that compares against a fixed reference. The bugs above were caught because the reviewer ran the game, not because the build failed.
- Turning every review finding into a written task, instead of fixing it quietly, kept the history readable and kept the designer informed.

**What did not**
- A 46 KB single file was too big for Junie Lite to work with.
- `@ts-nocheck` in `main.ts` hid missing imports twice. Later tasks added a line asking Junie to search `main.ts` for every name it moved.
- Unit tests did not find the ANOTHER ROUND bug, the phone viewport bug or the QR regression. Each needed the game running in a browser, and the QR one needed a real phone.
- A review is only as good as what it looks at: the D8 check never opened the duel room.

**Lessons**
- Keep a fixed reference build, and compare every change with it automatically.
- When a fix changes global CSS, check every screen that has a canvas or a picture, not only the main one.
- Test on a real phone early. A desktop browser hides toolbar and viewport problems.
