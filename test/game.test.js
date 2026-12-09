import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { parseGame, GAME_FORMAT } from '../js/texparser.js';
import * as G from '../js/game.js';

// A 2-category game: A has the Double Down at 300; both have solutions on
// the 100 clue; the final has a solution.
function makeGame({ final = true } = {}) {
  const cat = (name, ddRow) =>
    `\\begin{category}{${name}}\n` +
    [1, 2, 3, 4, 5]
      .map((n) => `\\begin{clue}${n - 1 === ddRow ? '[doubledown]' : ''} ${name} clue ${n} \\response ${name} response ${n}${n === 1 ? ` \\solution ${name} solution` : ''} \\end{clue}`)
      .join('\n') +
    '\n\\end{category}';
  const src = `\\gametitle{T}\\begin{document}${cat('A', 2)}${cat('B', -1)}${
    final ? '\\begin{final}{F} final clue \\response final response \\solution final solution \\end{final}' : ''
  }\\end{document}`;
  const { game, errors } = parseGame(src);
  assert.deepEqual(errors, []);
  return game;
}

function start(opts = {}, settings = {}) {
  const state = G.newGameState(makeGame(opts), opts.teams ?? ['Ann', 'Bo', 'Cy'], settings);
  return { state, history: [] };
}

const scores = (state) => state.teams.map((t) => t.score);

describe('starting a game', () => {
  test('teams, board and settings', () => {
    const state = G.newGameState(makeGame(), ['  Ann ', '', 'Cy'], {});
    assert.deepEqual(state.teams, [{ name: 'Ann', score: 0 }, { name: 'Team 2', score: 0 }, { name: 'Cy', score: 0 }]);
    assert.deepEqual(state.used, [[false, false, false, false, false], [false, false, false, false, false]]);
    assert.equal(state.view, 'board');
    assert.equal(state.active, null);
    assert.equal(state.final, null);
    assert.deepEqual(state.settings, { afterCorrect: 'solution', banners: 'write' });
    assert.equal(G.remainingClues(state), 10);
  });

  test('normalizeSettings fills in, checks, and reads the old checkbox', () => {
    const w = { banners: 'write' };
    assert.deepEqual(G.normalizeSettings(undefined), { afterCorrect: 'solution', ...w });
    assert.deepEqual(G.normalizeSettings({ afterCorrect: 'response' }), { afterCorrect: 'response', ...w });
    assert.deepEqual(G.normalizeSettings({ afterCorrect: 'answer' }), { afterCorrect: 'response', ...w }, 'the old name');
    assert.deepEqual(G.normalizeSettings({ afterCorrect: 'bogus' }), { afterCorrect: 'solution', ...w });
    assert.deepEqual(G.normalizeSettings({ showAnswerAfterCorrect: false }), { afterCorrect: 'none', ...w });
    assert.deepEqual(G.normalizeSettings({ showAnswerAfterCorrect: true }), { afterCorrect: 'solution', ...w });
    assert.deepEqual(G.normalizeSettings({ banners: 'all' }).banners, 'all');
    assert.deepEqual(G.normalizeSettings({ banners: 'bogus' }).banners, 'write');
  });

  test('shownMode follows the banner setting', () => {
    const { state } = start();
    const shown = (b) => { G.setBanners(state, b); return [G.shownMode(state, 'write'), G.shownMode(state, 'say'), G.shownMode(state, null)]; };
    assert.deepEqual(shown('write'), ['write', null, null]);
    assert.deepEqual(shown('all'), ['write', 'say', null]);
    assert.deepEqual(shown('say'), [null, 'say', null]);
    assert.deepEqual(shown('none'), [null, null, null]);
  });
});

