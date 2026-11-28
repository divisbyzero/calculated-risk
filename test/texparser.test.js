import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { parseGame, packagesUsed, imagesUsed, convertTex, loadsCalculatedRisk, GAME_FORMAT } from '../js/texparser.js';
import { BOARD, MATHJAX_MACROS } from '../js/config.js';

// ---------------------------------------------------------------------------
// Helpers for building small game files

function clue(n, opts = '') {
  return `\\begin{clue}${opts ? `[${opts}]` : ''}
  Clue ${n}.
\\response
  Response ${n}.
\\end{clue}`;
}

function category(name, count = BOARD.cluesPerCategory, optsFor = () => '') {
  const clues = Array.from({ length: count }, (_, i) => clue(i + 1, optsFor(i)));
  return `\\begin{category}{${name}}\n${clues.join('\n')}\n\\end{category}`;
}

const FINAL = `\\begin{final}{Series}
  The final clue.
\\response
  The final response.
\\end{final}`;

function gameSource({ preamble = '', title = 'Test Game', body } = {}) {
  const t = title === null ? '' : `\\gametitle{${title}}\n`;
  const b = body ?? `${category('A', 5, (i) => (i === 2 ? 'doubledown' : ''))}\n${category('B')}\n${FINAL}`;
  return `\\documentclass{article}
\\usepackage{calculatedrisk}
${preamble}
${t}\\begin{document}
${b}
\\end{document}
`;
}

// The line (1-based) on which `needle` first appears in `src`.
function lineOf(src, needle) {
  return src.slice(0, src.indexOf(needle)).split('\n').length;
}

function convert(src) {
  const errors = [];
  const warnings = [];
  const html = convertTex(src, {
    macroNames: new Set(),
    error: (m) => errors.push(m),
    warn: (m) => warnings.push(m),
  });
  return { html, errors, warnings };
}

// ---------------------------------------------------------------------------

describe('packagesUsed', () => {
  test('reads names, options and comma lists, without duplicates', () => {
    const src = '\\usepackage[clues]{calculatedrisk}\n\\usepackage{amsmath, amssymb}\n\\usepackage{amsmath}';
    assert.deepEqual(packagesUsed(src), ['calculatedrisk', 'amsmath', 'amssymb']);
  });

  test('ignores commented-out lines', () => {
    assert.deepEqual(packagesUsed('% \\usepackage{tikz}\n\\usepackage{bm}'), ['bm']);
  });

  test('keeps relative paths', () => {
    assert.deepEqual(packagesUsed('\\usepackage{../calculatedrisk}'), ['../calculatedrisk']);
  });
});

describe('loadsCalculatedRisk', () => {
  test('finds the package by name or path, in a list, with options', () => {
    assert.ok(loadsCalculatedRisk('\\usepackage{calculatedrisk}'));
    assert.ok(loadsCalculatedRisk('\\usepackage[answers]{../calculatedrisk}'));
    assert.ok(loadsCalculatedRisk('\\usepackage{amsmath, calculatedrisk}'));
  });

  test('ignores comments, other packages and similar names', () => {
    assert.ok(!loadsCalculatedRisk('% \\usepackage{calculatedrisk}\n\\usepackage{tikz}'));
    assert.ok(!loadsCalculatedRisk('\\usepackage{mycalculatedrisk}'));
    assert.ok(!loadsCalculatedRisk('\\documentclass{standalone}'));
  });

  test('\\% does not start a comment, but \\\\% does', () => {
    assert.ok(loadsCalculatedRisk('50\\% \\usepackage{calculatedrisk}'));
    assert.ok(!loadsCalculatedRisk('\\\\% \\usepackage{calculatedrisk}'));
  });
});

describe('imagesUsed', () => {
  test('reads paths with options and the starred form, without duplicates', () => {
    const src = '\\includegraphics[width=3cm]{a.png} \\includegraphics*{b} \\includegraphics{ a.png }';
    assert.deepEqual(imagesUsed(src), ['a.png', 'b']);
  });

  test('ignores commented-out images', () => {
    assert.deepEqual(imagesUsed('%\\includegraphics{old.png}\n\\includegraphics{new.png}'), ['new.png']);
  });
});

