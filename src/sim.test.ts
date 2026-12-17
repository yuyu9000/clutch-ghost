import { describe, expect, it } from 'vitest';
import devRun from './data/devRun.json';
import { makeSchedule, Sim } from './sim';
import type { Spawn } from './state';

function target(kind: Spawn['kind'], life = 1): Spawn {
  return { t: 0, x: 50, y: 50, kind, life, vx: 0, vy: 0, spin: 0 };
}

describe('makeSchedule', () => {
  it('is deterministic and generates the expected standard and impossible schedules', () => {
    const standard = makeSchedule(9009);
    expect(makeSchedule(9009)).toEqual(standard);
    expect(standard).toHaveLength(116);
    expect(standard.filter((spawn) => spawn.kind === 'decoy')).toHaveLength(0);

    const impossible = makeSchedule(9009, true);
    expect(impossible).toHaveLength(111);
    expect(impossible.filter((spawn) => spawn.kind === 'decoy')).toHaveLength(13);
    expect(makeSchedule(9010)).not.toEqual(standard);
  });
});

describe('developer run replay', () => {
  it('replays to the stable simulation score', () => {
    const sim = new Sim(makeSchedule(9009));
    let shotIndex = 0;

    while (sim.t < 45) {
      sim.step(1 / 60);
      while (shotIndex < devRun.shots.length && devRun.shots[shotIndex][0] <= sim.t) {
        const shot = devRun.shots[shotIndex++];
        sim.shoot(shot[1], shot[2], 0.46);
      }
    }

    expect(sim.score).toBe(46000);
  });
});

describe('decoys', () => {
  it.each([
    { startingScore: 500, expectedScore: 300 },
    { startingScore: 100, expectedScore: 0 },
  ])('subtracts 200 points without going below zero', ({ startingScore, expectedScore }) => {
    const sim = new Sim([target('decoy')]);
    sim.step(1 / 60);
    sim.score = startingScore;
    sim.combo = 5;

    expect(sim.shoot(50, 50, 1)).toMatchObject({ type: 'decoy', pts: -200 });
    expect(sim.score).toBe(expectedScore);
    expect(sim.combo).toBe(0);
  });

  it('awards points when one expires and preserves the combo', () => {
    const sim = new Sim([target('decoy', 0.15)]);
    sim.combo = 7;

    sim.step(0.1);

    expect(sim.score).toBe(150);
    expect(sim.dodged).toBe(1);
    expect(sim.combo).toBe(7);
  });
});

describe('allies', () => {
  it.each([
    { startingScore: 500, expectedScore: 350 },
    { startingScore: 100, expectedScore: 0 },
  ])('subtracts 150 points without going below zero', ({ startingScore, expectedScore }) => {
    const sim = new Sim([target('ally')]);
    sim.step(1 / 60);
    sim.score = startingScore;
    sim.combo = 5;

    expect(sim.shoot(50, 50, 1)).toMatchObject({ type: 'ally', pts: -150 });
    expect(sim.score).toBe(expectedScore);
    expect(sim.combo).toBe(0);
  });
});

describe('score multiplier', () => {
  it('applies combo milestones before and during clutch time', () => {
    const sim = new Sim([]);

    sim.combo = 0;
    expect(sim.mult).toBe(1);
    sim.combo = 5;
    expect(sim.mult).toBe(1.5);
    sim.combo = 8;
    expect(sim.mult).toBe(1.5);
    sim.combo = 9;
    expect(sim.mult).toBe(3);
    sim.combo = 19;
    expect(sim.mult).toBe(5);
    sim.combo = 20;
    expect(sim.mult).toBe(9);

    sim.t = 35;
    sim.combo = 0;
    expect(sim.mult).toBe(2);
    sim.combo = 20;
    expect(sim.mult).toBe(18);
  });
});