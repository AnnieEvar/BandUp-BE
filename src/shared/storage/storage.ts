import { S3Client } from '@aws-sdk/client-s3';
import { env } from '../../config/env.js';
import type { ObjectStorage } from './object-storage.js';
import { S3ObjectStorage } from './s3-object-storage.js';

const config = env.objectStorage;

const client = config
  ? new S3Client({
    region: 'auto',
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  })
  : null;

export let publicStorage: ObjectStorage | null = client && config
  ? new S3ObjectStorage(client, config.publicBucket, config.publicUrl)
  : null;

export let privateStorage: ObjectStorage | null = client && config?.privateBucket
  ? new S3ObjectStorage(client, config.privateBucket)
  : null;

export function useStorageForTests(storage: ObjectStorage | null, privateFiles: ObjectStorage | null = null) {
  publicStorage = storage;
  privateStorage = privateFiles;
}