describe('parseGame: a valid game', () => {
  const { game, errors, warnings } = parseGame(gameSource());

  test('has no errors or warnings', () => {
    assert.deepEqual(errors, []);
    assert.deepEqual(warnings, []);
  });

  test('reads the title, categories and stats', () => {
    assert.equal(game.format, GAME_FORMAT);
    assert.equal(game.title, 'Test Game');
    assert.deepEqual(game.categories.map((c) => c.nameText), ['A', 'B']);
    assert.equal(game.rows, 5);
    assert.deepEqual(game.stats, { categories: 2, clues: 10, doubleDowns: 1, solutions: 0 });
  });

  test('gives each row its value', () => {
    assert.deepEqual(game.categories[0].clues.map((q) => q.value), [100, 200, 300, 400, 500]);
  });

  test('marks the Double Down', () => {
    assert.deepEqual(game.categories[0].clues.map((q) => q.doubleDown), [false, false, true, false, false]);
  });

  test('splits clue and response', () => {
    const q = game.categories[1].clues[0];
    assert.equal(q.clueHtml, 'Clue 1.');
    assert.equal(q.responseHtml, 'Response 1.');
    assert.equal(q.solutionHtml, '');
  });

  test('reads Fermat’s Last Round', () => {
    assert.equal(game.final.categoryText, 'Series');
    assert.equal(game.final.clueHtml, 'The final clue.');
    assert.equal(game.final.responseHtml, 'The final response.');
    assert.equal(game.final.mode, null);
  });

  test('accepts Windows line endings', () => {
    const r = parseGame(gameSource().replace(/\n/g, '\r\n'));
    assert.deepEqual(r.errors, []);
    assert.equal(r.game.stats.clues, 10);
  });
});

describe('parseGame: solutions', () => {
  test('reads an optional \\solution', () => {
    const body = category('A').replace('Response 1.', 'Response 1.\n\\solution\n  Worked steps.') + '\n' + FINAL;
    const { game, errors } = parseGame(gameSource({ body }));
    assert.deepEqual(errors, []);
    assert.equal(game.categories[0].clues[0].solutionHtml, 'Worked steps.');
    assert.equal(game.stats.solutions, 1);
  });

  test('\\solution before \\response is an error', () => {
    const body = category('A').replace('\\response\n  Response 1.', '\\solution\n  S.\n\\response\n  R.') + '\n' + FINAL;
    const { errors } = parseGame(gameSource({ body }));
    assert.equal(errors.length, 1);
    assert.match(errors[0], /\\solution must come after \\response/);
  });

  test('an empty \\solution is a warning', () => {
    const body = category('A').replace('Response 1.', 'Response 1.\n\\solution\n') + '\n' + FINAL;
    const { errors, warnings } = parseGame(gameSource({ body }));
    assert.deepEqual(errors, []);
    assert.ok(warnings.some((w) => /\\solution is empty/.test(w)));
  });
});

describe('parseGame: clue options', () => {
  test('reads [write] and [say], case-insensitively', () => {
    const body = category('A', 5, (i) => ['write', 'SAY', 'doubledown, write', '', ''][i]) + '\n' + FINAL;
    const { game, errors } = parseGame(gameSource({ body }));
    assert.deepEqual(errors, []);
    const clues = game.categories[0].clues;
    assert.deepEqual(clues.map((q) => q.mode), ['write', 'say', 'write', null, null]);
    assert.equal(clues[2].doubleDown, true);
  });

  test('warns about both [write] and [say], and uses the last', () => {
    const body = category('A', 5, (i) => (i === 0 ? 'write, say' : '')) + '\n' + FINAL;
    const { game, warnings } = parseGame(gameSource({ body }));
    assert.equal(game.categories[0].clues[0].mode, 'say');
    assert.ok(warnings.some((w) => /Both \[write\] and \[say\]/.test(w)));
  });

  test('warns about an unknown option', () => {
    const body = category('A', 5, (i) => (i === 0 ? 'bonus' : '')) + '\n' + FINAL;
    const { warnings } = parseGame(gameSource({ body }));
    assert.ok(warnings.some((w) => /Unknown option \[bonus\]/.test(w)));
  });

  test('Fermat’s Last Round takes [write] but not [doubledown]', () => {
    const body = category('A') + '\n' + FINAL.replace('{final}{Series}', '{final}[write, doubledown]{Series}');
    const { game, warnings } = parseGame(gameSource({ body }));
    assert.equal(game.final.mode, 'write');
    assert.equal(game.final.categoryText, 'Series');
    assert.ok(warnings.some((w) => /Unknown option \[doubledown\].*The options are \[write\] and \[say\]/.test(w)));
  });
});

