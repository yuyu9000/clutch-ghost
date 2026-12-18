import { afterEach, describe, expect, it, vi } from 'vitest';
import { DuelClient, type ConnectionStatus, type WebSocketLike } from './net';
import type { ClientMessage, ServerMessage } from './protocol';

class FakeWebSocket implements WebSocketLike {
  readyState = 0;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  readonly sent: ClientMessage[] = [];
  readonly url: string;
  closedWith: { code: number; reason: string } | null = null;

  constructor(url: string) {
    this.url = url;
  }

  open(): void {
    this.readyState = 1;
    this.onopen?.({} as Event);
  }

  receive(message: ServerMessage): void {
    this.onmessage?.({ data: JSON.stringify(message) } as MessageEvent<unknown>);
  }

  drop(code = 1006): void {
    this.readyState = 3;
    this.onclose?.({ code } as CloseEvent);
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as ClientMessage);
  }

  close(code = 1000, reason = ''): void {
    this.closedWith = { code, reason };
    this.readyState = 3;
    this.onclose?.({} as CloseEvent);
  }
}

function makeRoom(): ServerMessage {
  return {
    type: 'room',
    you: 0,
    phase: 'playing',
    level: 'normal',
    players: [
      { connected: true, ready: true, name: null },
      { connected: true, ready: true, name: null },
    ],
    wins: [0, 0],
  };
}

function createClient(): { client: DuelClient; sockets: FakeWebSocket[] } {
  const sockets: FakeWebSocket[] = [];
  const client = new DuelClient('ws://relay.test/', 'ABCD', 'player-id', (url) => {
    const socket = new FakeWebSocket(url);
    sockets.push(socket);
    return socket;
  });
  return { client, sockets };
}

function messagesOf<K extends ClientMessage['type']>(socket: FakeWebSocket, type: K): Extract<ClientMessage, { type: K }>[] {
  return socket.sent.filter((message): message is Extract<ClientMessage, { type: K }> => message.type === type);
}

afterEach(() => {
  vi.useRealTimers();
});

