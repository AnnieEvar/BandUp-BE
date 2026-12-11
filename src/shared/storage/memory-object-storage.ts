import type { ObjectStorage, StoredObject } from './object-storage.js';

export class MemoryObjectStorage implements ObjectStorage {
  private files = new Map<string, StoredObject>();

  constructor(private readonly publicBaseUrl = 'https://storage.test') {}

  put(key: string, size: number, contentType: string) {
    this.files.set(key, { key, size, contentType });
  }

  createUploadUrl(key: string) {
    return Promise.resolve(`${this.publicBaseUrl}/upload/${key}`);
  }

  createDownloadUrl(key: string) {
    return Promise.resolve(`${this.publicBaseUrl}/download/${key}`);
  }

  publicUrl(key: string) {
    return `${this.publicBaseUrl}/${key}`;
  }

  head(key: string) {
    return Promise.resolve(this.files.get(key) ?? null);
  }
}
