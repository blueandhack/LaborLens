// Draws the lottery odds card (see oddsCard.js) on a canvas, in the site's
// dark "docket" palette. Browser only.
import { CARD_SIZE } from './oddsCard.js';

const COLORS = {
  background: '#14181a', panel: '#1e2424', rule: 'rgba(232, 228, 214, 0.16)', ledger: 'rgba(232, 228, 214, 0.035)',
  text: '#e8e4d6', secondary: '#a7aea6', accent: '#4c8aa3', accentSoft: '#79b5cf', track: 'rgba(232, 228, 214, 0.08)', muted: '#5d6b6c',
};
const SANS = '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Noto Sans", sans-serif';
const SERIF = '"Fraunces", Georgia, serif';
const MONO = '"IBM Plex Mono", ui-monospace, monospace';

// Wait for the web fonts the card uses, so the first draw is not in a fallback.
export async function loadCardFonts() {
  if (typeof document === 'undefined' || !document.fonts?.load) return;
  try {
    await Promise.all([`650 160px ${SANS}`, `500 30px ${SANS}`, `600 34px ${SERIF}`, `500 22px ${MONO}`].map(font => document.fonts.load(font)));
  } catch { /* Fallback fonts still draw a readable card. */ }
}

// Shrinks the font until the text fits, then cuts it with an ellipsis.
function fit(ctx, text, { weight = 400, size, min = Math.round(size * 0.6), family = SANS, width }) {
  for (let current = size; current >= min; current -= 2) {
    ctx.font = `${weight} ${current}px ${family}`;
    if (ctx.measureText(text).width <= width) return text;
  }
  let cut = Array.from(text);
  while (cut.length > 1 && ctx.measureText(cut.join('') + '…').width > width) cut = cut.slice(0, -1);
  return cut.join('').trimEnd() + '…';
}

function roundRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(x, y, width, height, radius) : ctx.rect(x, y, width, height);
  ctx.fill();
}

export function drawOddsCard(canvas, model) {
  const { width, height } = CARD_SIZE;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  ctx.fillStyle = COLORS.background;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = COLORS.ledger;
  for (let y = 36; y < height; y += 36) ctx.fillRect(0, y, width, 1);
  ctx.fillStyle = COLORS.accent;
  ctx.fillRect(0, 0, 10, height);

  const left = 72, split = 640;

  // Brand and kicker.
  ctx.fillStyle = COLORS.text;
  ctx.font = `600 34px ${SERIF}`;
  ctx.fillText('LaborLens', left, 92);
  ctx.fillStyle = COLORS.accentSoft;
  ctx.fillText(fit(ctx, model.kicker.toLocaleUpperCase(), { weight: 500, size: 22, family: MONO, width: split - left - 24 }), left, 138);

  // The chance itself.
  ctx.fillStyle = COLORS.text;
  ctx.fillText(fit(ctx, model.chance, { weight: 650, size: 168, min: 96, width: split - left - 24 }), left, 300);
  ctx.fillStyle = COLORS.secondary;
  ctx.fillText(fit(ctx, model.label, { weight: 500, size: 30, width: split - left - 24 }), left, 348);

  ctx.fillStyle = COLORS.text;
  ctx.fillText(fit(ctx, model.profile, { weight: 600, size: 28, width: split - left - 24 }), left, 410);
  let y = 452;
  if (model.context) {
    ctx.fillStyle = COLORS.secondary;
    ctx.fillText(fit(ctx, model.context, { weight: 400, size: 24, min: 20, width: split - left - 24 }), left, y);
    y += 40;
  }
  ctx.fillStyle = COLORS.secondary;
  ctx.fillText(fit(ctx, model.range, { weight: 400, size: 24, min: 20, width: split - left - 24 }), left, y);

  // Bars: the chance at each level, the reader's level marked.
  const panelX = split, panelY = 64, panelWidth = width - split - 64, panelHeight = 440;
  ctx.fillStyle = COLORS.panel;
  roundRect(ctx, panelX, panelY, panelWidth, panelHeight, 14);
  ctx.fillStyle = COLORS.secondary;
  const inner = panelX + 32, innerWidth = panelWidth - 64;
  ctx.fillText(fit(ctx, model.barsTitle, { weight: 500, size: 22, min: 16, width: innerWidth }), inner, panelY + 54);
  const rowHeight = 88, barTop = panelY + 96, valueWidth = 120, barWidth = innerWidth - valueWidth;
  model.bars.forEach((bar, index) => {
    const top = barTop + index * rowHeight;
    ctx.fillStyle = bar.mine ? COLORS.text : COLORS.secondary;
    ctx.fillText(fit(ctx, bar.name, { weight: bar.mine ? 600 : 500, size: 22, min: 16, width: barWidth }), inner, top + 22);
    ctx.fillStyle = COLORS.track;
    roundRect(ctx, inner, top + 36, barWidth - 16, 22, 6);
    ctx.fillStyle = bar.mine ? COLORS.accentSoft : COLORS.muted;
    roundRect(ctx, inner, top + 36, Math.max(6, (barWidth - 16) * Math.min(1, bar.value)), 22, 6);
    ctx.fillStyle = bar.mine ? COLORS.text : COLORS.secondary;
    ctx.textAlign = 'right';
    ctx.fillText(fit(ctx, bar.text, { weight: bar.mine ? 650 : 500, size: bar.mine ? 30 : 24, min: 16, width: valueWidth }), inner + innerWidth, top + 58);
    ctx.textAlign = 'left';
  });

  // Footer: where to get one.
  ctx.fillStyle = COLORS.rule;
  ctx.fillRect(left, 540, width - left - 64, 1);
  ctx.fillStyle = COLORS.text;
  const cta = fit(ctx, `${model.cta} →`, { weight: 600, size: 26, min: 18, width: 300 });
  ctx.fillText(cta, left, 588);
  const ctaWidth = ctx.measureText(cta).width;
  ctx.fillStyle = COLORS.accentSoft;
  ctx.fillText(fit(ctx, model.url, { weight: 500, size: 24, min: 18, family: MONO, width: 420 }), left + ctaWidth + 16, 588);
  ctx.fillStyle = COLORS.secondary;
  ctx.textAlign = 'right';
  ctx.fillText(fit(ctx, model.note, { weight: 400, size: 20, min: 15, width: width - 64 - (left + ctaWidth + 460) }), width - 64, 588);
  ctx.textAlign = 'left';
  return canvas;
}

export const canvasBlob = canvas => new Promise((resolve, reject) => {
  canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('The image could not be created.')), 'image/png');
});
