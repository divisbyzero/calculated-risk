import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { parseTextGame, isTextGame, textImagesUsed } from '../js/textparser.js';
import { GAME_FORMAT } from '../js/texparser.js';
import { BOARD } from '../js/config.js';

// ---------------------------------------------------------------------------
// Helpers for building small game files

function category(name, count = BOARD.cluesPerCategory, optsFor = () => '') {
  const clues = Array.from({ length: count }, (_, i) => {
    const o = optsFor(i);
    return `Clue${o ? ` (${o})` : ''}: Clue ${i + 1}.\nResponse: Response ${i + 1}.\n`;
  });
  return `Category: ${name}\n\n${clues.join('\n')}`;
}

const FINAL = 'Final: Inventions\nClue: The final clue.\nResponse: The final response.\n';

function gameSource({ title = 'Test Game', body } = {}) {
  const b = body ?? `${category('A', 5, (i) => (i === 2 ? 'double down' : ''))}\n${category('B')}\n${FINAL}`;
  return `${title === null ? '' : `Title: ${title}\n`}\n${b}`;
}

// The text inside the mathjax_ignore wrapper.
const inner = (html) => html.replace(/^<span class="mathjax_ignore">|<\/span>$/g, '');

// ---------------------------------------------------------------------------

describe('a well-formed game', () => {
  const { game, errors, warnings } = parseTextGame(gameSource());

  test('has no errors or warnings', () => {
    assert.deepEqual(errors, []);
    assert.deepEqual(warnings, []);
  });

  test('has the same shape as a LaTeX game', () => {
    assert.equal(game.format, GAME_FORMAT);
    assert.equal(game.title, 'Test Game');
    assert.equal(game.macros, '');
    assert.equal(game.rows, 5);
    assert.deepEqual(game.stats, { categories: 2, clues: 10, doubleDowns: 1, solutions: 0 });
    assert.equal(game.categories[0].nameText, 'A');
    assert.deepEqual(game.categories[0].clues.map((c) => c.value), [100, 200, 300, 400, 500]);
    assert.equal(game.categories[0].clues[2].doubleDown, true);
    assert.equal(inner(game.categories[1].clues[4].clueHtml), 'Clue 5.');
    assert.equal(inner(game.categories[1].clues[4].responseHtml), 'Response 5.');
    assert.equal(game.categories[1].clues[4].solutionHtml, '');
    assert.equal(game.final.categoryText, 'Inventions');
    assert.equal(inner(game.final.responseHtml), 'The final response.');
  });

  test('keeps text away from MathJax', () => {
    assert.match(game.titleHtml, /^<span class="mathjax_ignore">/);
    assert.match(game.categories[0].nameHtml, /^<span class="mathjax_ignore">/);
    assert.match(game.categories[0].clues[0].clueHtml, /^<span class="mathjax_ignore">/);
  });
});

describe('text', () => {
  const one = (clueText, extra = '') => {
    const body = `Category: A\nClue: ${clueText}\nResponse: R\n${extra}${'Clue: x\nResponse: y\n'.repeat(4)}`;
    return parseTextGame(`Title: T\n${body}`);
  };

  test('is escaped, and a dollar sign is just text', () => {
    const { game } = one('It costs $5 & <b>more</b> than $10.');
    assert.equal(inner(game.categories[0].clues[0].clueHtml), 'It costs $5 &amp; &lt;b&gt;more&lt;/b&gt; than $10.');
  });

  test('keeps line breaks, and a blank line starts a paragraph', () => {
    const { game } = one('Line one\nLine two\n\nNew paragraph\n\n');
    assert.equal(inner(game.categories[0].clues[0].clueHtml), 'Line one<br>Line two<br><br>New paragraph');
  });

  test('an explanation becomes the solution', () => {
    const { game, errors } = one('Q', 'Explanation: Because\nit is.\n');
    assert.deepEqual(errors, []);
    assert.equal(inner(game.categories[0].clues[0].solutionHtml), 'Because<br>it is.');
    assert.equal(game.stats.solutions, 1);
  });

  test('labels ignore case and spacing, and Answer and Solution also work', () => {
    const src = gameSource({ body: `CATEGORY : A\n${'clue: c\nANSWER: r\nsolution : s\n'.repeat(5)}${FINAL}` });
    const { game, errors } = parseTextGame(src);
    assert.deepEqual(errors, []);
    assert.equal(inner(game.categories[0].clues[0].responseHtml), 'r');
    assert.equal(inner(game.categories[0].clues[0].solutionHtml), 's');
  });

  test('notes starting with # are ignored', () => {
    const { game, warnings } = one('Q\n# a note\n  # an indented note');
    assert.equal(inner(game.categories[0].clues[0].clueHtml), 'Q');
    assert.ok(!warnings.some((w) => /ignored/.test(w)));
  });

  test('Windows line endings and a byte order mark are fine', () => {
    const { errors, warnings } = parseTextGame(`﻿${gameSource().replace(/\n/g, '\r\n')}`);
    assert.deepEqual(errors, []);
    assert.deepEqual(warnings, []);
  });
});

