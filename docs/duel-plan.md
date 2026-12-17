# Duel mode: plan

Two players on two devices play the same 45-second round at the same time. Each sees the other's crosshair live, and the house ghost still runs as a third racer. The server only passes messages on, keeps the room state and counts wins.

The Junie prompts are D1 to D6 (D4 has three parts) in [junie-tasks.md](junie-tasks.md).

## Screens

1. **Room:** QR code, 4-character room code, level choice, names, who is connected, START.
2. **Live game:** the normal game plus the opponent's crosshair, a red frame, a DUEL tag, both scores at the top, and a race bar with three racers (you, opponent, ghost).
3. **Round end:** both scores, the series score (for example 2 – 1), and three buttons: ANOTHER ROUND, CHANGE LEVEL, LEAVE DUEL.

Screens 1 and 3 are HTML overlays, like the operator panel. Screen 2 is drawn on the canvas.

The start screen has a DUEL button in place of BOOTH PRO. An active booth ghost takes the place of the PRO ghost in single player. A duel on PRO always uses the built-in ghost, so both players race the same one.

## Files

| File | Role |
| --- | --- |
| `src/protocol.ts` | Message types, constants, message validation. Shared by the game and the relay. |
| `relay/src/room.ts` | Room rules as a plain class. No Cloudflare code, so it can be unit tested. |
| `relay/src/index.ts` | Cloudflare Worker and Durable Object. Thin wrapper around `room.ts`. |
| `src/net.ts` | WebSocket client with reconnect. |
| `src/duel.ts` | Duel session: lobby, round start, round end. |
| `src/duelView.ts` | Canvas drawing for the live game. |

## Decisions

- **Targets are not shared.** Both players get the same targets from the same seed, but a hit removes the target only on your own screen. The server never has to decide who shot first.
- **Seed is always 9009 in version 1.** The message has a `seed` field for later. Another seed would replace the saved seed on the device and lose the PRO ghost, which was recorded on 9009.
- **Levels** are `normal`, `hard`, `pro` and `impossible`. The level decides the targets and which ghost races along.
- **Start time needs no clock sync.** `start` carries both `at` and the server's `now`. The client waits `at - now` milliseconds from the moment the message arrives.
- **`t` is game time** (`sim.t`, seconds), not wall-clock time. The opponent is drawn about 0.15 s in the past, so movement can be interpolated.
- **Scores are trusted.** Each client reports its own score. That is fine for a booth or friends, not for a public ranking.
- **No accounts.** A player can enter a 3-character name, like on the leaderboard. Without one they appear as P1 or P2. The relay deletes it with the room.

## Connection

- URL: `wss://<relay>/room/<CODE>`. One Durable Object per room code.
- Room code: 4 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (no I, L, O, 0 or 1), about 920,000 codes.
- Invite link: `https://<game>/?duel=<CODE>`. The QR code holds this link.
- `id` is a random string kept in `sessionStorage`, so a page reload in the same tab can return to the room. The server never sends it to the other player, because whoever has it can take that seat.

## Messages

Every message is JSON with a `type`. Maximum size: 1 KB.

### Client to server

| Type | Fields | When |
| --- | --- | --- |
| `join` | `id`, `create` | First message, and again after every reconnect. `create: true` fails if the room is already in use. |
| `level` | `level` | P1 only, between rounds. Clears both ready marks. |
| `name` | `name` | After every join and when the player changes it, between rounds. 1 to 3 characters from A-Z, 0-9 and _. |
| `ready` | `ready` | Player pressed START or ANOTHER ROUND. |
| `pos` | `x`, `y`, `t` | 10 times a second during a round. `x` and `y` are in % of the screen. |
| `shot` | `t`, `x`, `y` | Every shot. |
| `score` | `t`, `pts` | When the score changes, at most 4 times a second. |
| `end` | `final` | The round finished on this device. |
| `leave` | | Player left on purpose. |

### Server to client

| Type | Fields | Meaning |
| --- | --- | --- |
| `room` | `you`, `phase`, `level`, `players`, `wins` | Full room state. Sent after a join and after every change. `players` holds `connected`, `ready` and `name` for each seat. |
| `start` | `seed`, `level`, `at`, `now`, `round` | Both players are ready. `at` is `now` + 4000 ms. |
| `pos`, `shot`, `score` | same as above | Passed on from the opponent, unchanged. |
| `end` | `finals`, `winner`, `wins` | Both finished, or one forfeited. `winner` is `0`, `1` or `null` for a draw. |
| `leave` | | The opponent left on purpose. |
| `error` | `code` | `room_full`, `room_taken`, `bad_message` or `not_allowed`. |

## Room phases

`lobby` → both ready → `playing` → both sent `end` → `result` → both ready → `playing` again

- A round without two `end` messages closes 75 seconds after `at`. A player who did not send `end` loses, whatever their last score was. If neither did, it is a draw.
- If a player disconnects during a round, the seat is kept for 20 seconds. After that the opponent wins the round, unless the disconnected player had already sent `end`.
- If a player disconnects between rounds, the seat is kept for 2 minutes.
- `leave` during a round is an immediate forfeit. It also resets the series.
- An empty room is deleted after 2 minutes. Any room is deleted after 30 minutes without messages.

## Reconnect

1. The client retries after 0.5, 1, 2, 4 and then every 5 seconds.
2. It sends `join` with the same `id` and gets `room`.
3. During a round the local game keeps running. After reconnecting, the client sends its current `score`, and its `end` if it has already finished.
4. If the same `id` connects twice, the newer connection replaces the older one.

After a page reload during a round, the player returns to the room but cannot resume that round, so it counts as a forfeit.

## Relay notes

- Use the Durable Object WebSocket Hibernation API, so an idle room does not keep running. Memory is lost during hibernation, so save the room state to storage on every phase, seat, level or win change. Do not save on `pos`, `shot` or `score`.
- Use Durable Object alarms for the time limits, not `setTimeout`.
- Accept WebSocket connections only from origins listed in an `ALLOWED_ORIGINS` variable.
- Limit each connection to 40 messages a second and close it above that.
- One round is roughly 1,200 messages from both players together. Check the current Cloudflare free-plan limits before deploying.

## Needed before going online

| Needed | For |
| --- | --- |
| Cloudflare login in the Yuyu Studio account | Deploying the relay |
| Netlify login in the yuyu account | Deploying the game |

D1, D2, D3, D5 and D6 can be tested on one computer without any deployment. Testing with a phone needs the relay and the game online.

## Test plan

- Unit tests: room rules (D1) and the client with a fake WebSocket (D3).
- Two browser windows on one computer against the local relay: full series, draw, forfeit, reconnect, reload.
- Single player must stay identical to the original. Run the draw and sound comparison after every task that changes `src/main.ts`.
- Computer against phone on different networks, before the demo is recorded.
