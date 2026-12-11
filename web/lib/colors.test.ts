import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closetColors, swatchesFor } from './colors.ts';

test('estimated swatches come from the color engine, unknown names still get a tile', () => {
  const { swatches, measured } = swatchesFor({ palette: [], colors: ['Navy Blue', 'heather'] });
  assert.equal(measured, false);
  assert.equal(swatches[0]!.name, 'navy');
  assert.equal(swatches[0]!.family, 'blue');
  assert.ok(swatches[0]!.oklch[1] > 0.03, 'real chroma, not [0, 0, 0]');
  assert.deepEqual([swatches[1]!.name, swatches[1]!.family], ['heather', 'other']);
  assert.deepEqual(swatches.map((s) => s.share), [0.6, 0.4]);
});

test('closet colors group by name, fold the family tail and read the palette', () => {
  const main = (name: string) => swatchesFor({ palette: [], colors: [name] }).swatches[0]!;
  const names = ['black', 'grey', 'grey', 'white', 'navy', 'navy', 'camel', 'blue', 'red', 'pink', 'purple', 'yellow', 'teal'];
  const c = closetColors(names.map((n, id) => ({ id, main: main(n) })));
  assert.deepEqual(c.groups[0]!.ids, [1, 2], 'grey, the biggest group, first');
  assert.equal(c.families.length, 6);
  assert.equal(c.families.at(-1)!.family, 'other');
  assert.equal(c.families.reduce((n, f) => n + f.count, 0), names.length, 'nothing lost in the fold');
  assert.match(c.read, /^A mix of neutrals and color, led by blue/);

  const calm = closetColors(['black', 'grey', 'navy', 'navy', 'camel'].map((n, id) => ({ id, main: main(n) })));
  assert.equal(calm.read, 'Mostly neutrals with blue and earth accents, so it’s easy to mix.');
  assert.equal(closetColors([]).read, '');
});
