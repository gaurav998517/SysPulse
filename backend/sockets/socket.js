const { Server } = require('socket.io');

let io = null;

const initSocket = (httpServer, allowedOrigins) => {
  io = new Server(httpServer, {
    cors: {
      origin: allowedOrigins || '*',
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  io.on('connection', (socket) => {
    console.log(`[Socket.io] Client connected: ${socket.id}`);

    // Join room for real-time dashboard updates
    socket.join('dashboard');

    socket.on('disconnect', (reason) => {
      console.log(`[Socket.io] Client disconnected (${socket.id}): ${reason}`);
    });
  });

  return io;
};

const getIO = () => {
  return io;
};

// Safe helper to broadcast events to connected dashboard clients
const broadcastEvent = (event, data) => {
  if (io) {
    io.to('dashboard').emit(event, data);
  }
};

module.exports = {
  initSocket,
  getIO,
  broadcastEvent,
};
