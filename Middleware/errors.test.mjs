import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { notFound, errorHandler } from './errors.mjs';

describe('notFound middleware', () => {
  it('returns 404 with route info', () => {
    const req = { method: 'GET', originalUrl: '/api/test' };
    const captured = {};
    const res = {
      status(s) { captured.status = s; return res; },
      json(b) { captured.body = b; return res; },
    };
    notFound(req, res);
    assert.equal(captured.status, 404);
    assert.deepEqual(captured.body, { message: 'Route not found: GET /api/test' });
  });
});

describe('errorHandler middleware', () => {
  function makeRes() {
    const captured = {};
    const res = {
      status(s) { captured.status = s; return res; },
      json(b) { captured.body = b; return res; },
    };
    return { res, captured };
  }

  it('handles MulterError with 400', () => {
    const error = new Error('File too large');
    error.name = 'MulterError';
    const { res, captured } = makeRes();
    errorHandler(error, {}, res, () => {});
    assert.equal(captured.status, 400);
    assert.deepEqual(captured.body, { message: 'File too large' });
  });

  it('handles ValidationError with 400', () => {
    const error = new Error('Validation failed');
    error.name = 'ValidationError';
    const { res, captured } = makeRes();
    errorHandler(error, {}, res, () => {});
    assert.equal(captured.status, 400);
  });

  it('handles duplicate key error (code 11000) with 409', () => {
    const error = new Error('Duplicate key');
    error.code = 11000;
    const { res, captured } = makeRes();
    errorHandler(error, {}, res, () => {});
    assert.equal(captured.status, 409);
    assert.deepEqual(captured.body, { message: 'A record with this value already exists.' });
  });

  it('handles custom status errors', () => {
    const error = new Error('Not found');
    error.status = 404;
    const { res, captured } = makeRes();
    errorHandler(error, {}, res, () => {});
    assert.equal(captured.status, 404);
  });

  it('handles generic errors with 500', () => {
    const error = new Error('Something broke');
    const { res, captured } = makeRes();
    errorHandler(error, {}, res, () => {});
    assert.equal(captured.status, 500);
    assert.deepEqual(captured.body, { message: 'An unexpected server error occurred.' });
  });
});
