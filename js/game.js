// The rules of the game: the state of a game being played, the actions that
// change it, Undo, and what the board is allowed to see. There is no page
// code here; host.js draws the screens, asks the host to confirm things,
// and saves. So all of this can be tested without a browser.
//
// The state (saved as is, so its shape must stay compatible with saves):
//   game      the parsed game (from parseGame), never changed
//   teams     [{ name, score }]
//   used      used[category][row]: true once a clue has been played
//   view      'board' | 'dd-wager' | 'clue' | 'final-category' | 'final-clue' | 'results'
//   active    the clue being played or reviewed (see newActive), or null
//   final     Fermat's Last Round once it has started (see startFinal), or null
//   settings  { afterCorrect, banners } (see normalizeSettings)
//
// Actions take (state, history, ...args) and change state in place. Each
// one pushes an Undo snapshot onto history before it changes anything. An
// action that does nothing returns false. One that can't go ahead because
// of what the host typed returns a message to show instead, and changes
// nothing.

import { GAME_FORMAT } from './texparser.js';
import { formatScore } from './util.js';

export const MAX_HISTORY = 200;

// ---------------------------------------------------------------------------
// Settings

// What the board shows after a correct response: 'none' (straight back to
// the board), 'response' or 'solution' (response and worked solution).
//
// Which write it / say it banners appear: 'all', 'write' (only WRITE IT, so
// students say every other response), 'say' or 'none'.
export const DEFAULT_SETTINGS = { afterCorrect: 'solution', banners: 'write' };
const AFTER_CORRECT = ['none', 'response', 'solution'];
const BANNERS = ['all', 'write', 'say', 'none'];

// Fill in and check settings. Older saves and prefs used a checkbox,
// showAnswerAfterCorrect, and called 'response' 'answer'.
export function normalizeSettings(st) {
  const out = { ...DEFAULT_SETTINGS, ...st };
  if (!st || !('afterCorrect' in st)) {
    if (st && st.showAnswerAfterCorrect === false) out.afterCorrect = 'none';
  }
  if (out.afterCorrect === 'answer') out.afterCorrect = 'response';
  if (!AFTER_CORRECT.includes(out.afterCorrect)) out.afterCorrect = DEFAULT_SETTINGS.afterCorrect;
  if (!BANNERS.includes(out.banners)) out.banners = DEFAULT_SETTINGS.banners;
  delete out.showAnswerAfterCorrect;
  return out;
}

// The response screen leaves out the worked solution only in "response"
// mode. ("Nothing" only skips the automatic response screen; if the host opens it,
// it shows everything.)
export function showSolutions(state) {
  return state.settings.afterCorrect !== 'response';
}

export function setAfterCorrect(state, value) {
  state.settings = normalizeSettings({ ...state.settings, afterCorrect: value });
}

export function setBanners(state, value) {
  state.settings = normalizeSettings({ ...state.settings, banners: value });
}

// A clue's write/say mode if the banner setting shows it, otherwise null.
export function shownMode(state, mode) {
  const b = state.settings.banners;
  return mode && (b === 'all' || b === mode) ? mode : null;
}

// ---------------------------------------------------------------------------
// Starting and resuming

export function newGameState(game, teamNames, settings) {
  return {
    game,
    teams: teamNames.map((n, i) => ({ name: n.trim() || `Team ${i + 1}`, score: 0 })),
    used: game.categories.map((c) => c.clues.map(() => false)),
    view: 'board',
    active: null,
    final: null,
    settings: normalizeSettings(settings),
  };
}

// Does a saved game match what this version of the app expects? (Saves
// from before GAME_FORMAT existed are format 1.)
export function savedStateFits(st, game) {
  if ((game.format ?? 1) !== GAME_FORMAT) return false;
  if (!Array.isArray(game.categories) || !Number.isInteger(game.rows)) return false;
  if (!Array.isArray(st.teams) || !Array.isArray(st.used) || st.used.length !== game.categories.length) return false;
  return game.categories.every(
    (c, i) => Array.isArray(c.clues) && Array.isArray(st.used[i]) && st.used[i].length === c.clues.length
  );
}

