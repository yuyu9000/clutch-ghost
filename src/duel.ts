import qrcode from 'qrcode-generator';
import { C } from './config';
import { store } from './ghosts';
import { DuelClient, type ConnectionStatus } from './net';
import {
  isRoomCode,
  makeRoomCode,
  type Level,
  type PlayerStatus,
  type RoomMessage,
  type RoomPhase,
  type ServerEndMessage,
  type Seat,
  type StartMessage,
} from './protocol';
import { state } from './state';
import { track } from './stats';

interface DuelOpponent extends PlayerStatus {
  positions: { t: number; x: number; y: number }[];
  score: number;
  shots: { t: number; x: number; y: number }[];
  lastPositionAt: number | null;
}

interface DuelSession {
  active: boolean;
  seat: Seat | null;
  level: Level;
  names: [string | null, string | null];
  wins: [number, number];
  opponent: DuelOpponent | null;
  code: string;
  phase: RoomPhase;
  ready: boolean;
}

interface DuelHooks {
  startRound(level: Level): void;
  toStartScreen(): void;
  roundEnded(): void;
}

interface DuelElements {
  root: HTMLDivElement;
  roomScreen: HTMLDivElement;
  resultScreen: HTMLElement;
  replacedScreen: HTMLElement;
  code: HTMLDivElement;
  qr: HTMLCanvasElement;
  level: HTMLDivElement;
  previousLevel: HTMLButtonElement;
  nextLevel: HTMLButtonElement;
  name: HTMLInputElement;
  players: HTMLDivElement;
  start: HTMLButtonElement;
  connection: HTMLDivElement;
  message: HTMLDivElement;
  joinCode: HTMLInputElement;
  join: HTMLButtonElement;
  resultHeading: HTMLDivElement;
  waitingFor: HTMLDivElement;
  resultDetails: HTMLDivElement;
  yourScore: HTMLSpanElement;
  opponentScore: HTMLSpanElement;
  ghostResult: HTMLDivElement;
  yourWins: HTMLSpanElement;
  opponentWins: HTMLSpanElement;
  resultStatus: HTMLDivElement;
  anotherRound: HTMLButtonElement;
  changeLevel: HTMLButtonElement;
};

type EnvImportMeta = ImportMeta & { env: { VITE_RELAY_URL?: string } };

const LEVELS: readonly Level[] = ['normal', 'hard', 'pro', 'impossible'];
const relayUrl = (import.meta as EnvImportMeta).env.VITE_RELAY_URL || 'ws://localhost:8787';

export const duel: DuelSession = {
  active: false,
  seat: null,
  level: 'normal',
  names: [null, null],
  wins: [0, 0],
  opponent: null,
  code: '',
  phase: 'lobby',
  ready: false,
};

