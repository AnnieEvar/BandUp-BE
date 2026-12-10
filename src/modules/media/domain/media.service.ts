import { randomUUID } from 'node:crypto';
import { AppError } from '../../../shared/errors/app-error.js';
import * as storage from '../../../shared/storage/storage.js';

export type MediaKind = 'AUDIO' | 'IMAGE';

const MB = 1024 * 1024;
const uploadUrlSeconds = 5 * 60;

const rules = {
  AUDIO: {
    folder: 'audio',
    maxSize: 30 * MB,
    extensions: { 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a' } as Record<string, string>,
  },
  IMAGE: {
    folder: 'images',
    maxSize: 5 * MB,
    extensions: { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as Record<string, string>,
  },
};

function getStorage() {
  if (!storage.publicStorage) {
    throw new AppError(503, 'STORAGE_NOT_CONFIGURED', 'File storage is not configured');
  }
  return storage.publicStorage;
}

export async function createUpload(kind: MediaKind, contentType: string, size: number) {
  const rule = rules[kind];
  const extension = rule.extensions[contentType];

  if (!extension) {
    const allowed = Object.keys(rule.extensions).join(', ');
    throw new AppError(400, 'VALIDATION_FAILED', 'Request is invalid', [
      { path: 'contentType', message: `Must be one of: ${allowed}` },
    ]);
  }
  if (size > rule.maxSize) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Request is invalid', [
      { path: 'size', message: `Must be at most ${rule.maxSize / MB} MB` },
    ]);
  }

  const files = getStorage();
  const key = `${rule.folder}/${randomUUID()}.${extension}`;

  return {
    uploadUrl: await files.createUploadUrl(key, contentType, uploadUrlSeconds),
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    url: files.publicUrl(key),
    expiresAt: new Date(Date.now() + uploadUrlSeconds * 1000),
  };
}

export async function checkMediaUrl(url: string | null | undefined, kind: MediaKind, path: string, currentUrl?: string | null) {
  if (!url || url === currentUrl) return;

  const files = getStorage();
  const rule = rules[kind];
  const baseUrl = files.publicUrl('');
  const key = url.startsWith(baseUrl) ? url.slice(baseUrl.length) : '';
  const extensions = Object.values(rule.extensions).join('|');
  const keyPattern = new RegExp(`^${rule.folder}/[0-9a-f-]{36}\\.(${extensions})$`);

  if (!keyPattern.test(key)) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Request is invalid', [
      { path, message: 'Must be a file uploaded to BandUp storage' },
    ]);
  }

  let file;
  try {
    file = await files.head(key);
  } catch {
    throw new AppError(503, 'STORAGE_UNAVAILABLE', 'File storage is unavailable, try again later');
  }

  let problem = '';
  if (!file) problem = 'File not found in storage';
  else if (!rule.extensions[file.contentType]) problem = 'Wrong file type';
  else if (file.size > rule.maxSize) problem = `File is larger than ${rule.maxSize / MB} MB`;

  if (problem) {
    throw new AppError(422, 'MEDIA_INVALID', 'The file cannot be used', [{ path, message: problem }]);
  }
}
