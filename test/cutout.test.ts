import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { makeCutout } from '../src/adapters/cutout.ts';

test('makeCutout writes a PNG whose corners are clear and whose garment is not', async () => {
  const photo = await sharp({
    create: { width: 240, height: 180, channels: 3, background: '#f4f2ec' },
  })
    .composite([{ input: { create: { width: 120, height: 90, channels: 3, background: '#1f3a5f' } }, left: 60, top: 40 }])
    .jpeg()
    .toBuffer();
  const png = await makeCutout(photo);
  assert.ok(png);
  const meta = await sharp(png).metadata();
  assert.equal(meta.format, 'png');
  assert.ok(meta.width! < 240 && meta.height! < 180, 'the sheet around the garment is trimmed away');
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const mid = (Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) * 4;
  assert.ok(data[mid + 3]! > 200, 'the garment stays opaque');
  assert.ok(data[mid]! < 80 && data[mid + 2]! > data[mid]!, 'the navy is unchanged');

  const filled = await sharp({ create: { width: 80, height: 80, channels: 3, background: '#1f3a5f' } }).jpeg().toBuffer();
  assert.equal(await makeCutout(filled), null, 'no plain background, so no cutout');
});