describe('a regular clue', () => {
  test('wrong, then right: scores, marks, and the response screen', () => {
    const { state, history } = start();
    G.openClue(state, history, 1, 1); // B, 200
    assert.equal(state.view, 'clue');
    G.judge(state, history, 0, false);
    G.judge(state, history, 1, true);
    assert.deepEqual(scores(state), [-200, 200, 0]);
    assert.deepEqual(state.active.judged, { 0: 'wrong', 1: 'right' });
    assert.equal(state.active.showResponse, true);
    assert.equal(state.view, 'clue');
  });

  test('once a team is right, no one else can be marked', () => {
    const { state, history } = start();
    G.openClue(state, history, 1, 0);
    G.judge(state, history, 0, true);
    const h = history.length;
    assert.equal(G.judge(state, history, 1, true), false);
    assert.equal(G.judge(state, history, 2, false), false);
    assert.deepEqual(scores(state), [100, 0, 0]);
    assert.equal(history.length, h);
  });

  test('a team can only be marked once', () => {
    const { state, history } = start();
    G.openClue(state, history, 1, 0);
    G.judge(state, history, 0, false);
    assert.equal(G.judge(state, history, 0, true), false);
    assert.deepEqual(scores(state), [-100, 0, 0]);
  });

  test('with afterCorrect "none", a right response goes straight back to the board', () => {
    const { state, history } = start({}, { afterCorrect: 'none' });
    G.openClue(state, history, 1, 4);
    G.judge(state, history, 2, true);
    assert.equal(state.view, 'board');
    assert.equal(state.active, null);
    assert.equal(state.used[1][4], true);
    assert.deepEqual(scores(state), [0, 0, 500]);
  });

  test('close marks the clue played; cancel puts it back', () => {
    const { state, history } = start();
    G.openClue(state, history, 1, 0);
    G.cancelClue(state, history);
    assert.equal(state.used[1][0], false);
    assert.equal(state.view, 'board');
    G.openClue(state, history, 1, 0);
    G.closeClue(state, history);
    assert.equal(state.used[1][0], true);
    assert.equal(G.remainingClues(state), 9);
  });

  test('a played clue can’t be opened again, only reviewed', () => {
    const { state, history } = start();
    G.openClue(state, history, 1, 0);
    G.closeClue(state, history);
    assert.equal(G.openClue(state, history, 1, 0), false);
    G.reviewClue(state, history, 1, 0);
    assert.equal(state.view, 'clue');
    assert.equal(state.active.review, true);
    assert.equal(G.judge(state, history, 0, true), false, 'no scoring in a review');
    G.closeClue(state, history);
    assert.equal(state.used[1][0], true);
    assert.deepEqual(scores(state), [0, 0, 0]);
  });

  test('an unplayed clue can’t be reviewed, and nothing opens away from the board', () => {
    const { state, history } = start();
    assert.equal(G.reviewClue(state, history, 1, 0), false);
    G.openClue(state, history, 1, 0);
    assert.equal(G.openClue(state, history, 1, 1), false);
    assert.equal(state.active.r, 0);
  });

  test('the response screen can be toggled', () => {
    const { state, history } = start();
    G.openClue(state, history, 1, 0);
    G.toggleResponse(state, history);
    assert.equal(state.active.showResponse, true);
    G.toggleResponse(state, history);
    assert.equal(state.active.showResponse, false);
    G.closeClue(state, history);
    assert.equal(G.toggleResponse(state, history), false);
  });
});

describe('Double Down', () => {
  test('opens the wager screen', () => {
    const { state, history } = start();
    G.openClue(state, history, 0, 2);
    assert.equal(state.view, 'dd-wager');
  });

  test('needs a team and a wager in range, and changes nothing until then', () => {
    const { state, history } = start();
    G.openClue(state, history, 0, 2);
    const h = history.length;
    assert.equal(G.startDD(state, history), 'Choose the team that picked the Double Down.');
    G.pickDDTeam(state, history, 1);
    for (const bad of ['', 'abc', '-5', '12.5', '501']) {
      G.setDDWagerDraft(state, bad);
      assert.equal(G.startDD(state, history), 'Enter a whole-number wager from 0 to 500.', bad);
    }
    assert.equal(state.view, 'dd-wager');
    assert.equal(history.length, h, 'no Undo steps for refused wagers or picking a team');
  });

  test('the most a team can wager is its score or the board’s top value', () => {
    const { state } = start();
    state.teams[0].score = 1200;
    state.teams[1].score = -300;
    assert.equal(G.ddMaxWager(state, 0), 1200);
    assert.equal(G.ddMaxWager(state, 1), 500);
    assert.equal(G.ddMaxWager(state, 2), 500);
  });

  test('only the wagering team is judged, for the wager', () => {
    const { state, history } = start();
    state.teams[1].score = 2000;
    G.openClue(state, history, 0, 2);
    G.pickDDTeam(state, history, 1);
    G.setDDWagerDraft(state, '1,500');
    assert.equal(G.startDD(state, history), undefined);
    assert.equal(state.view, 'clue');
    assert.equal(state.active.wager, 1500);
    assert.equal(G.judge(state, history, 0, true), false, 'another team can’t respond');
    G.judge(state, history, 1, false);
    assert.deepEqual(scores(state), [0, 500, 0]);
    assert.equal(state.active.showResponse, true, 'a wrong response still ends a Double Down');
  });

  test('can be cancelled from the wager screen', () => {
    const { state, history } = start();
    G.openClue(state, history, 0, 2);
    G.cancelClue(state, history);
    assert.equal(state.view, 'board');
    assert.equal(state.used[0][2], false);
  });
});

