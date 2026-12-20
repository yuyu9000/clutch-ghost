# Junie tasks

Run these one at a time, in order. After each one: check that `npm run build` passes, play for a few seconds, then commit.

Section names refer to the `// SECTION: ...` headers in `src/main.ts`.

## 1. Extract the simulation

```text
In src/main.ts, work only on two sections: "SECTION: CONSTANTS" and "SECTION: SIMULATION". Find them by their header comments. Do not change any other section except for imports.

1. Move everything in SECTION: CONSTANTS to a new file src/config.ts and export each constant.
2. Move everything in SECTION: SIMULATION (rng, makeSchedule, Sim, rad, botRun) to a new file src/sim.ts and export each item. It must not import `state` or touch the DOM.
3. Add full TypeScript types to both new files. No @ts-nocheck, no @ts-ignore, no `any`. Reuse the types Spawn, Shot, Ghost and TargetKind from src/state.ts with `import type`. In the Sim class, declare every field explicitly instead of using Object.assign. Give shoot() a typed result.
4. In src/main.ts, delete the moved code and import it from ./config and ./sim. Keep @ts-nocheck in main.ts for now.
5. In src/state.ts, change the Sim type import from './main' to './sim'.

Do not change any number, formula, or the order of calls to the random generator: the ghosts depend on them. Finish by running `npm run build` and fixing any type errors.
```

## 2. Test the simulation

```text
Create src/sim.test.ts with Vitest tests for src/sim.ts. Do not change any game code. If a test fails, report it instead of editing the game.

Cover these cases:
1. makeSchedule(9009) called twice gives deeply equal results with 116 targets and no decoys. makeSchedule(9009, true) gives 111 targets, 13 of them decoys. A different seed gives a different schedule.
2. Replaying the developer run gives a stable score. Create new Sim(makeSchedule(9009)). While sim.t < 45, call sim.step(1/60), then fire every shot from src/data/devRun.json whose time is <= sim.t, using sim.shoot(x, y, 0.46). The final score must be exactly 46000. Note: the "final" value 46563 in devRun.json is the score recorded live on a phone, so it is different on purpose.
3. Decoys: hitting one subtracts 200 points (never below 0) and resets the combo to 0. Letting one expire adds 150 points, increases `dodged` by 1 and keeps the combo.
4. Hitting an ally subtracts 150 points (never below 0) and resets the combo.
5. The `mult` getter before clutch time: combo 0 is 1, combo 5 is 1.5, combo 8 is 1.5, combo 9 (Cloud 9) is 3, combo 19 is 5, combo 20 (Jet Stream) is 9. In the last 10 seconds (t >= 35) it doubles: combo 0 is 2, combo 20 is 18.

Use small hand-made schedules for cases 3 and 4. Finish by running `npm test` and `npm run build`.
```

## 3. Extract the audio

```text
In src/main.ts, work only on "SECTION: AUDIO". Find it by its header comment.

1. Move the `tone` function and the `sfx` object to a new file src/audio.ts. Export `sfx`.
2. Keep using state.ac, imported from ./state, for the AudioContext. The code that creates the AudioContext stays in SECTION: GAME FLOW.
3. Add full TypeScript types. No @ts-nocheck, no @ts-ignore, no `any`.
4. In src/main.ts, delete the moved code and import sfx from ./audio.

Do not change any frequency, duration, volume or delay. Finish by running `npm run build` and `npm test`.
```

## 4. Extract the ghosts

```text
In src/main.ts, work only on "SECTION: GHOSTS". Find it by its header comment.

1. Move the whole section to a new file src/ghosts.ts: store, DEV_RUN, replayRun, boothGhost, ghostFor, schedOf, loadSet, the lines that load state.ghosts, state.board and state.plays from storage, and the final loadSet(...) call.
2. Keep the statements in the same order. They must still run once at startup, before the rest of src/main.ts uses state.ghost.
3. Export what src/main.ts still uses: store, replayRun, boothGhost, ghostFor, schedOf.
4. Import from ./state, ./config, ./sim and ./data/devRun.json. Do not import anything from ./main.
5. Add full TypeScript types using Ghost, Shot, GhostChoice and BoardEntry from src/state.ts. Make store.get generic. No @ts-nocheck, no @ts-ignore, no `any`.
6. In src/main.ts, delete the moved code and import what is needed from ./ghosts.

Do not change the 'cg2_' storage prefix, the storage keys, the seeds or the bot settings: saved ghosts and scores depend on them. Finish by running `npm run build` and `npm test`.
```

