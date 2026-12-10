import type { ObjectStorage, StoredObject } from './object-storage.js';

export class MemoryObjectStorage implements ObjectStorage {
  private files = new Map<string, StoredObject>();

  constructor(private readonly publicBaseUrl = 'https://storage.test') {}

  put(key: string, size: number, contentType: string) {
    this.files.set(key, { key, size, contentType });
  }

  async createUploadUrl(key: string) {
    return `${this.publicBaseUrl}/upload/${key}`;
  }

  async createDownloadUrl(key: string) {
    return `${this.publicBaseUrl}/download/${key}`;
  }

  publicUrl(key: string) {
    return `${this.publicBaseUrl}/${key}`;
  }

  async head(key: string) {
    return this.files.get(key) ?? null;
  }
}
