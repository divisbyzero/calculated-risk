import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { zip, unzip } from '../js/zip.js';
import { imageCandidates, imageFormatError, normalizePath, isImageFile } from '../js/files.js';
import { escapeHtml, formatScore, rankTeams, extensionOf } from '../js/util.js';
import { clueValue, BOARD } from '../js/config.js';

describe('zip and unzip', () => {
  test('round-trip text and binary files', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 255, 1, 2]);
    const files = await unzip(zip([
      { path: 'game/game.tex', data: 'Fermat’s Last Round' },
      { path: 'game/pic.png', data: png },
    ]));
    assert.deepEqual(files.map((f) => f.path), ['game/game.tex', 'game/pic.png']);
    assert.equal(files[0].name, 'game.tex');
    assert.equal(await files[0].text(), 'Fermat’s Last Round');
    assert.equal(files[1].type, 'image/png');
    assert.deepEqual(new Uint8Array(await files[1].arrayBuffer()), png);
  });

  test('leave out folders and macOS extras', async () => {
    const files = await unzip(zip([
      { path: 'game/', data: '' },
      { path: '__MACOSX/game/._game.tex', data: 'x' },
      { path: 'game/._game.tex', data: 'x' },
      { path: 'game/.DS_Store', data: 'x' },
      { path: 'game/game.tex', data: 'ok' },
    ]));
    assert.deepEqual(files.map((f) => f.path), ['game/game.tex']);
  });

  test('read deflate-compressed entries', async () => {
    const text = 'compressed '.repeat(50);
    const blob = withDeflatedEntry('a.tex', text);
    const [file] = await unzip(blob);
    assert.equal(await file.text(), text);
  });

  test('give every file rw-r--r-- permissions', async () => {
    const buf = new Uint8Array(await zip([{ path: 'a.tex', data: 'x' }, { path: 'b.sh', data: 'y' }]).arrayBuffer());
    const view = new DataView(buf.buffer);
    const modes = [];
    for (let p = 0; p < buf.length - 4; p++) {
      if (view.getUint32(p, true) === 0x02014b50) modes.push((view.getUint32(p + 38, true) >>> 16).toString(8));
    }
    assert.deepEqual(modes, ['100644', '100644']);
  });

  test('reject something that isn’t a zip', async () => {
    await assert.rejects(unzip(new Blob(['not a zip at all, just some text'])), /isn’t a zip file/);
  });
});

// A one-file zip whose entry is deflated (method 8), like Finder makes.
// Built by hand from a stored zip, swapping in the compressed bytes.
function withDeflatedEntry(name, text) {
  const raw = new TextEncoder().encode(text);
  const comp = deflateRawSync(raw);
  const n = new TextEncoder().encode(name);
  const local = new DataView(new ArrayBuffer(30));
  local.setUint32(0, 0x04034b50, true);
  local.setUint16(8, 8, true);
  local.setUint32(18, comp.length, true);
  local.setUint32(22, raw.length, true);
  local.setUint16(26, n.length, true);
  const central = new DataView(new ArrayBuffer(46));
  central.setUint32(0, 0x02014b50, true);
  central.setUint16(10, 8, true);
  central.setUint32(20, comp.length, true);
  central.setUint32(24, raw.length, true);
  central.setUint16(28, n.length, true);
  const centralAt = 30 + n.length + comp.length;
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, 1, true);
  end.setUint16(10, 1, true);
  end.setUint32(12, 46 + n.length, true);
  end.setUint32(16, centralAt, true);
  return new Blob([local, n, comp, central, n, end]);
}

describe('files helpers', () => {
  test('imageCandidates tries each extension only when there is none', () => {
    assert.deepEqual(imageCandidates('fig.png'), ['fig.png']);
    assert.deepEqual(imageCandidates('figs/a'), ['figs/a.png', 'figs/a.jpg', 'figs/a.jpeg', 'figs/a.svg', 'figs/a.gif', 'figs/a.webp']);
  });

  test('isImageFile', () => {
    for (const n of ['a.png', 'a.JPG', 'a.jpeg', 'a.svg', 'a.gif', 'a.webp']) assert.ok(isImageFile(n), n);
    for (const n of ['a.pdf', 'a.tex', 'png', 'a.png.txt']) assert.ok(!isImageFile(n), n);
  });

  test('imageFormatError rejects PDF and EPS', () => {
    assert.match(imageFormatError('a.pdf'), /is a PDF/);
    assert.match(imageFormatError('a.EPS'), /can't be shown/);
    assert.equal(imageFormatError('a.png'), null);
  });

  test('normalizePath resolves . and ..', () => {
    assert.equal(normalizePath('game/./figs/../pic.png'), 'game/pic.png');
    assert.equal(normalizePath('/a//b/'), 'a/b');
  });
});

describe('util', () => {
  test('escapeHtml', () => {
    assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
    assert.equal(escapeHtml(5), '5');
  });

  test('formatScore uses thousands separators and a true minus sign', () => {
    assert.equal(formatScore(1200), '1,200');
    assert.equal(formatScore(-300), '−300');
    assert.equal(formatScore(0), '0');
  });

  test('rankTeams sorts by score, shares ranks on ties, and marks every top team', () => {
    const ranked = rankTeams([
      { name: 'A', score: 200 },
      { name: 'B', score: 500 },
      { name: 'C', score: 200 },
      { name: 'D', score: 500 },
      { name: 'E', score: -100 },
    ]);
    assert.deepEqual(ranked.map((t) => `${t.rank}${t.name}${t.winner ? '*' : ''}`), ['1B*', '1D*', '3A', '3C', '5E']);
    assert.deepEqual(rankTeams([]), []);
  });

  test('rankTeams leaves the input alone', () => {
    const teams = [{ name: 'A', score: 1 }, { name: 'B', score: 2 }];
    rankTeams(teams);
    assert.deepEqual(teams.map((t) => t.name), ['A', 'B']);
    assert.equal('rank' in teams[0], false);
  });

  test('extensionOf', () => {
    assert.equal(extensionOf('a/b.PNG'), 'png');
    assert.equal(extensionOf('figs/plot'), '');
    assert.equal(extensionOf('v1.2/plot'), '');
  });

  test('clueValue', () => {
    assert.equal(clueValue(0), BOARD.valueStep);
    assert.equal(clueValue(4), 5 * BOARD.valueStep);
  });
});