describe('parseGame: warnings for a playable game', () => {
  test('no \\gametitle uses the default title', () => {
    const { game, errors, warnings } = parseGame(gameSource({ title: null }));
    assert.deepEqual(errors, []);
    assert.equal(game.title, 'Calculated Risk');
    assert.ok(warnings.some((w) => /No \\gametitle/.test(w)));
  });

  test('no Double Down', () => {
    const { errors, warnings } = parseGame(gameSource({ body: category('A') + '\n' + FINAL }));
    assert.deepEqual(errors, []);
    assert.ok(warnings.some((w) => /No Double Down/.test(w)));
  });

  test('no Fermat’s Last Round', () => {
    const { game, errors, warnings } = parseGame(gameSource({ body: category('A', 5, (i) => (i ? '' : 'doubledown')) }));
    assert.deepEqual(errors, []);
    assert.equal(game.final, null);
    assert.ok(warnings.some((w) => /No Fermat’s Last Round/.test(w)));
  });

  test('a second Fermat’s Last Round is ignored', () => {
    const second = FINAL.replace('{Series}', '{Other}');
    const { game, warnings } = parseGame(gameSource({ body: category('A') + '\n' + FINAL + '\n' + second }));
    assert.equal(game.final.categoryText, 'Series');
    assert.ok(warnings.some((w) => /More than one Fermat’s Last Round/.test(w)));
  });

  test('text between clues is ignored with a warning', () => {
    const body = category('A').replace('\\end{clue}\n', '\\end{clue}\nstray words\n') + '\n' + FINAL;
    const { errors, warnings } = parseGame(gameSource({ body }));
    assert.deepEqual(errors, []);
    assert.ok(warnings.some((w) => /Text outside of a clue.*"stray words"/.test(w)));
  });

  test('the same warning is only reported once', () => {
    const body = category('A', 5, () => 'bonus') + '\n' + FINAL;
    const { warnings } = parseGame(gameSource({ body }));
    assert.equal(new Set(warnings).size, warnings.length);
  });
});

describe('parseGame: errors', () => {
  test('no categories', () => {
    const { errors } = parseGame(gameSource({ body: FINAL }));
    assert.ok(errors.some((e) => /No categories found/.test(e)));
  });

  test('a category with the wrong number of clues, with its line number', () => {
    const src = gameSource({ body: category('A') + '\n' + category('Short', 4) + '\n' + FINAL });
    const { errors } = parseGame(src);
    assert.deepEqual(errors, [
      `Line ${lineOf(src, '{category}{Short}')}: Category "Short" has 4 clues; each category needs exactly 5.`,
    ]);
  });

  test('line numbers are right throughout the file, with any line endings', () => {
    const body = [category('A'), category('B', 4), category('C').replace('\\response\n  Response 5.', ''), FINAL].join('\n\n\n');
    for (const nl of ['\n', '\r\n']) {
      const src = gameSource({ body }).replace(/\n/g, nl);
      const lf = src.replace(/\r\n/g, '\n');
      const { errors } = parseGame(src);
      const clueC5 = lf.indexOf('\\begin{clue}', lf.indexOf('Clue 5.', lf.indexOf('{category}{C}')) - 20);
      assert.deepEqual(errors, [
        `Line ${lf.slice(0, clueC5).split('\n').length}: No \\response found (category "C", 500 clue). Write the clue, then \\response, then the correct response.`,
        `Line ${lineOf(lf, '{category}{B}')}: Category "B" has 4 clues; each category needs exactly 5.`,
      ]);
    }
  });

  test('a problem on the first line', () => {
    const { errors } = parseGame('\\begin{clue}x\\end{clue}');
    assert.ok(errors[0].startsWith('Line 1: '), errors[0]);
  });

  test('a clue outside of a category', () => {
    const src = gameSource({ body: category('A') + '\n' + clue(9) + '\n' + FINAL });
    const { errors } = parseGame(src);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /outside of a category/);
    assert.ok(errors[0].startsWith(`Line ${lineOf(src, 'Clue 9.') - 1}:`));
  });

  test('a clue without \\response', () => {
    const body = category('A').replace('\\response\n  Response 3.', '') + '\n' + FINAL;
    const { errors } = parseGame(gameSource({ body }));
    assert.equal(errors.length, 1);
    assert.match(errors[0], /No \\response found \(category "A", 300 clue\)/);
  });

  test('two \\response lines', () => {
    const body = category('A').replace('Response 2.', 'R.\n\\response\n  Again.') + '\n' + FINAL;
    const { errors } = parseGame(gameSource({ body }));
    assert.ok(errors.some((e) => /More than one \\response/.test(e)));
  });

  test('a missing \\end{clue}', () => {
    const body = category('A').replace('Response 1.\n\\end{clue}', 'Response 1.') + '\n' + FINAL;
    const { errors } = parseGame(gameSource({ body }));
    assert.ok(errors.some((e) => /Missing \\end\{clue\}: another \\begin\{clue\} starts/.test(e)));
  });

  test('a missing \\end{category}', () => {
    const body = category('A').replace('\\end{category}', '') + '\n' + category('B') + '\n' + FINAL;
    const { errors } = parseGame(gameSource({ body }));
    assert.ok(errors.some((e) => /Missing \\end\{category\}: a new \\begin\{category\} starts/.test(e)));
  });

  test('an empty category name', () => {
    const { errors } = parseGame(gameSource({ body: category('') + '\n' + FINAL }));
    assert.ok(errors.some((e) => /category name is empty/.test(e)));
  });

  test('an empty clue', () => {
    const body = category('A').replace('Clue 1.', '') + '\n' + FINAL;
    const { errors } = parseGame(gameSource({ body }));
    assert.ok(errors.some((e) => /The clue is empty \(category "A", 100 clue\)/.test(e)));
  });

  test('unmatched $ in a clue', () => {
    const body = category('A').replace('Clue 1.', 'Cost is $5.') + '\n' + FINAL;
    const { errors } = parseGame(gameSource({ body }));
    assert.ok(errors.some((e) => /Unmatched \$/.test(e)));
  });
});

