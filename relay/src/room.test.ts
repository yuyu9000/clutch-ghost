import { describe, expect, it } from 'vitest';
import { isRoomCode, makeRoomCode, parseClientMessage, type ClientMessage, type Seat } from '../../src/protocol';
import { Room, type Delivery } from './room';

function roomWithPlayers(): Room {
  const room = new Room(0);
  if (room.join('player-one-secret', true, 0).seat !== 0) throw new Error('First player did not join');
  if (room.join('player-two-secret', false, 1).seat !== 1) throw new Error('Second player did not join');
  return room;
}

function readyBoth(room: Room, now: number): Delivery[] {
  room.message(0, { type: 'ready', ready: true }, now);
  return room.message(1, { type: 'ready', ready: true }, now + 1);
}

function serverMessages(deliveries: Delivery[], type: string): Delivery[] {
  return deliveries.filter((delivery) => delivery.message.type === type);
}

function message(room: Room, seat: Seat, value: Exclude<ClientMessage, { type: 'join' }>, now: number): Delivery[] {
  return room.message(seat, value, now);
}

function joinDeliveries(room: Room, id: string, create: boolean, now: number): Delivery[] {
  const result = room.join(id, create, now);
  if (result.seat === null) throw new Error(`Join failed: ${result.error}`);
  return result.deliveries;
}

describe('protocol helpers', () => {
  it('generates and validates four-character room codes', () => {
    expect(makeRoomCode(() => 0)).toBe('AAAA');
    expect(makeRoomCode(() => 0.999999)).toHaveLength(4);
    expect(isRoomCode('ABCD')).toBe(true);
    expect(isRoomCode('A0CD')).toBe(false);
    expect(isRoomCode('abcd')).toBe(false);
  });

  it('rejects oversized, malformed, incomplete, unknown, and non-finite messages', () => {
    expect(parseClientMessage(' '.repeat(1025))).toBeNull();
    expect(parseClientMessage('{')).toBeNull();
    expect(parseClientMessage('{"type":"unknown"}')).toBeNull();
    expect(parseClientMessage('{"type":"join","id":"p1"}')).toBeNull();
    expect(parseClientMessage('{"type":"score","t":1,"pts":null}')).toBeNull();
    expect(parseClientMessage('{"type":"pos","x":1,"y":2,"t":1e400}')).toBeNull();
    expect(parseClientMessage('{"type":"leave"}')).toEqual({ type: 'leave' });
  });

  it('accepts valid names and rejects invalid name formats', () => {
    expect(parseClientMessage('{"type":"name","name":"Y2_"}')).toEqual({ type: 'name', name: 'Y2_' });
    for (const name of ['', 'ABCD', 'lower', '<b>']) {
      expect(parseClientMessage(JSON.stringify({ type: 'name', name }))).toBeNull();
    }
  });
});

describe('room join and ready rules', () => {
  it('admits two players and rejects a third as room_full', () => {
    const room = roomWithPlayers();
    expect(room.join('player-three-secret', false, 2)).toEqual({ seat: null, error: 'room_full' });
  });

  it('rejects create on a used room as room_taken', () => {
    const room = roomWithPlayers();
    expect(room.join('another-player', true, 2)).toEqual({ seat: null, error: 'room_taken' });
  });

  it('rejects a full room without assigning the rejected connection a seat', () => {
    const room = roomWithPlayers();
    expect(room.join('player-three-secret', false, 2)).toEqual({ seat: null, error: 'room_full' });
  });

  it('sends start only after both players are ready', () => {
    const room = roomWithPlayers();
    expect(serverMessages(room.message(0, { type: 'ready', ready: true }, 10), 'start')).toHaveLength(0);
    const deliveries = room.message(1, { type: 'ready', ready: true }, 11);
    expect(serverMessages(deliveries, 'start')).toHaveLength(2);
    expect(room.phase).toBe('playing');
  });
});