describe('Fermat’s Last Round', () => {
  test('needs a final, and starts from the board', () => {
    const none = start({ final: false });
    assert.equal(G.startFinal(none.state, none.history), false);
    const { state, history } = start();
    G.openClue(state, history, 1, 0);
    assert.equal(G.startFinal(state, history), false);
    G.cancelClue(state, history);
    G.startFinal(state, history);
    assert.equal(state.view, 'final-category');
    assert.deepEqual(state.final.wagerDrafts, ['', '', '']);
  });

  test('wagers: up to the team’s score; a team at 0 or below sits out', () => {
    const { state, history } = start();
    state.teams[0].score = 1000;
    state.teams[1].score = 0;
    state.teams[2].score = -200;
    G.startFinal(state, history);
    assert.deepEqual([0, 1, 2].map((i) => G.finalMaxWager(state, i)), [1000, 0, 0]);
    assert.deepEqual(G.finalRevealOrder(state), [0]);
    G.setFinalWagerDraft(state, 0, '1001');
    assert.equal(G.showFinalClue(state, history), 'Ann: enter a whole-number wager from 0 to 1,000.');
    assert.equal(state.view, 'final-category');
    G.setFinalWagerDraft(state, 0, '1,000');
    G.showFinalClue(state, history);
    assert.equal(state.view, 'final-clue');
    G.collectFinalResponses(state, history);
    G.judgeFinal(state, history, 0, true);
    assert.deepEqual(state.final.wagers, [1000, null, null]);
    assert.equal(G.judgeFinal(state, history, 1, true), false, 'a team that sits out can’t be marked');
    assert.equal(G.unjudgedCount(state), 0);
  });

  test('the clue can be shown before the wagers are typed in', () => {
    const { state, history } = start();
    state.teams[0].score = 500;
    state.teams[1].score = 200;
    G.startFinal(state, history);
    assert.deepEqual(G.finalWagerCheck(state), { missing: ['Bo', 'Ann'], error: null });
    G.showFinalClue(state, history);
    assert.equal(state.view, 'final-clue');
    // Responses can't be collected (or marked) until every wager is in.
    assert.equal(G.judgeFinal(state, history, 1, true), false);
    assert.equal(G.collectFinalResponses(state, history), 'Enter the wager for Bo, Ann first.');
    G.setFinalWagerDraft(state, 1, '200');
    G.setFinalWagerDraft(state, 0, '0');
    G.collectFinalResponses(state, history);
    assert.equal(state.final.collected, true);
    G.judgeFinal(state, history, 1, true);
    assert.deepEqual(scores(state), [500, 400, 0]);
  });

  test('reveal order: lowest score going in first', () => {
    const { state, history } = start();
    state.teams[0].score = 900;
    state.teams[1].score = 100;
    state.teams[2].score = 400;
    G.startFinal(state, history);
    assert.deepEqual(G.finalRevealOrder(state), [1, 2, 0]);
    G.showFinalClue(state, history);
    for (const i of [0, 1, 2]) G.setFinalWagerDraft(state, i, '100');
    G.collectFinalResponses(state, history);
    G.judgeFinal(state, history, 1, true); // 100 -> 200: order is by the scores going in
    assert.deepEqual(G.finalRevealOrder(state), [1, 2, 0]);
  });

  test('the first correct response puts the response on the board', () => {
    const { state, history } = start();
    state.teams[0].score = 300;
    state.teams[1].score = 300;
    G.startFinal(state, history);
    G.setFinalWagerDraft(state, 0, '100');
    G.setFinalWagerDraft(state, 1, '100');
    G.showFinalClue(state, history);
    G.collectFinalResponses(state, history);
    G.judgeFinal(state, history, 0, false);
    assert.equal(state.final.showResponse, false, 'not after an incorrect one');
    G.judgeFinal(state, history, 1, true);
    assert.equal(state.final.showResponse, true);
    G.undo(state, history);
    G.setAfterCorrect(state, 'none');
    G.judgeFinal(state, history, 1, true);
    assert.equal(state.final.showResponse, false, 'unless the setting shows nothing');
  });

  test('judging, unjudged teams, and results', () => {
    const { state, history } = start();
    state.teams[0].score = 300;
    state.teams[1].score = 300;
    state.teams[2].score = 100;
    G.startFinal(state, history);
    G.setFinalWagerDraft(state, 0, '100');
    G.setFinalWagerDraft(state, 1, '300');
    G.setFinalWagerDraft(state, 2, '0');
    G.showFinalClue(state, history);
    G.collectFinalResponses(state, history);
    G.judgeFinal(state, history, 0, true);
    G.judgeFinal(state, history, 1, false);
    assert.equal(G.judgeFinal(state, history, 1, true), false);
    assert.deepEqual(scores(state), [400, 0, 100]);
    assert.equal(G.unjudgedCount(state), 1);
    G.judgeFinal(state, history, 2, true);
    assert.equal(G.unjudgedCount(state), 0);
    G.showResults(state, history);
    assert.equal(state.view, 'results');
  });
});

