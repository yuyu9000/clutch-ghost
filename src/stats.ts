// Anonymous gameplay counts. Only a few fixed words and one number leave the page:
// never names, leaderboard tags, room codes, player ids or URLs.

export const STATS_URL = 'https://yuyu-stats.yuyu-studio.workers.dev/e';

export type StatsEvent = 'round_start' | 'round_end' | 'duel_start' | 'duel_round_end';

const EVENTS: readonly StatsEvent[] = ['round_start', 'round_end', 'duel_start', 'duel_round_end'];
const LEVELS = ['normal', 'hard', 'pro', 'impossible'] as const;
const SOURCES = ['test', 'booth', 'qr', 'devpost', 'itch', 'github'] as const;

export interface StatsPayload {
  g: 'clutch-ghost';
  e: StatsEvent;
  k: string;
  p: string;
  l: string;
  v: number;
}

export interface StatsEnv {
  search: string;
  language: string;
  webdriver: boolean;
}

/** Builds the payload, or null when nothing may be sent. Pure, so it can be tested. */
export function buildStats(e: StatsEvent, level: string, value: number, env: StatsEnv): StatsPayload | null {
  const params = new URLSearchParams(env.search);
  if (env.webdriver || params.has('nostats')) return null;
  if (!EVENTS.includes(e)) return null;
  const k = (LEVELS as readonly string[]).includes(level) ? level : '';
  const src = params.get('src') ?? '';
  const p = (SOURCES as readonly string[]).includes(src) ? src : 'test';
  const lang = /^[a-z]{2}/i.exec(env.language || '');
  const l = lang ? lang[0].toLowerCase() : '';
  const v = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  return { g: 'clutch-ghost', e, k, p, l, v };
}

/** Sends one event. Never throws: the game must work when this is blocked. */
export function track(e: StatsEvent, level: string, value = 0): void {
  try {
    const payload = buildStats(e, level, value, {
      search: location.search,
      language: navigator.language,
      webdriver: navigator.webdriver === true,
    });
    if (!payload || typeof navigator.sendBeacon !== 'function') return;
    navigator.sendBeacon(STATS_URL, new Blob([JSON.stringify(payload)], { type: 'text/plain' }));
  } catch {
    // ignore
  }
}