# Duel mode

Tasks 1 to 4 above are done. Read [duel-plan.md](duel-plan.md) for the full design. Run D1, D2, D3, D4a, D4b, D4c, D5 and D6 in order, each in a new Junie session.

## D1. Protocol and room rules

```text
Read docs/duel-plan.md first. Create two files and one test file. Do not change any existing file and do not install anything.

1. src/protocol.ts: TypeScript types for every message in the "Messages" section, as two discriminated unions named ClientMessage and ServerMessage. Also export the room code alphabet, makeRoomCode(random), isRoomCode(text), and parseClientMessage(text), which returns a valid ClientMessage or null. It must reject text over 1 KB, unknown types, missing fields, and numbers that are not finite.
2. relay/src/room.ts: a class Room with the rules from "Room phases". No Cloudflare code, no timers, no Date.now(): the current time is always passed in as an argument. Methods: join, message, disconnect, tick(now), nextDeadline(), toJSON and a static fromJSON. Each action returns a list of messages to send, each with the seat (0 or 1) it goes to.
3. relay/src/room.test.ts: Vitest tests for: two players join and a third gets room_full; create on a used room gives room_taken; start is sent only when both are ready; pos, shot and score go only to the opponent; the winner and the win counter after two rounds; a draw; forfeit 20 seconds after a disconnect; reconnect with the same id keeps the seat and wins; only seat 0 can change the level; a player id is never sent to the opponent; toJSON and fromJSON keep the state.

No `any`, no @ts-ignore. Finish by running `npm test` and `npm run build`.
```

## D2. Cloudflare relay

```text
Read docs/duel-plan.md first, mainly "Connection" and "Relay notes". wrangler is already installed. Do not log in and do not deploy.

First fix three rules in relay/src/room.ts, with a new test for each in relay/src/room.test.ts:
a. When the 75-second round limit passes, a player who did not send `end` loses, even if their last score is higher. If neither player sent `end`, the round is a draw with winner null.
b. A player who already sent `end` and then disconnects does not forfeit. The round waits for the opponent's `end` or for the round limit.
c. join() must not address an error to a seat, because the rejected connection has no seat. Return { seat, deliveries } where seat is the joined seat, or { seat: null, error } when the join is rejected. Remove the replySeat parameter and update the existing tests.

Then build the relay:
1. relay/src/index.ts: a Worker that accepts WebSocket requests at /room/<CODE> and passes them to a Durable Object class named DuelRoom, one per room code. Return 400 for a bad code, 403 for an origin that is not in ALLOWED_ORIGINS, and 426 if the request is not a WebSocket.
2. DuelRoom is a thin wrapper around the Room class in relay/src/room.ts. Use the WebSocket Hibernation API, save the room to storage only when its phase, seats, level or wins change, and use alarms with room.nextDeadline() for the time limits. Limit each connection to 40 messages a second. Send a join error only to the connection that tried to join. When the same id joins again, close the older connection, and do not call room.disconnect() for a connection that was replaced.
3. relay/wrangler.jsonc: name clutch-ghost-relay, a SQLite-backed Durable Object migration, and ALLOWED_ORIGINS set to http://localhost:5173. Do not write an account id in the file.
4. relay/tsconfig.json: strict, for the relay folder only. In package.json add the scripts "relay:dev" and "relay:check" (type check only).

Do not change any file in src/. No `any`, no @ts-ignore. Finish by running `npm run relay:check`, `npm test` and `npm run build`.
```

## D3. Network client

