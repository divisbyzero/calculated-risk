// The host (professor) window. It owns the game state and sends the board
// window what it should display.

import { parseGame, packagesUsed, loadsCalculatedRisk } from './texparser.js';
import { parseTextGame, isTextGame } from './textparser.js';
import { isImageFile, imageCandidates, imageFormatError, findImagesOnServer, normalizePath, downloadGameFromButton, setUpTemplateButtons, isTextGameFile, gameImagesUsed } from './files.js';
import { openChannel, syncSupported, MSG, BOARD_TIMEOUT, STATUS_INTERVAL } from './sync.js';
import { setMathHTML, setMacros, mathAvailable, fitWideMath } from './math.js';
import { unzip } from './zip.js';
import { FINAL_MUSIC, FINAL_NAME, GAME_NAME, APP_ID, TEAMS } from './config.js';
import { escapeHtml, formatScore, rankTeams, IMAGE_EXTS } from './util.js';
import * as Game from './game.js';
import { normalizeSettings, DEFAULT_SETTINGS, clueAt, remainingClues, ddMaxWager, finalMaxWager, showSolutions } from './game.js';
import { putStoredGame, getStoredGame, deleteStoredGame } from './storage.js';

// A saved game is in two parts (see storage.js): the scores and board in
// localStorage under STORAGE_KEY, and the game itself in IndexedDB, or in
// localStorage under GAME_KEY when IndexedDB isn't available. Both carry the
// same gameId, so a leftover copy of another game is never resumed by
// mistake. Saves from before this split (OLD_STORAGE_KEY) held everything
// in one localStorage entry; they can still be resumed.
const STORAGE_KEY = `${APP_ID}.saved.v2`;
const GAME_KEY = `${APP_ID}.game.v2`;
const OLD_STORAGE_KEY = `${APP_ID}.saved.v1`;
// Typing a wager saves once typing pauses for this long (ms).
const INPUT_SAVE_DELAY = 500;
// Wide equations are refitted once resizing pauses for this long (ms).
const RESIZE_DELAY = 100;
const PREFS_KEY = `${APP_ID}.prefs.v1`;
const $ = (sel) => document.querySelector(sel);

let loaded = null; // { game, errors, warnings, source } for the setup screen
let teamNames = [...TEAMS.defaultNames];
let state = null; // the running game
let history = []; // snapshots for Undo
let gameId = null; // ties the saved scores to the stored game
let saveTimer = null;
// IndexedDB writes and deletes run one after another, in the order they
// were asked for, so a slow delete can't land after the next game's write.
let storageQueue = Promise.resolve();
let warnedNotSaved = false;
let boardWindow = null;
let boardLastSeen = 0;
let mainKey = null;

const channel = openChannel(handleMessage);

init();

// ---------------------------------------------------------------------------
// Setup

function init() {
  if (!syncSupported) {
    notice('This browser can’t connect the host and board windows. Please update Safari (15.4 or later) or use another current browser.');
  }
  if (location.protocol === 'file:') {
    notice('This page was opened straight from a file, so the game list and board window won’t work. Open it through a web server instead (for example, run “python3 -m http.server” in this folder and visit http://localhost:8000).');
  }
  // MathJax loads from the internet; give it a moment before warning.
  setTimeout(() => {
    if (!mathAvailable()) notice('The math typesetting (MathJax) didn’t load, so math will appear as raw LaTeX. Check your internet connection and reload the page.');
  }, 4000);

  renderTeamInputs();
  loadGameList();
  checkSavedGame();

  const pref = readPrefs().afterCorrect;
  for (const r of document.querySelectorAll('input[name="opt-after-correct"]')) {
    r.checked = r.value === pref;
    r.addEventListener('change', () => writePrefs({ afterCorrect: r.value }));
  }
  const bannerPref = readPrefs().banners;
  for (const r of document.querySelectorAll('input[name="opt-banners"]')) {
    r.checked = r.value === bannerPref;
    r.addEventListener('change', () => writePrefs({ banners: r.value }));
  }

  $('#btn-open-board').addEventListener('click', openBoard);
  for (const b of document.querySelectorAll('[data-open-board]')) b.addEventListener('click', openBoard);
  setUpTemplateButtons();
  // MIME types as well as extensions, for browsers that match on those.
  $('#file-input').accept = [
    '.tex', 'text/x-tex', 'application/x-tex', '.txt', 'text/plain', '.zip', 'application/zip', '.sty',
    ...IMAGE_EXTS.map((x) => `.${x}`), 'image/*',
  ].join(',');
  $('#btn-undo').addEventListener('click', undo);
  $('#btn-final').addEventListener('click', () => state && startFinal());
  $('#btn-new').addEventListener('click', endGame);

  $('#game-list').addEventListener('click', onGameListClick);
  $('#file-input').addEventListener('change', onFileChosen);
  setUpDropZone($('#own-game'));
  $('#preview').addEventListener('toggle', renderPreview);
  $('#preview-body').addEventListener('change', onPreviewModeChange);
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      fitWideMath($('#preview-body'));
      fitWideMath($('#host-main'));
    }, RESIZE_DELAY);
  });

  $('#team-list').addEventListener('input', (e) => {
    const i = Number(e.target.dataset.index);
    if (!Number.isNaN(i)) teamNames[i] = e.target.value;
  });
  $('#team-list').addEventListener('click', (e) => {
    const i = e.target.dataset.remove;
    if (i === undefined) return;
    teamNames.splice(Number(i), 1);
    renderTeamInputs();
  });
  $('#btn-add-team').addEventListener('click', () => {
    teamNames.push(`Team ${teamNames.length + 1}`);
    renderTeamInputs();
    const inputs = document.querySelectorAll('#team-list input');
    inputs[inputs.length - 1].select();
  });

  $('#btn-start').addEventListener('click', startGame);
  $('#btn-resume').addEventListener('click', resumeGame);
  $('#btn-resume-bottom').addEventListener('click', resumeGame);
  $('#btn-discard').addEventListener('click', () => {
    if (!confirm('Discard the saved game? This can’t be undone.')) return;
    clearSaved();
    showResumeOptions(false);
  });

  $('#host-main').addEventListener('click', onMainClick);
  $('#host-main').addEventListener('input', onMainInput);
  $('#host-side').addEventListener('click', onSideClick);
  $('#host-side').addEventListener('change', (e) => {
    if (!state) return;
    if (e.target.id === 'side-after-correct') {
      Game.setAfterCorrect(state, e.target.value);
      writePrefs({ afterCorrect: state.settings.afterCorrect });
    } else if (e.target.id === 'side-banners') {
      Game.setBanners(state, e.target.value);
      writePrefs({ banners: state.settings.banners });
    } else return;
    save();
    // The response screen may now include or leave out the solution.
    mainKey = null;
    renderMain();
    broadcast();
  });

  // Don't lose a wager that was typed but not saved yet.
  window.addEventListener('pagehide', () => {
    if (saveTimer) save();
  });
  window.addEventListener('popstate', onBackButton);

  setInterval(renderBoardStatus, STATUS_INTERVAL);
  broadcast();
}