describe('options', () => {
  const opts = (o) => {
    const body = `${category('A', 5, (i) => (i === 0 ? o : i === 1 ? 'double down' : ''))}\n${FINAL}`;
    return parseTextGame(gameSource({ body }));
  };

  test('double down, write and say, in any spelling', () => {
    for (const o of ['double down', 'Double-Down', 'doubledown, write', 'DOUBLE DOWN,say']) {
      const { game, warnings } = opts(o);
      assert.equal(game.categories[0].clues[0].doubleDown, true, o);
      assert.deepEqual(warnings, [], o);
    }
    assert.equal(opts('write').game.categories[0].clues[0].mode, 'write');
    assert.equal(opts('say').game.categories[0].clues[0].mode, 'say');
    assert.equal(opts('').game.categories[0].clues[0].mode, null);
  });

  test('unknown options and both write and say are warned about', () => {
    assert.match(opts('bonus').warnings[0], /Unknown option \(bonus\)/);
    assert.match(opts('write, say').warnings[0], /Both \(write\) and \(say\)/);
  });

  test('the final round takes write or say, but not double down', () => {
    const body = `${category('A', 5, (i) => (i === 0 ? 'double down' : ''))}\nFinal: F\nClue (write, double down): c\nResponse: r\n`;
    const { game, warnings } = parseTextGame(gameSource({ body }));
    assert.equal(game.final.mode, 'write');
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /Unknown option \(double down\)/);
  });

  test('options after another label are ignored with a warning', () => {
    const body = `Category (write): A\n${category('B').replace(/^Category: B\n/, '')}${FINAL}`;
    const { game, warnings } = parseTextGame(gameSource({ body }));
    assert.equal(game.categories[0].nameText, 'A');
    assert.ok(warnings.some((w) => /Line 3: Options in parentheses go after Clue/.test(w)), warnings.join('\n'));
  });
});

describe('pictures', () => {
  const src = gameSource({
    body: `Category: A\nClue: Whose flag?\nPicture: flag.png\nResponse: R\nPicture: map.jpg\n${'Clue: x\nResponse: y\n'.repeat(4)}${FINAL}`,
  });

  test('are listed, outside of notes', () => {
    assert.deepEqual(textImagesUsed(`${src}\n# Picture: not-this.png`), ['flag.png', 'map.jpg']);
  });

  test('go after the text of the part they are in', () => {
    const { game } = parseTextGame(src);
    const c = game.categories[0].clues[0];
    assert.equal(c.clueHtml, '<span class="mathjax_ignore">Whose flag?</span><img class="tex-img" src="flag.png" alt="">');
    assert.match(c.responseHtml, /<img class="tex-img" src="map.jpg" alt="">$/);
  });

  test('use the URLs found for them, and report the ones that are missing', () => {
    const images = new Map([['flag.png', { url: 'data:image/png;base64,AAA' }], ['map.jpg', { error: 'Image map.jpg isn’t in the zip file.' }]]);
    const { game, errors } = parseTextGame(src, { images });
    assert.match(game.categories[0].clues[0].clueHtml, /src="data:image\/png;base64,AAA"/);
    assert.deepEqual(errors, ['Line 7: Image map.jpg isn’t in the zip file.']);
  });

  test('a picture alone can be a response', () => {
    const body = `Category: A\nClue: Q\nResponse:\nPicture: a.png\n${'Clue: x\nResponse: y\n'.repeat(4)}${FINAL}`;
    const { game, errors } = parseTextGame(gameSource({ body }));
    assert.deepEqual(errors, []);
    assert.equal(game.categories[0].clues[0].responseHtml, '<img class="tex-img" src="a.png" alt="">');
  });
});

