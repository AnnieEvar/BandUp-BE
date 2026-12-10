// Tries the real buckets. Use DEV buckets only. Run: npx tsx scripts/storage-smoke.ts
import { randomUUID } from 'node:crypto';
import { privateStorage, publicStorage } from '../src/shared/storage/storage.js';

if (!publicStorage) throw new Error('Set the R2_* variables in .env first');

const body = 'hello BandUp';

const publicKey = `smoke/${randomUUID()}.txt`;
const uploadUrl = await publicStorage.createUploadUrl(publicKey, 'text/plain', 60);

const wrongType = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'text/html' }, body });
console.log('public: upload with another Content-Type (should be 403):', wrongType.status);

const upload = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'text/plain' }, body });
console.log('public: upload (should be 200):', upload.status);
console.log('public: head:', await publicStorage.head(publicKey));

const read = await fetch(publicStorage.publicUrl(publicKey));
console.log('public: open the public URL (should be 200):', read.status);

if (privateStorage) {
  const privateKey = `smoke/${randomUUID()}.txt`;
  const privateUpload = await privateStorage.createUploadUrl(privateKey, 'text/plain', 60);
  await fetch(privateUpload, { method: 'PUT', headers: { 'Content-Type': 'text/plain' }, body });

  const signed = await fetch(await privateStorage.createDownloadUrl(privateKey, 60));
  console.log('private: open with a signed URL (should be 200):', signed.status);

  const unsigned = new URL(privateUpload);
  const withoutSignature = await fetch(unsigned.origin + unsigned.pathname);
  console.log('private: open WITHOUT a signature (should NOT be 200):', withoutSignature.status);
}