function notice(text) {
  const div = document.createElement('div');
  div.className = 'notice';
  div.textContent = text;
  $('#notices').appendChild(div);
}

async function loadGameList() {
  const box = $('#game-list');
  const own = $('#own-game');
  try {
    const res = await fetch('games/index.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const list = await res.json();
    own.insertAdjacentHTML(
      'beforebegin',
      list
        .map(
          (g) => `
        <div class="game-item">
          <button class="game-option" data-file="${escapeHtml(g.file)}">
            <span class="game-option-title">${escapeHtml(g.title)}</span>
            <span class="game-option-desc">${escapeHtml(g.description || '')}</span>
          </button>
          <button class="btn link game-download" data-download="${escapeHtml(g.file)}"
            title="The game's file and its pictures, to edit${isTextGameFile(g.file) ? '' : ' or print'}">Download</button>
        </div>`
        )
        .join('')
    );
  } catch (e) {
    box.insertAdjacentHTML('afterbegin', `<p class="muted">The built-in games couldn’t be loaded (${escapeHtml(e.message)}). You can still load your own.</p>`);
  }
}

async function onGameListClick(e) {
  const dl = e.target.closest('[data-download]');
  if (dl) return downloadGameFromButton(dl.dataset.download, dl);
  const btn = e.target.closest('.game-option');
  if (!btn) return;
  try {
    const res = await fetch(`games/${btn.dataset.file}`, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const images = await findImagesOnServer(text, `games/${btn.dataset.file}`);
    await loadSource(text, btn.dataset.file, images, `games/${btn.dataset.file}`);
    markSelected(btn);
  } catch (err) {
    alert(`Couldn’t load that game: ${err.message}`);
  }
}

// The game file can be chosen together with its images (⌘-click or
// Ctrl-click to choose several files).
async function onFileChosen(e) {
  const chosen = [...e.target.files];
  e.target.value = ''; // so choosing the same file again reloads it
  await handleFiles(chosen);
}

// The "Your own game" tile: click (or Enter/Space) to choose files, or drop
// them on it.
function setUpDropZone(zone) {
  zone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      $('#file-input').click();
    }
  });
  zone.addEventListener('dragover', (e) => {
    e.preventDefault();
    zone.classList.add('dragging');
  });
  zone.addEventListener('dragleave', () => zone.classList.remove('dragging'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('dragging');
    handleFiles([...e.dataTransfer.files]);
  });
}

async function handleFiles(chosen) {
  if (!chosen.length) return;

  // Unpack any .zip files. Files from a zip keep their path inside it.
  const files = [];
  const fromZip = new Set();
  for (const f of chosen) {
    if (!/\.zip$/i.test(f.name)) {
      files.push(f);
      continue;
    }
    try {
      for (const z of await unzip(f)) {
        files.push(z);
        fromZip.add(z);
      }
    } catch (err) {
      alert(`Couldn’t open ${f.name}: ${err.message}.`);
      return;
    }
  }

  const tex = await pickGameFile(files);
  if (!tex) return;
  const text = await tex.file.text();
  const others = files.filter((f) => f !== tex.file);
  const images = await findImagesInFiles(text, tex.file.name, others, tex.file.path, fromZip);
  const localPackages = new Map();
  for (const f of others) {
    if (/\.sty$/i.test(f.name)) localPackages.set(f.name.slice(0, -4).toLowerCase(), await f.text());
  }
  await loadSource(text, tex.file.name, images, null, localPackages);
  markSelected($('#own-game'));
}

// Find the game file among the chosen files: a .tex file, or a .txt file
// for a game with no math. A zipped game folder can hold other such files
// too (such as TikZ sources for its figures, or a README), so when there are
// several, use the one that is a game: a .tex file that loads the
// calculatedrisk package, or a .txt file with a Category: line.
async function pickGameFile(files) {
  const texFiles = files.filter((f) => /\.(tex|txt)$/i.test(f.name));
  if (!texFiles.length) {
    alert('Choose a game file (.tex or .txt), or a .zip of a game’s folder.');
    return null;
  }
  if (texFiles.length === 1) return { file: texFiles[0] };
  const games = [];
  for (const f of texFiles) {
    const text = await f.text();
    if (isTextGameFile(f.name) ? isTextGame(text) : loadsCalculatedRisk(text)) games.push(f);
  }
  if (games.length === 1) return { file: games[0] };
  if (games.length === 0) {
    const names = texFiles.map((f) => f.path || f.name).join(', ');
    alert(`None of these files is a game file (${names}). A LaTeX game file loads the calculatedrisk package with \\usepackage{calculatedrisk}; a plain text game file has a line starting with Category:.`);
    return null;
  }
  alert(`Found more than one game file (${games.map((f) => f.path || f.name).join(', ')}). Choose just one game at a time.`);
  return null;
}

