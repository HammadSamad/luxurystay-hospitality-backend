import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { makeAuthenticate, authorize, resolveUserFromToken, invalidateUser, invalidateAllUsers } from './auth.mjs';

const JWT_SECRET = 'test-secret-key-that-is-at-least-32-chars';
process.env.JWT_SECRET_KEY = JWT_SECRET;

function mockReqRes(extra = {}) {
  const req = { headers: {}, user: undefined, ...extra };
  let nextCalled = false;
  const captured = {};
  const res = {
    status(s) { captured.status = s; return res; },
    json(b) { captured.body = b; return res; },
  };
  const next = () => { nextCalled = true; };
  return { req, res, next, captured, wasNextCalled: () => nextCalled };
}

describe('authenticate middleware', () => {
  it('returns 401 when no token provided', async () => {
    const authenticate = makeAuthenticate({ resolver: async () => ({ id: '1', role: 'guest' }) });
    const { req, res, captured } = mockReqRes();
    await authenticate(req, res, () => {});
    assert.equal(captured.status, 401);
    assert.deepEqual(captured.body, { message: 'Authentication is required.' });
  });

  it('returns 401 for invalid token', async () => {
    const authenticate = makeAuthenticate({ resolver: async () => ({ id: '1', role: 'guest' }) });
    const { req, res, captured } = mockReqRes({ headers: { authorization: 'Bearer invalid-token' } });
    await authenticate(req, res, () => {});
    assert.equal(captured.status, 401);
  });

  it('returns 401 for expired token', async () => {
    const authenticate = makeAuthenticate({ resolver: async () => ({ id: '1', role: 'guest' }) });
    const token = jwt.sign({ id: '1', role: 'guest' }, JWT_SECRET, { expiresIn: '-1s' });
    const { req, res, captured } = mockReqRes({ headers: { authorization: `Bearer ${token}` } });
    await authenticate(req, res, () => {});
    assert.equal(captured.status, 401);
  });

  it('calls next with valid Bearer token', async () => {
    const authenticate = makeAuthenticate({ resolver: async (payload) => ({ ...payload, username: 'test', email: 't@x.com' }) });
    const token = jwt.sign({ id: '1', role: 'guest', username: 'test' }, JWT_SECRET, { expiresIn: '1h' });
    const { req, res, next, wasNextCalled } = mockReqRes({ headers: { authorization: `Bearer ${token}` } });
    await authenticate(req, res, next);
    assert.ok(wasNextCalled());
    assert.equal(req.user.id, '1');
    assert.equal(req.user.role, 'guest');
  });

  it('extracts token from cookie', async () => {
    const authenticate = makeAuthenticate({ resolver: async (payload) => ({ ...payload }) });
    const token = jwt.sign({ id: '2', role: 'admin' }, JWT_SECRET, { expiresIn: '1h' });
    const { req, res, next, wasNextCalled } = mockReqRes({ headers: { cookie: `luxurystay_token=${token}` } });
    await authenticate(req, res, next);
    assert.ok(wasNextCalled());
    assert.equal(req.user.id, '2');
  });

  it('returns 401 when the resolved user no longer exists/is inactive', async () => {
    const authenticate = makeAuthenticate({ resolver: async () => null });
    const token = jwt.sign({ id: '9', role: 'admin' }, JWT_SECRET, { expiresIn: '1h' });
    const { req, res, captured } = mockReqRes({ headers: { authorization: `Bearer ${token}` } });
    await authenticate(req, res, () => {});
    assert.equal(captured.status, 401);
    assert.deepEqual(captured.body, { message: 'Invalid or expired authentication token.' });
  });
});

describe('authorize middleware', () => {
  it('calls next when role is allowed', () => {
    const { req, res, next, wasNextCalled } = mockReqRes();
    req.user = { role: 'guest' };
    authorize('admin', 'guest')(req, res, next);
    assert.ok(wasNextCalled());
  });

  it('returns 403 when role not allowed', () => {
    const req = { user: { role: 'guest' } };
    const captured = {};
    const res = {
      status(s) { captured.status = s; return res; },
      json(b) { captured.body = b; return res; },
    };
    authorize('admin', 'manager')(req, res, () => {});
    assert.equal(captured.status, 403);
    assert.deepEqual(captured.body, { message: 'You do not have permission to perform this action.' });
  });
});

describe('resolveUserFromToken', () => {
  it('returns null for a missing token', async () => {
    assert.equal(await resolveUserFromToken(undefined), null);
    assert.equal(await resolveUserFromToken(''), null);
  });

  it('returns null for a malformed token without touching the database', async () => {
    assert.equal(await resolveUserFromToken('not-a-jwt'), null);
  });
});

describe('identity cache invalidation', () => {
  it('is safe to call with no ids and clears without throwing', () => {
    assert.doesNotThrow(() => invalidateUser());
    assert.doesNotThrow(() => invalidateUser(undefined, null, 'abc'));
    assert.doesNotThrow(() => invalidateAllUsers());
  });
});