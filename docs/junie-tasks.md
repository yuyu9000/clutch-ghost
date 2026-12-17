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

Tasks 1 to 4 above are done. Read [duel-plan.md](duel-plan.md) for the full design. Run D1 to D6 in order, each in a new Junie session.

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

## D4. Duel room screen

```text
Read docs/duel-plan.md first, screen 1. qrcode-generator is already installed. Create src/duel.ts and make small changes in index.html and src/main.ts.

1. index.html: add an empty hidden <div id="duel"> styled like #panel, and a hidden button <button id="duelBtn">DUEL</button> in the bottom left corner.
2. src/duel.ts exports initDuel(hooks), updateDuel(dt) and an object `duel` with the current session (active, seat, level, wins, opponent). hooks has startRound(level) and toStartScreen(). Show duelBtn only when state.mode is 'attract' and no overlay is open.
3. The room screen shows the room code in large letters, a QR code of the invite link, the level buttons (only seat 0 can press them), both players with their status, READY, LEAVE, and a field to enter another room's code. Opening the game with ?room=CODE joins that room directly.
4. While the overlay is open set state.panelOpen = true, so clicks and keys do not reach the game.
5. On the start message: if seed differs from state.SEED, show an error. Otherwise hide the overlay, set state.panelOpen = false, wait until 3 seconds before the start time, and call hooks.startRound(level). The game's own 3-second countdown does the rest.
6. Read the relay URL from import.meta.env.VITE_RELAY_URL, with ws://localhost:8787 as the default.
7. src/main.ts: only import initDuel and updateDuel, call initDuel once next to the LOOP section, and call updateDuel(dt) inside update(). Pass start as hooks.startRound.

Insert text with textContent, not innerHTML. src/duel.ts must have full types, no `any`, no @ts-ignore. Single player must not change.
src/main.ts has @ts-nocheck, so the build does not report missing imports. Search main.ts for every name you added, moved or whose import you changed, and make sure each one is imported. Finish by running `npm test` and `npm run build`.
```

## D5. Live duel

```text
Read docs/duel-plan.md first, screen 2. Create src/duelView.ts and make small changes in src/duel.ts and src/main.ts.

1. src/duel.ts: during a round send pos and score from updateDuel, and export duelShot(t, x, y) to send a shot. Store the opponent's positions, shots and score.
2. src/duelView.ts exports drawOpponent(cx, t), drawDuelFrame(cx) and drawOpponentRace(cx, x0, x1, y, top). All of them do nothing when duel.active is false.
   - drawOpponent: the opponent's crosshair in red with the label P1 or P2, drawn 0.15 seconds in the past with interpolation, and a short ring for each shot. If no position arrived for 1 second, draw it faded.
   - drawDuelFrame: a thin red frame around the screen and a DUEL tag in the top left corner. It must not cover the race bar or the score.
   - drawOpponentRace: a red marker on the race bar with the label P1 or P2, placed so it does not cover the YOU and ghost labels.
3. src/main.ts, in draw(): call drawOpponent after drawGhost in play mode, and drawDuelFrame after drawHud. In drawRace(): include the opponent's score in `top` only during a duel, and call drawOpponentRace. In down(): call duelShot after a shot in play mode.

Use the color C.red from src/config.ts. Full types in both duel files, no `any`, no @ts-ignore. When no duel is active, the game must make exactly the same canvas calls as before.
src/main.ts has @ts-nocheck, so the build does not report missing imports. Search main.ts for every name you added, moved or whose import you changed, and make sure each one is imported. Finish by running `npm test` and `npm run build`.
```

## D6. Round end

```text
Read docs/duel-plan.md first, screen 3 and "Room phases". Change src/duel.ts and make small changes in src/main.ts.

1. When a duel round ends on this device (state.mode becomes 'end'), send the end message once with the final score and open the #duel overlay with state.panelOpen = true. Until the server's end message arrives, show "Waiting for the opponent".
2. When it arrives, show YOU WIN, YOU LOSE or DRAW, both scores, the ghost's score, and the series score in large digits, for example 2 : 1. Your own wins are always on the left.
3. Three buttons: ANOTHER ROUND sends ready and shows who is still missing. CHANGE LEVEL returns to the room screen without leaving the room, and only seat 0 can choose. LEAVE DUEL sends leave, closes the connection and calls hooks.toStartScreen().
4. If the opponent leaves or forfeits, say so and offer only LEAVE DUEL.
5. src/main.ts: during a duel do not open the name entry after a round, and keep state.idleT at 0 in the 'end' mode so the game does not return to the start screen by itself.

Full types in src/duel.ts, no `any`, no @ts-ignore. Single player must not change: name entry, leaderboard and the 25-second return still work.
src/main.ts has @ts-nocheck, so the build does not report missing imports. Search main.ts for every name you added, moved or whose import you changed, and make sure each one is imported. Finish by running `npm test` and `npm run build`.
```