describe('Undo', () => {
  test('steps back through every action, to the start', () => {
    const { state, history } = start();
    const initial = JSON.stringify(state);
    const steps = [];
    const record = () => steps.push(JSON.stringify(state));
    G.openClue(state, history, 1, 0); record();
    G.judge(state, history, 0, false); record();
    G.judge(state, history, 1, true); record();
    G.closeClue(state, history); record();
    G.openClue(state, history, 0, 2);
    // Picking the team and typing the wager aren't Undo steps, so undoing
    // "show the clue" goes back to the wager screen as it was typed.
    G.pickDDTeam(state, history, 2);
    G.setDDWagerDraft(state, '50');
    record();
    G.startDD(state, history); record();
    for (let k = steps.length - 2; k >= 0; k--) {
      G.undo(state, history);
      assert.deepEqual(JSON.parse(JSON.stringify(state)), JSON.parse(steps[k]), `undo to step ${k}`);
    }
    G.undo(state, history);
    assert.equal(JSON.stringify(state), initial);
    assert.equal(G.undo(state, history), false);
  });

  test('keeps at most MAX_HISTORY steps', () => {
    const { state, history } = start();
    for (let k = 0; k < G.MAX_HISTORY; k++) {
      G.openClue(state, history, 1, 0);
      G.cancelClue(state, history);
    }
    assert.equal(history.length, G.MAX_HISTORY);
  });

  test('Adjust can be undone', () => {
    const { state, history } = start();
    G.setScore(state, history, 2, 750);
    assert.deepEqual(scores(state), [0, 0, 750]);
    G.undo(state, history);
    assert.deepEqual(scores(state), [0, 0, 0]);
  });

  test('a game survives saving (JSON) and keeps playing', () => {
    const { state, history } = start();
    G.openClue(state, history, 1, 0);
    G.judge(state, history, 0, true);
    const saved = JSON.parse(JSON.stringify({ state, history }));
    G.closeClue(saved.state, saved.history);
    G.undo(saved.state, saved.history);
    G.undo(saved.state, saved.history);
    assert.equal(saved.state.view, 'clue');
    assert.deepEqual(scores(saved.state), [0, 0, 0]);
  });
});

describe('parsing typed numbers', () => {
  test('parseWager', () => {
    assert.equal(G.parseWager('1,200'), 1200);
    assert.equal(G.parseWager(' 0 '), 0);
    for (const bad of ['', ' ', '-1', '1.5', '1e3', 'ten', null, undefined]) assert.equal(G.parseWager(bad), null, String(bad));
  });

  test('parseScore', () => {
    assert.equal(G.parseScore('1,200'), 1200);
    assert.equal(G.parseScore('−300'), -300);
    assert.equal(G.parseScore('-300'), -300);
    assert.equal(G.parseScore('12.6'), 13);
    for (const bad of ['', '  ', 'abc', null]) assert.equal(G.parseScore(bad), null, String(bad));
  });
});