```text
Read docs/duel-plan.md first, mainly "Messages" and "Reconnect".

First fix three problems in relay/src/index.ts:
a. After a player sends `leave`, their connection still belongs to the seat. When it closes later, it disconnects the new player who took that seat. After handling `leave`, detach the connection (seat null, replaced true) and close it with code 1000.
b. After a room expires, the object stays in memory with the expired room, so the same room code answers room_full. In alarm(), after the storage is deleted, set this.room to a new Room.
c. setAlarm is called on every message, and each call is a storage write. Keep the currently scheduled alarm time in a field, and call setAlarm only when no alarm is scheduled or the new deadline is earlier. If the alarm fires before the deadline, tick() does nothing and the alarm is scheduled again. Set the field to null when the alarm fires or is deleted. Do not call deleteAlarm when no alarm is scheduled.

Then create src/net.ts and src/net.test.ts. Do not change any other existing file.

1. src/net.ts exports a class DuelClient. The constructor takes the relay URL, the room code, the player id, and optionally a WebSocket factory so tests can use a fake one. Methods: connect(create), send(message), on(type, handler), close(). Use the types from src/protocol.ts.
2. Reconnect after 0.5, 1, 2, 4 and then every 5 seconds, and send join again with the same id and create: false. Do not reconnect after close(), or after the errors room_full and room_taken. Ignore the error not_allowed: it can arrive when a pos or score message reaches the server just after a round ended.
3. While disconnected, drop pos, shot and score messages. Keep only the latest score and the end message, and send them after the server answers the join with a room message.
4. Limit pos to 10 messages a second and score to 4 a second. Always send the last score.
5. Report the connection status (connecting, open, reconnecting, closed) with on('status', handler).
6. src/net.test.ts: test points 2 to 5 with a fake WebSocket and Vitest fake timers.

The file must not touch the DOM or import `state`. No `any`, no @ts-ignore. Finish by running `npm run relay:check`, `npm test` and `npm run build`.
```

## D4a. Player names

```text
Read docs/duel-plan.md first, the "Messages" section. Change src/protocol.ts, relay/src/room.ts, relay/src/index.ts and relay/src/room.test.ts. Do not change any other file.

1. src/protocol.ts: add the client message { type: 'name', name: string }. parseClientMessage accepts it only if name is 1 to 3 characters from A-Z, 0-9 and _. Add name: string | null to PlayerStatus.
2. relay/src/room.ts: store the name in the seat, null at first. A player can set it in the lobby and result phases, otherwise not_allowed. Every room message holds both names. The name survives a reconnect and toJSON/fromJSON, and is gone when the seat is freed.
3. relay/src/index.ts: a name change must also save the room, so add the name to stateSignature.
4. Add tests for all of this, including names that must be rejected: empty, 4 characters, lower case, and "<b>".

No `any`, no @ts-ignore. Finish by running `npm run relay:check`, `npm test` and `npm run build`.
```

## D4b. Booth ghost in the PRO button

```text
Change src/ghosts.ts, src/state.ts and src/main.ts only. The BOOTH PRO button on the start screen goes away. When the operator has an active booth ghost, it takes the place of the PRO ghost.

1. src/ghosts.ts: in ghostFor, 'pro' returns boothGhost() || state.DEV. Remove the 'booth' case.
2. src/state.ts: remove 'booth' from GhostChoice.
3. src/main.ts, drawPick: remove the BOOTH PRO option. The PRO button shows 'vs ' + name + ' ' + final of the booth ghost when there is one, otherwise the text it shows today.
4. src/main.ts, keydown: remove key 5 and 'booth'.
5. src/main.ts, operator panel: change the heading "Booth PRO ghost (extra option on the start screen)" to "Booth PRO ghost (replaces PRO on the start screen)".
6. src/main.ts: after the operator picks or deletes a booth ghost, or a new one is recorded, the start screen must show the right PRO ghost. If state.choice is 'pro', set state.ghost = ghostFor('pro') and call startReplay().

Do not change saved data or its keys. With no booth ghost, the game must look and play exactly as before. No `any`, no @ts-ignore.
src/main.ts has @ts-nocheck, so the build does not report missing imports. Search main.ts for every name you added, moved or whose import you changed, and make sure each one is imported. Finish by running `npm test` and `npm run build`.
```

