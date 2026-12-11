import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import sharp from 'sharp';
import { downscale, openPhotoStore } from '../src/adapters/photos.ts';

/** A JPEG with EXIF orientation 6 ("rotate 90° clockwise to display") and a copyright tag to strip. */
const bigPhoto = () =>
  sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#336699' } })
    .withExif({ IFD0: { Copyright: 'owner' } })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();

test('downscale: longest side 1024, EXIF-rotated, JPEG, no metadata', async () => {
  const meta = await sharp(await downscale(await bigPhoto())).metadata();
  assert.equal(meta.format, 'jpeg');
  assert.deepEqual([meta.width, meta.height], [683, 1024]); // portrait after auto-rotate
  assert.equal(meta.exif, undefined);
  assert.equal(meta.orientation, undefined);
});

test('downscale: small images are not enlarged', async () => {
  const small = await sharp({ create: { width: 300, height: 200, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
  const meta = await sharp(await downscale(small)).metadata();
  assert.deepEqual([meta.format, meta.width, meta.height], ['jpeg', 300, 200]);
});

test('downscale: rejects non-images with a clear message', async () => {
  await assert.rejects(downscale(Buffer.from('definitely not a photo')), /Not a readable image/);
});

test('local store: put, link, remove in OOTD_HOME', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'ootd-photos-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const store = openPhotoStore({ OOTD_HOME: home });
  assert.equal(store.kind, 'local');

  const pathname = await store.put(7, await bigPhoto());
  assert.match(pathname, /^items\/7-[0-9a-f]{8}\.jpg$/);
  const path = await store.link(pathname);
  assert.ok(isAbsolute(path));
  assert.equal(path, join(home, 'photos', pathname));
  assert.equal((await sharp(await readFile(path)).metadata()).height, 1024);

  await store.remove(pathname);
  assert.equal(existsSync(path), false);
  await store.remove(pathname); // already gone: no error
  await assert.rejects(store.link('../../etc/passwd'), /Bad photo pathname/);
});

test('blob store: selected by OOTD_BLOB_READ_WRITE_TOKEN; private put, 1-hour presigned link, delete', async (t) => {
  // A fake Blob API on localhost, so nothing leaves the machine.
  const calls: { method: string; path: string; headers: Record<string, unknown>; body: string }[] = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const url = new URL(req.url!, 'http://localhost');
    calls.push({ method: req.method!, path: url.pathname, headers: req.headers, body });
    res.setHeader('content-type', 'application/json');
    if (url.pathname === '/signed-token') {
      const { pathname, operations, validUntil } = JSON.parse(body);
      const payload = Buffer.from(JSON.stringify({ storeId: 'teststore', pathname, operations, validUntil })).toString('base64url');
      return res.end(JSON.stringify({ delegationToken: `${payload}.sig`, clientSigningToken: 'key', validUntil }));
    }
    if (url.pathname === '/delete') return res.end('{}');
    const pathname = url.searchParams.get('pathname');
    res.end(JSON.stringify({ url: `https://teststore.private.blob.vercel-storage.com/${pathname}`, downloadUrl: '', pathname, contentType: 'image/jpeg' }));
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const saved = process.env.VERCEL_BLOB_API_URL;
  process.env.VERCEL_BLOB_API_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  t.after(() => {
    server.close();
    if (saved === undefined) delete process.env.VERCEL_BLOB_API_URL;
    else process.env.VERCEL_BLOB_API_URL = saved;
  });

  const store = openPhotoStore({ OOTD_BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_teststore_secret' });
  assert.equal(store.kind, 'blob');

  const pathname = await store.put(7, await bigPhoto());
  assert.match(pathname, /^items\/7-[0-9a-f]{8}\.jpg$/);
  const upload = calls.find((c) => c.method === 'PUT')!;
  assert.equal(upload.headers['x-vercel-blob-access'], 'private');
  assert.equal(upload.headers['authorization'], 'Bearer vercel_blob_rw_teststore_secret');

  const link = new URL(await store.link(pathname));
  assert.equal(link.origin + link.pathname, `https://teststore.private.blob.vercel-storage.com/${pathname}`);
  assert.ok(link.searchParams.get('vercel-blob-delegation') && link.searchParams.get('vercel-blob-signature'));
  const grant = JSON.parse(calls.find((c) => c.path === '/signed-token')!.body);
  assert.deepEqual([grant.pathname, grant.operations], [pathname, ['get']]);
  assert.ok(Math.abs(grant.validUntil - (Date.now() + 3600_000)) < 60_000, 'link expires in about an hour');

  await store.remove(pathname);
  assert.deepEqual(JSON.parse(calls.find((c) => c.path === '/delete')!.body), { urls: [pathname] });
});