// A loaded game file: match images among the chosen files, and keep them in
// the page as data URLs (so they reach the board window). Files from a zip
// are matched by their path relative to the game file first, then by name.
async function findImagesInFiles(text, fileName, files, texPath, fromZip = new Set()) {
  const texDir = texPath ? texPath.slice(0, texPath.lastIndexOf('/') + 1) : '';
  const byPath = new Map(files.filter((f) => f.path).map((f) => [f.path.toLowerCase(), f]));
  const byName = new Map(files.map((f) => [f.name.toLowerCase(), f]));
  const images = new Map();
  const used = new Set();
  for (const path of gameImagesUsed(text, fileName)) {
    const bad = imageFormatError(path);
    if (bad) {
      images.set(path, { error: bad });
      continue;
    }
    const file = imageCandidates(path)
      .map((c) => byPath.get(normalizePath(texDir + c).toLowerCase()) || byName.get(c.slice(c.lastIndexOf('/') + 1).toLowerCase()))
      .find(Boolean);
    if (file) {
      used.add(file);
      images.set(path, { url: await readAsDataURL(file) });
    } else {
      const name = path.slice(path.lastIndexOf('/') + 1);
      images.set(path, {
        error: fromZip.size
          ? `Image ${name} isn't in the zip file. Put it in the game's folder, then zip the folder again.`
          : `Image ${name} wasn't loaded. Choose it together with the game file (⌘-click or Ctrl-click to select several files), or load a .zip of the game's folder.`,
      });
    }
  }
  for (const f of files) {
    if (!used.has(f) && !fromZip.has(f) && !isImageFile(f.name) && !/\.sty$/i.test(f.name)) {
      notice(`Skipped ${f.name}: only .tex, .txt, .zip and picture files can be loaded.`);
    }
  }
  return images;
}

function readAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

function markSelected(btn) {
  document.querySelectorAll('.game-option, .game-own').forEach((b) => b.classList.toggle('selected', b === btn));
}