// ---------------------------------------------------------------------------
// Undo. A snapshot is everything that changes during play, as JSON.

function snapshot(state) {
  const { teams, used, view, active, final } = state;
  return JSON.stringify({ teams, used, view, active, final });
}

function pushHistory(state, history) {
  history.push(snapshot(state));
  if (history.length > MAX_HISTORY) history.shift();
}

export function undo(state, history) {
  if (!history.length) return false;
  Object.assign(state, JSON.parse(history.pop()));
}

// ---------------------------------------------------------------------------
// Reading the state

export function clueAt(state, c, r) {
  return state.game.categories[c].clues[r];
}

export function remainingClues(state) {
  let n = 0;
  state.used.forEach((col, c) => col.forEach((u, r) => { if (!u && clueAt(state, c, r)) n++; }));
  return n;
}

function maxBoardValue(state) {
  let m = 0;
  for (const c of state.game.categories) for (const q of c.clues) m = Math.max(m, q.value);
  return m;
}

// A Double Down wager can be up to the team's score, or the board's top
// value if that is more.
export function ddMaxWager(state, team) {
  return Math.max(state.teams[team].score, maxBoardValue(state));
}

// A final wager can be up to the team's score (0 if it isn't positive).
export function finalMaxWager(state, team) {
  return Math.max(state.teams[team].score, 0);
}

// A team plays Fermat's Last Round only with a positive score going in.
export function playsFinal(state, team) {
  if (state.final?.judged?.[team]) return true;
  const start = state.final?.startScores?.[team] ?? state.teams[team].score;
  return start > 0;
}

// The playing teams in the order to reveal their responses: lowest score
// going in first, so the suspense builds toward the leader.
export function finalRevealOrder(state) {
  const start = (i) => state.final?.startScores?.[i] ?? state.teams[i].score;
  return state.teams.map((_, i) => i).filter((i) => playsFinal(state, i)).sort((a, b) => start(a) - start(b));
}

// Teams playing Fermat's Last Round who haven't been marked right or wrong.
export function unjudgedCount(state) {
  return finalRevealOrder(state).filter((i) => !state.final.judged[i]).length;
}

// Problems with the Fermat's Last Round wagers typed so far:
// { missing: [team names with no wager yet], error: message or null }.
// A wager that is typed but out of range is an error; a blank one is missing.
export function finalWagerCheck(state) {
  const f = state.final;
  const missing = [];
  for (const i of finalRevealOrder(state)) {
    if (f.judged[i]) continue;
    const text = String(f.wagerDrafts[i] ?? '').trim();
    if (text === '') {
      missing.push(state.teams[i].name);
      continue;
    }
    const max = finalMaxWager(state, i);
    const w = parseWager(text);
    if (w === null || w > max) return { missing, error: `${state.teams[i].name}: enter a whole-number wager from 0 to ${formatScore(max)}.` };
  }
  return { missing, error: null };
}

// A wager as typed: a whole number, commas allowed. null if it isn't one.
export function parseWager(s) {
  const t = String(s ?? '').trim().replace(/,/g, '');
  return /^\d+$/.test(t) ? Number(t) : null;
}

// A score as typed for Adjust: any number, commas and − allowed, rounded.
// null if it isn't one.
export function parseScore(s) {
  const t = String(s ?? '').trim();
  if (t === '') return null;
  const n = Number(t.replace(/[,−]/g, (ch) => (ch === ',' ? '' : '-')));
  return Number.isFinite(n) ? Math.round(n) : null;
}

// ---------------------------------------------------------------------------
// Actions

// The clue being played (or reviewed). judged: { teamIndex: 'right' | 'wrong' }.
function newActive(c, r, review = false) {
  const a = { c, r, judged: {}, showResponse: false, ddTeam: null, wager: null, ddPick: null, wagerDraft: '' };
  if (review) a.review = true;
  return a;
}

// Add or take away points, and record the mark in `judged`.
function score(state, team, right, amount, judged) {
  state.teams[team].score += right ? amount : -amount;
  judged[team] = right ? 'right' : 'wrong';
}

