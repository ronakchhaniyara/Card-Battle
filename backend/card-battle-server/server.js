// server.js - Card Battle Backend Server
// Express + Socket.IO

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const setupGameSocket = require('./sockets/gameSocket');

const app = express();
const server = http.createServer(app);

// ═══ PORT CONFIGURATION (single source of truth) ═══
const PORT = process.env.PORT || 5000;

// ═══ Socket.IO with permissive CORS for development ═══
const io = new Server(server, {
  cors: {
    origin: '*',                    // Allow ALL origins (mobile, web, bots, etc.)
    methods: ['GET', 'POST'],
    credentials: false,
  },
  // Allow ALL transports
  transports: ['polling', 'websocket'],
  // Increase timeouts for mobile
  pingTimeout: 60000,
  pingInterval: 25000,
});

// Basic health check endpoint
app.get('/', (req, res) => {
  res.json({
    status: 'ok',
    game: 'Card Battle',
    port: PORT,
    timestamp: new Date().toISOString(),
  });
});

// Health check for Socket.IO specifically
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    socketio: true,
    connectedClients: io.engine?.clientsCount || 0,
  });
});

// Set up game socket handlers
setupGameSocket(io);

// ═══ START SERVER ═══
server.listen(PORT, '0.0.0.0', () => {
  console.log('');
  console.log('╔══════════════════════════════════════╗');
  console.log('║     CARD BATTLE SERVER RUNNING       ║');
  console.log('╠══════════════════════════════════════╣');
  console.log(`║  Port: ${PORT}                            ║`);
  console.log(`║  Local: http://localhost:${PORT}          ║`);
  console.log('║  CORS: All origins allowed           ║');
  console.log('║  Transports: polling, websocket      ║');
  console.log('╚══════════════════════════════════════╝');
  console.log('');
});

// Export for scripts that need the port
module.exports = { app, server, io, PORT };