## D4c. Duel room screen

```text
Read docs/duel-plan.md first, screen 1. qrcode-generator is already installed. Create src/duel.ts and make small changes in index.html, src/state.ts and src/main.ts.

Style: the game's dark look, portrait phone first and readable on a desktop. Headings in "Chakra Petch", numbers and labels in "JetBrains Mono". Both fonts are already loaded. Use the colors from C in src/config.ts.

1. index.html: add an empty hidden <div id="duel">, a full-screen overlay above the canvas with its own scrolling, and its CSS.
2. src/main.ts, drawPick: add a fifth button after IMPOSSIBLE: DUEL, subtitle "2 players · 2 screens", color C.red. Pressing it, or key 5, calls openDuel(). In src/state.ts, allow 'duel' in the type of pickBtns only, not in GhostChoice.
3. src/duel.ts exports initDuel(hooks), openDuel(), updateDuel(dt) and an object `duel` with the current session (active, seat, level, names, wins, opponent). hooks has startRound(level) and toStartScreen().
4. Room screen, from top to bottom:
   - Title DUEL ROOM, subtitle "scan to join · one scan, stay paired".
   - A large QR code in a white frame. It holds location.origin + location.pathname + "?duel=" + code.
   - Label ROOM CODE, then the 4 characters in C.gold, very large, JetBrains Mono, wide letter spacing.
   - "LEVEL < HARD >" with two arrow buttons that go through NORMAL, HARD, PRO and IMPOSSIBLE. Only seat 0 sees the arrows.
   - A 3-character field for your own name, saved with store under the key 'duelName'. Send it with the name message after every join and after every change.
   - A status line in C.ally: "● YUV joined", and "○ waiting…" for the empty seat. A player without a name is shown as P1 or P2.
   - START. Until both players are connected it is disabled and reads "START (needs 2)". Pressing it sends ready. Then it reads "WAITING FOR" and the other player's name. The round starts when both pressed it.
   - A field to join another room by its code, and LEAVE.
   - A short line when the connection is reconnecting, and clear text for room_full.
5. openDuel() creates a room with a new code. If the answer is room_taken, try another code. Opening the game with ?duel=CODE joins that room directly.
6. While the overlay is open set state.panelOpen = true, so clicks and keys do not reach the game.
7. On the start message: if seed differs from state.SEED, show an error. Otherwise set state.recordAsPro = false, hide the overlay, set state.panelOpen = false, wait until 3 seconds before the start time, and call hooks.startRound(level). The game's own 3-second countdown does the rest.
8. Read the relay URL from import.meta.env.VITE_RELAY_URL, with ws://localhost:8787 as the default.
9. src/main.ts: call initDuel once next to the LOOP section and updateDuel(dt) inside update(). Give start() an optional second parameter, a ghost that is used instead of ghostFor(c). hooks.startRound is level => start(level, level === 'pro' ? state.DEV : undefined), so both players race the same ghost even if one device has a booth ghost.

Insert text with textContent, not innerHTML. The QR code may be an SVG or canvas built by the library. src/duel.ts must have full types, no `any`, no @ts-ignore. Apart from the new button, single player must not change.
src/main.ts has @ts-nocheck, so the build does not report missing imports. Search main.ts for every name you added, moved or whose import you changed, and make sure each one is imported. Finish by running `npm test` and `npm run build`.
```

## D5. Live duel

