import { C } from './config';

export interface DuelViewPosition {
  t: number;
  x: number;
  y: number;
}

export interface DuelViewShot {
  t: number;
  x: number;
  y: number;
}

export interface DuelViewOpponent {
  positions: DuelViewPosition[];
  shots: DuelViewShot[];
  score: number;
  lastPositionAt: number | null;
}

export interface DuelHudData {
  yourScore: number;
  opponentName: string;
  opponentScore: number;
  timeLeft: number;
  ghostName: string;
  ghostScore: number;
  multiplier: number;
  streak: number;
}

function crosshair(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  alpha: number,
  radius: number,
  width: number,
  height: number,
  scale: number,
  outlineColor?: string,
): void {
  const px = x * width / 100;
  const py = y * height / 100;
  const r = scale * radius;
  context.save();
  context.globalAlpha = alpha;
  context.beginPath();
  context.arc(px, py, r, 0, Math.PI * 2);
  context.moveTo(px - r * 1.8, py);
  context.lineTo(px - r * 0.55, py);
  context.moveTo(px + r * 0.55, py);
  context.lineTo(px + r * 1.8, py);
  context.moveTo(px, py - r * 1.8);
  context.lineTo(px, py - r * 0.55);
  context.moveTo(px, py + r * 0.55);
  context.lineTo(px, py + r * 1.8);
  if (outlineColor) {
    context.strokeStyle = outlineColor;
    context.lineWidth = Math.max(2.5, scale * 0.85);
    context.stroke();
  }
  context.strokeStyle = color;
  context.lineWidth = Math.max(1.5, scale * 0.4);
  context.stroke();
  context.restore();
}

function positionAt(positions: readonly DuelViewPosition[], t: number): DuelViewPosition | null {
  if (positions.length === 0) return null;
  const first = positions[0];
  if (t <= first.t) return first;
  for (let index = 1; index < positions.length; index++) {
    const after = positions[index];
    if (t > after.t) continue;
    const before = positions[index - 1];
    const span = after.t - before.t;
    const amount = span > 0 ? (t - before.t) / span : 0;
    return {
      t,
      x: before.x + (after.x - before.x) * amount,
      y: before.y + (after.y - before.y) * amount,
    };
  }
  return positions[positions.length - 1];
}

export function drawDuelPlayers(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  scale: number,
  gameTime: number,
  opponentName: string,
  opponent: DuelViewOpponent | null,
  ghostPosition: { x: number; y: number } | null,
): void {
  if (opponent) {
    const position = positionAt(opponent.positions, Math.max(0, gameTime - 0.15));
    if (position) {
      const age = opponent.lastPositionAt === null ? Number.POSITIVE_INFINITY : performance.now() / 1000 - opponent.lastPositionAt;
      const alpha = age > 1 ? Math.max(0.2, 1 - (age - 1) * 0.8) : 1;
      crosshair(context, position.x, position.y, C.red, alpha, 1.8, width, height, scale);
      const px = position.x * width / 100;
      const py = position.y * height / 100 - scale * 4;
      context.save();
      context.globalAlpha = alpha;
      context.fillStyle = C.red;
      context.font = `700 ${Math.max(10, scale * 1.8)}px "JetBrains Mono", monospace`;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(opponentName, px, py, width * 0.3);
      context.restore();
    }

    for (const shot of opponent.shots) {
      const age = gameTime - shot.t;
      if (age < 0 || age > 0.55) continue;
      const px = shot.x * width / 100;
      const py = shot.y * height / 100;
      context.save();
      context.globalAlpha = 1 - age / 0.55;
      context.strokeStyle = C.red;
      context.lineWidth = Math.max(1, scale * 0.35);
      context.beginPath();
      context.arc(px, py, scale * (1.5 + age * 8), 0, Math.PI * 2);
      context.stroke();
      context.restore();
    }
  }

  if (ghostPosition) {
    crosshair(context, ghostPosition.x, ghostPosition.y, C.cloud, 0.72, 1.6, width, height, scale, C.bg);
    context.save();
    context.fillStyle = C.cloud;
    context.font = `400 ${Math.max(9, scale * 1.6)}px "JetBrains Mono", monospace`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    const labelX = ghostPosition.x * width / 100;
    const labelY = ghostPosition.y * height / 100 - scale * 3.8;
    context.lineWidth = Math.max(2, scale * 0.5);
    context.strokeStyle = C.bg;
    context.strokeText('GHOST', labelX, labelY, width * 0.25);
    context.fillText('GHOST', labelX, labelY, width * 0.25);
    context.restore();
  }
}

