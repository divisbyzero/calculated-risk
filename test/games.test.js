// The built-in games must load without errors or warnings, and every file
// they need must be in the repository.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseGame, packagesUsed } from '../js/texparser.js';
import { parseTextGame } from '../js/textparser.js';
import { imageCandidates, imageFormatError, isTextGameFile, gameImagesUsed } from '../js/files.js';

const GAMES = join(dirname(fileURLToPath(import.meta.url)), '..', 'games');
const index = JSON.parse(readFileSync(join(GAMES, 'index.json'), 'utf8'));

test('games/index.json lists games with a file and a title', () => {
  assert.ok(index.length > 0);
  for (const g of index) {
    assert.equal(typeof g.file, 'string');
    assert.equal(typeof g.title, 'string');
    assert.ok(existsSync(join(GAMES, g.file)), `${g.file} is missing`);
  }
});

test('the shared calculatedrisk.sty exists', () => {
  assert.ok(existsSync(join(GAMES, 'calculatedrisk.sty')));
});

for (const { file } of index) {
  describe(file, () => {
    const path = join(GAMES, file);
    const dir = dirname(path);
    const src = readFileSync(path, 'utf8');
    const isText = isTextGameFile(file);

    test('parses with no errors or warnings', () => {
      const { game, errors, warnings } = isText ? parseTextGame(src) : parseGame(src);
      assert.deepEqual(errors, []);
      assert.deepEqual(warnings, []);
      assert.ok(game.final, 'has a Fermat’s Last Round');
      assert.ok(game.stats.doubleDowns > 0, 'has a Double Down');
    });

    test('loads calculatedrisk from ../ (the download rewrites this line)', { skip: isText && 'plain text game' }, () => {
      assert.ok(packagesUsed(src).includes('../calculatedrisk'));
    });

    test('every picture exists in a format browsers can show', () => {
      for (const img of gameImagesUsed(src, file)) {
        assert.equal(imageFormatError(img), null, img);
        assert.ok(imageCandidates(img).some((c) => existsSync(join(dir, c))), `${img} not found in ${dir}`);
      }
    });
  });
}
