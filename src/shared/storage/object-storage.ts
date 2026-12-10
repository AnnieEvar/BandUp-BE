export type StoredObject = {
  key: string;
  size: number;
  contentType: string;
};

export interface ObjectStorage {
  createUploadUrl(key: string, contentType: string, expiresInSeconds: number): Promise<string>;
  createDownloadUrl(key: string, expiresInSeconds: number): Promise<string>;
  publicUrl(key: string): string;
  head(key: string): Promise<StoredObject | null>;
}