let hooks: DuelHooks | null = null;
let elements: DuelElements | null = null;
let client: DuelClient | null = null;
let connectionStatus: ConnectionStatus = 'closed';
let joinedOnSocket = false;
let pendingStart: { level: Level; wait: number } | null = null;
let statusMessage = '';
let positionTimer = 0;
let lastScoreSent: number | null = null;
let endSentForRound = false;
let showingResult = false;
let waitingForResult = false;
let opponentLeft = false;
let resultMessage: ServerEndMessage | null = null;
let resultNames: [string | null, string | null] | null = null;
let replacedTab = false;

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text = '',
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function makeButton(text: string, className: string, onClick: () => void): HTMLButtonElement {
  const button = element('button', className, text);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

function buildScreen(): DuelElements {
  const root = document.getElementById('duel');
  if (!(root instanceof HTMLDivElement)) throw new Error('Missing #duel overlay');
  root.replaceChildren();
  root.hidden = true;

  const roomScreen = element('div', 'duel-room-screen');
  const shell = element('main', 'duel-shell');
  shell.append(element('h1', 'duel-title', 'DUEL ROOM'));
  shell.append(element('p', 'duel-subtitle', 'scan to join · one scan, stay paired'));

  const qrFrame = element('div', 'duel-qr-frame');
  const qr = element('canvas', 'duel-qr');
  qr.setAttribute('aria-label', 'QR code to join this duel room');
  qrFrame.append(qr);
  shell.append(qrFrame);

  shell.append(element('div', 'duel-label', 'ROOM CODE'));
  const code = element('div', 'duel-code');
  code.setAttribute('aria-live', 'polite');
  shell.append(code);

  const levelSection = element('section', 'duel-section');
  const levelRow = element('div', 'duel-level-row');
  const previousLevel = makeButton('‹', 'duel-arrow', () => changeLevel(-1));
  previousLevel.setAttribute('aria-label', 'Previous level');
  const level = element('div', 'duel-level-name', 'LEVEL NORMAL');
  const nextLevel = makeButton('›', 'duel-arrow', () => changeLevel(1));
  nextLevel.setAttribute('aria-label', 'Next level');
  levelRow.append(previousLevel, level, nextLevel);
  levelSection.append(levelRow);
  shell.append(levelSection);

  const nameSection = element('section', 'duel-section');
  nameSection.append(element('label', 'duel-label', 'YOUR NAME'));
  const name = element('input', 'duel-input');
  name.type = 'text';
  name.maxLength = 3;
  name.autocomplete = 'off';
  name.spellcheck = false;
  name.inputMode = 'text';
  name.placeholder = 'P1';
  name.setAttribute('aria-label', 'Your three-character duel name');
  nameSection.append(name);
  shell.append(nameSection);

  const players = element('div', 'duel-players');
  players.setAttribute('aria-live', 'polite');
  shell.append(players);

  const start = makeButton('START (needs 2)', 'duel-button duel-start', () => readyForRound());
  shell.append(start);

  const connection = element('div', 'duel-connection');
  connection.setAttribute('aria-live', 'polite');
  shell.append(connection);
  const message = element('div', 'duel-message');
  message.setAttribute('aria-live', 'assertive');
  shell.append(message);

  const joinSection = element('section', 'duel-section duel-join-section');
  joinSection.append(element('div', 'duel-label', 'JOIN ANOTHER ROOM'));
  const joinRow = element('div', 'duel-join-row');
  const joinCode = element('input', 'duel-input duel-code-input');
  joinCode.type = 'text';
  joinCode.maxLength = 4;
  joinCode.autocomplete = 'off';
  joinCode.spellcheck = false;
  joinCode.placeholder = 'CODE';
  joinCode.setAttribute('aria-label', 'Four-character room code');
  const join = makeButton('JOIN', 'duel-button duel-join', () => joinAnotherRoom());
  joinRow.append(joinCode, join);
  joinSection.append(joinRow);
  shell.append(joinSection);

  shell.append(makeButton('LEAVE', 'duel-button duel-leave', () => leaveDuel()));
  roomScreen.append(shell);

  const resultScreen = element('main', 'duel-result-screen');
  resultScreen.hidden = true;
  const resultFrame = element('section', 'duel-result-frame');
  resultFrame.append(element('div', 'duel-result-tag', 'DUEL'));
  const resultHeading = element('div', 'duel-result-heading');
  const waitingFor = element('div', 'duel-result-waiting');
  resultFrame.append(resultHeading, waitingFor);

  const resultDetails = element('div', 'duel-result-details');
  resultDetails.hidden = true;
  const scoreLine = element('div', 'duel-result-scores');
  const yourScore = element('span', 'duel-result-your-score');
  const opponentScore = element('span', 'duel-result-opponent-score');
  scoreLine.append(yourScore, element('span', 'duel-result-vs', 'vs'), opponentScore);
  const ghostResult = element('div', 'duel-result-ghost');
  const seriesLabel = element('div', 'duel-label', 'SERIES');
  const seriesLine = element('div', 'duel-result-series');
  const yourWins = element('span', 'duel-result-your-wins');
  const opponentWins = element('span', 'duel-result-opponent-wins');
  seriesLine.append(yourWins, element('span', 'duel-result-series-dash', '–'), opponentWins);
  const resultStatus = element('div', 'duel-result-status');
  resultDetails.append(scoreLine, ghostResult, seriesLabel, seriesLine, resultStatus);

  const resultButtons = element('div', 'duel-result-buttons');
  const anotherRound = makeButton('ANOTHER ROUND', 'duel-button duel-another-round', () => readyForAnotherRound());
  const changeLevelButton = makeButton('CHANGE LEVEL', 'duel-button duel-change-level', () => returnToRoomScreen());
  const resultLeave = makeButton('LEAVE DUEL', 'duel-button duel-result-leave', () => leaveDuel());
  resultButtons.append(anotherRound, changeLevelButton, resultLeave);
  resultFrame.append(resultDetails, resultButtons);
  resultScreen.append(resultFrame);
  const replacedScreen = element('main', 'duel-replaced-screen');
  replacedScreen.hidden = true;
  const replacedFrame = element('section', 'duel-replaced-frame');
  replacedFrame.append(element('h1', 'duel-replaced-title', 'DUEL'));
  replacedFrame.append(element('div', 'duel-replaced-message', 'This duel is open in another tab'));
  replacedFrame.append(makeButton('BACK TO START SCREEN', 'duel-button duel-replaced-back', () => leaveDuel()));
  replacedScreen.append(replacedFrame);
  root.append(roomScreen, resultScreen, replacedScreen);

  return {
    root, roomScreen, resultScreen, replacedScreen, code, qr, level, previousLevel, nextLevel, name, players, start,
    connection, message, joinCode, join, resultHeading, waitingFor, resultDetails, yourScore,
    opponentScore, ghostResult, yourWins, opponentWins, resultStatus, anotherRound,
    changeLevel: changeLevelButton,
  };
}

function sanitizeName(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 3);
}