describe('DuelClient reconnect and delivery', () => {
  it('reconnects with the required backoff and rejoins with the same id', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const { client, sockets } = createClient();
    const statuses: ConnectionStatus[] = [];
    client.on('status', (status) => statuses.push(status));
    client.connect(true);

    expect(sockets[0].url).toBe('ws://relay.test/room/ABCD');
    sockets[0].open();
    expect(sockets[0].sent).toEqual([{ type: 'join', id: 'player-id', create: true }]);
    sockets[0].receive(makeRoom());

    const delays = [500, 1000, 2000, 4000, 5000, 5000];
    for (const [index, delay] of delays.entries()) {
      const current = sockets[sockets.length - 1];
      current.drop();
      vi.advanceTimersByTime(delay - 1);
      expect(sockets).toHaveLength(index + 1);
      vi.advanceTimersByTime(1);
      expect(sockets).toHaveLength(index + 2);
      expect(sockets[sockets.length - 1].sent).toEqual([]);
      sockets[sockets.length - 1].open();
      expect(sockets[sockets.length - 1].sent).toEqual([{ type: 'join', id: 'player-id', create: false }]);
    }

    expect(statuses).toContain('connecting');
    expect(statuses).toContain('reconnecting');
    expect(statuses).toContain('open');
    client.close();
    expect(statuses.at(-1)).toBe('closed');
    const count = sockets.length;
    vi.advanceTimersByTime(20_000);
    expect(sockets).toHaveLength(count);
  });

  it.each(['room_full', 'room_taken'] as const)('does not reconnect after %s', (code) => {
    vi.useFakeTimers();
    const { client, sockets } = createClient();
    client.connect(true);
    sockets[0].open();
    sockets[0].receive({ type: 'error', code });
    expect(sockets[0].closedWith?.code).toBe(1000);
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(30_000);
    expect(sockets).toHaveLength(1);
  });

  it('does not reconnect when another tab replaces this connection', () => {
    vi.useFakeTimers();
    const { client, sockets } = createClient();
    const statuses: ConnectionStatus[] = [];
    client.on('status', (status) => statuses.push(status));
    client.connect(true);
    sockets[0].open();
    sockets[0].receive(makeRoom());

    sockets[0].drop(4001);

    expect(client.closeCode).toBe(4001);
    expect(statuses.at(-1)).toBe('closed');
    vi.advanceTimersByTime(10_000);
    expect(sockets).toHaveLength(1);
    client.close();
  });

  it('ignores not_allowed and buffers only the latest score and end while disconnected', () => {
    vi.useFakeTimers();
    const { client, sockets } = createClient();
    const errors: string[] = [];
    client.on('error', (message) => errors.push(message.code));
    client.connect(true);
    sockets[0].open();
    sockets[0].receive(makeRoom());
    sockets[0].receive({ type: 'error', code: 'not_allowed' });
    expect(errors).toEqual([]);
    sockets[0].drop();

    client.send({ type: 'pos', x: 10, y: 20, t: 1 });
    client.send({ type: 'shot', x: 10, y: 20, t: 1 });
    client.send({ type: 'score', pts: 100, t: 1 });
    client.send({ type: 'score', pts: 250, t: 2 });
    client.send({ type: 'end', final: 250 });
    vi.advanceTimersByTime(500);
    sockets[1].open();
    expect(sockets[1].sent).toEqual([{ type: 'join', id: 'player-id', create: false }]);
    sockets[1].receive(makeRoom());
    expect(sockets[1].sent).toEqual([
      { type: 'join', id: 'player-id', create: false },
      { type: 'score', pts: 250, t: 2 },
      { type: 'end', final: 250 },
    ]);
    expect(sockets[1].sent.some((message) => message.type === 'pos' || message.type === 'shot')).toBe(false);
  });

  it('resends the last successful score and end after reconnecting', () => {
    vi.useFakeTimers();
    const { client, sockets } = createClient();
    client.connect(true);
    sockets[0].open();
    sockets[0].receive(makeRoom());
    client.send({ type: 'score', pts: 46000, t: 45 });
    client.send({ type: 'end', final: 46000 });
    sockets[0].drop();

    vi.advanceTimersByTime(500);
    sockets[1].open();
    sockets[1].receive(makeRoom());
    expect(sockets[1].sent).toEqual([
      { type: 'join', id: 'player-id', create: false },
      { type: 'score', pts: 46000, t: 45 },
      { type: 'end', final: 46000 },
    ]);
  });
});

describe('DuelClient rate limits and status', () => {
  it('limits positions and scores while sending the newest score', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const { client, sockets } = createClient();
    const statuses: ConnectionStatus[] = [];
    client.on('status', (status) => statuses.push(status));
    client.connect(true);
    sockets[0].open();
    sockets[0].receive(makeRoom());

    client.send({ type: 'pos', x: 1, y: 1, t: 0 });
    client.send({ type: 'pos', x: 2, y: 2, t: 0.01 });
    expect(messagesOf(sockets[0], 'pos')).toHaveLength(1);
    vi.advanceTimersByTime(100);
    client.send({ type: 'pos', x: 3, y: 3, t: 0.1 });
    expect(messagesOf(sockets[0], 'pos')).toHaveLength(2);

    client.send({ type: 'score', pts: 10, t: 0.1 });
    client.send({ type: 'score', pts: 20, t: 0.2 });
    client.send({ type: 'score', pts: 30, t: 0.3 });
    expect(messagesOf(sockets[0], 'score')).toEqual([{ type: 'score', pts: 10, t: 0.1 }]);
    vi.advanceTimersByTime(250);
    expect(messagesOf(sockets[0], 'score')).toEqual([
      { type: 'score', pts: 10, t: 0.1 },
      { type: 'score', pts: 30, t: 0.3 },
    ]);
    expect(statuses).toEqual(['connecting', 'open']);
    client.close();
  });
});