// Fetch the .sty file for each package the game uses, when it exists, so
// the game's macros from those packages work on screen. A package is looked
// for where LaTeX would find it (relative to a built-in game's folder, as in
// \usepackage{../mymacros}), then in games/.
async function fetchPackages(text, gamePath, localPackages = new Map()) {
  const packages = {};
  for (const name of packagesUsed(text)) {
    const base = name.replace(/^.*\//, '');
    if (base === 'calculatedrisk' || !/^[A-Za-z0-9_.\/-]+$/.test(name)) continue;
    // A .sty chosen with the game (or in its zip) wins.
    const local = localPackages.get(base.toLowerCase());
    if (local !== undefined) {
      packages[name] = local;
      continue;
    }
    const places = [];
    if (gamePath) places.push(new URL(`${name}.sty`, new URL(gamePath, location.href)).href);
    places.push(`games/${base}.sty`);
    for (const url of places) {
      try {
        const res = await fetch(url, { cache: 'no-cache' });
        if (res.ok) {
          packages[name] = await res.text();
          break;
        }
      } catch {
        /* try the next place */
      }
    }
  }
  return packages;
}

// source: the file's name. gamePath: where a built-in game's file is on the
// server.
async function loadSource(text, source, images, gamePath, localPackages) {
  const parsed = isTextGameFile(source)
    ? parseTextGame(text, { images })
    : parseGame(text, { packages: await fetchPackages(text, gamePath, localPackages), images });
  loaded = { ...parsed, source, builtIn: !!gamePath };
  setMacros(loaded.game.macros);
  renderLoadStatus();
  updateStartButton();
}

function renderLoadStatus() {
  const { game, errors, warnings, source, builtIn } = loaded;
  const s = game.stats;
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const parts = [plural(s.categories, 'category', 'categories'), plural(s.clues, 'clue'), plural(s.doubleDowns, 'Double Down')];
  parts.push(game.final ? FINAL_NAME : `no ${FINAL_NAME}`);
  if (s.solutions) parts.push(plural(s.solutions, isTextGameFile(source) ? 'explanation' : 'worked solution'));
  let html = `
    <div class="${errors.length ? 'load-bad' : 'load-ok'}">
      <div class="load-title">${errors.length ? '' : '<span class="load-check" aria-hidden="true">✓</span> '}<span class="clue-content">${game.titleHtml}</span>${builtIn ? '' : ` <span class="muted small">(${escapeHtml(source)})</span>`}</div>
      <div class="small">${parts.join(' · ')}</div>
      ${errors.length ? `<div class="load-problems"><strong>${errors.length === 1 ? 'One thing' : `${errors.length} things`} to fix in the file before playing:</strong></div><ul class="msg-list msg-errors mathjax_ignore">${errors.map((m) => `<li>${escapeHtml(m)}</li>`).join('')}</ul>` : ''}
    </div>`;
  if (warnings.length) {
    html += `<ul class="msg-list msg-warnings mathjax_ignore">${warnings.map((m) => `<li>${escapeHtml(m)}</li>`).join('')}</ul>`;
  }
  setMathHTML($('#load-status'), html);

  const preview = $('#preview');
  preview.hidden = s.clues === 0;
  if (preview.open) renderPreview();
}

function renderPreview() {
  const preview = $('#preview');
  if (!preview.open || !loaded) return;
  const g = loaded.game;
  let html = `<p class="muted small preview-note">Change a clue’s ✍️ Write / 🗣️ Say mark with the menu under its value. Changes apply to this game only; the game file isn’t changed, and loading it again resets them.</p>`;
  g.categories.forEach((c, ci) => {
    html += `<h3 class="clue-content">${ci + 1}. ${c.nameHtml}</h3><table>${PREVIEW_COLS}<tr><th>Value</th><th>Clue</th><th>Response</th></tr>`;
    c.clues.forEach((q, ri) => {
      html += `<tr><td>${q.value}${q.doubleDown ? ' <span class="tag">DD</span>' : ''}${modeSelect(q, `${ci},${ri}`)}</td><td class="clue-content">${q.clueHtml}</td><td class="clue-content">${responseCell(q)}</td></tr>`;
    });
    html += '</table>';
  });
  if (g.final) {
    html += `<h3>${FINAL_NAME}: <span class="clue-content">${g.final.categoryHtml}</span></h3><table>${PREVIEW_COLS}<tr><th></th><th>Clue</th><th>Response</th></tr>
      <tr><td>${modeSelect(g.final, 'final')}</td><td class="clue-content">${g.final.clueHtml}</td><td class="clue-content">${responseCell(g.final)}</td></tr></table>`;
  }
  const body = $('#preview-body');
  setMathHTML(body, html).then(() => fitWideMath(body));
}

// The write/say menu in the preview. A clue whose mark differs from the
// file's is highlighted.
function modeSelect(q, key) {
  const choices = [['', 'No mark'], ['write', MODE_LABEL.write], ['say', MODE_LABEL.say]];
  const changed = 'fileMode' in q && (q.fileMode || '') !== (q.mode || '');
  return `<select class="mode-select${changed ? ' changed' : ''}" data-mode-for="${key}" aria-label="Write or say"${changed ? ` title="Changed here (the file has ${q.fileMode ? MODE_LABEL[q.fileMode] : 'no mark'})"` : ''}>
    ${choices.map(([v, t]) => `<option value="${v}"${(q.mode || '') === v ? ' selected' : ''}>${t}</option>`).join('')}
  </select>`;
}

function onPreviewModeChange(e) {
  const sel = e.target.closest('select[data-mode-for]');
  if (!sel || !loaded) return;
  const key = sel.dataset.modeFor;
  const g = loaded.game;
  const q = key === 'final' ? g.final : (([c, r]) => g.categories[c].clues[r])(key.split(',').map(Number));
  if (!q) return;
  if (!('fileMode' in q)) q.fileMode = q.mode || null;
  q.mode = sel.value || null;
  const changed = (q.fileMode || '') !== (q.mode || '');
  sel.classList.toggle('changed', changed);
  sel.title = changed ? `Changed here (the file has ${q.fileMode ? MODE_LABEL[q.fileMode] : 'no mark'})` : '';
}

// Fixed column widths, so a wide equation can't stretch the table past the card.
const PREVIEW_COLS = '<colgroup><col class="col-value"><col class="col-clue"><col class="col-response"></colgroup>';

// Players must write (✍️) or may just say (🗣️) their response.
const MODE_LABEL = { write: '✍️ Write', say: '🗣️ Say' };
const BANNER_CHOICES = [['write', 'Write it only'], ['all', 'Write it and say it'], ['say', 'Say it only'], ['none', 'None']];
// In a game, only the banners the setting shows.
function modeTag(q) {
  const mode = state ? Game.shownMode(state, q.mode) : q.mode;
  return mode ? ` <span class="tag mode-tag mode-${mode}">${MODE_LABEL[mode]}</span>` : '';
}

// What a game calls the extra text after a response: a worked solution in a
// LaTeX game, an explanation in a plain text one.
function solutionWords(game) {
  return game && game.solutionLabel === 'Explanation'
    ? { label: 'Explanation', long: 'explanation' }
    : { label: 'Solution', long: 'worked solution' };
}

function responseCell(q) {
  return q.responseHtml + (q.solutionHtml ? `<div class="sol"><strong>${solutionWords(loaded && loaded.game).label}:</strong> ${q.solutionHtml}</div>` : '');
}

function readPrefs() {
  try {
    return normalizeSettings(JSON.parse(localStorage.getItem(PREFS_KEY)));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function writePrefs(prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(normalizeSettings({ ...readPrefs(), ...prefs })));
  } catch {
    /* ignore */
  }
}

function renderTeamInputs() {
  $('#team-list').innerHTML = teamNames
    .map(
      (name, i) => `
      <div class="team-input-row">
        <input type="text" value="${escapeHtml(name)}" data-index="${i}" maxlength="${TEAMS.maxNameLength}" aria-label="Team ${i + 1} name">
        <button class="btn small" data-remove="${i}" ${teamNames.length <= 1 ? 'disabled' : ''}>Remove</button>
      </div>`
    )
    .join('');
  $('#btn-add-team').disabled = teamNames.length >= TEAMS.max;
  updateStartButton();
}

function updateStartButton() {
  const btn = $('#btn-start');
  const hint = $('#start-hint');
  if (!loaded) {
    btn.disabled = true;
    hint.textContent = 'Choose a game first.';
  } else if (loaded.errors.length) {
    btn.disabled = true;
    hint.textContent = 'Fix the file, then load it again.';
  } else {
    btn.disabled = false;
    hint.textContent = '';
  }
}

function startGame() {
  if (!loaded || loaded.errors.length) return;
  if (readSaved() && !confirm('Start a new game? This replaces the saved game and its scores.')) return;
  const g = loaded.game;
  state = Game.newGameState(g, teamNames, {
    afterCorrect: document.querySelector('input[name="opt-after-correct"]:checked')?.value,
    banners: document.querySelector('input[name="opt-banners"]:checked')?.value,
  });
  history = [];
  mainKey = null;
  gameId = newGameId();
  warnedNotSaved = false;
  // storeGame replaces the stored game, and commit() the saved scores. An
  // old-style save could hold megabytes of pictures, so remove it.
  removeLocal(OLD_STORAGE_KEY);
  storeGame(gameId, g);
  commit();
}

// ---------------------------------------------------------------------------
// Saving (so a refresh or crash doesn't lose the game)

function newGameId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

function warnNotSaved() {
  if (warnedNotSaved) return;
  warnedNotSaved = true;
  notice('This game can’t be saved in this browser (its storage is full or turned off). The game keeps working, but if this page closes, it can’t be resumed.');
}

// Store the game itself, once, when it starts.
async function storeGame(id, game) {
  try {
    localStorage.removeItem(GAME_KEY); // a fallback copy of an earlier game
  } catch {
    /* ignore */
  }
  try {
    await queueStorage(() => putStoredGame({ id, game }));
    return;
  } catch {
    /* no IndexedDB (or it failed): try localStorage */
  }
  try {
    localStorage.setItem(GAME_KEY, JSON.stringify({ id, game }));
  } catch {
    warnNotSaved();
  }
}

function queueStorage(op) {
  const run = storageQueue.then(op);
  storageQueue = run.catch(() => {});
  return run;
}

async function loadStoredGame(id) {
  try {
    const rec = await queueStorage(getStoredGame);
    if (rec && rec.id === id) return rec.game;
  } catch {
    /* try localStorage */
  }
  try {
    const rec = JSON.parse(localStorage.getItem(GAME_KEY));
    if (rec && rec.id === id) return rec.game;
  } catch {
    /* ignore */
  }
  return null;
}

// Save the scores and board (not the game, which storeGame keeps).
function save() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!state) return;
  const { game, ...rest } = state;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ gameId, title: game.title, state: rest, history }));
  } catch {
    // Don't leave an older save behind for Resume to pick up instead.
    removeLocal(STORAGE_KEY);
    warnNotSaved();
  }
}

