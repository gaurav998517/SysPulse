/**
 * auth.test.js — Tests for JWT middleware, login validation, and agent API key validation.
 */
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const bcryptjs = require('bcryptjs');
const mongoose = require('mongoose');

process.env.JWT_SECRET = 'test-jwt-secret-at-least-32-chars-long';
process.env.MONGODB_URI = 'mongodb://localhost:27017/test';
process.env.CORS_ORIGIN = 'http://localhost:5173';
process.env.AGENT_API_KEY = 'test-agent-key-12345678';

const User = require('../models/User');
let users = [];

User.findOne = async (q) => {
  if (q.$or) {
    return users.find((u) => q.$or.some((cond) => Object.entries(cond).every(([k, v]) => u[k] === v))) || null;
  }
  const [k, v] = Object.entries(q)[0];
  return users.find((u) => u[k] === v) || null;
};
User.findById = (id) => ({
  select: async () => users.find((u) => u._id === id) || null,
});

// Stub mongoose readyState inside login test only (after models compile)
const { login } = require('../controllers/auth.controller');
const { protect, requireRole } = require('../middleware/auth');
const { validateAgent } = require('../middleware/validateAgent');

const mockRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(d) { this.body = d; return this; },
  };
  return res;
};

describe('Auth & Authorization', () => {
  beforeEach(() => { users = []; });

  it('rejects login with missing credentials (400)', async () => {
    const res = mockRes();
    await login({ body: { identifier: 'admin' } }, res);
    assert.equal(res.statusCode, 400);
  });

  it('issues a valid JWT on correct credentials', async () => {
    Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });
    const hash = await bcryptjs.hash('secret123', 10);
    users.push({
      _id: 'u1',
      username: 'admin',
      email: 'a@b.com',
      passwordHash: hash,
      role: 'admin',
      isActive: true,
      comparePassword: (pw) => bcryptjs.compare(pw, hash),
    });

    const res = mockRes();
    await login({ body: { identifier: 'admin', password: 'secret123' } }, res);
    Object.defineProperty(mongoose.connection, 'readyState', { value: 0, configurable: true });
    assert.equal(res.statusCode, 200);
    assert.ok(res.body.token);
    const decoded = jwt.verify(res.body.token, process.env.JWT_SECRET);
    assert.equal(decoded.role, 'admin');
  });

  it('protect middleware blocks expired and invalid tokens and allows valid tokens', async () => {
    users.push({ _id: 'u1', username: 'viewer1', role: 'viewer' });

    const res1 = mockRes();
    let called = false;
    await protect({ headers: {} }, res1, () => { called = true; });
    assert.equal(res1.statusCode, 401);
    assert.equal(called, false);

    const expired = jwt.sign({ id: 'u1', role: 'admin' }, process.env.JWT_SECRET, { expiresIn: -1 });
    const res2 = mockRes();
    await protect({ headers: { authorization: `Bearer ${expired}` } }, res2, () => {});
    assert.equal(res2.body.code, 'TOKEN_EXPIRED');

    const valid = jwt.sign({ id: 'u1', role: 'viewer' }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const req3 = { headers: { authorization: `Bearer ${valid}` } };
    await protect(req3, mockRes(), () => { called = true; });
    assert.equal(called, true);
    assert.equal(req3.user.role, 'viewer');
  });

  it('requireRole blocks viewer from admin endpoints (403)', () => {
    const res = mockRes();
    let nextCalled = false;
    requireRole('admin')({ user: { role: 'viewer' } }, res, () => { nextCalled = true; });
    assert.equal(res.statusCode, 403);
    assert.equal(nextCalled, false);
  });

  it('validateAgent rejects invalid API key and accepts valid key', async () => {
    const Machine = require('../models/Machine');
    const origFindOne = Machine.findOne;
    Machine.findOne = () => ({ select: () => ({ lean: async () => null }) });

    const res1 = mockRes();
    await validateAgent({ headers: { 'x-agent-key': 'wrong' }, body: {}, query: {} }, res1, () => {});
    assert.equal(res1.statusCode, 401);

    let ok = false;
    await validateAgent({ headers: { 'x-agent-key': process.env.AGENT_API_KEY }, body: {}, query: {} }, mockRes(), () => { ok = true; });
    assert.equal(ok, true);

    Machine.findOne = origFindOne;
  });
});
