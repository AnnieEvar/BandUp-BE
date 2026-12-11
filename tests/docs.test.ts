import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import request from 'supertest';
import { openapiDocument } from '../src/docs/openapi.js';
import { checkResponses } from '../src/middlewares/response-check.middleware.js';
import { errorHandler } from '../src/middlewares/error-handler.middleware.js';

test('the generated document lists every API', () => {
  const operations = Object.values(openapiDocument.paths ?? {}).flatMap((path) => Object.keys(path ?? {}));
  assert.equal(operations.length, 42);
});

test('a response that does not match its docs becomes a 500', async () => {
  const app = express();
  app.use(checkResponses);
  app.get('/api/v1/users/me', (_req, res) => {
    res.json({ id: 'not-a-uuid', email: 'a@example.com' });
  });
  app.get('/api/v1/users/not-documented', (_req, res) => {
    res.json({});
  });
  app.use(errorHandler);

  const original = console.error;
  console.error = () => {};
  try {
    assert.equal((await request(app).get('/api/v1/users/me')).status, 500);
    assert.equal((await request(app).get('/api/v1/users/not-documented')).status, 500);
  } finally {
    console.error = original;
  }
});
