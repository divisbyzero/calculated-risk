// Reads a game written as a plain text file (see
// games/text-template/text-template.txt), for games with no math. It returns
// the same game object as texparser.js, so the rest of the app doesn't care
// which kind of file a game came from.
//
//   parseTextGame(source, options) -> { game, errors, warnings }
//
// The file is a list of labeled parts, each starting at the beginning of a
// line:
//
//   Title: Geography Review
//   Category: Rivers
//   Clue (double down, write): It is the longest river in Africa.
//   Response: What is the Nile?
//   Explanation: (optional) shown after the response
//   Picture: nile.png        (optional, in the clue, response or explanation)
//   Final: Famous Explorers  (then its Clue, Response and Explanation)
//
// A part continues over the following lines until the next label. Lines
// starting with # are notes and are ignored. Text is shown exactly as
// written: no math, and no markup.

import { BOARD, clueValue, GAME_NAME, FINAL_NAME } from './config.js';
import { escapeHtml } from './util.js';
import { GAME_FORMAT } from './texparser.js';

// Labels, and the names they may also be written as.
const LABELS = {
  title: 'title',
  category: 'category',
  clue: 'clue',
  response: 'response',
  answer: 'response',
  explanation: 'explanation',
  solution: 'explanation',
  picture: 'picture',
  image: 'picture',
  final: 'final',
};

const LABEL_RE = new RegExp(
  `^\\s*(${Object.keys(LABELS).join('|')})\\s*(?:\\(([^)]*)\\))?\\s*:[ \\t]*(.*)$`,
  'i'
);
const COMMENT_RE = /^\s*#/;

function lines(source) {
  return String(source).replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
}

// Is this text a game file? (It has a Category: or Final: line.) Used to pick
// the game out of a zip that may hold other text files, like a README.
export function isTextGame(source) {
  return lines(source).some((l) => {
    if (COMMENT_RE.test(l)) return false;
    const m = LABEL_RE.exec(l);
    return m && ['category', 'final'].includes(LABELS[m[1].toLowerCase()]);
  });
}

// The picture files a game uses, in order.
export function textImagesUsed(source) {
  const out = [];
  for (const l of lines(source)) {
    if (COMMENT_RE.test(l)) continue;
    const m = LABEL_RE.exec(l);
    if (m && LABELS[m[1].toLowerCase()] === 'picture') {
      const path = m[3].trim();
      if (path && !out.includes(path)) out.push(path);
    }
  }
  return out;
}

