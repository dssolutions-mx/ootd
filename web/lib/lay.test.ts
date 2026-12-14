import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Category } from '../../src/types.ts';
import {
  classifyAccessory,
  classifyBottom,
  classifyOuter,
  classifyShoes,
  classifyTop,
  garmentTone,
  planTotem,
  planValet,
  type LayInput,
} from './lay.ts';

const item = (id: number, category: Category, subcategory: string, name = subcategory): LayInput => ({
  id,
  name,
  category,
  subcategory,
});

test('garment classifiers recognize subcategories and item names across menswear and womenswear', () => {
  assert.equal(classifyTop({ subcategory: 'sweater', name: 'AllSaints quarter zip' }), 'quarter-zip');
  assert.equal(classifyTop({ subcategory: 't-shirt', name: 'white t-shirt' }), 't-shirt');
  assert.equal(classifyTop({ subcategory: 'shirt', name: 'navy oxford shirt' }), 'shirt');
  assert.equal(classifyTop({ subcategory: 'hoodie', name: 'olive hoodie' }), 'hoodie');
  assert.equal(classifyTop({ subcategory: 'blouse', name: 'silk blouse' }), 'blouse');

  assert.equal(classifyOuter({ subcategory: 'coat', name: 'camel overcoat' }), 'coat');
  assert.equal(classifyOuter({ subcategory: 'blazer', name: 'navy blazer' }), 'blazer');
  assert.equal(classifyOuter({ subcategory: 'jacket', name: 'denim jacket' }), 'jacket');

  assert.equal(classifyBottom({ subcategory: 'shorts', name: 'navy chino shorts' }), 'shorts');
  assert.equal(classifyBottom({ subcategory: 'jeans', name: 'dark wash jeans' }), 'jeans');
  assert.equal(classifyBottom({ subcategory: 'trousers', name: 'charcoal wool trousers' }), 'trousers');
  assert.equal(classifyBottom({ subcategory: 'skirt', name: 'pleated midi skirt' }), 'skirt');

  assert.equal(classifyShoes({ subcategory: 'boots', name: 'black chelsea boots' }), 'boots');
  assert.equal(classifyShoes({ subcategory: 'sneakers', name: 'white leather sneakers' }), 'sneakers');
  assert.equal(classifyShoes({ subcategory: 'shoes', name: 'brown penny loafers' }), 'loafers');

  assert.equal(classifyAccessory({ subcategory: 'belt', name: 'brown leather belt' }), 'belt');
  assert.equal(classifyAccessory({ subcategory: 'watch', name: 'steel field watch' }), 'watch');
  assert.equal(classifyAccessory({ subcategory: 'scarf', name: 'cashmere scarf' }), 'swatch');
});

test('planValet threads a belt onto bottoms, keeps unmounted belts on the tray, and never drops extra layers', () => {
  const shirt = item(1, 'top', 'shirt', 'navy oxford shirt');
  const knit = item(2, 'top', 'sweater', 'grey merino sweater');
  const chinos = item(3, 'bottom', 'chinos', 'grey chinos');
  const belt = item(4, 'accessory', 'belt', 'brown belt');
  const watch = item(5, 'accessory', 'watch', 'dress watch');
  const loafers = item(6, 'shoes', 'loafers', 'brown loafers');

  const full = planValet([shirt, knit, chinos, belt, watch, loafers]);
  assert.equal(full.top?.piece.id, 1);
  assert.equal(full.waistBelt?.id, 4, 'belt threads onto the folded chinos');
  assert.deepEqual(
    full.trays.map((t) => t.piece.id),
    [2, 5],
    'extra top and watch sit on the side tray instead of disappearing',
  );
  assert.deepEqual(full.missingSlots, []);

  // In "Pick your own", picking a belt before pants keeps the belt visible on the tray and marks missing slots.
  const partial = planValet([belt]);
  assert.equal(partial.waistBelt, null);
  assert.equal(partial.trays[0]?.piece.id, 4);
  assert.deepEqual(partial.missingSlots, ['top', 'bottom', 'shoes']);
});

test('planTotem frames the top with outerwear flanks, shortens shorts, and stretches a one-piece dress', () => {
  const coatLook = planTotem([
    item(1, 'outerwear', 'coat', 'camel overcoat'),
    item(2, 'top', 'shirt', 'white oxford shirt'),
    item(3, 'bottom', 'trousers', 'charcoal wool trousers'),
    item(4, 'shoes', 'boots', 'black chelsea boots'),
  ]);
  const coatFlank = coatLook.blocks.find((b) => b.block.role === 'outer-left')!.block;
  const torso = coatLook.blocks.find((b) => b.block.role === 'torso')!.block;
  const trouserLeg = coatLook.blocks.find((b) => b.block.role === 'leg-left')!.block;
  assert.ok(coatFlank.x < torso.x, 'outerwear frames the inner top');
  assert.ok(coatFlank.h > torso.h, 'an overcoat extends past the waist');

  const shortsLook = planTotem([item(10, 'top', 't-shirt'), item(11, 'bottom', 'shorts'), item(12, 'shoes', 'sneakers')]);
  const shortLeg = shortsLook.blocks.find((b) => b.block.role === 'leg-left')!.block;
  assert.ok(shortLeg.h < trouserLeg.h, 'shorts are shorter than trousers in the totem');

  const dressLook = planTotem([item(20, 'one_piece', 'dress', 'black midi dress'), item(21, 'shoes', 'loafers')]);
  const dressTorso = dressLook.blocks.find((b) => b.block.role === 'torso')!.block;
  assert.ok(dressTorso.h > torso.h, 'a dress spans torso and legs');
});

test('garmentTone stays legible on both jet-black and chalk-white fabrics', () => {
  const black = garmentTone([{ hex: '#141517', name: 'black', family: 'neutral', neutral: true, share: 1, oklch: [0.2, 0, 0] }]);
  const white = garmentTone([{ hex: '#f5f3ee', name: 'white', family: 'neutral', neutral: true, share: 1, oklch: [0.96, 0, 0] }]);
  assert.equal(black.isLight, false);
  assert.ok(black.stroke.includes('255 255 255'), 'dark cloth gets a light seam stroke');
  assert.equal(white.isLight, true);
  assert.ok(white.stroke.includes('26 25 23'), 'light cloth gets an ink seam stroke');
});