describe('what the board may see', () => {
  test('no game: the waiting screen', () => {
    assert.deepEqual(G.publicState(null), { view: 'waiting' });
  });

  test('the board view has values and used squares, nothing else', () => {
    const { state, history } = start();
    G.openClue(state, history, 1, 0);
    G.closeClue(state, history);
    const pub = G.publicState(state);
    assert.equal(pub.view, 'board');
    assert.deepEqual(pub.cells[1][0], { value: 100, used: true });
    assert.deepEqual(pub.cells[0][2], { value: 300, used: false }, 'Double Downs are not marked');
    assert.equal(pub.active, undefined);
    assert.ok(!JSON.stringify(pub).includes('response'));
  });

  test('a clue: its text, but no response until the response screen is shown', () => {
    const { state, history } = start();
    G.openClue(state, history, 1, 0);
    let a = G.publicState(state).active;
    assert.equal(a.clue, 'B clue 1');
    assert.equal(a.response, null);
    assert.equal(a.solution, null);
    G.toggleResponse(state, history);
    a = G.publicState(state).active;
    assert.equal(a.response, 'B response 1');
    assert.equal(a.solution, 'B solution');
  });

  test('afterCorrect "response" leaves out the solution', () => {
    const { state, history } = start({}, { afterCorrect: 'response' });
    G.openClue(state, history, 1, 0);
    G.toggleResponse(state, history);
    assert.equal(G.publicState(state).active.solution, null);
    G.setAfterCorrect(state, 'solution');
    assert.equal(G.publicState(state).active.solution, 'B solution');
    G.setAfterCorrect(state, 'bogus');
    assert.equal(state.settings.afterCorrect, 'solution');
  });

  test('Double Down: no clue while wagering; then the team and wager', () => {
    const { state, history } = start();
    G.openClue(state, history, 0, 2);
    let a = G.publicState(state).active;
    assert.equal(a.clue, null);
    assert.equal(a.doubleDown, true);
    assert.equal(a.ddTeam, null);
    G.pickDDTeam(state, history, 1);
    G.setDDWagerDraft(state, '250');
    G.startDD(state, history);
    a = G.publicState(state).active;
    assert.equal(a.clue, 'A clue 3');
    assert.equal(a.value, 250);
    assert.equal(a.ddTeam, 'Bo');
    assert.equal(a.ddTeamIndex, 1);
  });

  test('a reviewed Double Down is shown as a review', () => {
    const { state, history } = start();
    state.used[0][2] = true;
    G.reviewClue(state, history, 0, 2);
    const a = G.publicState(state).active;
    assert.equal(a.review, true);
    assert.equal(a.doubleDown, false);
    assert.equal(a.clue, 'A clue 3');
  });

  test('final: the category first, the clue once shown, the response once revealed', () => {
    const { state, history } = start();
    G.startFinal(state, history);
    let f = G.publicState(state).final;
    assert.deepEqual([f.category, f.clue, f.response, f.solution], ['F', null, null, null]);
    G.showFinalClue(state, history);
    f = G.publicState(state).final;
    assert.deepEqual([f.clue, f.response], ['final clue', null]);
    G.toggleResponse(state, history);
    f = G.publicState(state).final;
    assert.deepEqual([f.response, f.solution], ['final response', 'final solution']);
  });
});

describe('resuming a saved game', () => {
  test('savedStateFits', () => {
    const { state } = start();
    const game = state.game;
    assert.equal(G.savedStateFits(state, game), true);
    assert.equal(G.savedStateFits(state, { ...game, format: undefined }), true, 'old saves are format 1');
    assert.equal(G.savedStateFits(state, { ...game, format: GAME_FORMAT + 1 }), false);
    assert.equal(G.savedStateFits({ ...state, used: state.used.slice(1) }, game), false);
    assert.equal(G.savedStateFits({ ...state, used: [state.used[0], [false]] }, game), false);
    assert.equal(G.savedStateFits({ ...state, teams: null }, game), false);
  });
});