// For changes that come quickly one after another, like typing.
function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, INPUT_SAVE_DELAY);
}

function removeLocal(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

function clearSaved() {
  clearTimeout(saveTimer);
  saveTimer = null;
  for (const key of [STORAGE_KEY, GAME_KEY, OLD_STORAGE_KEY]) removeLocal(key);
  queueStorage(deleteStoredGame).catch(() => {});
}

// The saved scores and board, from this version or an older one (which also
// holds the game, as state.game).
function readSaved() {
  for (const key of [STORAGE_KEY, OLD_STORAGE_KEY]) {
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (!saved || !saved.state || !Array.isArray(saved.state.teams)) continue;
      if (key === OLD_STORAGE_KEY ? saved.state.game : saved.gameId) return saved;
    } catch {
      /* ignore */
    }
  }
  return null;
}

// The saved game can be resumed from the card at the top of setup or from
// the button beside Start game.
function showResumeOptions(on) {
  $('#resume-card').hidden = !on;
  $('#btn-resume-bottom').hidden = !on;
}

function checkSavedGame() {
  const saved = readSaved();
  if (!saved) return;
  const st = saved.state;
  const title = saved.title ?? st.game?.title ?? '';
  const scores = st.teams.map((t) => `${escapeHtml(t.name)} ${formatScore(t.score)}`).join(', ');
  $('#resume-text').innerHTML = `<strong>${escapeHtml(title)}</strong>: ${scores}`;
  showResumeOptions(true);
}

async function resumeGame() {
  const saved = readSaved();
  if (!saved) return;
  const btn = $('#btn-resume');
  btn.disabled = true;
  try {
    const old = !saved.gameId; // a save from before the game was stored separately
    const game = old ? saved.state.game : await loadStoredGame(saved.gameId);
    if (!game) return abandonSaved('The saved game’s clues couldn’t be found, so it can’t be resumed.');
    if (!Game.savedStateFits(saved.state, game)) {
      return abandonSaved('The saved game was made by a different version of this app, so it can’t be resumed.');
    }
    state = { ...saved.state, game };
    state.settings = normalizeSettings(state.settings);
    history = saved.history || [];
    gameId = saved.gameId || newGameId();
    warnedNotSaved = false;
    mainKey = null;
    if (old) {
      await storeGame(gameId, game);
      removeLocal(OLD_STORAGE_KEY);
    }
    commit();
  } catch (err) {
    // Something in the save didn't match what this version expects.
    console.error('Resume failed:', err);
    state = null;
    history = [];
    gameId = null;
    showSetup();
    abandonSaved('The saved game couldn’t be resumed.');
  } finally {
    btn.disabled = false;
  }
}

function abandonSaved(why) {
  alert(`${why} Load the game again to start over.`);
  clearSaved();
  showResumeOptions(false);
}

function endGame() {
  if (!confirm('End this game and go back to setup? The scores will be cleared.')) return;
  state = null;
  history = [];
  mainKey = null;
  gameId = null;
  clearSaved();
  showResumeOptions(false);
  showSetup();
  broadcast();
}

// ---------------------------------------------------------------------------
// The browser's Back button. While a game is on, an extra history entry
// (the "guard") sits on top, so Back lands here instead of leaving the page.

function guardOn() {
  return window.history.state?.jeopardyGuard === true;
}

function armBackGuard() {
  if (!guardOn()) window.history.pushState({ jeopardyGuard: true }, '');
}

let droppingGuard = false;

// Back to setup: take the guard entry off, so the next Back works as usual.
function disarmBackGuard() {
  if (!guardOn()) return;
  droppingGuard = true;
  window.history.back();
}

function onBackButton() {
  if (droppingGuard) {
    droppingGuard = false;
    return;
  }
  if (!state) return;
  if (!confirm('Leave this game and go back to setup? The scores are saved, so you can resume it from there.')) {
    armBackGuard(); // stay in the game
    return;
  }
  if (saveTimer) save();
  state = null;
  history = [];
  mainKey = null;
  gameId = null;
  showSetup();
  checkSavedGame();
  window.scrollTo(0, 0);
  broadcast();
}

// ---------------------------------------------------------------------------
// Undo

function undo() {
  if (!state || Game.undo(state, history) === false) return;
  mainKey = null;
  commit();
}

// ---------------------------------------------------------------------------
// Board window and messaging

function openBoard() {
  if (boardWindow && !boardWindow.closed) {
    boardWindow.focus();
    return;
  }
  boardWindow = window.open('board.html', `${APP_ID}-board`, 'popup=yes,width=1280,height=760');
  if (!boardWindow) alert('The browser blocked the board window. Allow pop-ups for this site and try again.');
}

function handleMessage(msg) {
  if (!msg) return;
  if (msg.type === MSG.hello || msg.type === MSG.ping) {
    const wasConnected = boardConnected();
    boardLastSeen = Date.now();
    if (msg.type === MSG.hello) broadcast();
    if (!wasConnected) renderBoardStatus();
  }
}

function boardConnected() {
  return Date.now() - boardLastSeen < BOARD_TIMEOUT;
}

function renderBoardStatus() {
  const chip = $('#board-status');
  const on = boardConnected();
  chip.classList.toggle('on', on);
  chip.textContent = on ? 'Board connected' : 'Board not open';
}

function broadcast() {
  channel.send({ type: MSG.state, state: Game.publicState(state) });
}

// ---------------------------------------------------------------------------
// Game actions (see game.js). act() runs one, then saves, redraws and
// broadcasts. An action that changes nothing returns false; one that can't
// go ahead because of what the host typed returns a message to show under
// the form instead.

function act(fn, ...args) {
  if (!state) return;
  const result = fn(state, history, ...args);
  if (typeof result === 'string') return showFormError(result);
  if (result === false) return;
  commit();
}

function showFormError(message) {
  const box = $('#form-error');
  if (box) box.textContent = message;
}

function commit() {
  save();
  showGame();
  broadcast();
}

// The actions that ask the host first.

function startFinal() {
  const left = remainingClues(state);
  if (left > 0 && !confirm(`There ${left === 1 ? 'is still 1 clue' : `are still ${left} clues`} on the board. Go to ${FINAL_NAME} anyway?`)) return;
  act(Game.startFinal);
}

