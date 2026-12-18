import type {
  ClientMessage,
  ErrorCode,
  Level,
  PlayerStatus,
  RoomPhase,
  Seat,
  ServerMessage,
} from './protocol';

export type ConnectionStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';
export type OutgoingMessage = Exclude<ClientMessage, { type: 'join' }>;

export interface WebSocketLike {
  readyState: number;
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  onerror: ((event: Event) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export type WebSocketFactory = (url: string) => WebSocketLike;

type MessageType = ServerMessage['type'];
type MessageHandler<K extends MessageType> = (message: Extract<ServerMessage, { type: K }>) => void;

const RECONNECT_DELAYS = [500, 1000, 2000, 4000, 5000] as const;
const POSITION_INTERVAL = 100;
const SCORE_INTERVAL = 250;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isSeat(value: unknown): value is Seat {
  return value === 0 || value === 1;
}

function isLevel(value: unknown): value is Level {
  return value === 'normal' || value === 'hard' || value === 'pro' || value === 'impossible';
}

function isPhase(value: unknown): value is RoomPhase {
  return value === 'lobby' || value === 'playing' || value === 'result';
}

function isErrorCode(value: unknown): value is ErrorCode {
  return value === 'room_full'
    || value === 'room_taken'
    || value === 'bad_message'
    || value === 'not_allowed';
}

function isPlayerStatus(value: unknown): value is PlayerStatus {
  return isRecord(value) && typeof value.connected === 'boolean' && typeof value.ready === 'boolean';
}

function parseServerMessage(text: string): ServerMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(value) || typeof value.type !== 'string') return null;

  switch (value.type) {
    case 'room':
      if (
        !isSeat(value.you)
        || !isPhase(value.phase)
        || !isLevel(value.level)
        || !Array.isArray(value.players)
        || value.players.length !== 2
        || !isPlayerStatus(value.players[0])
        || !isPlayerStatus(value.players[1])
        || !Array.isArray(value.wins)
        || value.wins.length !== 2
        || !isFiniteNumber(value.wins[0])
        || !isFiniteNumber(value.wins[1])
      ) return null;
      return {
        type: 'room',
        you: value.you,
        phase: value.phase,
        level: value.level,
        players: [value.players[0], value.players[1]],
        wins: [value.wins[0], value.wins[1]],
      };
    case 'start':
      return isFiniteNumber(value.seed)
        && isLevel(value.level)
        && isFiniteNumber(value.at)
        && isFiniteNumber(value.now)
        && isFiniteNumber(value.round)
        ? { type: 'start', seed: value.seed, level: value.level, at: value.at, now: value.now, round: value.round }
        : null;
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
      if (
        !Array.isArray(value.finals)
        || value.finals.length !== 2
        || !(value.finals[0] === null || isFiniteNumber(value.finals[0]))
        || !(value.finals[1] === null || isFiniteNumber(value.finals[1]))
        || !(value.winner === null || isSeat(value.winner))
        || !Array.isArray(value.wins)
        || value.wins.length !== 2
        || !isFiniteNumber(value.wins[0])
        || !isFiniteNumber(value.wins[1])
      ) return null;
      return {
        type: 'end',
        finals: [value.finals[0], value.finals[1]],
        winner: value.winner,
        wins: [value.wins[0], value.wins[1]],
      };
    case 'leave':
      return { type: 'leave' };
    case 'error':
      return isErrorCode(value.code) ? { type: 'error', code: value.code } : null;
    default:
      return null;
  }
}

export class DuelClient {
  private readonly url: string;
  private readonly socketFactory: WebSocketFactory;
  private socket: WebSocketLike | null = null;
  private status: ConnectionStatus = 'closed';
  private started = false;
  private closed = false;
  private joined = false;
  private reconnectIndex = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private scoreTimer: ReturnType<typeof setTimeout> | null = null;
  private lastPositionAt: number | null = null;
  private lastScoreAt: number | null = null;
  private latestScore: Extract<OutgoingMessage, { type: 'score' }> | null = null;
  private latestEnd: Extract<OutgoingMessage, { type: 'end' }> | null = null;
  private pendingScore: Extract<OutgoingMessage, { type: 'score' }> | null = null;
  private pendingEnd: Extract<OutgoingMessage, { type: 'end' }> | null = null;
  private lastCloseCode: number | null = null;
  private readonly statusHandlers = new Set<(status: ConnectionStatus) => void>();
  private readonly messageHandlers = new Map<MessageType, Set<(message: ServerMessage) => void>>();

  get closeCode(): number | null {
    return this.lastCloseCode;
  }

  constructor(
    relayUrl: string,
    private readonly roomCode: string,
    private readonly playerId: string,
    socketFactory: WebSocketFactory = (url) => new WebSocket(url),
  ) {
    this.url = `${relayUrl.replace(/\/+$/, '')}/room/${encodeURIComponent(roomCode)}`;
    this.socketFactory = socketFactory;
  }

  connect(create: boolean): void {
    if (this.started || this.closed) return;
    this.started = true;
    this.setStatus('connecting');
    this.openSocket(create);
  }

