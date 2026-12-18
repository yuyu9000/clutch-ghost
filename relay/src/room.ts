import type {
  ClientMessage,
  ErrorCode,
  Level,
  PlayerStatus,
  RoomPhase,
  ServerMessage,
  Seat,
} from '../../src/protocol';

const ROUND_SEED = 9009;
const ROUND_START_DELAY = 4000;
const ROUND_TIMEOUT = 75_000;
const PLAY_DISCONNECT_GRACE = 20_000;
const LOBBY_DISCONNECT_GRACE = 120_000;
const EMPTY_ROOM_TIMEOUT = 120_000;
const ROOM_IDLE_TIMEOUT = 30 * 60_000;

type MessageFromPlayer = Exclude<ClientMessage, { type: 'join' }>;
type ForwardMessage = Extract<MessageFromPlayer, { type: 'pos' | 'shot' | 'score' }>;
type DeadlineEntry =
  | { kind: 'idle'; at: number }
  | { kind: 'empty'; at: number }
  | { kind: 'round'; at: number }
  | { kind: 'disconnect'; seat: Seat; at: number };

interface SeatState {
  id: string;
  name: string | null;
  connected: boolean;
  ready: boolean;
  disconnectedAt: number | null;
  score: number | null;
  final: number | null;
}

export interface RoomSnapshot {
  phase: RoomPhase;
  level: Level;
  seats: [SeatState | null, SeatState | null];
  wins: [number, number];
  round: number;
  startsAt: number | null;
  roundDeadline: number | null;
  lastActivityAt: number;
  emptySince: number | null;
  expired: boolean;
  lastEnd?: Extract<ServerMessage, { type: 'end' }> | null;
}

export interface Delivery {
  seat: Seat;
  message: ServerMessage;
}

export type JoinResult =
  | { seat: Seat; deliveries: Delivery[] }
  | { seat: null; error: ErrorCode };

function isLevel(level: string): level is Level {
  return level === 'normal' || level === 'hard' || level === 'pro' || level === 'impossible';
}

function otherSeat(seat: Seat): Seat {
  return seat === 0 ? 1 : 0;
}

export class Room {
  phase: RoomPhase;
  level: Level;
  wins: [number, number];
  round: number;
  startsAt: number | null;
  roundDeadline: number | null;
  lastActivityAt: number;
  emptySince: number | null;
  expired: boolean;
  private seats: [SeatState | null, SeatState | null];
  private lastEnd: Extract<ServerMessage, { type: 'end' }> | null;

  constructor(now = 0) {
    this.phase = 'lobby';
    this.level = 'normal';
    this.wins = [0, 0];
    this.round = 0;
    this.startsAt = null;
    this.roundDeadline = null;
    this.lastActivityAt = now;
    this.emptySince = now;
    this.expired = false;
    this.seats = [null, null];
    this.lastEnd = null;
  }

  join(id: string, create: boolean, now: number): JoinResult {
    this.lastActivityAt = now;
    if (this.expired) return { seat: null, error: 'room_full' };
    if (create && this.seats.some((player) => player !== null)) return { seat: null, error: 'room_taken' };

    let seat = this.seats.findIndex((player) => player?.id === id);
    if (seat < 0) seat = this.seats.findIndex((player) => player === null);
    if (seat < 0) return { seat: null, error: 'room_full' };

    const joinedSeat = seat as Seat;
    const previous = this.seats[joinedSeat];
    if (previous) {
      previous.connected = true;
      previous.disconnectedAt = null;
    } else {
      this.seats[joinedSeat] = {
        id,
        name: null,
        connected: true,
        ready: false,
        disconnectedAt: null,
        score: null,
        final: null,
      };
    }
    this.emptySince = null;
    const deliveries = this.roomMessages();
    if (this.phase === 'result' && this.lastEnd) deliveries.push({ seat: joinedSeat, message: this.lastEnd });
    return { seat: joinedSeat, deliveries };
  }

