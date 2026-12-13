// Winitzki's inverse error function approximation, scaled to a standard normal.
function normalQuantile(probability) {
  const logTail = Math.log(4 * probability * (1 - probability));
  const coefficient = 0.147;
  const term = 2 / (Math.PI * coefficient) + logTail / 2;
  return Math.sign(probability - 0.5) * Math.sqrt(2 * (Math.sqrt(term ** 2 - logTail / coefficient) - term));
}

// Only the original July table has the baseline used here. Never project
// a revised release a second time, or apply the rule to a historical year.
export function isPreviewBaseline(release) {
  return release?.id === 'OFLC_Wages_2026-27' && release.updatedOn === '2026-07-01';
}

// The old endpoints approximate the means of the bottom third and upper
// two-thirds. Fit a lognormal using the bottom third's share of total wages:
// for a lognormal, Lorenz(p) = Phi(Phi^-1(p) - sigma).
export function estimateWageLevels(yearly) {
  if (yearly?.length !== 4 || !yearly.every((value, index) =>
    Number.isFinite(value) && value > 0 && (!index || value >= yearly[index - 1]))) return null;
  const [lower, , , upper] = yearly;
  if (lower === upper) return null;
  const mean = (lower + 2 * upper) / 3;
  const sigma = normalQuantile(1 / 3) - normalQuantile(lower / (3 * mean));
  const quantile = probability => mean * Math.exp(sigma * normalQuantile(probability) - sigma ** 2 / 2);

  // 20 CFR 656.40(b)(2)(i) sets the endpoints and divides the dollar gap in thirds.
  const first = quantile(0.34);
  const fourth = quantile(0.88);
  const step = (fourth - first) / 3;
  return [first, first + step, fourth - step, fourth].map(value => Math.round(value / 100) * 100);
}
