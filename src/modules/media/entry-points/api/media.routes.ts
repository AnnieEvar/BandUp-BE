import { Router } from 'express';
import { parseInput } from '../../../../shared/validation/parse.js';
import { createUpload } from '../../domain/media.service.js';
import { uploadBody } from './request-schemas.js';

export const mediaRouter = Router();

mediaRouter.post('/', async (req, res) => {
  const body = parseInput(uploadBody, req.body);
  res.status(201).json(await createUpload(body.kind, body.contentType, body.size));
});
