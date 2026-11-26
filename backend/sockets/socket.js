const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');

let io = null;

const initSocket = (httpServer, allowedOrigins) => {
  io = new Server(httpServer, {
    cors: {
      origin: allowedOrigins || [],
      methods: ['GET', 'POST'],
      credentials: true,
    },
    // Use both transports for broader client compatibility
    transports: ['polling', 'websocket'],
  });

  // ─── JWT Authentication Middleware ───────────────────────────────────────────
  io.use((socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        socket.handshake.headers?.authorization?.replace('Bearer ', '');

      if (!token) {
        return next(new Error('Authentication required: no token provided'));
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      socket.user = decoded; // { id, username, role }
      next();
    } catch (err) {
      if (err.name === 'TokenExpiredError') {
        return next(new Error('Authentication failed: token expired'));
      }
      return next(new Error('Authentication failed: invalid token'));
    }
  });

  // ─── Connection handler ───────────────────────────────────────────────────────
  io.on('connection', (socket) => {
    console.log(
      `[Socket.IO] Client connected: ${socket.id} (user: ${socket.user?.username}, role: ${socket.user?.role})`
    );

    // All authenticated users join the dashboard room for broadcast events
    socket.join('dashboard');

    socket.on('disconnect', (reason) => {
      console.log(`[Socket.IO] Client disconnected (${socket.id}): ${reason}`);
    });

    // Handle client requesting room subscription for a specific machine
    socket.on('subscribe-machine', (machineId) => {
      if (typeof machineId === 'string' && machineId.trim()) {
        socket.join(`machine:${machineId.trim()}`);
        console.log(`[Socket.IO] ${socket.id} subscribed to machine: ${machineId}`);
      }
    });
  });

  return io;
};

const getIO = () => io;

// Broadcast to all authenticated dashboard clients
const broadcastEvent = (event, data) => {
  if (io) {
    io.to('dashboard').emit(event, data);
  }
};

// Broadcast to clients subscribed to a specific machine
const broadcastToMachine = (machineId, event, data) => {
  if (io) {
    io.to(`machine:${machineId}`).emit(event, data);
  }
};

module.exports = {
  initSocket,
  getIO,
  broadcastEvent,
  broadcastToMachine,
};
