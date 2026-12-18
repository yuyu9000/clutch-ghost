import {
  isRoomCode,
  MAX_MESSAGE_BYTES,
  parseClientMessage,
  type ClientMessage,
  type ErrorCode,
  type ServerMessage,
  type Seat,
} from '../../src/protocol';
import { Room, type Delivery, type RoomSnapshot } from './room';

const ROOM_STORAGE_KEY = 'room';

interface Env {
  ROOMS: DurableObjectNamespace;
  ALLOWED_ORIGINS: string;
}

interface ConnectionAttachment {
  id: string | null;
  seat: Seat | null;
  windowStartedAt: number;
  messageCount: number;
  replaced: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readAttachment(socket: WebSocket): ConnectionAttachment | null {
  const value: unknown = socket.deserializeAttachment();
  if (!isRecord(value)) return null;

  const id = value.id;
  const seat = value.seat;
  const windowStartedAt = value.windowStartedAt;
  const messageCount = value.messageCount;
  const replaced = value.replaced;
  if (id !== null && typeof id !== 'string') return null;
  if (seat !== null && seat !== 0 && seat !== 1) return null;
  if (typeof windowStartedAt !== 'number' || !Number.isFinite(windowStartedAt)) return null;
  if (typeof messageCount !== 'number' || !Number.isInteger(messageCount) || messageCount < 0) return null;
  if (typeof replaced !== 'boolean') return null;

  return { id, seat, windowStartedAt, messageCount, replaced };
}

function stateSignature(snapshot: RoomSnapshot): string {
  return JSON.stringify({
    phase: snapshot.phase,
    level: snapshot.level,
    wins: snapshot.wins,
    lastEnd: snapshot.lastEnd,
    seats: snapshot.seats.map((player) => player && ({
      id: player.id,
      name: player.name,
      connected: player.connected,
      ready: player.ready,
      disconnectedAt: player.disconnectedAt,
      final: player.final,
    })),
  });
}

function errorMessage(code: ErrorCode): ServerMessage {
  return { type: 'error', code };
}

function send(socket: WebSocket, message: ServerMessage): void {
  try {
    socket.send(JSON.stringify(message));
  } catch {
    return;
  }
}

export class DuelRoom {
  private room!: Room;
  private alarmAt: number | null = null;

  constructor(private readonly ctx: DurableObjectState, _env: Env) {
    this.ctx.blockConcurrencyWhile(async () => {
      const snapshot = await this.ctx.storage.get<RoomSnapshot>(ROOM_STORAGE_KEY);
      this.room = snapshot ? Room.fromJSON(snapshot) : new Room(Date.now());
      this.alarmAt = await this.ctx.storage.getAlarm();
      await this.updateAlarm();
    });
  }

  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected a WebSocket upgrade', { status: 426 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const attachment: ConnectionAttachment = {
      id: null,
      seat: null,
      windowStartedAt: Date.now(),
      messageCount: 0,
      replaced: false,
    };
    server.serializeAttachment(attachment);
    this.ctx.acceptWebSocket(server);
    await this.updateAlarm();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(socket: WebSocket, data: string | ArrayBuffer): Promise<void> {
    const attachment = readAttachment(socket);
    if (!attachment || attachment.replaced) return;

    const now = Date.now();
    if (now < attachment.windowStartedAt || now - attachment.windowStartedAt >= 1000) {
      attachment.windowStartedAt = now;
      attachment.messageCount = 1;
    } else {
      attachment.messageCount++;
    }
    socket.serializeAttachment(attachment);
    if (attachment.messageCount > 40) {
      socket.close(1008, 'Message rate exceeded');
      return;
    }

    const text = typeof data === 'string' ? data : new TextDecoder().decode(data);
    if ((typeof data !== 'string' && data.byteLength > MAX_MESSAGE_BYTES) || new TextEncoder().encode(text).byteLength > MAX_MESSAGE_BYTES) {
      send(socket, errorMessage('bad_message'));
      socket.close(1007, 'Message too large');
      return;
    }

    const message = parseClientMessage(text);
    if (!message) {
      send(socket, errorMessage('bad_message'));
      socket.close(1007, 'Invalid message');
      return;
    }

    if (message.type === 'join') {
      if (attachment.id !== null) {
        send(socket, errorMessage('bad_message'));
        socket.close(1007, 'Join already received');
        return;
      }
      await this.join(socket, attachment, message, now);
      return;
    }

    if (attachment.seat === null) {
      send(socket, errorMessage('bad_message'));
      socket.close(1007, 'Join required');
      return;
    }

    const before = this.room.toJSON();
    const deliveries = this.room.message(attachment.seat, message, now);
    if (message.type === 'leave') {
      attachment.seat = null;
      attachment.replaced = true;
      socket.serializeAttachment(attachment);
    }
    await this.syncRoom(before);
    this.sendDeliveries(deliveries);
    if (message.type === 'leave') socket.close(1000, 'Left room');
  }