function savedName(): string {
  return sanitizeName(store.get<string>('duelName', ''));
}

function updateQr(): void {
  if (!elements) return;
  const { qr } = elements;
  const context = qr.getContext('2d');
  if (!context || !duel.code) return;

  const url = `${location.origin}${location.pathname}?duel=${duel.code}`;
  const image = qrcode(0, 'M');
  image.addData(url);
  image.make();

  const modules = image.getModuleCount();
  const margin = 4;
  const total = modules + margin * 2;
  const cell = Math.max(1, Math.floor((qr.clientWidth || 260) * (window.devicePixelRatio || 1) / total));
  const size = cell * total;
  qr.width = size;
  qr.height = size;
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, size, size);
  context.fillStyle = C.bg;
  for (let row = 0; row < modules; row++) {
    for (let column = 0; column < modules; column++) {
      if (image.isDark(row, column)) {
        context.fillRect((column + margin) * cell, (row + margin) * cell, cell, cell);
      }
    }
  }
}

function updateScreen(): void {
  if (!elements) return;
  if (replacedTab) {
    elements.roomScreen.hidden = true;
    elements.resultScreen.hidden = true;
    elements.replacedScreen.hidden = false;
    return;
  }
  elements.replacedScreen.hidden = true;
  if (showingResult) {
    elements.roomScreen.hidden = true;
    elements.resultScreen.hidden = false;
    updateResultScreen();
    return;
  }
  elements.roomScreen.hidden = false;
  elements.resultScreen.hidden = true;
  elements.code.textContent = duel.code || '····';
  elements.level.textContent = `LEVEL ${duel.level.toUpperCase()}`;
  elements.previousLevel.hidden = duel.seat !== 0;
  elements.nextLevel.hidden = duel.seat !== 0;
  elements.name.value = savedName();

  const playerLines: string[] = [];
  const opponentSeat = duel.seat === null ? null : (duel.seat === 0 ? 1 : 0);
  for (const seat of [0, 1] as const) {
    const playerName = duel.names[seat] || `P${seat + 1}`;
    const connected = seat === duel.seat
      ? duel.seat !== null && connectionStatus === 'open'
      : duel.opponent?.connected ?? false;
    playerLines.push(connected ? `● ${playerName} joined` : '○ waiting…');
  }
  elements.players.replaceChildren(...playerLines.map((line) => element('div', 'duel-player-status', line)));

  const bothConnected = duel.seat !== null
    && connectionStatus === 'open'
    && (duel.opponent?.connected ?? false);
  const otherName = opponentSeat === null ? 'P2' : (duel.names[opponentSeat] || `P${opponentSeat + 1}`);
  if (duel.ready) {
    elements.start.textContent = `WAITING FOR ${otherName}`;
    elements.start.disabled = true;
  } else {
    elements.start.textContent = bothConnected ? 'START' : 'START (needs 2)';
    elements.start.disabled = !bothConnected;
  }

  elements.connection.textContent = connectionStatus === 'reconnecting'
    ? 'Reconnecting…'
    : connectionStatus === 'connecting'
      ? 'Connecting…'
      : connectionStatus === 'closed' && duel.active
        ? 'Connection closed'
        : '';
  elements.message.textContent = statusMessage;
  elements.message.hidden = statusMessage.length === 0;
  elements.join.disabled = connectionStatus === 'connecting' || connectionStatus === 'reconnecting';
  updateQr();
}