// options.images: a Map from each Picture path to { url } or { error }.
// Without it, paths are used as written.
export function parseTextGame(source, options = {}) {
  const errors = [];
  const warnings = [];
  const err = (msg, line) => errors.push(line ? `Line ${line}: ${msg}` : msg);
  const warn = (msg, line) => {
    const m = line ? `Line ${line}: ${msg}` : msg;
    if (!warnings.includes(m)) warnings.push(m);
  };

  const imageHtml = (path, line) => {
    let url = path;
    if (options.images) {
      const found = options.images.get(path);
      url = found && found.url;
      if (!url) {
        err(found && found.error ? found.error : `Picture not found: ${path}.`, line);
        return '';
      }
    }
    return `<img class="tex-img" src="${escapeHtml(url)}" alt="">`;
  };

  // A part's text lines and pictures -> HTML. Line breaks are kept; blank
  // lines become a paragraph break. The text is marked so MathJax leaves it
  // alone (a $ is just a dollar sign here).
  const toHtml = (part) => {
    const text = part.lines.map((l) => l.trimEnd()).join('\n').trim();
    const body = escapeHtml(text).replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>');
    const pics = part.pictures.map(({ path, line }) => imageHtml(path, line)).join('');
    return (body ? `<span class="mathjax_ignore">${body}</span>` : '') + pics;
  };
  const plain = (s) => `<span class="mathjax_ignore">${escapeHtml(s)}</span>`;

  let titleText = '';
  let titleLine = 0;
  const categories = [];
  let final = null;
  let inFinal = false; // after a Final: line
  let ignoringFinal = false; // after a second Final: line
  let group = null; // the category (or final) that clues go into
  let clue = null; // the clue being read
  let part = null; // the part of that clue that text goes into

  const where = (c) =>
    c.final ? FINAL_NAME : `category "${c.group.nameText}", ${clueValue(c.row)} clue`;

  const finishClue = () => {
    if (!clue) return;
    const c = clue;
    clue = null;
    part = null;
    const has = (p) => c.parts[p] && (c.parts[p].lines.join('').trim() || c.parts[p].pictures.length);
    if (!has('clue')) err(`The clue is empty (${where(c)}).`, c.line);
    if (!c.parts.response) {
      err(`No Response: found (${where(c)}). Write the clue, then a line starting with Response: and the correct response.`, c.line);
    } else if (!has('response')) {
      err(`The response is empty (${where(c)}).`, c.parts.response.line);
    }
    if (c.parts.explanation && !has('explanation')) {
      warn(`The explanation is empty (${where(c)}).`, c.parts.explanation.line);
    }
    const parsed = {
      clueHtml: c.parts.clue ? toHtml(c.parts.clue) : '',
      responseHtml: c.parts.response ? toHtml(c.parts.response) : '',
      solutionHtml: has('explanation') ? toHtml(c.parts.explanation) : '',
    };
    if (c.final) {
      final = { categoryText: c.group.nameText, categoryHtml: c.group.nameHtml, mode: c.mode, ...parsed };
    } else {
      c.group.clues.push({ value: clueValue(c.row), doubleDown: c.doubleDown, mode: c.mode, ...parsed });
    }
  };

  const strayText = (text, n) =>
    warn(`This text isn't part of a clue, so it was ignored: "${truncate(text)}". Each part starts with a label, like Clue: or Response:.`, n);

  const src = lines(source);
  for (let k = 0; k < src.length; k++) {
    const n = k + 1;
    const raw = src[k];
    if (COMMENT_RE.test(raw)) continue;
    const m = LABEL_RE.exec(raw);

    if (!m) {
      if (ignoringFinal) continue;
      if (part) part.lines.push(raw);
      else if (raw.trim()) strayText(raw.trim(), n);
      continue;
    }

    const label = LABELS[m[1].toLowerCase()];
    const opts = m[2];
    const rest = m[3];
    if (opts !== undefined && label !== 'clue') {
      warn(`Options in parentheses go after Clue, like Clue (double down): ... The "(${opts.trim()})" after ${m[1]} was ignored.`, n);
    }

    // Everything after a second Final: line is skipped, up to a Category:.
    if (ignoringFinal && label !== 'category') continue;

    switch (label) {
      case 'title':
        finishClue();
        if (titleText) warn('More than one Title: found; using the first one.', n);
        else {
          titleText = rest.trim();
          titleLine = n;
        }
        break;

      case 'category':
      case 'final': {
        finishClue();
        ignoringFinal = false;
        const name = rest.trim();
        const isFinal = label === 'final';
        if (isFinal && (final || inFinal)) {
          warn(`More than one ${FINAL_NAME} found; using the first one.`, n);
          ignoringFinal = true;
          group = null;
          break;
        }
        if (!isFinal && inFinal) {
          warn(`This category comes after the ${FINAL_NAME}. Categories usually come first; the board shows it anyway.`, n);
        }
        if (!name) err(isFinal ? `The ${FINAL_NAME} category is empty. Write it after Final:, like Final: Famous Inventions.` : 'The category name is empty. Write it after Category:, like Category: World Geography.', n);
        group = { nameText: name, nameHtml: plain(name), line: n, clues: [], final: isFinal };
        if (isFinal) inFinal = true;
        else {
          inFinal = false;
          categories.push(group);
        }
        break;
      }

      case 'clue': {
        finishClue();
        if (!group) {
          err('This clue comes before any Category: line. Start each category with a line like Category: World Geography.', n);
          // Read it anyway, so its parts don't each report an error.
          group = { nameText: '?', nameHtml: '', line: n, clues: [], final: false };
        }
        if (group.final && group.used) {
          err(`The ${FINAL_NAME} has only one clue; this one was ignored.`, n);
          ignoringFinal = true;
          break;
        }
        const { doubleDown, mode } = parseOptions(opts || '', group.final, n, warn);
        clue = { group, final: group.final, row: group.clues.length, doubleDown, mode, line: n, parts: {} };
        group.used = true;
        part = clue.parts.clue = { lines: [rest], pictures: [], line: n };
        break;
      }

      case 'response':
      case 'explanation': {
        const name = label === 'response' ? 'Response' : 'Explanation';
        if (!clue) {
          err(`${name}: must come after a Clue: line.`, n);
          part = null;
          break;
        }
        if (clue.parts[label]) {
          err(`More than one ${name}: (${where(clue)}).`, n);
          part = null;
          break;
        }
        part = clue.parts[label] = { lines: [rest], pictures: [], line: n };
        break;
      }

      case 'picture': {
        const path = rest.trim();
        if (!part) {
          err('Picture: must come inside a clue: after its Clue:, Response: or Explanation: line.', n);
        } else if (!path) {
          err('Picture: needs a file name, like Picture: map.png.', n);
        } else {
          part.pictures.push({ path, line: n });
        }
        break;
      }
    }
  }
  finishClue();

  // Title
  let titleHtml;
  if (titleText) titleHtml = plain(titleText);
  else {
    warn(titleLine ? 'The title is empty.' : `No Title: line found; the game will be called "${GAME_NAME}".`, titleLine || undefined);
    titleText = GAME_NAME;
    titleHtml = escapeHtml(GAME_NAME);
  }

  // Board checks
  if (categories.length === 0) {
    err('No categories found. Start each category with a line like Category: World Geography, followed by its clues.');
  } else if (BOARD.enforceStandardSize) {
    for (const c of categories) {
      if (c.clues.length !== BOARD.cluesPerCategory) {
        err(`Category "${c.nameText}" has ${c.clues.length} clue${c.clues.length === 1 ? '' : 's'}; each category needs exactly ${BOARD.cluesPerCategory}.`, c.line);
      }
    }
  } else {
    for (const c of categories) {
      if (c.clues.length === 0) err(`Category "${c.nameText}" has no clues.`, c.line);
    }
  }

  const doubleDowns = categories.reduce((k, c) => k + c.clues.filter((x) => x.doubleDown).length, 0);
  if (categories.length && doubleDowns === 0) {
    warn('No Double Down is marked. To add one, write Clue (double down): at the start of a clue.');
  }
  if (!final && !inFinal) {
    warn(`No ${FINAL_NAME} found. Add one after the categories: a line like Final: Famous Inventions, then its Clue: and Response:.`);
  } else if (!final) {
    err(`The ${FINAL_NAME} has no clue. After the Final: line, add its Clue: and Response:.`);
  }

  const game = {
    format: GAME_FORMAT,
    title: titleText,
    titleHtml,
    // The board and host call a solution this. (LaTeX games don't set it,
    // and are shown as "Solution".)
    solutionLabel: 'Explanation',
    macros: '',
    rows: Math.max(0, ...categories.map((c) => c.clues.length)),
    categories: categories.map(({ nameText, nameHtml, clues }) => ({ nameText, nameHtml, clues })),
    final,
    stats: {
      categories: categories.length,
      clues: categories.reduce((k, c) => k + c.clues.length, 0),
      doubleDowns,
      solutions:
        categories.reduce((k, c) => k + c.clues.filter((x) => x.solutionHtml).length, 0) +
        (final && final.solutionHtml ? 1 : 0),
    },
  };
  return { game, errors, warnings };
}

// Options in parentheses after Clue: double down, write, say.
function parseOptions(opts, isFinal, line, warn) {
  let doubleDown = false;
  let mode = null;
  const allowed = isFinal ? '(write) and (say)' : '(double down), (write) and (say)';
  for (const raw of opts.split(',')) {
    const o = raw.trim().toLowerCase().replace(/[\s_-]+/g, '');
    if (!o) continue;
    if (o === 'doubledown' && !isFinal) doubleDown = true;
    else if (o === 'write' || o === 'say') {
      if (mode && mode !== o) warn(`Both (write) and (say) are marked; using (${o}).`, line);
      mode = o;
    } else warn(`Unknown option (${raw.trim()}). The options are ${allowed}.`, line);
  }
  return { doubleDown, mode };
}

function truncate(s, n = 50) {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}