  message(seat: Seat, message: MessageFromPlayer, now: number): Delivery[] {
    this.lastActivityAt = now;
    const player = this.seats[seat];
    if (!player?.connected || this.expired) return this.error(seat, 'not_allowed');

    switch (message.type) {
      case 'level':
        if (seat !== 0 || (this.phase !== 'lobby' && this.phase !== 'result') || !isLevel(message.level)) {
          return this.error(seat, 'not_allowed');
        }
        this.level = message.level;
        this.clearReady();
        return this.roomMessages();
      case 'name':
        if ((this.phase !== 'lobby' && this.phase !== 'result') || !/^[A-Z0-9_]{1,3}$/.test(message.name)) {
          return this.error(seat, 'not_allowed');
        }
        player.name = message.name;
        return this.roomMessages();
      case 'ready':
        if (this.phase !== 'lobby' && this.phase !== 'result') return this.error(seat, 'not_allowed');
        player.ready = message.ready;
        if (this.seats[0]?.connected && this.seats[1]?.connected && this.seats[0].ready && this.seats[1].ready) {
          return this.startRound(now);
        }
        return this.roomMessages();
      case 'pos':
      case 'shot':
      case 'score':
        if (this.phase !== 'playing') return this.error(seat, 'not_allowed');
        if (message.type === 'score') player.score = message.pts;
        return this.forward(seat, message);
      case 'end':
        if (this.phase !== 'playing' || player.final !== null) return this.error(seat, 'not_allowed');
        player.final = message.final;
        player.score = message.final;
        if (this.seats[0]?.final !== null && this.seats[1]?.final !== null) return this.finishRound();
        return [];
      case 'leave':
        return this.leave(seat);
    }
  }

  disconnect(seat: Seat, now: number): Delivery[] {
    const player = this.seats[seat];
    if (!player?.connected || this.expired) return [];
    this.lastActivityAt = now;
    player.connected = false;
    player.disconnectedAt = now;
    player.ready = false;
    this.updateEmptySince(now);
    return this.roomMessages();
  }

  tick(now: number): Delivery[] {
    const deliveries: Delivery[] = [];
    while (!this.expired) {
      const deadline = this.nextDeadlineEntry();
      if (!deadline || deadline.at > now) break;

      if (deadline.kind === 'idle' || deadline.kind === 'empty') {
        this.expired = true;
        break;
      }
      if (deadline.kind === 'round') {
        const firstEnded = this.seats[0]?.final !== null && this.seats[0] !== null;
        const secondEnded = this.seats[1]?.final !== null && this.seats[1] !== null;
        const winner = firstEnded === secondEnded ? null : firstEnded ? 0 : 1;
        deliveries.push(...this.finishRound(winner));
        continue;
      }

      const player = this.seats[deadline.seat];
      if (!player || player.connected || player.disconnectedAt === null) continue;
      if (this.phase === 'playing') {
        deliveries.push(...this.finishRound(otherSeat(deadline.seat)));
      } else {
        this.seats[deadline.seat] = null;
        if (this.phase === 'result') {
          this.phase = 'lobby';
          this.lastEnd = null;
        }
        this.updateEmptySince(now);
        deliveries.push(...this.roomMessages());
      }
    }
    return deliveries;
  }

  nextDeadline(): number | null {
    return this.nextDeadlineEntry()?.at ?? null;
  }

  toJSON(): RoomSnapshot {
    return {
      phase: this.phase,
      level: this.level,
      seats: this.seats.map((player) => player ? { ...player } : null) as [SeatState | null, SeatState | null],
      wins: [...this.wins],
      round: this.round,
      startsAt: this.startsAt,
      roundDeadline: this.roundDeadline,
      lastActivityAt: this.lastActivityAt,
      emptySince: this.emptySince,
      expired: this.expired,
      lastEnd: this.lastEnd,
    };
  }

  static fromJSON(snapshot: RoomSnapshot): Room {
    const room = new Room(snapshot.lastActivityAt);
    room.phase = snapshot.phase;
    room.level = snapshot.level;
    room.seats = snapshot.seats.map((player) => player ? { ...player } : null) as [SeatState | null, SeatState | null];
    room.wins = [...snapshot.wins];
    room.round = snapshot.round;
    room.startsAt = snapshot.startsAt;
    room.roundDeadline = snapshot.roundDeadline;
    room.lastActivityAt = snapshot.lastActivityAt;
    room.emptySince = snapshot.emptySince;
    room.expired = snapshot.expired;
    room.lastEnd = snapshot.lastEnd ?? null;
    return room;
  }

  private startRound(now: number): Delivery[] {
    this.phase = 'playing';
    this.lastEnd = null;
    this.round++;
    this.startsAt = now + ROUND_START_DELAY;
    this.roundDeadline = this.startsAt + ROUND_TIMEOUT;
    for (const player of this.seats) {
      if (!player) continue;
      player.ready = false;
      player.score = null;
      player.final = null;
    }
    const start: ServerMessage = {
      type: 'start',
      seed: ROUND_SEED,
      level: this.level,
      at: this.startsAt,
      now,
      round: this.round,
    };
    return [...this.broadcast(start), ...this.roomMessages()];
  }