function updateResultScreen(): void {
  if (!elements || !showingResult) return;
  const ourSeat: Seat = duel.seat ?? 0;
  const otherSeat: Seat = ourSeat === 0 ? 1 : 0;
  const names = resultNames || duel.names;
  const otherName = names[otherSeat] || `P${otherSeat + 1}`;
  const yourName = names[ourSeat] || `P${ourSeat + 1}`;
  const result = resultMessage;

  elements.resultHeading.textContent = result
    ? result.winner === ourSeat ? 'YOU WIN' : result.winner === null ? 'DRAW' : 'YOU LOSE'
    : 'WAITING FOR';
  elements.waitingFor.textContent = otherName;
  elements.waitingFor.hidden = result !== null;
  elements.resultDetails.hidden = result === null;

  if (result) {
    const yourFinal = result.finals[ourSeat];
    const opponentFinal = result.finals[otherSeat];
    const ghostFinal = state.ghost.final;
    const yourBeatGhost = yourFinal !== null && yourFinal >= ghostFinal;
    const opponentBeatGhost = opponentFinal !== null && opponentFinal >= ghostFinal;
    const ghostName = state.ghost.name || 'ACE';
    const formattedGhost = ghostFinal.toLocaleString('en-US');

    elements.yourScore.textContent = yourFinal === null ? '—' : yourFinal.toLocaleString('en-US');
    elements.opponentScore.textContent = opponentFinal === null ? '—' : opponentFinal.toLocaleString('en-US');
    elements.ghostResult.textContent = yourBeatGhost && opponentBeatGhost
      ? `both beat ghost ${ghostName} ${formattedGhost}`
      : yourBeatGhost
        ? `only ${yourName} beat ghost ${ghostName} ${formattedGhost}`
        : opponentBeatGhost
          ? `only ${otherName} beat ghost ${ghostName} ${formattedGhost}`
          : `nobody beat ghost ${ghostName} ${formattedGhost}`;
    elements.yourWins.textContent = String(result.wins[ourSeat]);
    elements.opponentWins.textContent = String(result.wins[otherSeat]);
    if (opponentFinal === null) opponentLeft = true;
  }

  elements.anotherRound.hidden = opponentLeft;
  elements.anotherRound.disabled = opponentLeft || duel.ready || client === null;
  elements.anotherRound.textContent = duel.ready ? `WAITING FOR ${otherName}` : 'ANOTHER ROUND';
  elements.changeLevel.hidden = opponentLeft || duel.seat !== 0;
  elements.resultStatus.textContent = opponentLeft
    ? `${otherName} left or forfeited.`
    : duel.opponent?.ready
      ? `${otherName} is ready`
      : '';
}

