#!/usr/bin/env node

/**
 * test-connection.js — Diagnose Socket.IO connectivity
 *
 * Tests:
 *   1. Raw HTTP to server health endpoint
 *   2. Socket.IO polling handshake
 *   3. Socket.IO full connection
 */

const http = require('http');
const PORT = process.env.PORT || 5000;
const BASE = `http://127.0.0.1:${PORT}`;

let io;
try {
  const pkg = require('socket.io-client');
  io = pkg.io || pkg.connect || pkg;
  if (typeof io !== 'function') io = pkg.default || pkg;
} catch (e) {
  console.error('❌ npm install socket.io-client');
  process.exit(1);
}

console.log('');
console.log('Card Battle — Connection Test');
console.log('═'.repeat(40));
console.log(`Target: ${BASE}`);
console.log('');

async function testHTTP() {
  return new Promise((resolve) => {
    console.log('1. HTTP health check...');
    const req = http.get(`${BASE}/health`, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => {
        console.log(`   Status: ${res.statusCode}`);
        try {
          const json = JSON.parse(body);
          console.log(`   Response: ${JSON.stringify(json)}`);
        } catch (e) {
          console.log(`   Body: ${body.substring(0, 100)}`);
        }
        resolve(res.statusCode === 200);
      });
    });
    req.on('error', (err) => {
      console.log(`   ❌ ${err.message}`);
      resolve(false);
    });
    req.setTimeout(3000, () => {
      console.log('   ❌ Timed out');
      req.destroy();
      resolve(false);
    });
  });
}

async function testPollingHandshake() {
  return new Promise((resolve) => {
    console.log('');
    console.log('2. Socket.IO polling handshake...');
    const url = `${BASE}/socket.io/?EIO=4&transport=polling`;
    console.log(`   GET ${url}`);

    const req = http.get(url, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => {
        console.log(`   Status: ${res.statusCode}`);
        console.log(`   Body: ${body.substring(0, 120)}...`);
        resolve(res.statusCode === 200);
      });
    });
    req.on('error', (err) => {
      console.log(`   ❌ ${err.message}`);
      resolve(false);
    });
    req.setTimeout(3000, () => {
      console.log('   ❌ Timed out');
      req.destroy();
      resolve(false);
    });
  });
}

async function testSocketIO() {
  return new Promise((resolve) => {
    console.log('');
    console.log('3. Full Socket.IO connection...');

    const socket = io(BASE, {
      transports: ['polling', 'websocket'],
      upgrade: true,
      timeout: 5000,
      reconnection: false,
      forceNew: true,
    });

    const timer = setTimeout(() => {
      console.log('   ❌ Connection timed out');
      try { socket.disconnect(); } catch (e) {}
      resolve(false);
    }, 6000);

    socket.on('connect', () => {
      clearTimeout(timer);
      const transport = socket.io?.engine?.transport?.name || '?';
      console.log(`   ✅ Connected!`);
      console.log(`   Socket ID: ${socket.id}`);
      console.log(`   Transport: ${transport}`);
      socket.disconnect();
      resolve(true);
    });

    socket.on('connect_error', (err) => {
      clearTimeout(timer);
      console.log(`   ❌ ${err.message}`);
      try { socket.disconnect(); } catch (e) {}
      resolve(false);
    });
  });
}

async function main() {
  const httpOk = await testHTTP();
  const pollingOk = await testPollingHandshake();
  const socketOk = await testSocketIO();

  console.log('');
  console.log('═'.repeat(40));
  console.log('Results:');
  console.log(`  HTTP health:     ${httpOk ? '✅' : '❌'}`);
  console.log(`  Polling handshake: ${pollingOk ? '✅' : '❌'}`);
  console.log(`  Socket.IO:       ${socketOk ? '✅' : '❌'}`);
  console.log('');

  if (!httpOk) {
    console.log('💡 Server is not running or wrong port.');
    console.log(`   Start it: cd backend/card-battle-server && npm start`);
    console.log(`   Then check: curl ${BASE}/health`);
  } else if (!pollingOk) {
    console.log('💡 Server is running but Socket.IO polling endpoint is not responding.');
    console.log('   Check server.js — is Socket.IO attached to the HTTP server correctly?');
    console.log('   Make sure you use: const io = new Server(server, { ... })');
    console.log('   NOT: const io = new Server(app, { ... })');
  } else if (!socketOk) {
    console.log('💡 Polling works but full connection fails.');
    console.log('   This usually means CORS is blocking the upgrade.');
    console.log('   Fix: set cors.origin to "*" in Socket.IO config.');
  } else {
    console.log('✅ Everything works! Bot scripts should connect fine.');
  }

  console.log('');
  process.exit(socketOk ? 0 : 1);
}

main();