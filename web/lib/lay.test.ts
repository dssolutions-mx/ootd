import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Category } from '@ootd/types.ts';
import { layOutfit } from './lay.ts';

const piece = (id: number, category: Category) => ({ id, category });

test('layOutfit stacks a jacket, top, trousers and shoes, with the jacket behind', () => {
  const boxes = layOutfit([
    piece(1, 'shoes'),
    piece(2, 'top'),
    piece(3, 'bottom'),
    piece(4, 'outerwear'),
  ]);
  const by = new Map(boxes.map((b) => [b.id, b]));
  assert.ok(by.get(4)!.z < by.get(2)!.z, 'outerwear sits behind the top');
  assert.ok(by.get(2)!.y < by.get(3)!.y, 'the top is above the trousers');
  assert.ok(by.get(3)!.y < by.get(1)!.y, 'trousers are above the shoes');
  assert.ok(by.get(2)!.w > by.get(1)!.w, 'a top is wider than shoes');
  assert.ok(by.get(3)!.h > by.get(1)!.h, 'trousers are longer than shoes');
  assert.ok(by.get(3)!.y < by.get(2)!.y + by.get(2)!.h, 'the trousers overlap the top');
});

test('layOutfit puts accessories in a side column and gives a one-piece the long body', () => {
  const boxes = layOutfit([piece(1, 'one_piece'), piece(2, 'accessory'), piece(3, 'accessory'), piece(4, 'shoes')]);
  const dress = boxes.find((b) => b.id === 1)!;
  const top = layOutfit([piece(9, 'top')])[0]!;
  assert.ok(dress.h > top.h);
  const sides = boxes.filter((b) => b.role === 'side');
  assert.equal(sides.length, 2);
  assert.ok(sides.every((b) => b.x > dress.x + dress.w * 0.5));
  assert.ok(sides[1]!.y > sides[0]!.y);
  assert.equal(boxes.find((b) => b.id === 4)!.role, 'feet');
});
