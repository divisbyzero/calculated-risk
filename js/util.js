export function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatScore(n) {
  const abs = Math.abs(n).toLocaleString('en-US');
  return n < 0 ? '−' + abs : abs;
}

// Teams from highest score to lowest. Tied teams share a rank (1, 2, 2, 4),
// and every team with the top score is a winner.
export function rankTeams(teams) {
  const sorted = [...teams].sort((a, b) => b.score - a.score);
  const top = sorted.length ? sorted[0].score : 0;
  let rank = 0;
  return sorted.map((t, k) => {
    if (k === 0 || t.score !== sorted[k - 1].score) rank = k + 1;
    return { ...t, rank, winner: t.score === top };
  });
}

// The picture formats a browser can show, in the order a path without an
// extension tries them (like pdflatex does), with their MIME types.
export const IMAGE_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  svg: 'image/svg+xml',
  gif: 'image/gif',
  webp: 'image/webp',
};
export const IMAGE_EXTS = Object.keys(IMAGE_TYPES);

// The extension of a file name or path, lowercased ('' if none).
export function extensionOf(path) {
  const m = /\.([A-Za-z0-9]+)$/.exec(path);
  return m ? m[1].toLowerCase() : '';
}