// The clue can go up before the wagers are typed in, as long as the host
// has the teams' written wagers in hand.
function showFinalClue() {
  const { missing, error } = Game.finalWagerCheck(state);
  if (error) return showFormError(error);
  if (missing.length) {
    const who = missing.length === state.teams.length ? 'any team' : missing.join(', ');
    if (!confirm(`No wager has been entered yet for ${who}.\n\nHave you collected every team’s written wager? If so, show the clue now and enter the wagers while the teams work.`)) return;
  }
  act(Game.showFinalClue);
}

function showResults() {
  const unjudged = Game.unjudgedCount(state);
  if (unjudged && !confirm(`${unjudged} team${unjudged === 1 ? ' hasn’t' : 's haven’t'} been marked yet. Show the final results anyway?`)) return;
  act(Game.showResults);
}

function adjustScore(team) {
  const t = state.teams[team];
  const input = prompt(`New score for ${t.name}:`, String(t.score));
  if (input === null) return;
  const n = Game.parseScore(input);
  if (n === null) return alert('Please enter a number.');
  act(Game.setScore, team, n);
}

// ---------------------------------------------------------------------------
// Events in the game screen

function onMainClick(e) {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const d = el.dataset;
  const team = Number(d.team);
  switch (d.action) {
    case 'open': return act(Game.openClue, Number(d.c), Number(d.r));
    case 'review': return act(Game.reviewClue, Number(d.c), Number(d.r));
    case 'dd-pick': return act(Game.pickDDTeam, team);
    case 'dd-start': return act(Game.startDD);
    case 'judge': return act(Game.judge, team, d.right === '1');
    case 'reveal': return act(Game.toggleResponse);
    case 'close': return act(Game.closeClue);
    case 'cancel': return act(Game.cancelClue);
    case 'final': return startFinal();
    case 'final-clue': return showFinalClue();
    case 'final-collected': return act(Game.collectFinalResponses);
    case 'final-judge': return act(Game.judgeFinal, team, d.right === '1');
    case 'results': return showResults();
    case 'new-game': return endGame();
  }
}

// Typing a wager updates state without redrawing (so the input keeps focus).
function onMainInput(e) {
  const t = e.target;
  if (t.dataset.ddWager !== undefined) Game.setDDWagerDraft(state, t.value);
  if (t.dataset.finalWager !== undefined) Game.setFinalWagerDraft(state, Number(t.dataset.finalWager), t.value);
  showFormError('');
  saveSoon();
}

function onSideClick(e) {
  const el = e.target.closest('[data-adjust]');
  if (el) adjustScore(Number(el.dataset.adjust));
}

// ---------------------------------------------------------------------------
// Drawing the game screen

function showSetup() {
  $('#setup-screen').hidden = false;
  $('#game-screen').hidden = true;
  $('#btn-undo').hidden = true;
  $('#btn-final').hidden = true;
  $('#btn-new').hidden = true;
  disarmBackGuard();
  $('#topbar-title').innerHTML = `<a href="./" class="topbar-home">${escapeHtml(GAME_NAME)}</a> <span class="muted">Host</span>`;
}

function showGame() {
  if (!state) return showSetup();
  setMacros(state.game.macros);
  armBackGuard();
  $('#setup-screen').hidden = true;
  $('#game-screen').hidden = false;

  $('#topbar-title').innerHTML = `<span class="clue-content">${state.game.titleHtml}</span> <span class="muted">Host</span>`;
  $('#btn-undo').hidden = false;
  $('#btn-undo').disabled = history.length === 0;
  $('#btn-new').hidden = false;
  $('#btn-final').hidden = !(state.view === 'board' && state.game.final);

  renderSide();
  renderMain();
}

function renderSide() {
  const rows = state.teams
    .map(
      (t, i) => `
      <div class="score-row">
        <span class="score-name">${escapeHtml(t.name)}</span>
        <span class="score-val${t.score < 0 ? ' neg' : ''}">${formatScore(t.score)}</span>
        <button class="btn link small" data-adjust="${i}">Adjust</button>
      </div>`
    )
    .join('');
  const left = remainingClues(state);
  $('#host-side').innerHTML = `
    <h2>Scores</h2>${rows}
    <div class="side-meta">${left} clue${left === 1 ? '' : 's'} left on the board</div>
    <label class="side-option">
      <span>After a correct response, the board shows:</span>
      <select id="side-after-correct">
        ${[['none', 'Nothing (back to the board)'], ['response', 'The response'], ['solution', `The response + ${solutionWords(state.game).long}`]]
          .map(([v, t]) => `<option value="${v}"${state.settings.afterCorrect === v ? ' selected' : ''}>${t}</option>`)
          .join('')}
      </select>
    </label>
    <label class="side-option">
      <span>Write it / say it banners:</span>
      <select id="side-banners">
        ${BANNER_CHOICES
          .map(([v, t]) => `<option value="${v}"${state.settings.banners === v ? ' selected' : ''}>${t}</option>`)
          .join('')}
      </select>
    </label>`;
}

// The main area has a "content" part (with math, rebuilt only when the view
// or clue changes) and a "controls" part (rebuilt on every change).
function renderMain() {
  const a = state.active;
  const key = JSON.stringify([state.view, a && [a.c, a.r, a.ddTeam, a.wager], state.view === 'board' ? state.used : null]);
  const main = $('#host-main');
  if (key !== mainKey) {
    mainKey = key;
    setMathHTML(main, contentHtml()).then(() => fitWideMath(main));
  }
  const controls = $('#controls');
  if (controls) controls.innerHTML = controlsHtml();
}

function responseBoxes(q) {
  return `
    <div class="box box-clue clue-content"><div class="box-label">Clue${modeTag(q)}</div>${q.clueHtml}</div>
    <div class="box box-response clue-content"><div class="box-label">Correct response</div>${q.responseHtml}</div>
    ${q.solutionHtml ? `<div class="box box-solution clue-content"><div class="box-label">${solutionWords(state.game).long.replace(/^./, (c) => c.toUpperCase())}</div>${q.solutionHtml}</div>` : ''}`;
}