```text
Read docs/duel-plan.md first, screen 2. Create src/duelView.ts and make small changes in src/duel.ts and src/main.ts.

Style: the game's dark look, portrait phone first and readable on a desktop. Headings in "Chakra Petch", numbers and labels in "JetBrains Mono". Both fonts are already loaded. Use the colors from C in src/config.ts.

Colors during a duel: you are C.sky, the opponent is C.red, the ghost is C.cloud.

1. src/duel.ts: during a round send pos and score from updateDuel, and export duelShot(t, x, y) to send a shot. Store the opponent's positions, shots and score.
2. src/duelView.ts exports three functions. Pass them everything they need as arguments, and do not import from main.ts.
   - drawDuelFrame: a thin C.red frame around the whole screen and a small DUEL tag at the top center. Drawn in the count and play modes.
   - drawDuelPlayers: the opponent's crosshair as a red ring with their name, drawn 0.15 seconds in the past with interpolation, and a short ring for each of their shots. If no position arrived for 1 second, draw it faded. The ghost's crosshair is a pale ring labeled GHOST.
   - drawDuelHud: top left "YOU" and your score in C.ink, top right the opponent's name and score in C.red, between them the time left in C.gold. Below that a race bar with three dots (you, opponent, ghost) and a small legend: "● you ● NAME ● ghost ACE". Bottom left, small: the multiplier and the streak. Nothing may overlap at 390x844 or at 1280x720.
3. src/main.ts, in draw(): when duel.active, in play mode call drawDuelPlayers instead of drawGhost, and drawDuelHud instead of drawRace and drawHud. Draw drawDuelFrame last. Do not draw the "a Yuyu Studio game" text during a duel round, because the opponent's score is there. The CLOUD 9 and JET STREAM banners stay as they are.
4. src/main.ts, in down(): call duelShot after a shot in play mode.

Full types in both duel files, no `any`, no @ts-ignore. When no duel is active, the game must make exactly the same canvas calls as before.
src/main.ts has @ts-nocheck, so the build does not report missing imports. Search main.ts for every name you added, moved or whose import you changed, and make sure each one is imported. Finish by running `npm test` and `npm run build`.
```

## D6. Round end

```text
Read docs/duel-plan.md first, screen 3 and "Room phases". Change src/duel.ts and index.html, and make small changes in src/main.ts.

Style: the game's dark look, portrait phone first and readable on a desktop. Headings in "Chakra Petch", numbers and labels in "JetBrains Mono". Both fonts are already loaded. Use the colors from C in src/config.ts.

1. When a duel round ends on this device (state.mode becomes 'end'), send the end message once with the final score and open the #duel overlay with state.panelOpen = true. Until the server's end message arrives, show "Waiting for" and the opponent's name.
2. When it arrives, show from top to bottom, inside a thin C.red frame with the DUEL tag:
   - YOU WIN, YOU LOSE or DRAW, very large, in C.gold.
   - Both scores with a thousands separator, yours first: "41,230 vs 37,880". The opponent's is in C.red. A missing score is shown as a dash.
   - A line in C.ally about the ghost: "both beat ghost ACE 30,029", "only YUV beat ghost ACE 30,029", or "nobody beat ghost ACE 30,029". A score equal to the ghost's counts as beating it.
   - Label SERIES and a large "2 – 1". Your own wins are always on the left, the opponent's number is in C.red.
   - Three buttons: ANOTHER ROUND (C.gold), CHANGE LEVEL (C.sky), LEAVE DUEL (C.red).
   - A status line: "YUV is ready" when the opponent already pressed ANOTHER ROUND.
3. ANOTHER ROUND sends ready. CHANGE LEVEL returns to the room screen without leaving the room, and only seat 0 sees it. LEAVE DUEL sends leave, closes the connection and calls hooks.toStartScreen().
4. If the opponent leaves or forfeits, say so. After they left, offer only LEAVE DUEL.
5. src/main.ts: during a duel do not open the name entry after a round, and keep state.idleT at 0 in the 'end' mode so the game does not return to the start screen by itself.

Full types in src/duel.ts, no `any`, no @ts-ignore. Single player must not change: name entry, leaderboard and the 25-second return still work.
src/main.ts has @ts-nocheck, so the build does not report missing imports. Search main.ts for every name you added, moved or whose import you changed, and make sure each one is imported. Finish by running `npm test` and `npm run build`.
```

## D7. Duel fixes

