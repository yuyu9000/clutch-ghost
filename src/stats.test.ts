import { describe, expect, it } from 'vitest';
import { buildStats } from './stats';

const env = { search: '', language: 'he-IL', webdriver: false };

describe('stats', () => {
  it('sends only the fixed fields', () => {
    expect(buildStats('round_end', 'hard', 41230.4, env)).toEqual({ g: 'clutch-ghost', e: 'round_end', k: 'hard', p: 'test', l: 'he', v: 41230 });
  });

  it('never includes the leaderboard tag or other typed text', () => {
    for (const typed of ['NOA', 'YUY', 'ab_', '5BYH', 'https://example.com/?duel=5BYH']) {
      const payload = buildStats('round_end', typed, 100, env);
      expect(payload?.k).toBe('');
      expect(JSON.stringify(payload)).not.toContain(typed);
    }
  });

  it('keeps only known sources', () => {
    expect(buildStats('duel_start', 'pro', 0, { ...env, search: '?src=booth' })?.p).toBe('booth');
    expect(buildStats('duel_start', 'pro', 0, { ...env, search: '?src=NOA' })?.p).toBe('test');
  });

  it('sends nothing from bots or with ?nostats', () => {
    expect(buildStats('round_start', 'normal', 0, { ...env, webdriver: true })).toBeNull();
    expect(buildStats('round_start', 'normal', 0, { ...env, search: '?nostats' })).toBeNull();
  });
});