describe('parseGame: comments', () => {
  test('% starts a comment, \\% is a percent sign', () => {
    const body = category('A').replace('Clue 1.', 'Up 50\\% today. % hidden note') + '\n' + FINAL;
    const { game, errors } = parseGame(gameSource({ body }));
    assert.deepEqual(errors, []);
    assert.equal(game.categories[0].clues[0].clueHtml, 'Up 50% today.');
  });

  test('a commented-out clue is not counted', () => {
    const body = category('A').replace('\\end{category}', '% \\begin{clue} x \\response y \\end{clue}\n\\end{category}') + '\n' + FINAL;
    const { game, errors } = parseGame(gameSource({ body }));
    assert.deepEqual(errors, []);
    assert.equal(game.categories[0].clues.length, 5);
  });

  test('\\\\ followed by % is a line break, then a comment', () => {
    const body = category('A').replace('Clue 1.', 'one\\\\% hidden\ntwo') + '\n' + FINAL;
    const { game } = parseGame(gameSource({ body }));
    assert.equal(game.categories[0].clues[0].clueHtml, 'one<br> two');
  });
});

describe('parseGame: macros', () => {
  test('reads \\newcommand and \\DeclareMathOperator from the preamble', () => {
    const preamble = '\\newcommand{\\R}{\\mathbb{R}}\n\\newcommand\\sq[1]{#1^2}\n\\DeclareMathOperator{\\curl}{curl}';
    const { game, errors } = parseGame(gameSource({ preamble }));
    assert.deepEqual(errors, []);
    assert.ok(game.macros.includes('\\newcommand{\\R}{\\mathbb{R}}'));
    assert.ok(game.macros.includes('\\newcommand{\\sq}[1]{#1^2}'));
    assert.ok(game.macros.includes('\\newcommand{\\curl}{\\operatorname{curl}}'));
  });

  test('keeps an optional-argument default', () => {
    const { game } = parseGame(gameSource({ preamble: '\\newcommand{\\pd}[2][x]{\\partial_{#1} #2}' }));
    assert.ok(game.macros.includes('\\newcommand{\\pd}[2][x]{\\partial_{#1} #2}'));
  });

  test('\\vv is always defined', () => {
    const { game } = parseGame(gameSource());
    assert.ok(game.macros.includes('\\newcommand{\\vv}[1]{\\overrightarrow{#1}}'));
  });

  test('a MathJax replacement without always: true is used only when the game defines the macro', () => {
    MATHJAX_MACROS.zz = { def: '\\newcommand{\\zz}{Z}' };
    try {
      assert.ok(!parseGame(gameSource()).game.macros.includes('\\zz'));
      const { game } = parseGame(gameSource({ preamble: '\\newcommand{\\zz}{\\csname weird\\endcsname}' }));
      assert.ok(game.macros.includes('\\newcommand{\\zz}{Z}'));
      assert.ok(!game.macros.includes('weird'));
    } finally {
      delete MATHJAX_MACROS.zz;
    }
  });

  test('a bad macro name is an error', () => {
    const { errors } = parseGame(gameSource({ preamble: '\\newcommand{R}{x}' }));
    assert.ok(errors.some((e) => /"R" isn't a valid macro name/.test(e)));
  });

  test('macros from a loaded package, overridden by the file', () => {
    const preamble = '\\usepackage{mymacros}\n\\newcommand{\\B}{file}';
    const packages = { mymacros: '\\newcommand{\\A}{pkg}\n\\newcommand{\\B}{pkg}\n\\newcommand{\\my@internal}{x}\n\\def\\junk{' };
    const { game, errors, warnings } = parseGame(gameSource({ preamble }), { packages });
    assert.deepEqual(errors, []);
    assert.deepEqual(warnings, []);
    assert.ok(game.macros.includes('\\newcommand{\\A}{pkg}'));
    assert.ok(game.macros.includes('\\newcommand{\\B}{file}'));
    assert.ok(!game.macros.includes('\\newcommand{\\B}{pkg}'));
    assert.ok(!game.macros.includes('@'));
  });

  test('warns about a package it can’t read, but not a well-known one', () => {
    const { warnings } = parseGame(gameSource({ preamble: '\\usepackage{amsmath,mystery}' }));
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /can't read the package mystery/);
  });

  test('warns when a macro is used outside math', () => {
    const preamble = '\\newcommand{\\R}{\\mathbb{R}}';
    const body = category('A', 5, (i) => (i ? '' : 'doubledown')).replace('Clue 1.', 'In \\R.') + '\n' + FINAL;
    const { warnings } = parseGame(gameSource({ preamble, body }));
    assert.ok(warnings.some((w) => /\\R is one of your macros, but macros only work inside math/.test(w)));
  });
});

describe('parseGame: images', () => {
  const body = category('A', 5, (i) => (i ? '' : 'doubledown')).replace('Clue 1.', 'See \\includegraphics[width=2in]{fig}.') + '\n' + FINAL;

  test('without an image map, paths are used as written', () => {
    const { game, errors } = parseGame(gameSource({ body }));
    assert.deepEqual(errors, []);
    assert.equal(game.categories[0].clues[0].clueHtml, 'See <img class="tex-img" src="fig" alt="">.');
  });

  test('uses the URL from the image map', () => {
    const images = new Map([['fig', { url: 'games/x/fig.png' }]]);
    const { game } = parseGame(gameSource({ body }), { images });
    assert.match(game.categories[0].clues[0].clueHtml, /src="games\/x\/fig\.png"/);
  });

  test('reports a missing image as an error', () => {
    const images = new Map([['fig', { error: 'Image not found: fig.' }]]);
    const { game, errors } = parseGame(gameSource({ body }), { images });
    assert.equal(errors.length, 1);
    assert.match(errors[0], /^Line \d+: Image not found: fig\.$/);
    assert.ok(!game.categories[0].clues[0].clueHtml.includes('<img'));
  });
});

describe('parseGame: board size setting', () => {
  test('with enforceStandardSize off, categories may differ in length', () => {
    const saved = BOARD.enforceStandardSize;
    BOARD.enforceStandardSize = false;
    try {
      const { game, errors } = parseGame(gameSource({ body: category('A', 3) + '\n' + category('B', 6) + '\n' + FINAL }));
      assert.deepEqual(errors, []);
      assert.equal(game.rows, 6);
      const empty = parseGame(gameSource({ body: category('A', 0) + '\n' + FINAL }));
      assert.ok(empty.errors.some((e) => /Category "A" has no clues/.test(e)));
    } finally {
      BOARD.enforceStandardSize = saved;
    }
  });
});

// ---------------------------------------------------------------------------

describe('convertTex', () => {
  test('passes math through, HTML-escaped', () => {
    const { html, errors } = convert('If $a<b$ and \\(c\\) then \\[d\\] or $$e$$.');
    assert.deepEqual(errors, []);
    assert.equal(html, 'If $a&lt;b$ and \\(c\\) then \\[d\\] or $$e$$.');
  });

  test('passes math environments through', () => {
    const { html } = convert('\\begin{align*} x &= 1 \\end{align*}');
    assert.equal(html, '\\begin{align*} x &amp;= 1 \\end{align*}');
  });

  test('escapes HTML in text', () => {
    // A straight " stays straight (only `` and '' become curly quotes).
    assert.equal(convert('<b>"hi" & \'bye\'</b>').html, '&lt;b&gt;&quot;hi&quot; &amp; ’bye’&lt;/b&gt;');
  });

  test('\\$ is a literal dollar sign', () => {
    const { html, errors } = convert('costs \\$5');
    assert.deepEqual(errors, []);
    assert.equal(html, 'costs \\$5');
  });

  test('text formatting commands', () => {
    assert.equal(convert('\\textbf{b} \\emph{e} \\texttt{t} \\textsc{s}').html,
      '<strong>b</strong> <em>e</em> <code>t</code> <span class="tex-sc">s</span>');
  });

  test('quotes, dashes, ties and accents', () => {
    assert.equal(convert("``a'' `b' x--y a---b c~d \\'e \\\"o \\v{c}").html, '“a” ‘b’ x–y a—b c&nbsp;d é ö č');
  });

  test('a blank line is a paragraph break; other newlines are spaces', () => {
    assert.equal(convert('one\ntwo\n\nthree').html, 'one two<br><br>three');
  });

  test('itemize and enumerate', () => {
    assert.equal(convert('\\begin{itemize}\\item one \\item two\\end{itemize}').html, '<ul><li>one</li><li>two</li></ul>');
    assert.equal(convert('\\begin{enumerate}\\item[a)] one\\end{enumerate}').html, '<ol><li>one</li></ol>');
  });

  test('nested lists', () => {
    const { html } = convert('\\begin{itemize}\\item a \\begin{itemize}\\item b\\end{itemize}\\item c\\end{itemize}');
    assert.equal(html, '<ul><li>a <ul><li>b</li></ul></li><li>c</li></ul>');
  });

  test('center environment', () => {
    assert.equal(convert('\\begin{center}hi\\end{center}').html, '<div class="tex-center">hi</div>');
  });

  test('an unsupported environment shows its contents with a warning', () => {
    const { html, warnings } = convert('\\begin{minipage}hi\\end{minipage}');
    assert.equal(html, 'hi');
    assert.equal(warnings.length, 1);
  });

  test('an unknown command is shown as typed, with a warning', () => {
    const { html, warnings } = convert('a \\foo b');
    assert.equal(html, 'a \\foob');
    assert.match(warnings[0], /Unknown command \\foo/);
  });

  test('\\textcolor allows named colors only', () => {
    assert.equal(convert('\\textcolor{red}{hi}').html, '<span style="color:red">hi</span>');
    const bad = convert('\\textcolor{red;background:url(x)}{hi}');
    assert.equal(bad.html, 'hi');
    assert.equal(bad.warnings.length, 1);
  });

  test('\\includegraphics escapes the path', () => {
    assert.equal(convert('\\includegraphics{a"b.png}').html, '<img class="tex-img" src="a&quot;b.png" alt="">');
  });

  test('ignores spacing and size commands', () => {
    assert.equal(convert('\\noindent\\large a\\vspace{1em} b').html, 'a b');
  });

  test('unbalanced braces are errors', () => {
    assert.ok(convert('a}').errors.some((e) => /Unmatched \}/.test(e)));
    assert.ok(convert('{a').errors.some((e) => /Missing \}/.test(e)));
  });

  test('unclosed math is an error', () => {
    for (const src of ['\\(x', '\\[x', '$x', '$$x']) assert.equal(convert(src).errors.length, 1, src);
    assert.ok(convert('\\begin{align}x').errors.length >= 1);
  });

  // Known bug: the math extractor reports the unclosed environment, then
  // the text converter sees \begin{align} too and reports it again, plus a
  // misleading "isn't supported" warning.
  test('an unclosed math environment is reported once', { todo: 'reported twice today' }, () => {
    const { errors, warnings } = convert('\\begin{align}x');
    assert.equal(errors.length, 1);
    assert.deepEqual(warnings, []);
  });
});
