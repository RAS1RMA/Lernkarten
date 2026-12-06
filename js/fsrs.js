// FSRS-5 – Lernplanung nach dem Free Spaced Repetition Scheduler (Standardgewichte).
// Zustände: 0 neu, 1 lernen, 2 wiederholen, 3 neu lernen (nach Vergessen)
// Bewertung: 1 Nochmal, 2 Schwer, 3 Gut, 4 Leicht

const W = [0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192,
  1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621];
const DECAY = -0.5;
const FACTOR = 19 / 81;
export const RETENTION = 0.9;
export const MIN = 60 * 1000;
export const DAY = 24 * 60 * MIN;
const MAX_IVL = 36500;

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const initD = (g) => clamp(W[4] - Math.exp(W[5] * (g - 1)) + 1, 1, 10);
const initS = (g) => Math.max(W[g - 1], 0.1);
export const retrievability = (t, s) => Math.pow(1 + (FACTOR * t) / s, DECAY);
const ivlDays = (s) => clamp(Math.round((s / FACTOR) * (Math.pow(RETENTION, 1 / DECAY) - 1)), 1, MAX_IVL);
function nextD(d, g) {
  const d1 = d + (-W[6] * (g - 3) * (10 - d)) / 9;
  return clamp(W[7] * initD(4) + (1 - W[7]) * d1, 1, 10);
}
function recallS(d, s, r, g) {
  const hard = g === 2 ? W[15] : 1;
  const easy = g === 4 ? W[16] : 1;
  return s * (1 + Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * hard * easy);
}
function forgetS(d, s, r) {
  return Math.min(s, W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r)));
}
const shortS = (s, g) => Math.max(0.1, s * Math.exp(W[17] * (g - 3 + W[18])));

function step(item, g, now) {
  const it = { ...item, reps: (item.reps || 0) + 1, last: now, mod: now };
  const elapsed = item.last ? (now - item.last) / DAY : 0;

  if (item.state === 0) {
    it.d = initD(g);
    it.s = initS(g);
    if (g === 1) Object.assign(it, { state: 1, due: now + MIN });
    else if (g === 2) Object.assign(it, { state: 1, due: now + 5 * MIN });
    else if (g === 3) Object.assign(it, { state: 1, due: now + 10 * MIN });
    else Object.assign(it, { state: 2, due: now + ivlDays(it.s) * DAY });
    return it;
  }

  const r = retrievability(Math.max(elapsed, 0), item.s);
  if (elapsed < 1) it.s = shortS(item.s, g);
  else if (g === 1) it.s = forgetS(item.d, item.s, r);
  else it.s = recallS(item.d, item.s, r, g);
  it.d = nextD(item.d, g);

  if (item.state === 1 || item.state === 3) {
    if (g === 1) it.due = now + (item.state === 3 ? 5 : 1) * MIN;
    else if (g === 2) it.due = now + (item.state === 3 ? 10 : 5) * MIN;
    else {
      it.state = 2;
      it.due = now + Math.max(1, ivlDays(it.s) + (g === 4 ? 1 : 0)) * DAY;
    }
    return it;
  }

  // Wiederholung
  if (g === 1) {
    it.lapses = (item.lapses || 0) + 1;
    it.state = 3;
    it.due = now + 10 * MIN;
  } else {
    it.state = 2;
    it.due = now + ivlDays(it.s) * DAY;
  }
  return it;
}

// Liefert die vier möglichen Folgezustände; Abstände werden geordnet (Schwer ≤ Gut < Leicht).
export function preview(item, now = Date.now()) {
  const res = { 1: step(item, 1, now), 2: step(item, 2, now), 3: step(item, 3, now), 4: step(item, 4, now) };
  const days = (g) => Math.round((res[g].due - now) / DAY);
  if (res[3].state === 2 && res[2].state === 2 && days(2) > days(3)) res[2].due = res[3].due;
  if (res[4].state === 2 && res[3].state === 2 && days(4) <= days(3)) res[4].due = now + (days(3) + 1) * DAY;
  return res;
}

export function formatIvl(ms) {
  const m = Math.round(ms / MIN);
  if (m < 60) return `${Math.max(1, m)} Min`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} Std`;
  const d = Math.round(ms / DAY);
  if (d < 31) return `${d} T`;
  if (d < 365) return `${Math.round(d / 30.4)} Mon`;
  return `${(d / 365).toFixed(1).replace('.', ',')} J`;
}
