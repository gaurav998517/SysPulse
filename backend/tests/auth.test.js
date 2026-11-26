/**
 * auth.test.js — Tests for authentication, JWT validation, and authorization.
 *
 * These are unit/integration tests that mock MongoDB via jest.mock.
 * They test the controller logic directly without a live database.
 */

const jwt = require('jsonwebtoken');

// ─── Mock environment before requiring any modules ───
process.env.JWT_SECRET = 'test-jwt-secret-at-least-32-chars-long';
process.env.MONGODB_URI = 'mongodb://localhost:27017/test';
process.env.CORS_ORIGIN = 'http://localhost:5173';
process.env.AGENT_API_KEY = 'test-agent-key-12345678';
process.env.PORT = '5001';

// Mock the User model
jest.mock('../models/User', () => {
  const bcryptjs = require('bcryptjs');
  const mockUsers = [];

  const MockUser = function (data) {
    Object.assign(this, data);
    this._id = 'mock-user-id-' + Math.random().toString(36).slice(2);
    this.save = async () => mockUsers.push(this) && this;
  };

  MockUser.findOne = jest.fn(async (query) => {
    const field = Object.keys(query)[0];
    const val = query[field];
    return mockUsers.find((u) => u[field] === val) || null;
  });

  MockUser._reset = () => mockUsers.splice(0, mockUsers.length);
  MockUser._seed = (user) => mockUsers.push(user);

  return MockUser;
});

jest.mock('../config/database', () => ({ connect: jest.fn() }));

const { login } = require('../controllers/auth.controller');

// Helper: build an Express-like req/res
const mockReqRes = (body = {}) => {
  const req = { body };
  const res = {
    statusCode: 200,
    _json: null,
    status(code) { this.statusCode = code; return this; },
    json(data) { this._json = data; return this; },
  };
  return { req, res };
};

describe('Auth Controller — login', () => {
  const bcryptjs = require('bcryptjs');

  beforeEach(() => {
    require('../models/User')._reset();
  });

  test('returns 400 when identifier is missing', async () => {
    const { req, res } = mockReqRes({ password: 'pass' });
    await login(req, res);
    expect(res.statusCode).toBe(400);
    expect(res._json.success).toBe(false);
  });

  test('returns 400 when password is missing', async () => {
    const { req, res } = mockReqRes({ identifier: 'admin' });
    await login(req, res);
    expect(res.statusCode).toBe(400);
    expect(res._json.success).toBe(false);
  });

  test('returns 401 for unknown user', async () => {
    const { req, res } = mockReqRes({ identifier: 'nobody', password: 'pass' });
    await login(req, res);
    expect(res.statusCode).toBe(401);
    expect(res._json.success).toBe(false);
  });

  test('returns 401 for wrong password', async () => {
    const hash = await bcryptjs.hash('correctPass', 10);
    require('../models/User')._seed({
      username: 'testuser',
      email: 'test@example.com',
      passwordHash: hash,
      role: 'admin',
      isActive: true,
    });
    const { req, res } = mockReqRes({ identifier: 'testuser', password: 'wrongPass' });
    await login(req, res);
    expect(res.statusCode).toBe(401);
    expect(res._json.success).toBe(false);
  });

  test('returns 200 with JWT for correct credentials', async () => {
    const hash = await bcryptjs.hash('correctPass', 10);
    require('../models/User')._seed({
      _id: 'user-123',
      username: 'testuser',
      email: 'test@example.com',
      passwordHash: hash,
      role: 'admin',
      isActive: true,
    });
    const { req, res } = mockReqRes({ identifier: 'testuser', password: 'correctPass' });
    await login(req, res);
    expect(res.statusCode).toBe(200);
    expect(res._json.success).toBe(true);
    expect(res._json.token).toBeTruthy();

    // Verify JWT signature
    const decoded = jwt.verify(res._json.token, process.env.JWT_SECRET);
    expect(decoded.id).toBe('user-123');
    expect(decoded.role).toBe('admin');
  });

  test('returns 403 for inactive user', async () => {
    const hash = await bcryptjs.hash('pass', 10);
    require('../models/User')._seed({
      username: 'inactive',
      email: 'x@x.com',
      passwordHash: hash,
      role: 'viewer',
      isActive: false,
    });
    const { req, res } = mockReqRes({ identifier: 'inactive', password: 'pass' });
    await login(req, res);
    expect(res.statusCode).toBe(403);
  });
});

describe('JWT Middleware — protect', () => {
  const { protect } = require('../middleware/auth');

  test('returns 401 when no Authorization header', () => {
    const req = { headers: {} };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();
    protect(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  test('returns 401 for malformed header', () => {
    const req = { headers: { authorization: 'InvalidToken' } };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();
    protect(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  test('returns 401 for expired token with TOKEN_EXPIRED code', () => {
    const expiredToken = jwt.sign({ id: 'x', role: 'admin' }, process.env.JWT_SECRET, { expiresIn: -1 });
    const req = { headers: { authorization: `Bearer ${expiredToken}` } };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();
    protect(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'TOKEN_EXPIRED' }));
  });

  test('returns 401 for invalid signature with TOKEN_INVALID code', () => {
    const badToken = jwt.sign({ id: 'x', role: 'admin' }, 'wrong-secret');
    const req = { headers: { authorization: `Bearer ${badToken}` } };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();
    protect(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'TOKEN_INVALID' }));
  });

  test('calls next() and sets req.user for valid token', () => {
    const token = jwt.sign({ id: 'user-99', role: 'viewer' }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const req = { headers: { authorization: `Bearer ${token}` } };
    const res = {};
    const next = jest.fn();
    protect(req, res, next);
    expect(next).toHaveBeenCalled();
    expect(req.user.id).toBe('user-99');
    expect(req.user.role).toBe('viewer');
  });
});

describe('validateAgent middleware', () => {
  const { validateAgent } = require('../middleware/validateAgent');

  test('returns 401 for missing API key header', () => {
    const req = { headers: {} };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();
    validateAgent(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  test('returns 401 for wrong API key', () => {
    const req = { headers: { 'x-api-key': 'wrong-key' } };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();
    validateAgent(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  test('calls next() for correct API key', () => {
    const req = { headers: { 'x-api-key': process.env.AGENT_API_KEY } };
    const res = {};
    const next = jest.fn();
    validateAgent(req, res, next);
    expect(next).toHaveBeenCalled();
  });
});
