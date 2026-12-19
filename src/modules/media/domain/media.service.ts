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

type FileRule = { maxSize: number; extensions: Record<string, string> };

// Avatars sit in the public bucket under the owner's id, so nobody can use someone else's file.
const avatar: FileRule = { maxSize: 2 * MB, extensions: rules.IMAGE.extensions };

async function presignPublicUpload(folder: string, rule: FileRule, contentType: string, size: number) {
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
  const key = `${folder}/${randomUUID()}.${extension}`;

  return {
    uploadUrl: await files.createUploadUrl(key, contentType, uploadUrlSeconds),
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    url: files.publicUrl(key),
    expiresAt: new Date(Date.now() + uploadUrlSeconds * 1000),
  };
}

async function checkPublicFile(url: string, folder: string, rule: FileRule, path: string) {
  const files = getStorage();
  const baseUrl = files.publicUrl('');
  const key = url.startsWith(baseUrl) ? url.slice(baseUrl.length) : '';
  const extensions = Object.values(rule.extensions).join('|');
  const keyPattern = new RegExp(`^${folder}/[0-9a-f-]{36}\\.(${extensions})$`);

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

export async function createUpload(kind: MediaKind, contentType: string, size: number) {
  return presignPublicUpload(rules[kind].folder, rules[kind], contentType, size);
}

export async function checkMediaUrl(url: string | null | undefined, kind: MediaKind, path: string, currentUrl?: string | null) {
  if (!url || url === currentUrl) return;
  await checkPublicFile(url, rules[kind].folder, rules[kind], path);
}

export async function createAvatarUpload(userId: string, contentType: string, size: number) {
  return presignPublicUpload(`avatars/${userId}`, avatar, contentType, size);
}

export async function checkAvatarUrl(userId: string, url: string | null, currentUrl: string | null) {
  if (!url || url === currentUrl) return;
  await checkPublicFile(url, `avatars/${userId}`, avatar, 'avatarUrl');
}

const speaking = {
  maxSize: 3 * MB,
  urlSeconds: 15 * 60,
  extensions: { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3' } as Record<string, string>,
};

function getPrivateStorage() {
  if (!storage.privateStorage) {
    throw new AppError(503, 'STORAGE_NOT_CONFIGURED', 'Private file storage is not configured');
  }
  return storage.privateStorage;
}

export async function createSpeakingUploads(userId: string, files: { contentType: string; size: number }[]) {
  const store = getPrivateStorage();
  const expiresAt = new Date(Date.now() + speaking.urlSeconds * 1000);

  return {
    files: await Promise.all(
      files.map(async ({ contentType }) => {
        const key = `speaking/${userId}/${randomUUID()}.${speaking.extensions[contentType]}`;
        return {
          key,
          uploadUrl: await store.createUploadUrl(key, contentType, speaking.urlSeconds),
          method: 'PUT',
          headers: { 'Content-Type': contentType },
          expiresAt,
        };
      }),
    ),
  };
}

// The key must be the student's own (speaking/<userId>/...), so nobody can submit someone else's recording.
export async function checkSpeakingAudio(userId: string, keys: { key: string; path: string }[]) {
  const store = getPrivateStorage();
  const extensions = Object.values(speaking.extensions).join('|');
  const ownKey = new RegExp(`^speaking/${userId}/[0-9a-f-]{36}\\.(${extensions})$`);

  const badKeys = keys.filter(({ key }) => !ownKey.test(key));
  if (badKeys.length > 0) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Request is invalid', badKeys.map(({ path }) => ({ path, message: 'Must be a key from MD-02' })));
  }

  let files;
  try {
    files = await Promise.all(keys.map(({ key }) => store.head(key)));
  } catch {
    throw new AppError(503, 'STORAGE_UNAVAILABLE', 'File storage is unavailable, try again later');
  }

  const problems = [];
  for (const [index, file] of files.entries()) {
    const { path } = keys[index];
    if (!file) problems.push({ path, message: 'File not found in storage' });
    else if (!speaking.extensions[file.contentType]) problems.push({ path, message: 'Wrong file type' });
    else if (file.size > speaking.maxSize) problems.push({ path, message: 'File is larger than 3 MB' });
  }
  if (problems.length > 0) throw new AppError(422, 'MEDIA_INVALID', 'The file cannot be used', problems);
}

export async function createListenUrl(key: string) {
  return getPrivateStorage().createDownloadUrl(key, speaking.urlSeconds);
}