export function openClue(state, history, c, r) {
  if (state.view !== 'board' || state.used[c][r] || !clueAt(state, c, r)) return false;
  pushHistory(state, history);
  state.active = newActive(c, r);
  state.view = clueAt(state, c, r).doubleDown ? 'dd-wager' : 'clue';
}

// Which team found the Double Down (not an Undo step: nothing is decided yet).
export function pickDDTeam(state, history, i) {
  if (state.view !== 'dd-wager') return false;
  state.active.ddPick = i;
}

// Typing a wager: kept in the state, so it survives a reload, but not an
// Undo step.
export function setDDWagerDraft(state, text) {
  if (state.view === 'dd-wager') state.active.wagerDraft = text;
}

export function setFinalWagerDraft(state, team, text) {
  if (state.view === 'final-category' || state.view === 'final-clue') state.final.wagerDrafts[team] = text;
}

export function startDD(state, history) {
  if (state.view !== 'dd-wager') return false;
  const a = state.active;
  if (a.ddPick === null) return 'Choose the team that picked the Double Down.';
  const max = ddMaxWager(state, a.ddPick);
  const w = parseWager(a.wagerDraft);
  if (w === null || w > max) return `Enter a whole-number wager from 0 to ${formatScore(max)}.`;
  pushHistory(state, history);
  a.ddTeam = a.ddPick;
  a.wager = w;
  state.view = 'clue';
}

// Mark a team's response. Once a team has it right, the clue is over: no one
// else can be marked (on a Double Down, only the wagering team responds).
export function judge(state, history, team, right) {
  const a = state.active;
  if (state.view !== 'clue' || a.review || a.judged[team]) return false;
  if (a.ddTeam !== null && team !== a.ddTeam) return false;
  if (Object.values(a.judged).includes('right')) return false;
  pushHistory(state, history);
  score(state, team, right, a.ddTeam !== null ? a.wager : clueAt(state, a.c, a.r).value, a.judged);

  // A correct response (or any response to a Double Down) finishes the
  // clue: either show the response screen or go straight back to the board.
  if (right || a.ddTeam !== null) {
    if (state.settings.afterCorrect !== 'none') {
      a.showResponse = true;
    } else {
      state.used[a.c][a.r] = true;
      state.active = null;
      state.view = 'board';
    }
  }
}

// Switch the board between the clue and the response screen.
export function toggleResponse(state, history) {
  if (state.view === 'clue') {
    pushHistory(state, history);
    state.active.showResponse = !state.active.showResponse;
  } else if (state.view === 'final-clue') {
    pushHistory(state, history);
    state.final.showResponse = !state.final.showResponse;
  } else {
    return false;
  }
}

// Show an already-played clue again, for discussion. No scoring.
export function reviewClue(state, history, c, r) {
  if (state.view !== 'board' || !state.used[c][r]) return false;
  pushHistory(state, history);
  state.active = newActive(c, r, true);
  state.view = 'clue';
}

// Back to the board, with the clue marked as played.
export function closeClue(state, history) {
  if (state.view !== 'clue') return false;
  pushHistory(state, history);
  const { c, r } = state.active;
  state.used[c][r] = true;
  state.active = null;
  state.view = 'board';
}

// Back to the board, with the clue put back.
export function cancelClue(state, history) {
  if (state.view !== 'clue' && state.view !== 'dd-wager') return false;
  pushHistory(state, history);
  state.active = null;
  state.view = 'board';
}

// Go to Fermat's Last Round. (host.js asks first if clues are left.)
export function startFinal(state, history) {
  if (!state.game.final || state.view !== 'board') return false;
  pushHistory(state, history);
  state.final = {
    startScores: state.teams.map((t) => t.score),
    wagerDrafts: state.teams.map(() => ''),
    wagers: state.teams.map(() => null), // set as each team is marked
    judged: {},
    collected: false, // true once the host has every written response
    showResponse: false,
  };
  state.view = 'final-category';
}

// Show the clue. Wagers can still be typed afterwards, while teams work.
// (host.js checks finalWagerCheck first and asks if any are missing.)
export function showFinalClue(state, history) {
  if (state.view !== 'final-category') return false;
  const { error } = finalWagerCheck(state);
  if (error) return error;
  pushHistory(state, history);
  state.view = 'final-clue';
}

