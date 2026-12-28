import { api } from './api';
import { ShowcaseSettings } from './types';

/*
 * The picture chat apps show next to a link to a project's public page: its name, pitch, award and first
 * screenshot. Drawn here, in the owner's browser, because the server has no fonts or image tools. When the drawing
 * changes, raise CARD_DESIGN in server/src/routes/showcase.ts so saved pictures are drawn again.
 */
const WIDTH = 1200;
const HEIGHT = 630;
// WhatsApp leaves out larger pictures; the server refuses them too
const MAX_BYTES = 290 * 1024;

const DISPLAY = "'Bricolage Grotesque', 'IBM Plex Sans', sans-serif";
const SANS = "'IBM Plex Sans', sans-serif";

/** Text broken into lines that fit, the last one shortened with "…" when there is more */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, maxLines: number) {
  const lines: string[] = [];
  let line = '';
  const fits = (s: string) => ctx.measureText(s).width <= width;
  // A single word wider than the line is broken up
  const words = text.split(/\s+/).flatMap((w) => (fits(w) ? [w] : (w.match(/.{1,12}/gu) ?? [])));
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (fits(next)) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  let last = lines[maxLines - 1];
  while (last && !fits(`${last}…`)) last = last.slice(0, -1);
  return [...lines.slice(0, maxLines - 1), `${last.trimEnd()}…`];
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    // Without its screenshot the card still has the name and award
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function drawCard({ title, tagline, award, imageId }: ShowcaseSettings['card']) {
  await Promise.all([
    document.fonts.load(`700 72px ${DISPLAY}`),
    document.fonts.load(`500 30px ${SANS}`),
  ]).catch(() => undefined);
  const img = imageId ? await loadImage(api.fileUrl(imageId)) : null;
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#18213a';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const left = 64;
  const textWidth = img ? 500 : WIDTH - left * 2;
  if (img) {
    // Fills its box, cropped evenly like object-fit: cover
    const box = { x: 620, y: 64, w: WIDTH - 620 - 64, h: HEIGHT - 128 };
    const scale = Math.max(box.w / img.naturalWidth, box.h / img.naturalHeight);
    const w = img.naturalWidth * scale;
    const h = img.naturalHeight * scale;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(box.x, box.y, box.w, box.h, 24);
    ctx.clip();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(box.x, box.y, box.w, box.h);
    ctx.drawImage(img, box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h);
    ctx.restore();
  }

  ctx.textBaseline = 'top';
  let y = 64;
  if (award) {
    ctx.font = `600 28px ${SANS}`;
    const label = wrap(ctx, award, textWidth - 40, 2);
    const height = 20 + label.length * 36;
    ctx.fillStyle = '#ffe14d';
    ctx.beginPath();
    ctx.roundRect(left, y, Math.max(...label.map((l) => ctx.measureText(l).width)) + 40, height, 14);
    ctx.fill();
    ctx.fillStyle = '#18213a';
    ctx.textBaseline = 'middle';
    label.forEach((l, i) => ctx.fillText(l, left + 20, y + 29 + i * 36));
    ctx.textBaseline = 'top';
    y += height + 32;
  }
  const titleSize = img ? 60 : 84;
  ctx.font = `700 ${titleSize}px ${DISPLAY}`;
  ctx.fillStyle = '#ffffff';
  for (const line of wrap(ctx, title, textWidth, img ? 3 : 2)) {
    ctx.fillText(line, left, y);
    y += titleSize * 1.12;
  }
  y += 20;
  if (tagline) {
    ctx.font = `500 ${img ? 28 : 34}px ${SANS}`;
    ctx.fillStyle = '#c5cbdb';
    const step = img ? 40 : 48;
    // Down to the wordmark at the bottom
    for (const line of wrap(ctx, tagline, textWidth, Math.max(1, Math.min(4, Math.floor((HEIGHT - 130 - y) / step))))) {
      ctx.fillText(line, left, y);
      y += step;
    }
  }

  // The wordmark: three staggered bars and the name
  const base = HEIGHT - 64 - 32;
  for (const [x, dy, w, color] of [[0, 0, 22, '#8295ff'], [9, 11, 27, '#ffffff'], [4, 22, 17, '#6f7789']] as const) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(left + x, base + dy, w, 7, 3.5);
    ctx.fill();
  }
  ctx.font = `600 30px ${DISPLAY}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText('Hackcrew', left + 50, base);
  return canvas;
}

/** The finished picture as base64 JPEG, small enough for every chat app; null if this browser cannot draw it */
export async function previewCard(card: ShowcaseSettings['card']): Promise<string | null> {
  const canvas = await drawCard(card);
  if (!canvas) return null;
  for (const quality of [0.88, 0.75, 0.6, 0.45, 0.3]) {
    const data = canvas.toDataURL('image/jpeg', quality).split(',')[1] ?? '';
    if (data && data.length * 0.75 <= MAX_BYTES) return data;
  }
  return null;
}