describe('room round rules', () => {
  it('allows names between rounds, rejects changes during play, and preserves them on reconnect and restore', () => {
    const room = roomWithPlayers();
    expect(room.message(0, { type: 'name', name: 'YUV' }, 2).map(({ message: value }) => value)).toEqual([
      {
        type: 'room', you: 0, phase: 'lobby', level: 'normal',
        players: [{ connected: true, ready: false, name: 'YUV' }, { connected: true, ready: false, name: null }],
        wins: [0, 0],
      },
      {
        type: 'room', you: 1, phase: 'lobby', level: 'normal',
        players: [{ connected: true, ready: false, name: 'YUV' }, { connected: true, ready: false, name: null }],
        wins: [0, 0],
      },
    ]);

    readyBoth(room, 10);
    expect(room.message(0, { type: 'name', name: 'NEW' }, 20)).toEqual([
      { seat: 0, message: { type: 'error', code: 'not_allowed' } },
    ]);
    room.message(0, { type: 'end', final: 100 }, 30);
    room.message(1, { type: 'end', final: 90 }, 31);
    room.message(0, { type: 'name', name: 'ACE' }, 32);
    expect(room.toJSON().seats[0]?.name).toBe('ACE');

    room.disconnect(0, 33);
    const joined = room.join('player-one-secret', false, 34);
    expect(joined.seat).toBe(0);
    expect(joined.seat === null ? null : joined.deliveries.find(({ seat }) => seat === 0)?.message)
      .toMatchObject({ type: 'room', players: [{ name: 'ACE' }, { name: null }] });

    const restored = Room.fromJSON(JSON.parse(JSON.stringify(room.toJSON())) as ReturnType<Room['toJSON']>);
    expect(restored.toJSON()).toEqual(room.toJSON());
  });

  it('clears a name when its disconnected seat is freed', () => {
    const room = roomWithPlayers();
    room.message(0, { type: 'name', name: 'YUV' }, 2);
    room.disconnect(0, 10);

    const deliveries = room.tick(120_010);
    expect(room.toJSON().seats[0]).toBeNull();
    expect(serverMessages(deliveries, 'room').map(({ message: value }) => value))
      .toEqual([expect.objectContaining({ players: [{ connected: false, ready: false, name: null }, { connected: true, ready: false, name: null }] })]);
  });

  it('relays position, shot, and score only to the opponent', () => {
    const room = roomWithPlayers();
    readyBoth(room, 10);
    const messages: Exclude<ClientMessage, { type: 'join' }>[] = [
      { type: 'pos', x: 25, y: 40, t: 0.1 },
      { type: 'shot', t: 0.2, x: 30, y: 45 },
      { type: 'score', t: 0.3, pts: 120 },
    ];

    for (const [index, value] of messages.entries()) {
      const deliveries = message(room, 0, value, 20 + index);
      expect(deliveries).toEqual([{ seat: 1, message: value }]);
    }
  });

  it('tracks winners and wins across two rounds', () => {
    const room = roomWithPlayers();
    readyBoth(room, 10);
    room.message(0, { type: 'end', final: 120 }, 20);
    const first = room.message(1, { type: 'end', final: 90 }, 21);
    expect(serverMessages(first, 'end').map(({ message: result }) => result)).toEqual([
      { type: 'end', finals: [120, 90], winner: 0, wins: [1, 0] },
      { type: 'end', finals: [120, 90], winner: 0, wins: [1, 0] },
    ]);

    readyBoth(room, 30);
    room.message(0, { type: 'end', final: 80 }, 40);
    const second = room.message(1, { type: 'end', final: 110 }, 41);
    expect(serverMessages(second, 'end').map(({ message: result }) => result)).toEqual([
      { type: 'end', finals: [80, 110], winner: 1, wins: [1, 1] },
      { type: 'end', finals: [80, 110], winner: 1, wins: [1, 1] },
    ]);
  });

  it('records a draw without increasing either win counter', () => {
    const room = roomWithPlayers();
    readyBoth(room, 10);
    room.message(0, { type: 'end', final: 50 }, 20);
    const deliveries = room.message(1, { type: 'end', final: 50 }, 21);
    expect(serverMessages(deliveries, 'end')[0].message).toEqual({
      type: 'end', finals: [50, 50], winner: null, wins: [0, 0],
    });
  });

  it('makes a player who did not end lose at the round limit regardless of score', () => {
    const room = roomWithPlayers();
    readyBoth(room, 10);
    room.message(0, { type: 'end', final: 100 }, 20);
    room.message(1, { type: 'score', t: 44, pts: 900 }, 21);

    const result = room.tick(79_011);
    expect(serverMessages(result, 'end').map(({ message: value }) => value)).toEqual([
      { type: 'end', finals: [100, 900], winner: 0, wins: [1, 0] },
      { type: 'end', finals: [100, 900], winner: 0, wins: [1, 0] },
    ]);
  });

  it('draws at the round limit when neither player sent end', () => {
    const room = roomWithPlayers();
    readyBoth(room, 10);
    room.message(0, { type: 'score', t: 44, pts: 900 }, 20);
    room.message(1, { type: 'score', t: 44, pts: 100 }, 21);

    const result = room.tick(79_011);
    expect(serverMessages(result, 'end').map(({ message: value }) => value)).toEqual([
      { type: 'end', finals: [900, 100], winner: null, wins: [0, 0] },
      { type: 'end', finals: [900, 100], winner: null, wins: [0, 0] },
    ]);
  });

  it('awards a forfeit 20 seconds after a disconnect during play', () => {
    const room = roomWithPlayers();
    readyBoth(room, 10);
    room.message(0, { type: 'score', t: 1, pts: 100 }, 20);
    room.disconnect(0, 100);

    expect(serverMessages(room.tick(20_099), 'end')).toHaveLength(0);
    const result = room.tick(20_100);
    expect(serverMessages(result, 'end').map(({ message: value }) => value)).toEqual([
      { type: 'end', finals: [100, null], winner: 1, wins: [0, 1] },
    ]);
  });

  it('does not forfeit a player who ended before disconnecting', () => {
    const room = roomWithPlayers();
    readyBoth(room, 10);
    room.message(0, { type: 'end', final: 100 }, 20);
    room.disconnect(0, 100);

    expect(serverMessages(room.tick(20_100), 'end')).toHaveLength(0);
    expect(room.phase).toBe('playing');
    const result = room.message(1, { type: 'end', final: 90 }, 20_101);
    expect(serverMessages(result, 'end').map(({ message: value }) => value)).toEqual([
      { type: 'end', finals: [100, 90], winner: 0, wins: [1, 0] },
    ]);
  });

  it('reconnects the same id to its seat without losing series wins', () => {
    const room = roomWithPlayers();
    readyBoth(room, 10);
    room.message(0, { type: 'end', final: 100 }, 20);
    room.message(1, { type: 'end', final: 50 }, 21);
    room.disconnect(0, 22);

    const joined = room.join('player-one-secret', false, 23);
    expect(joined.seat).toBe(0);
    const state = joined.seat === null ? undefined : joined.deliveries.find(({ seat }) => seat === 0)?.message;
    expect(state).toMatchObject({ type: 'room', you: 0, wins: [1, 0] });
    expect(room.toJSON().seats[0]).toMatchObject({ connected: true, id: 'player-one-secret' });
  });

  it('replays and persists the last result for a player reconnecting between rounds', () => {
    const room = roomWithPlayers();
    readyBoth(room, 10);
    room.message(0, { type: 'end', final: 120 }, 20);
    const finished = room.message(1, { type: 'end', final: 90 }, 21);
    const result = serverMessages(finished, 'end')[0].message;

    room.disconnect(0, 22);
    const joined = room.join('player-one-secret', false, 23);
    if (joined.seat === null) throw new Error('Returning player did not keep their seat');
    const ownMessages = joined.deliveries
      .filter(({ seat }) => seat === 0)
      .map(({ message: value }) => value);
    expect(ownMessages).toHaveLength(2);
    expect(ownMessages[0]).toMatchObject({ type: 'room', phase: 'result' });
    expect(ownMessages[1]).toEqual(result);

    const restored = Room.fromJSON(JSON.parse(JSON.stringify(room.toJSON())) as ReturnType<Room['toJSON']>);
    expect((restored.toJSON() as { lastEnd?: unknown }).lastEnd).toEqual(result);
    readyBoth(restored, 30);
    expect(restored.phase).toBe('playing');
    expect((restored.toJSON() as { lastEnd?: unknown }).lastEnd).toBeNull();
  });

  it('allows only seat zero to change the level and clears readiness', () => {
    const room = roomWithPlayers();
    room.message(0, { type: 'ready', ready: true }, 2);
    expect(room.message(1, { type: 'level', level: 'hard' }, 3)).toEqual([
      { seat: 1, message: { type: 'error', code: 'not_allowed' } },
    ]);
    room.message(0, { type: 'level', level: 'pro' }, 4);
    expect(room.level).toBe('pro');
    expect(room.toJSON().seats.map((player) => player?.ready)).toEqual([false, false]);
  });

  it('never sends a player id to the opponent', () => {
    const room = new Room(0);
    const deliveries = [
      ...joinDeliveries(room, 'p1-private-id', true, 0),
      ...joinDeliveries(room, 'p2-private-id', false, 1),
      ...readyBoth(room, 2),
      ...room.message(0, { type: 'pos', x: 1, y: 2, t: 3 }, 5),
    ];
    const outgoing = JSON.stringify(deliveries.map(({ message: value }) => value));
    expect(outgoing).not.toContain('p1-private-id');
    expect(outgoing).not.toContain('p2-private-id');
  });

  it('round-trips the complete room state through JSON', () => {
    const room = roomWithPlayers();
    readyBoth(room, 10);
    room.message(0, { type: 'score', t: 0.5, pts: 300 }, 20);
    room.disconnect(1, 25);

    const restored = Room.fromJSON(JSON.parse(JSON.stringify(room.toJSON())) as ReturnType<Room['toJSON']>);
    expect(restored.toJSON()).toEqual(room.toJSON());
    expect(restored.nextDeadline()).toBe(room.nextDeadline());
  });
});