  send(message: OutgoingMessage): void {
    if (this.closed) return;

    if (message.type === 'pos') {
      if (!this.joined || !this.isOpen()) return;
      const now = Date.now();
      if (this.lastPositionAt !== null && now - this.lastPositionAt < POSITION_INTERVAL) return;
      if (this.write(message)) this.lastPositionAt = now;
      return;
    }

    if (message.type === 'shot') {
      if (this.joined && this.isOpen()) this.write(message);
      return;
    }

    if (message.type === 'score') {
      this.latestScore = message;
      this.pendingScore = message;
      this.flushPending();
      return;
    }

    if (message.type === 'end') {
      this.latestEnd = message;
      this.pendingEnd = message;
      this.flushPending();
      return;
    }

    if (this.joined && this.isOpen()) this.write(message);
  }

  on(type: 'status', handler: (status: ConnectionStatus) => void): void;
  on<K extends MessageType>(type: K, handler: MessageHandler<K>): void;
  on(
    type: 'status' | MessageType,
    handler: ((status: ConnectionStatus) => void) | ((message: ServerMessage) => void),
  ): void {
    if (type === 'status') {
      this.statusHandlers.add(handler as (status: ConnectionStatus) => void);
      return;
    }

    const wrapped = (message: ServerMessage): void => {
      if (message.type === type) (handler as (message: ServerMessage) => void)(message);
    };
    const handlers = this.messageHandlers.get(type) ?? new Set<(message: ServerMessage) => void>();
    handlers.add(wrapped);
    this.messageHandlers.set(type, handlers);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.joined = false;
    this.clearTimers();
    const socket = this.socket;
    this.socket = null;
    if (socket && socket.readyState < 2) socket.close(1000, 'Client closed');
    this.setStatus('closed');
  }

  private openSocket(create: boolean): void {
    if (this.closed) return;

    let socket: WebSocketLike;
    try {
      socket = this.socketFactory(this.url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    this.joined = false;

    socket.onopen = () => {
      if (this.socket !== socket || this.closed) return;
      this.setStatus('open');
      this.write({ type: 'join', id: this.playerId, create });
    };
    socket.onmessage = (event) => {
      if (this.socket !== socket || this.closed || typeof event.data !== 'string') return;
      const message = parseServerMessage(event.data);
      if (!message) return;
      this.handleMessage(message);
    };
    socket.onerror = () => this.handleDisconnect(socket);
    socket.onclose = (event) => this.handleDisconnect(socket, event.code);
  }

  private handleMessage(message: ServerMessage): void {
    if (message.type === 'error') {
      if (message.code === 'not_allowed') return;
      this.emitMessage(message);
      if (message.code === 'room_full' || message.code === 'room_taken') this.close();
      return;
    }

    if (message.type === 'start' || message.type === 'end') {
      this.latestScore = null;
      this.latestEnd = null;
      this.pendingScore = null;
      this.pendingEnd = null;
      if (this.scoreTimer !== null) {
        clearTimeout(this.scoreTimer);
        this.scoreTimer = null;
      }
    }

    if (message.type === 'room') {
      this.joined = true;
      this.reconnectIndex = 0;
      if (this.latestScore) this.pendingScore = this.latestScore;
      if (this.latestEnd) this.pendingEnd = this.latestEnd;
      this.flushPending();
    }
    this.emitMessage(message);
  }

  private flushPending(): void {
    if (!this.joined || !this.isOpen()) return;

    if (this.pendingScore) {
      const wait = this.lastScoreAt === null ? 0 : SCORE_INTERVAL - (Date.now() - this.lastScoreAt);
      if (wait > 0) {
        if (this.scoreTimer === null) {
          this.scoreTimer = setTimeout(() => {
            this.scoreTimer = null;
            this.flushPending();
          }, wait);
        }
        return;
      }

      if (!this.write(this.pendingScore)) return;
      this.pendingScore = null;
      this.lastScoreAt = Date.now();
    }

    if (this.pendingEnd && this.write(this.pendingEnd)) this.pendingEnd = null;
  }

  private write(message: ClientMessage): boolean {
    const socket = this.socket;
    if (!socket || socket.readyState !== 1) return false;
    try {
      socket.send(JSON.stringify(message));
      return true;
    } catch {
      this.handleDisconnect(socket);
      return false;
    }
  }

  private isOpen(): boolean {
    return this.socket?.readyState === 1;
  }

  private handleDisconnect(socket: WebSocketLike, code?: number): void {
    if (this.socket !== socket || this.closed) return;
    this.socket = null;
    this.joined = false;
    if (code === 4001) {
      this.lastCloseCode = code;
      this.closed = true;
      this.clearTimers();
      this.setStatus('closed');
      return;
    }
    if (this.latestScore) this.pendingScore = this.latestScore;
    if (this.latestEnd) this.pendingEnd = this.latestEnd;
    if (this.scoreTimer !== null) {
      clearTimeout(this.scoreTimer);
      this.scoreTimer = null;
    }
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.closed || this.reconnectTimer !== null) return;
    this.setStatus('reconnecting');
    const delay = RECONNECT_DELAYS[Math.min(this.reconnectIndex, RECONNECT_DELAYS.length - 1)];
    this.reconnectIndex++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket(false);
    }, delay);
  }

  private setStatus(status: ConnectionStatus): void {
    if (this.status === status) return;
    this.status = status;
    for (const handler of this.statusHandlers) handler(status);
  }

  private emitMessage(message: ServerMessage): void {
    const handlers = this.messageHandlers.get(message.type);
    if (handlers) for (const handler of handlers) handler(message);
  }

  private clearTimers(): void {
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    if (this.scoreTimer !== null) clearTimeout(this.scoreTimer);
    this.reconnectTimer = null;
    this.scoreTimer = null;
  }
}