function setRoomUrl(code: string | null): void {
  const url = new URL(location.href);
  if (code) url.searchParams.set('duel', code);
  else url.searchParams.delete('duel');
  history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
}

function showOverlay(): void {
  if (!elements) return;
  elements.root.hidden = false;
  state.panelOpen = true;
  updateScreen();
}

function showResultOverlay(): void {
  if (!elements) return;
  showingResult = true;
  elements.root.hidden = false;
  elements.roomScreen.hidden = true;
  elements.resultScreen.hidden = false;
  state.panelOpen = true;
  updateScreen();
}

function newPlayerId(): string {
  try {
    const stored = sessionStorage.getItem('clutchGhostDuelPlayerId');
    if (stored) return stored;
    const id = typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    sessionStorage.setItem('clutchGhostDuelPlayerId', id);
    return id;
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }
}

function onRoom(message: RoomMessage, current: DuelClient): void {
  if (client !== current) return;
  const firstRoomAfterJoin = !joinedOnSocket;
  joinedOnSocket = true;
  duel.active = true;
  duel.seat = message.you;
  duel.level = message.level;
  duel.phase = message.phase;
  duel.wins = [...message.wins];
  duel.names = [message.players[0].name, message.players[1].name];
  duel.ready = message.players[message.you].ready;
  const opponentSeat: Seat = message.you === 0 ? 1 : 0;
  const player: PlayerStatus = message.players[opponentSeat];
  duel.opponent = {
    ...player,
    positions: [],
    score: 0,
    shots: [],
    lastPositionAt: null,
  };
  if (!player.connected && (resultMessage !== null || waitingForResult)) {
    opponentLeft = true;
    showingResult = true;
    if (elements) elements.root.hidden = false;
    state.panelOpen = true;
  }
  statusMessage = '';
  if (firstRoomAfterJoin) {
    const name = savedName();
    if (name) current.send({ type: 'name', name });
  }
  updateScreen();
}

