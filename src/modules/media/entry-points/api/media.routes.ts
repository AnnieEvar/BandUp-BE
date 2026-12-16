import { Router } from 'express';
import { parseInput } from '../../../../shared/validation/parse.js';
import { createSpeakingUploads, createUpload } from '../../domain/media.service.js';
import { speakingUploadBody, uploadBody } from './request-schemas.js';

export const mediaRouter = Router();
export const speakingUploadRouter = Router();

mediaRouter.post('/', async (req, res) => {
  const body = parseInput(uploadBody, req.body);
  res.status(201).json(await createUpload(body.kind, body.contentType, body.size));
});

speakingUploadRouter.post('/', async (req, res) => {
  const { files } = parseInput(speakingUploadBody, req.body);
  res.status(201).json(await createSpeakingUploads(res.locals.authUserId!, files));
});
