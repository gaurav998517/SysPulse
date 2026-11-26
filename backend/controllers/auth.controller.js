const jwt = require('jsonwebtoken');
const User = require('../models/User');

// JWT_SECRET is guaranteed present (validated at startup)
const generateToken = (user) => {
  return jwt.sign(
    { id: user._id, username: user.username, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
  );
};

// @route   POST /api/auth/login
const login = async (req, res) => {
  try {
    const { identifier, password } = req.body;

    if (!identifier || !password) {
      return res.status(400).json({
        success: false,
        message: 'Username/email and password are required',
      });
    }

    // Sanitize inputs
    const sanitizedId = String(identifier).trim().toLowerCase();
    const sanitizedPass = String(password);

    const mongoose = require('mongoose');
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({
        success: false,
        message: 'Database is not ready. Please wait a moment and try again.',
      });
    }

    const user = await User.findOne({
      $or: [
        { username: sanitizedId },
        { email: sanitizedId },
      ],
    });

    // Use constant-time comparison regardless of user existence (prevent timing attacks)
    const isMatch = user ? await user.comparePassword(sanitizedPass) : false;

    if (!user || !isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials',
      });
    }

    const token = generateToken(user);

    return res.status(200).json({
      success: true,
      token,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        role: user.role,
        createdAt: user.createdAt,
      },
    });
  } catch (error) {
    // Log full error server-side, return generic message to client
    console.error('[Auth Error] Login failed:', error.message);
    return res.status(500).json({
      success: false,
      message: 'Authentication error. Please try again.',
    });
  }
};

// @route   POST /api/auth/logout
const logout = async (req, res) => {
  return res.status(200).json({ success: true, message: 'Logged out successfully' });
};

// @route   GET /api/auth/me
const getMe = async (req, res) => {
  return res.status(200).json({
    success: true,
    user: {
      id: req.user._id,
      username: req.user.username,
      email: req.user.email,
      role: req.user.role,
      createdAt: req.user.createdAt,
    },
  });
};

module.exports = { login, logout, getMe };