function connectRoom(code: string, create: boolean, attempts = 0): void {
  if (!elements) return;
  const previous = client;
  client = null;
  if (previous) {
    previous.send({ type: 'leave' });
    previous.close();
  }
  joinedOnSocket = false;
  connectionStatus = 'connecting';
  statusMessage = '';
  pendingStart = null;
  duel.active = true;
  duel.seat = null;
  duel.level = 'normal';
  duel.names = [null, null];
  duel.wins = [0, 0];
  duel.opponent = null;
  duel.code = code;
  duel.phase = 'lobby';
  duel.ready = false;
  endSentForRound = true;
  showingResult = false;
  waitingForResult = false;
  opponentLeft = false;
  resultMessage = null;
  resultNames = null;
  replacedTab = false;
  setRoomUrl(code);
  showOverlay();

  const current = new DuelClient(relayUrl, code, newPlayerId());
  client = current;
  current.on('status', (status) => {
    if (client !== current) return;
    connectionStatus = status;
    if (status === 'reconnecting') joinedOnSocket = false;
    if (status === 'closed' && current.closeCode === 4001) {
      replacedTab = true;
      if (elements) elements.root.hidden = false;
      state.panelOpen = true;
    }
    updateScreen();
  });
  current.on('room', (message) => onRoom(message, current));
  current.on('pos', (message) => {
    if (client !== current || !duel.opponent) return;
    duel.opponent.positions.push({ t: message.t, x: message.x, y: message.y });
    while (duel.opponent.positions.length > 1 && duel.opponent.positions[1].t < message.t - 1) {
      duel.opponent.positions.shift();
    }
    duel.opponent.lastPositionAt = performance.now() / 1000;
  });
  current.on('shot', (message) => {
    if (client !== current || !duel.opponent) return;
    duel.opponent.shots.push({ t: message.t, x: message.x, y: message.y });
    if (duel.opponent.shots.length > 32) duel.opponent.shots.shift();
  });
  current.on('score', (message) => {
    if (client === current && duel.opponent) duel.opponent.score = message.pts;
  });
  current.on('end', (message) => handleRoundEnd(message, current));
  current.on('leave', () => {
    if (client !== current) return;
    opponentLeft = true;
    if (showingResult || waitingForResult || duel.phase === 'result') {
      showingResult = true;
      if (elements) elements.root.hidden = false;
      state.panelOpen = true;
    }
    updateScreen();
  });
  current.on('start', (message: StartMessage) => {
    if (client !== current) return;
    if (message.seed !== state.SEED) {
      statusMessage = 'This room uses a different game seed.';
      showOverlay();
      return;
    }
    state.recordAsPro = false;
    duel.level = message.level;
    duel.phase = 'playing';
    track('duel_start', message.level);
    endSentForRound = true;
    showingResult = false;
    waitingForResult = false;
    opponentLeft = false;
    resultMessage = null;
    resultNames = null;
    if (elements) {
      elements.roomScreen.hidden = false;
      elements.resultScreen.hidden = true;
    }
    positionTimer = 0;
    lastScoreSent = null;
    if (duel.opponent) {
      duel.opponent.positions = [];
      duel.opponent.shots = [];
      duel.opponent.score = 0;
      duel.opponent.lastPositionAt = null;
    }
    if (elements) elements.root.hidden = true;
    state.panelOpen = false;
    pendingStart = {
      level: message.level,
      wait: Math.max(0, message.at - message.now - 3000) / 1000,
    };
  });
  current.on('error', (message) => {
    if (client !== current) return;
    if (create && message.code === 'room_taken' && attempts < 20) {
      connectRoom(makeRoomCode(), true, attempts + 1);
      return;
    }
    statusMessage = message.code === 'room_full'
      ? 'ROOM FULL — choose another room code.'
      : message.code === 'room_taken'
        ? create ? 'Could not create a room. Please try again.' : 'Room not found or unavailable.'
        : `Room error: ${message.code}`;
    updateScreen();
  });
  current.connect(create);
  updateScreen();
}

function changeLevel(amount: number): void {
  if (duel.seat !== 0 || !client || (duel.phase !== 'lobby' && duel.phase !== 'result')) return;
  const index = LEVELS.indexOf(duel.level);
  const level = LEVELS[(index + amount + LEVELS.length) % LEVELS.length];
  client.send({ type: 'level', level });
}

function readyForRound(): void {
  if (!client || elements?.start.disabled || duel.ready) return;
  duel.ready = true;
  client.send({ type: 'ready', ready: true });
  updateScreen();
}

function readyForAnotherRound(): void {
  if (!client || duel.ready || opponentLeft) return;
  duel.ready = true;
  client.send({ type: 'ready', ready: true });
  updateScreen();
}

function returnToRoomScreen(): void {
  if (!elements || !client || duel.seat !== 0 || opponentLeft) return;
  showingResult = false;
  waitingForResult = false;
  elements.root.hidden = false;
  elements.roomScreen.hidden = false;
  elements.resultScreen.hidden = true;
  state.panelOpen = true;
  updateScreen();
}

function handleRoundEnd(message: ServerEndMessage, current: DuelClient): void {
  if (client !== current || resultMessage !== null) return;
  resultMessage = message;
  resultNames = [...duel.names];
  track('duel_round_end', duel.level);
  duel.phase = 'result';
  duel.wins = [...message.wins];
  duel.ready = false;
  endSentForRound = true;
  waitingForResult = false;
  const otherSeat: Seat = duel.seat === 0 ? 1 : 0;
  if (message.finals[otherSeat] === null || !duel.opponent?.connected) opponentLeft = true;
  showResultOverlay();
  if (state.sim && (state.mode === 'count' || state.mode === 'play')) hooks?.roundEnded();
}