  private finishRound(forcedWinner?: Seat | null, resetSeries = false): Delivery[] {
    const finals: [number | null, number | null] = [
      this.seats[0]?.final ?? this.seats[0]?.score ?? null,
      this.seats[1]?.final ?? this.seats[1]?.score ?? null,
    ];
    let winner: Seat | null;
    if (forcedWinner !== undefined) {
      winner = forcedWinner;
    } else if (finals[0] === null) {
      winner = finals[1] === null ? null : 1;
    } else if (finals[1] === null) {
      winner = 0;
    } else {
      winner = finals[0] === finals[1] ? null : finals[0] > finals[1] ? 0 : 1;
    }

    if (winner !== null) this.wins[winner]++;
    if (resetSeries) this.wins = [0, 0];
    this.phase = 'result';
    this.roundDeadline = null;
    this.startsAt = null;
    const result: ServerMessage = { type: 'end', finals, winner, wins: [...this.wins] };
    this.lastEnd = result;
    return [...this.broadcast(result), ...this.roomMessages()];
  }

  private leave(seat: Seat): Delivery[] {
    const opponent = otherSeat(seat);
    const deliveries = this.phase === 'playing'
      ? this.finishRound(opponent, true).filter((delivery) => delivery.seat !== seat)
      : [];
    this.wins = [0, 0];
    this.seats[seat] = null;
    if (this.phase !== 'playing') {
      this.phase = 'lobby';
      this.startsAt = null;
      this.roundDeadline = null;
      this.lastEnd = null;
    }
    this.clearReady();
    this.updateEmptySince(this.lastActivityAt);
    if (this.seats[opponent]?.connected) deliveries.push({ seat: opponent, message: { type: 'leave' } });
    deliveries.push(...this.roomMessages());
    return deliveries;
  }

  private forward(seat: Seat, message: ForwardMessage): Delivery[] {
    const recipient = otherSeat(seat);
    return this.seats[recipient]?.connected ? [{ seat: recipient, message }] : [];
  }

  private roomMessages(): Delivery[] {
    const players: [PlayerStatus, PlayerStatus] = [
      {
        connected: Boolean(this.seats[0]?.connected),
        ready: Boolean(this.seats[0]?.ready),
        name: this.seats[0]?.name ?? null,
      },
      {
        connected: Boolean(this.seats[1]?.connected),
        ready: Boolean(this.seats[1]?.ready),
        name: this.seats[1]?.name ?? null,
      },
    ];
    const wins: [number, number] = [...this.wins];
    const messages: Delivery[] = [];
    for (const seat of [0, 1] as const) {
      if (this.seats[seat]?.connected) {
        messages.push({ seat, message: { type: 'room', you: seat, phase: this.phase, level: this.level, players, wins } });
      }
    }
    return messages;
  }

  private broadcast(message: ServerMessage): Delivery[] {
    return ([0, 1] as const)
      .filter((seat) => this.seats[seat]?.connected)
      .map((seat) => ({ seat, message }));
  }

  private error(seat: Seat, code: ErrorCode): Delivery[] {
    return [{ seat, message: { type: 'error', code } }];
  }

  private clearReady(): void {
    for (const player of this.seats) if (player) player.ready = false;
  }

  private updateEmptySince(now: number): void {
    this.emptySince = this.seats.some((player) => player?.connected) ? null : (this.emptySince ?? now);
  }

  private nextDeadlineEntry(): DeadlineEntry | null {
    if (this.expired) return null;
    const entries: DeadlineEntry[] = [
      { kind: 'idle', at: this.lastActivityAt + ROOM_IDLE_TIMEOUT },
    ];
    if (this.emptySince !== null) entries.push({ kind: 'empty', at: this.emptySince + EMPTY_ROOM_TIMEOUT });
    if (this.phase === 'playing' && this.roundDeadline !== null) entries.push({ kind: 'round', at: this.roundDeadline });
    for (const seat of [0, 1] as const) {
      const player = this.seats[seat];
      if (
        player
        && !player.connected
        && player.disconnectedAt !== null
        && !(this.phase === 'playing' && player.final !== null)
      ) {
        const grace = this.phase === 'playing' ? PLAY_DISCONNECT_GRACE : LOBBY_DISCONNECT_GRACE;
        entries.push({ kind: 'disconnect', seat, at: player.disconnectedAt + grace });
      }
    }
    entries.sort((a, b) => a.at - b.at);
    return entries[0] ?? null;
  }
}