```text
Read docs/duel-plan.md first, "Reconnect". Fix these five problems, with a test for each where a unit test is possible.

1. Two tabs with the same player id replace each other forever, because the replaced tab reconnects. In relay/src/index.ts, close a replaced connection with code 4001 instead of 1000. In src/net.ts, when the socket closes with code 4001, do not reconnect: set the status to 'closed'. In src/duel.ts, show "This duel is open in another tab" in that case, with only a button back to the start screen.
2. A player who is disconnected when the round ends never gets the result, so their screen waits forever. In relay/src/room.ts, keep the last end message, also in toJSON and fromJSON. When a player joins while the phase is 'result', send them that message again right after the room message. Clear it when a new round starts or the room returns to the lobby. In src/duel.ts, receiving the same result twice must not change anything.
3. ANOTHER ROUND ends the new round at once, with the scores of the round before. When the start message arrives the game is still in the 'end' mode, so updateDuel sends a new end message straight away, and the server finishes the new round with those scores. In src/duel.ts, set endSentForRound = true in the start handler, and set it to false right after hooks.startRound(level) is called.
4. During a duel round the time left is drawn on top of the DUEL tag at the top center. In src/duelView.ts, move the time below the tag, so neither covers the other at 390x844 and at 1280x720.
5. The ghost's pale ring and its GHOST label cannot be seen when the sky turns light on Cloud 9. In src/duelView.ts, draw a thin dark outline under the ring and the label, as the game does for other text on a light sky.

Change only relay/src/index.ts, relay/src/room.ts, src/net.ts, src/duel.ts, src/duelView.ts and the test files. No `any`, no @ts-ignore. Finish by running `npm run relay:check`, `npm test` and `npm run build`.
```

## D8. Mobile viewport and touch fix

```text
On a phone browser whose toolbar is visible, the canvas is 100vh tall (the height without the toolbar) but the game draws and reads touches in innerWidth x innerHeight. The picture is stretched, the bottom of it (score and time) is hidden behind the toolbar, and a tap lands below the point that was touched, so taps on targets miss. This was already in the original single file.

Fix only this, in src/main.ts and index.html:
1. In resize(), after setting state.W and state.H, set the canvas CSS size to exactly that: cv.style.width = state.W + 'px'; cv.style.height = state.H + 'px'.
2. Also call resize() when window.visualViewport fires 'resize', if visualViewport exists.
3. In index.html, change the canvas rule to: canvas{display:block;position:fixed;left:0;top:0;cursor:none}. Do not change any other rule.

Do not change anything else: no drawing, no game rules, no sizes, no text. The picture on a desktop must stay exactly the same.
Finish by running `npm test` and `npm run build`.
```

## D9. Duel QR size and sharpness

```text
On a phone the duel room QR fills the whole screen, stretched and hard to scan. Cause: D8 changed the rule `canvas{...}` in index.html to position:fixed, and that rule also hits the QR canvas. The QR is also drawn with a fractional module size, which leaves thin lines between modules.

Fix only this:
1. index.html: change the selector of the rule `canvas{display:block;position:fixed;left:0;top:0;cursor:none}` to `#c`, so it only applies to the game canvas.
2. index.html: in `#duel .duel-qr-frame` change `width:min(72vw,280px)` to `width:min(55vw,40vh,260px)`. In the @media(min-width:700px) rule change `#duel .duel-qr-frame{width:240px}` to `#duel .duel-qr-frame{width:min(30vh,240px)}`.
3. src/duel.ts, updateQr(): draw whole device pixels. Use total = modules + margin * 2, cell = Math.max(1, Math.floor((qr.clientWidth || 260) * (window.devicePixelRatio || 1) / total)) and size = cell * total for both qr.width and qr.height. Draw each dark module with fillRect at (column + margin) * cell, (row + margin) * cell, size cell by cell (no Math.ceil, no fractions). Keep the margin of 4 modules, the colors and the URL.
4. Call updateQr() again on window resize while the room screen is open, so the QR stays sharp when the phone is turned.

Change nothing else. Finish by running `npm test` and `npm run build`.
```