describe('problems', () => {
  const problems = (body, title) => parseTextGame(gameSource({ body, title }));

  test('a clue with no response', () => {
    const { errors } = problems(`Category: A\n${'Clue: x\nResponse: y\n'.repeat(4)}Clue: lonely\n${FINAL}`);
    assert.deepEqual(errors, ['Line 12: No Response: found (category "A", 500 clue). Write the clue, then a line starting with Response: and the correct response.']);
  });

  test('empty clues and responses, and a second response', () => {
    const { errors } = problems(`Category: A\nClue:\nResponse: r\nClue: c\nResponse:\nClue: c\nResponse: a\nResponse: b\n${'Clue: x\nResponse: y\n'.repeat(2)}${FINAL}`);
    assert.deepEqual(errors, [
      'Line 4: The clue is empty (category "A", 100 clue).',
      'Line 7: The response is empty (category "A", 200 clue).',
      'Line 10: More than one Response: (category "A", 300 clue).',
    ]);
  });

  test('a clue before any category, and a response with no clue', () => {
    const { errors } = problems(`Response: r\nClue: c\nResponse: r\n${category('A')}\n${FINAL}`);
    assert.match(errors[0], /^Line 3: Response: must come after a Clue: line\./);
    assert.match(errors[1], /^Line 4: This clue comes before any Category: line\./);
  });

  test('the wrong number of clues', () => {
    const { errors } = problems(`${category('A', 4)}\n${FINAL}`);
    assert.deepEqual(errors, ['Line 3: Category "A" has 4 clues; each category needs exactly 5.']);
  });

  test('no categories', () => {
    const { errors } = problems(FINAL);
    assert.match(errors[0], /^No categories found\./);
  });

  test('text outside of a clue is ignored with a warning', () => {
    const { warnings } = problems(`Some stray text\n${category('A', 5, (i) => (i ? '' : 'double down'))}\n${FINAL}`);
    assert.deepEqual(warnings, ['Line 3: This text isn\'t part of a clue, so it was ignored: "Some stray text". Each part starts with a label, like Clue: or Response:.']);
  });

  test('no title, no Double Down, no final round', () => {
    const { warnings, game } = problems(category('A'), null);
    assert.equal(game.title, 'Calculated Risk');
    assert.equal(warnings.length, 3);
    assert.match(warnings[0], /No Title: line found/);
    assert.match(warnings[1], /No Double Down/);
    assert.match(warnings[2], /No Fermat’s Last Round found/);
  });

  test('a final round with no clue, or two clues', () => {
    const base = category('A', 5, (i) => (i ? '' : 'double down'));
    assert.match(problems(`${base}\nFinal: F\n`).errors[0], /has no clue/);
    const two = problems(`${base}\nFinal: F\nClue: a\nResponse: b\nClue: c\nResponse: d\n`);
    assert.match(two.errors[0], /has only one clue; this one was ignored/);
    assert.equal(inner(two.game.final.clueHtml), 'a');
  });

  test('a second final round is ignored', () => {
    const { warnings, game } = problems(`${category('A', 5, (i) => (i ? '' : 'double down'))}\n${FINAL}\nFinal: Other\nClue: z\nResponse: z\n`);
    assert.equal(game.final.categoryText, 'Inventions');
    assert.match(warnings[0], /More than one Fermat’s Last Round found/);
  });
});

describe('isTextGame', () => {
  test('finds a Category: or Final: line that is not a note', () => {
    assert.ok(isTextGame('Title: T\nCategory: A'));
    assert.ok(isTextGame('final: F'));
    assert.ok(!isTextGame('# Category: A\nThis is a README.'));
    assert.ok(!isTextGame('Read me first.'));
  });
});