// Time is up and the host has every team's written response. Every wager
// must be in by now. Only then can responses be marked.
export function collectFinalResponses(state, history) {
  if (state.view !== 'final-clue' || state.final.collected !== false) return false;
  const { missing, error } = finalWagerCheck(state);
  if (error) return error;
  if (missing.length) return `Enter the wager for ${missing.join(', ')} first.`;
  pushHistory(state, history);
  state.final.collected = true;
}

// Mark a team's response, using its wager as typed. The first correct
// response puts the response screen on the board (unless the setting is to
// show nothing after a correct response).
export function judgeFinal(state, history, team, right) {
  if (state.view !== 'final-clue') return false;
  const f = state.final;
  // (A save from before this step has no collected flag: allow marking.)
  if (f.collected === false || f.judged[team] || !playsFinal(state, team)) return false;
  const firstRight = right && !Object.values(f.judged).includes('right');
  const max = finalMaxWager(state, team);
  const w = parseWager(f.wagerDrafts[team]);
  if (w === null || w > max) return `${state.teams[team].name}: enter the wager first (0 to ${formatScore(max)}).`;
  pushHistory(state, history);
  if (!Array.isArray(f.wagers)) f.wagers = state.teams.map(() => null);
  f.wagers[team] = w;
  score(state, team, right, w, f.judged);
  if (firstRight && state.settings.afterCorrect !== 'none') f.showResponse = true;
}

// (host.js asks first if some teams haven't been marked.)
export function showResults(state, history) {
  if (state.view !== 'final-clue') return false;
  pushHistory(state, history);
  state.view = 'results';
}

// Adjust: set a team's score by hand (n from parseScore).
export function setScore(state, history, team, n) {
  pushHistory(state, history);
  state.teams[team].score = n;
}

// ---------------------------------------------------------------------------
// What the board is allowed to see. Responses and solutions are only
// included once revealed, and the final clue only once it is shown.

export function publicState(state) {
  if (!state) return { view: 'waiting' };
  const g = state.game;
  const pub = {
    view: state.view,
    title: g.titleHtml,
    solutionLabel: g.solutionLabel || 'Solution',
    macros: g.macros,
    rows: g.rows,
    categories: g.categories.map((c) => c.nameHtml),
    cells: g.categories.map((c, ci) => {
      const col = [];
      for (let r = 0; r < g.rows; r++) {
        const q = c.clues[r];
        col.push(q ? { value: q.value, used: state.used[ci][r] } : null);
      }
      return col;
    }),
    teams: state.teams.map((t) => ({ name: t.name, score: t.score })),
  };
  const a = state.active;
  if (a) {
    const q = g.categories[a.c].clues[a.r];
    const isDD = q.doubleDown;
    const ddStarted = isDD && a.ddTeam !== null;
    pub.active = {
      category: g.categories[a.c].nameHtml,
      value: ddStarted ? a.wager : q.value,
      doubleDown: isDD && !a.review,
      review: !!a.review,
      ddTeam: ddStarted ? state.teams[a.ddTeam].name : null,
      ddTeamIndex: ddStarted ? a.ddTeam : null,
      clue: state.view === 'clue' ? q.clueHtml : null,
      mode: shownMode(state, q.mode),
      // When set, the board shows the response screen instead of the clue.
      response: state.view === 'clue' && a.showResponse ? q.responseHtml : null,
      solution: state.view === 'clue' && a.showResponse && showSolutions(state) ? q.solutionHtml : null,
    };
  }
  if (state.final && g.final) {
    const showClue = state.view === 'final-clue' || state.view === 'results';
    pub.final = {
      category: g.final.categoryHtml,
      clue: showClue ? g.final.clueHtml : null,
      mode: shownMode(state, g.final.mode),
      response: state.final.showResponse ? g.final.responseHtml : null,
      solution: state.final.showResponse && showSolutions(state) ? g.final.solutionHtml : null,
    };
  }
  return pub;
}
