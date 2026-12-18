export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 4;
export const MAX_MESSAGE_BYTES = 1024;

export type Seat = 0 | 1;
export type Level = 'normal' | 'hard' | 'pro' | 'impossible';
export type RoomPhase = 'lobby' | 'playing' | 'result';

export interface JoinMessage {
  type: 'join';
  id: string;
  create: boolean;
}

export interface LevelMessage {
  type: 'level';
  level: Level;
}

export interface NameMessage {
  type: 'name';
  name: string;
}

export interface ReadyMessage {
  type: 'ready';
  ready: boolean;
}

export interface PositionMessage {
  type: 'pos';
  x: number;
  y: number;
  t: number;
}

export interface ShotMessage {
  type: 'shot';
  t: number;
  x: number;
  y: number;
}

export interface ScoreMessage {
  type: 'score';
  t: number;
  pts: number;
}

export interface ClientEndMessage {
  type: 'end';
  final: number;
}

export interface LeaveMessage {
  type: 'leave';
}

export type ClientMessage =
  | JoinMessage
  | LevelMessage
  | NameMessage
  | ReadyMessage
  | PositionMessage
  | ShotMessage
  | ScoreMessage
  | ClientEndMessage
  | LeaveMessage;

export interface PlayerStatus {
  connected: boolean;
  ready: boolean;
  name: string | null;
}

export interface RoomMessage {
  type: 'room';
  you: Seat;
  phase: RoomPhase;
  level: Level;
  players: [PlayerStatus, PlayerStatus];
  wins: [number, number];
}

export interface StartMessage {
  type: 'start';
  seed: number;
  level: Level;
  at: number;
  now: number;
  round: number;
}

export interface ServerEndMessage {
  type: 'end';
  finals: [number | null, number | null];
  winner: Seat | null;
  wins: [number, number];
}

export type ErrorCode = 'room_full' | 'room_taken' | 'bad_message' | 'not_allowed';

export interface ErrorMessage {
  type: 'error';
  code: ErrorCode;
}

export type ServerMessage =
  | RoomMessage
  | StartMessage
  | PositionMessage
  | ShotMessage
  | ScoreMessage
  | ServerEndMessage
  | LeaveMessage
  | ErrorMessage;

export type RoomCode = string;

export function makeRoomCode(random: () => number = Math.random): RoomCode {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    const sample = random();
    const bounded = Number.isFinite(sample) ? Math.min(Math.max(sample, 0), 1 - Number.EPSILON) : 0;
    code += ROOM_CODE_ALPHABET[Math.floor(bounded * ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

export function isRoomCode(text: string): text is RoomCode {
  return text.length === ROOM_CODE_LENGTH && [...text].every((character) => ROOM_CODE_ALPHABET.includes(character));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isLevel(value: unknown): value is Level {
  return value === 'normal' || value === 'hard' || value === 'pro' || value === 'impossible';
}

export function parseClientMessage(text: string): ClientMessage | null {
  if (new TextEncoder().encode(text).byteLength > MAX_MESSAGE_BYTES) return null;

  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(value) || typeof value.type !== 'string') return null;

  switch (value.type) {
    case 'join':
      return typeof value.id === 'string' && value.id.length > 0 && typeof value.create === 'boolean'
        ? { type: 'join', id: value.id, create: value.create }
        : null;
    case 'level':
      return isLevel(value.level) ? { type: 'level', level: value.level } : null;
    case 'name':
      return typeof value.name === 'string' && /^[A-Z0-9_]{1,3}$/.test(value.name)
        ? { type: 'name', name: value.name }
        : null;
    case 'ready':
      return typeof value.ready === 'boolean' ? { type: 'ready', ready: value.ready } : null;
    case 'pos':
      return isFiniteNumber(value.x) && isFiniteNumber(value.y) && isFiniteNumber(value.t)
        ? { type: 'pos', x: value.x, y: value.y, t: value.t }
        : null;
    case 'shot':
      return isFiniteNumber(value.t) && isFiniteNumber(value.x) && isFiniteNumber(value.y)
        ? { type: 'shot', t: value.t, x: value.x, y: value.y }
        : null;
    case 'score':
      return isFiniteNumber(value.t) && isFiniteNumber(value.pts)
        ? { type: 'score', t: value.t, pts: value.pts }
        : null;
    case 'end':
      return isFiniteNumber(value.final) ? { type: 'end', final: value.final } : null;
    case 'leave':
      return { type: 'leave' };
    default:
      return null;
  }
}