function joinAnotherRoom(): void {
  if (!elements) return;
  const code = elements.joinCode.value.trim().toUpperCase();
  elements.joinCode.value = code;
  if (!isRoomCode(code)) {
    statusMessage = 'Enter a valid four-character room code.';
    updateScreen();
    return;
  }
  connectRoom(code, false);
}

function leaveDuel(): void {
  const previous = client;
  client = null;
  if (previous) {
    previous.send({ type: 'leave' });
    previous.close();
  }
  pendingStart = null;
  joinedOnSocket = false;
  connectionStatus = 'closed';
  duel.active = false;
  duel.seat = null;
  duel.opponent = null;
  duel.ready = false;
  endSentForRound = false;
  showingResult = false;
  waitingForResult = false;
  opponentLeft = false;
  resultMessage = null;
  resultNames = null;
  replacedTab = false;
  statusMessage = '';
  if (elements) elements.root.hidden = true;
  state.panelOpen = false;
  setRoomUrl(null);
  hooks?.toStartScreen();
}

function changeName(): void {
  if (!elements) return;
  const name = sanitizeName(elements.name.value);
  elements.name.value = name;
  store.set('duelName', name);
  if (name && client && joinedOnSocket) client.send({ type: 'name', name });
}

function handleQueryRoom(): void {
  const code = new URLSearchParams(location.search).get('duel');
  if (!code) return;
  const normalized = code.toUpperCase();
  if (!isRoomCode(normalized)) {
    duel.active = true;
    statusMessage = 'Invalid duel room code.';
    showOverlay();
    return;
  }
  connectRoom(normalized, false);
}

export function initDuel(nextHooks: DuelHooks): void {
  hooks = nextHooks;
  if (!elements) {
    elements = buildScreen();
    window.addEventListener('resize', () => {
      if (elements && !elements.root.hidden && !elements.roomScreen.hidden) updateQr();
    });
    elements.name.value = savedName();
    elements.name.addEventListener('input', changeName);
    elements.joinCode.addEventListener('input', () => {
      if (elements) elements.joinCode.value = elements.joinCode.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    });
    elements.joinCode.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') joinAnotherRoom();
    });
  }
  handleQueryRoom();
}

export function openDuel(): void {
  const code = makeRoomCode();
  connectRoom(code, true);
}

export function updateDuel(dt: number): void {
  if (pendingStart) {
    pendingStart.wait -= dt;
    if (pendingStart.wait <= 0) {
      const { level } = pendingStart;
      pendingStart = null;
      hooks?.startRound(level);
      endSentForRound = false;
    }
  }

  if (duel.active && state.mode === 'end') {
    state.idleT = 0;
    if (!endSentForRound) {
      endSentForRound = true;
      waitingForResult = true;
      showingResult = true;
      client?.send({ type: 'end', final: state.sim?.score ?? 0 });
      showResultOverlay();
    }
  }

  const sim = state.sim;
  if (!duel.active || duel.phase !== 'playing' || state.mode !== 'play' || !sim || !client) return;

  positionTimer += dt;
  if (positionTimer >= 0.1) {
    positionTimer %= 0.1;
    client.send({ type: 'pos', x: state.ptr.x, y: state.ptr.y, t: sim.t });
  }
  if (lastScoreSent !== sim.score) {
    client.send({ type: 'score', t: sim.t, pts: sim.score });
    lastScoreSent = sim.score;
  }
}

export function duelShot(t: number, x: number, y: number): void {
  if (duel.active && duel.phase === 'playing') client?.send({ type: 'shot', t, x, y });
}