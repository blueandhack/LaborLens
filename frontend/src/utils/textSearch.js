// Ignore separators in identifiers such as H-1B, I-140 and PWD_SOC_CODE.
// Preserve non-Latin letters and marks in localized field and page names.
const normalize = value => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu, '');

export function textMatcher(query) {
  const words = query.split(/\s+/).map(normalize).filter(Boolean);
  return (...values) => {
    if (!words.length) return true;
    const text = values.filter(Boolean).map(normalize).join(' ');
    return words.every(word => text.includes(word));
  };
}
