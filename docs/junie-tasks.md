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