  async webSocketClose(socket: WebSocket, _code: number, _reason: string, _wasClean: boolean): Promise<void> {
    await this.disconnect(socket);
  }

  async webSocketError(socket: WebSocket, _error: unknown): Promise<void> {
    await this.disconnect(socket);
  }

  async alarm(): Promise<void> {
    this.alarmAt = null;
    const before = this.room.toJSON();
    const deliveries = this.room.tick(Date.now());
    this.sendDeliveries(deliveries);

    if (this.room.expired) {
      for (const socket of this.ctx.getWebSockets()) {
        const attachment = readAttachment(socket);
        if (attachment) {
          attachment.replaced = true;
          socket.serializeAttachment(attachment);
        }
        socket.close(1000, 'Room expired');
      }
      await this.ctx.storage.deleteAll();
      this.room = new Room(Date.now());
      return;
    }

    await this.syncRoom(before);
  }

  private async join(
    socket: WebSocket,
    attachment: ConnectionAttachment,
    message: Extract<ClientMessage, { type: 'join' }>,
    now: number,
  ): Promise<void> {
    const before = this.room.toJSON();
    const result = this.room.join(message.id, message.create, now);
    await this.syncRoom(before);

    if (result.seat === null) {
      send(socket, errorMessage(result.error));
      return;
    }

    this.replaceOlderConnections(message.id, socket);
    socket.serializeAttachment({ ...attachment, id: message.id, seat: result.seat });
    this.sendDeliveries(result.deliveries);
  }

  private replaceOlderConnections(id: string, current: WebSocket): void {
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === current) continue;
      const attachment = readAttachment(socket);
      if (!attachment || attachment.id !== id || attachment.replaced) continue;
      attachment.replaced = true;
      socket.serializeAttachment(attachment);
      socket.close(4001, 'Connection replaced');
    }
  }

  private async disconnect(socket: WebSocket): Promise<void> {
    const attachment = readAttachment(socket);
    if (!attachment || attachment.replaced || attachment.seat === null) return;
    attachment.replaced = true;
    socket.serializeAttachment(attachment);

    const before = this.room.toJSON();
    const deliveries = this.room.disconnect(attachment.seat, Date.now());
    await this.syncRoom(before);
    this.sendDeliveries(deliveries);
  }

  private sendDeliveries(deliveries: Delivery[]): void {
    for (const delivery of deliveries) {
      const socket = this.socketForSeat(delivery.seat);
      if (socket) send(socket, delivery.message);
    }
  }

  private socketForSeat(seat: Seat): WebSocket | null {
    for (const socket of this.ctx.getWebSockets()) {
      const attachment = readAttachment(socket);
      if (attachment?.seat === seat && !attachment.replaced && socket.readyState === WebSocket.OPEN) return socket;
    }
    return null;
  }

  private async syncRoom(before: RoomSnapshot): Promise<void> {
    const after = this.room.toJSON();
    if (!this.room.expired && stateSignature(before) !== stateSignature(after)) {
      await this.ctx.storage.put(ROOM_STORAGE_KEY, after);
    }
    await this.updateAlarm();
  }

  private async updateAlarm(): Promise<void> {
    const deadline = this.room.nextDeadline();
    if (deadline === null) {
      if (this.alarmAt !== null) {
        await this.ctx.storage.deleteAlarm();
        this.alarmAt = null;
      }
    } else if (this.alarmAt === null || deadline < this.alarmAt) {
      await this.ctx.storage.setAlarm(deadline);
      this.alarmAt = deadline;
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const match = /^\/room\/([^/]+)$/.exec(url.pathname);
    if (!match) return new Response('Not found', { status: 404 });

    const code = match[1];
    if (!isRoomCode(code)) return new Response('Bad room code', { status: 400 });

    const origin = request.headers.get('Origin');
    const allowedOrigins = env.ALLOWED_ORIGINS.split(',').map((item) => item.trim()).filter(Boolean);
    if (!origin || !allowedOrigins.includes(origin)) return new Response('Origin not allowed', { status: 403 });

    if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected a WebSocket upgrade', { status: 426 });
    }

    const id = env.ROOMS.idFromName(code);
    return env.ROOMS.get(id).fetch(request);
  },
};