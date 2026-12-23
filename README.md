# Clutch Ghost

A 45-second booth game by Yuyu Studio. You race the recorded run of a better player, the "ghost": the same targets come at the same moments, and the race bar shows whether you are ahead or behind.

**Play the test build:** https://clutch-ghost-test.yuyu-studio.workers.dev

## How it plays

- Tap the targets before they fade. Leave the allies and decoys alone.
- Pick a ghost to race:
  - **NORMAL**: the house run.
  - **HARD**: the ACE run.
  - **PRO**: the developer's recorded run, or the booth's best player once someone signs a run as PRO.
  - **IMPOSSIBLE**: an AI run, with decoys.
- A streak of 9 reaches **CLOUD 9**. A streak of 20 rides the **JET STREAM** for triple points.
- **DUEL**: two phones play the same round side by side. One opens a room, and the other scans its QR code to join. Both see each other's score live, then the result and the series.
- A booth operator panel sits behind the BOOTH OPERATOR button, or a long press in the top-left corner. It records PRO runs, shows the saved ghosts and resets the booth.

## Run it locally

```bash
npm install
npm run dev        # the game on http://localhost:5173
npm run relay:dev  # the duel relay on ws://localhost:8787 (no login needed)
npm test           # Vitest
npm run build      # type check and production build
```

## Duel relay

The duel needs a small relay: a Cloudflare Worker with a Durable Object per room, in `relay/`. It only passes messages between the two players and keeps the room state. The game never sends anything else.

To deploy your own:

1. Log in to Cloudflare with `npx wrangler login`.
2. In `relay/wrangler.jsonc`, set `account_id` to your account, and set `ALLOWED_ORIGINS` to the address where the game will run.
3. Deploy the relay:
   ```bash
   npx wrangler deploy --config relay/wrangler.jsonc
   ```
4. Build the game with the relay address, then deploy it as static files. `web.wrangler.jsonc` is the config used for the test build.
   ```bash
   VITE_RELAY_URL=wss://<your-relay>.workers.dev npm run build
   npx wrangler deploy --config web.wrangler.jsonc
   ```

## Privacy

Anonymous gameplay counts (level, score, duel started) are sent without any personal data or identifiers. Leaderboard names, room codes and player ids are never part of these counts. Add `?nostats` to the URL to send nothing.

## How it was built

Built with JetBrains WebStorm and Junie, together with Claude Code. [AI_SHOWCASE.md](AI_SHOWCASE.md) tells the story: who did what, every Junie task, and what review caught.

## License

[MIT](LICENSE) © 2026 Yuyu Studio