function boardShows(showingResponse, q) {
  const what = showingResponse ? `the response screen (response${q.solutionHtml && showSolutions(state) ? ` and ${solutionWords(state.game).long}` : ''})` : 'the clue';
  return `<div class="board-shows">Board shows: <strong>${what}</strong></div>`;
}

function contentHtml() {
  const g = state.game;
  const a = state.active;
  switch (state.view) {
    case 'board': {
      const n = g.categories.length;
      let html = `<div class="hint">Click a clue to show it on the board. <span class="dd-badge">DD</span> marks a Double Down; only you can see that. Click a gray square to review a clue that was already played.</div>`;
      html += `<div class="host-grid" style="grid-template-columns: repeat(${n}, minmax(0, 1fr));">`;
      for (const c of g.categories) html += `<div class="hcat clue-content">${c.nameHtml}</div>`;
      for (let r = 0; r < g.rows; r++) {
        for (let c = 0; c < n; c++) {
          const q = g.categories[c].clues[r];
          if (!q) html += `<div class="hcell empty"></div>`;
          else if (state.used[c][r]) html += `<button class="hcell used" data-action="review" data-c="${c}" data-r="${r}" title="Show this clue again (scores won't change)">${q.value}</button>`;
          else html += `<button class="hcell" data-action="open" data-c="${c}" data-r="${r}">${q.value}${q.doubleDown ? '<span class="dd-badge">DD</span>' : ''}</button>`;
        }
      }
      return html + `</div><div id="controls"></div>`;
    }
    case 'dd-wager': {
      const q = clueAt(state, a.c, a.r);
      return `
        <div class="dd-banner">Double Down!</div>
        <div class="clue-head"><span class="cat-name clue-content">${g.categories[a.c].nameHtml}</span><span class="amount">${q.value} square</span></div>
        <p>The board is showing <strong>DOUBLE DOWN</strong>. Choose the team and enter its wager.</p>
        <div id="controls"></div>
        <details class="peek"><summary>Peek at the clue and response</summary>${responseBoxes(q)}</details>`;
    }
    case 'clue': {
      const q = clueAt(state, a.c, a.r);
      const amount = a.review
        ? `<span class="amount">${q.value}</span><span class="tag tag-review">Review</span>`
        : a.ddTeam !== null
          ? `<span class="tag">Double Down</span><span class="amount">${escapeHtml(state.teams[a.ddTeam].name)} wagered ${formatScore(a.wager)}</span>`
          : `<span class="amount">${q.value}</span>`;
      return `
        <div class="clue-head"><span class="cat-name clue-content">${g.categories[a.c].nameHtml}</span>${amount}</div>
        ${responseBoxes(q)}
        <div id="controls"></div>`;
    }
    case 'final-category':
      return `
        <div class="dd-banner final-banner">${FINAL_NAME}</div>
        <div class="clue-head"><span class="muted">Category:</span><span class="cat-name clue-content">${g.final.categoryHtml}</span></div>
        <div class="host-guide">
          <p><strong>Instructions</strong></p>
          <ol>
            <li>The board is showing the category.</li>
            <li>Each team with a positive score secretly writes down its wager (from 0 up to its score) and hands it to you. Teams with no points sit out this round.</li>
            <li>Enter each team’s wager below.</li>
            <li>Click <strong>Show the ${FINAL_NAME} clue</strong>. If you prefer, you can show the clue as soon as you have every written wager and enter the wagers while the teams work. If any wager is still blank, the app asks you to confirm that you have collected them all.</li>
            <li>When time is up, each team hands in its written response. Click <strong>All responses collected</strong>; the Correct and Incorrect buttons then appear.</li>
            <li>Reveal the responses one at a time, from the team with the lowest score to the team with the highest, marking each one correct or incorrect.</li>
            <li>The first response you mark correct puts the official response on the board.</li>
          </ol>
        </div>
        <div id="controls"></div>
        <details class="peek"><summary>Peek at the clue and response</summary>${responseBoxes(g.final)}</details>`;
    case 'final-clue':
      return `
        <div class="clue-head"><span class="tag tag-final">${FINAL_NAME}</span><span class="cat-name clue-content">${g.final.categoryHtml}</span></div>
        <div class="host-guide">
          <p><strong>Instructions</strong></p>
          <ol>
            <li>While the teams work, enter any wagers that are still missing.</li>
            <li>When time is up, collect every team’s written response, then click <strong>All responses collected</strong>. Every wager must be entered first. The Correct and Incorrect buttons appear only after you click it.</li>
            <li>Reveal the responses in the order listed below, from the lowest score to the highest, and mark each one correct or incorrect. Each team’s wager is added to or subtracted from its score. You can mark the teams in a different order if you need to.</li>
            <li>The first response you mark correct puts the official response on the board. Once every team is marked, click <strong>Show final scores</strong>.</li>
          </ol>
        </div>
        ${finalMusicHtml()}
        ${responseBoxes(g.final)}
        <div id="controls"></div>`;
    case 'results':
      return `<h2>Final scores</h2><div id="controls"></div>`;
  }
  return '';
}

// The Fermat’s Last Round music (see FINAL_MUSIC in config.js). It's part of the
// content, which isn't redrawn while judging, so it keeps playing.
function finalMusicHtml() {
  const id = FINAL_MUSIC.youtubeId;
  if (!id) return '';
  const params = new URLSearchParams({ rel: '0', playsinline: '1', autoplay: FINAL_MUSIC.autoplay ? '1' : '0' });
  return `
    <div class="final-music">
      <div class="box-label">${FINAL_NAME} music</div>
      <iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?${params}"
        title="${FINAL_NAME} music" allow="autoplay; encrypted-media; picture-in-picture"
        referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>
    </div>`;
}

