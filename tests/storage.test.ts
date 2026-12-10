import assert from 'node:assert/strict';
import { test } from 'node:test';
import { S3Client } from '@aws-sdk/client-s3';
import { S3ObjectStorage } from '../src/shared/storage/s3-object-storage.js';

const client = new S3Client({
  region: 'auto',
  endpoint: 'https://account123.r2.cloudflarestorage.com',
  credentials: { accessKeyId: 'key', secretAccessKey: 'secret' },
  forcePathStyle: true,
  requestChecksumCalculation: 'WHEN_REQUIRED',
});

test('public bucket: upload URL locks the content type; public URL is base + key', async () => {
  const storage = new S3ObjectStorage(client, 'bandup-media', 'https://pub-abc.r2.dev');
  const url = new URL(await storage.createUploadUrl('audio/a.m4a', 'audio/mp4', 300));

  assert.equal(url.host, 'account123.r2.cloudflarestorage.com');
  assert.equal(url.pathname, '/bandup-media/audio/a.m4a');
  assert.equal(url.searchParams.get('X-Amz-Expires'), '300');
  assert.match(url.searchParams.get('X-Amz-SignedHeaders')!, /content-type/);
  assert.equal(storage.publicUrl('images/a.webp'), 'https://pub-abc.r2.dev/images/a.webp');
  assert.throws(() => storage.createDownloadUrl('images/a.webp', 60));
});

test('private bucket: signed download URL, no public URL', async () => {
  const storage = new S3ObjectStorage(client, 'bandup-private');
  const url = new URL(await storage.createDownloadUrl('speaking/a.m4a', 3600));

  assert.equal(url.pathname, '/bandup-private/speaking/a.m4a');
  assert.equal(url.searchParams.get('X-Amz-Expires'), '3600');
  assert.throws(() => storage.publicUrl('speaking/a.m4a'));
});
