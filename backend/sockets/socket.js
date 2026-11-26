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

    // Authenticated dashboard clients join general dashboard & default all-logs subscription
    socket.join('dashboard');
    socket.join('logs:all');

    socket.on('disconnect', (reason) => {
      console.log(`[Socket.IO] Client disconnected (${socket.id}): ${reason}`);
    });

    // Machine-specific subscription for logs & telemetry
    socket.on('subscribe-machine', (machineId) => {
      if (typeof machineId !== 'string' || !machineId.trim()) return;
      const target = machineId.trim();

      // Leave previous machine-specific log rooms
      for (const room of socket.rooms) {
        if (room.startsWith('machine:') || room === 'logs:all') {
          socket.leave(room);
        }
      }

      if (target === 'all') {
        socket.join('logs:all');
      } else {
        socket.join(`machine:${target}`);
      }
      console.log(`[Socket.IO] ${socket.id} subscribed to: ${target}`);
    });

    socket.on('unsubscribe-machine', (machineId) => {
      if (typeof machineId === 'string' && machineId.trim()) {
        socket.leave(`machine:${machineId.trim()}`);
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
  if (io && machineId) {
    io.to(`machine:${machineId}`).emit(event, data);
  }
};

// Emit standardized 'log:new' event to authorized machine room AND 'logs:all' subscribers (deduplicated per socket by Socket.IO)
const emitLogNew = (machineId, logPayload) => {
  if (io && machineId) {
    io.to(`machine:${machineId}`).to('logs:all').emit('log:new', logPayload);
  }
};

const getSocketDiagnostics = () => {
  if (!io) return { initialized: false, connectedClients: 0 };
  return {
    initialized: true,
    connectedClients: io.engine?.clientsCount ?? 0,
  };
};

module.exports = {
  initSocket,
  getIO,
  broadcastEvent,
  broadcastToMachine,
  emitLogNew,
  getSocketDiagnostics,
};