// Fermat's Last Round teams, lowest score first, then the teams sitting out.
// With judging on, each unmarked team gets its wager box and the buttons.
function finalRows(judging) {
  const f = state.final;
  const order = Game.finalRevealOrder(state);
  const out = state.teams.map((_, i) => i).filter((i) => !order.includes(i));
  const wagerBox = (i) => {
    const max = finalMaxWager(state, i);
    return `<label class="small">Wager <input class="wager-input" inputmode="numeric" data-final-wager="${i}" value="${escapeHtml(f.wagerDrafts[i] ?? '')}"></label> <span class="muted small">0 to ${formatScore(max)}</span>`;
  };
  const rows = order.map((i, k) => {
    const n = order.length > 1 ? `<span class="reveal-num">${k + 1}</span>` : '';
    if (f.judged[i]) return teamRow(i, judgedMark(f.judged[i], f.wagers?.[i] ?? 0), n);
    return teamRow(i, `${wagerBox(i)}${judging ? judgeButtons('final-judge', i) : ''}`, n);
  });
  for (const i of out) {
    rows.push(teamRow(i, `<span class="muted small">Sits out: score is ${formatScore(state.teams[i].score)}</span>`));
  }
  return rows.join('');
}

// A team's line in the judging and wager lists: name, score, then `rest`.
function teamRow(i, rest, prefix = '') {
  const t = state.teams[i];
  return `<div class="judge-row">${prefix}<span class="judge-name">${escapeHtml(t.name)}</span><span class="judge-score">${formatScore(t.score)}</span>${rest}</div>`;
}

// How a team was marked, and what it gained or lost.
function judgedMark(j, amount) {
  return j === 'right'
    ? `<span class="judged right">Correct +${formatScore(amount)}</span>`
    : `<span class="judged wrong">Incorrect −${formatScore(amount)}</span>`;
}

function judgeButtons(action, i, plus = '', minus = '') {
  return `
    <button class="btn right" data-action="${action}" data-team="${i}" data-right="1">✓ Correct${plus}</button>
    <button class="btn wrong" data-action="${action}" data-team="${i}" data-right="0">✗ Incorrect${minus}</button>`;
}

function revealButton(showingResponse) {
  return `<button class="btn" data-action="reveal">${showingResponse ? 'Show the clue again' : 'Show response screen'}</button>`;
}

function controlsHtml() {
  const a = state.active;
  switch (state.view) {
    case 'board': {
      if (remainingClues(state) > 0) return '';
      return state.game.final
        ? `<div class="board-done">All clues are done. <button class="btn primary" data-action="final">Go to ${FINAL_NAME}</button></div>`
        : `<div class="board-done">All clues are done. <button class="btn primary" data-action="new-game">End game</button></div>`;
    }

    case 'dd-wager': {
      const picks = state.teams
        .map((t, i) => `<button class="btn${a.ddPick === i ? ' selected' : ''}" data-action="dd-pick" data-team="${i}">${escapeHtml(t.name)} (${formatScore(t.score)})</button>`)
        .join('');
      const max = a.ddPick === null ? null : ddMaxWager(state, a.ddPick);
      return `
        <div class="team-pick">${picks}</div>
        <div class="row">
          <label>Wager <input class="wager-input" inputmode="numeric" data-dd-wager value="${escapeHtml(a.wagerDraft)}" ${a.ddPick === null ? 'disabled' : ''}></label>
          ${max === null ? '<span class="muted small">Choose a team first.</span>' : `<span class="muted small">0 to ${formatScore(max)}</span>`}
          <button class="btn primary" data-action="dd-start">Show the clue</button>
          <button class="btn link" data-action="cancel">Cancel: put this clue back</button>
        </div>
        <div class="form-error" id="form-error"></div>`;
    }

    case 'clue': {
      const q = clueAt(state, a.c, a.r);
      if (a.review) {
        return `
          ${boardShows(a.showResponse, q)}
          <p class="muted small">You're reviewing a clue that was already played, so there's no scoring here. Use Adjust in the score panel if a score needs fixing.</p>
          <div class="actions">
            ${revealButton(a.showResponse)}
            <button class="btn primary" data-action="close">Return to board</button>
          </div>`;
      }
      const isDD = a.ddTeam !== null;
      const amount = isDD ? a.wager : q.value;
      const someoneRight = Object.values(a.judged).includes('right');
      const teams = isDD ? [a.ddTeam] : state.teams.map((_, i) => i);
      const rows = teams
        .map((i) => {
          const j = a.judged[i];
          if (j) return teamRow(i, judgedMark(j, amount));
          return teamRow(i, someoneRight ? '' : judgeButtons('judge', i, ` +${formatScore(amount)}`, ` −${formatScore(amount)}`));
        })
        .join('');
      const nothingYet = Object.keys(a.judged).length === 0 && !a.showResponse;
      return `
        ${boardShows(a.showResponse, q)}
        <div class="judge-list">${rows}</div>
        <div class="actions">
          ${revealButton(a.showResponse)}
          <button class="btn primary" data-action="close">Return to board</button>
          ${nothingYet && !isDD ? '<button class="btn link" data-action="cancel">Cancel: put this clue back</button>' : ''}
        </div>`;
    }

    case 'final-category': {
      return `
        <div class="judge-list">${finalRows(false)}</div>
        <div class="actions"><button class="btn primary" data-action="final-clue">Show the ${FINAL_NAME} clue</button></div>
        <div class="form-error" id="form-error"></div>`;
    }

    case 'final-clue': {
      const f = state.final;
      const collected = f.collected !== false; // old saves have no flag
      if (!collected) {
        return `
          ${boardShows(f.showResponse, state.game.final)}
          <div class="judge-list">${finalRows(false)}</div>
          <div class="form-error" id="form-error"></div>
          <div class="actions">
            <button class="btn primary" data-action="final-collected">All responses collected</button>
            <span class="muted small">Click when time is up and you have every team’s written response.</span>
          </div>`;
      }
      return `
        ${boardShows(f.showResponse, state.game.final)}
        <div class="judge-list">${finalRows(true)}</div>
        <div class="form-error" id="form-error"></div>
        <div class="actions">
          ${revealButton(f.showResponse)}
          <button class="btn primary" data-action="results">Show final scores</button>
        </div>`;
    }

    case 'results': {
      const rows = rankTeams(state.teams)
        .map((t) => `<tr class="${t.winner ? 'winner' : ''}"><td>${escapeHtml(t.name)}</td><td>${formatScore(t.score)}</td></tr>`)
        .join('');
      return `
        <table class="results-table">${rows}</table>
        <p class="muted">The board is showing the final scores. Use Undo to go back.</p>
        <button class="btn primary" data-action="new-game">End game</button>`;
    }
  }
  return '';
}