export function drawDuelHud(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  scale: number,
  data: DuelHudData,
): void {
  const top = scale * 16;
  const scoreFont = `700 ${Math.max(11, scale * 2.8)}px "JetBrains Mono", monospace`;
  const smallFont = `400 ${Math.max(9, scale * 1.55)}px "JetBrains Mono", monospace`;
  const x0 = width * 0.1;
  const x1 = width * 0.9;
  const barY = scale * 8.5;
  const maximum = Math.max(data.yourScore, data.opponentScore, data.ghostScore, 1);
  const progress = (score: number): number => x0 + (x1 - x0) * Math.max(0, Math.min(1, score / maximum));

  context.save();
  context.fillStyle = 'rgba(8,18,28,.72)';
  context.fillRect(0, 0, width, top);

  context.font = scoreFont;
  context.textBaseline = 'middle';
  context.textAlign = 'left';
  context.fillStyle = C.ink;
  context.fillText(`YOU ${data.yourScore.toLocaleString('en-US')}`, scale * 3, scale * 3.6, width * 0.32);
  context.textAlign = 'center';
  context.fillStyle = C.gold;
  context.fillText(Math.max(0, data.timeLeft).toFixed(1), width / 2, scale * 6.3, width * 0.25);
  context.textAlign = 'right';
  context.fillStyle = C.red;
  context.fillText(`${data.opponentName} ${data.opponentScore.toLocaleString('en-US')}`, width - scale * 3, scale * 3.6, width * 0.34);

  context.lineCap = 'round';
  context.strokeStyle = 'rgba(111,136,160,.55)';
  context.lineWidth = Math.max(1, scale * 0.45);
  context.beginPath();
  context.moveTo(x0, barY);
  context.lineTo(x1, barY);
  context.stroke();

  const racers = [
    { score: data.yourScore, color: C.sky, offset: -scale * 1.1 },
    { score: data.opponentScore, color: C.red, offset: 0 },
    { score: data.ghostScore, color: C.cloud, offset: scale * 1.1 },
  ];
  for (const racer of racers) {
    context.fillStyle = racer.color;
    context.beginPath();
    context.arc(progress(racer.score), barY + racer.offset, Math.max(2, scale * 0.9), 0, Math.PI * 2);
    context.fill();
  }

  context.font = smallFont;
  context.textAlign = 'center';
  context.fillStyle = C.dim;
  context.fillText(`● YOU   ● ${data.opponentName}   ● GHOST ${data.ghostName}`, width / 2, scale * 13.6, width * 0.94);

  context.textAlign = 'left';
  context.font = `600 ${Math.max(10, scale * 1.9)}px "JetBrains Mono", monospace`;
  context.fillStyle = data.multiplier > 1 ? C.gold : C.ink;
  context.fillText(`x${data.multiplier.toFixed(1)}  streak ${data.streak}`, scale * 3, height - scale * 4, width * 0.55);
  context.restore();
}

export function drawDuelFrame(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  scale: number,
): void {
  const inset = scale * 1.5;
  context.save();
  context.strokeStyle = C.red;
  context.lineWidth = Math.max(1.5, scale * 0.35);
  context.strokeRect(inset, inset, width - inset * 2, height - inset * 2);

  const tagWidth = scale * 14;
  const tagHeight = scale * 3;
  const tagX = (width - tagWidth) / 2;
  const tagY = inset;
  context.fillStyle = C.bg;
  context.fillRect(tagX, tagY - context.lineWidth, tagWidth, tagHeight);
  context.strokeStyle = C.red;
  context.strokeRect(tagX, tagY, tagWidth, tagHeight);
  context.fillStyle = C.red;
  context.font = `700 ${Math.max(10, scale * 2)}px "JetBrains Mono", monospace`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText('DUEL', width / 2, tagY + tagHeight / 2);
  context.restore();
}