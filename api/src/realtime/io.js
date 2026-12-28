// Socket.IO with tenant-scoped rooms. The room comes from the verified JWT, never from the client.
//   owner    -> tenant:{tenantId}
//   customer -> cust:{phone} (control room); per-business delivery uses tenant:{tenantId}:customer:{phone}
const jwt = require('jsonwebtoken');
const config = require('../config');

let io = null;

function init(httpServer) {
  const { Server } = require('socket.io');
  const codespaceOrigin = process.env.CODESPACE_NAME
    ? `https://${process.env.CODESPACE_NAME}-3001.${process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN || 'app.github.dev'}`
    : null;
  const allowedOrigins = Array.isArray(config.corsOrigins) ? [...config.corsOrigins] : [config.corsOrigins].filter(Boolean);
  if (codespaceOrigin && !allowedOrigins.includes(codespaceOrigin)) allowedOrigins.push(codespaceOrigin);
  io = new Server(httpServer, { cors: { origin: allowedOrigins, credentials: true } });
  io.use((socket, next) => {
    try {
      const p = jwt.verify(socket.handshake.auth?.token || '', config.jwtAccessSecret);
      socket.data.auth = { role: p.role, tenantId: p.tenantId, phone: p.phone };
      next();
    } catch { next(new Error('unauthorized')); }
  });
  io.on('connection', (socket) => {
    const a = socket.data.auth;
    if (a.role === 'owner') socket.join(ownerRoom(a.tenantId));
    else socket.join(`cust:${a.phone}`);
  });
  return io;
}

const ownerRoom = (tenantId) => `tenant:${tenantId}`;
const customerRoom = (tenantId, phone) => `tenant:${tenantId}:customer:${phone}`;

// Realtime is best-effort: with no io (worker processes) emits are no-ops.
function emitToTenant(tenantId, event, data) { io?.to(ownerRoom(tenantId)).emit(event, data); }
function emitToCustomer(tenantId, phone, event, data) {
  if (!io || !phone) return;
  io.in(`cust:${phone}`).socketsJoin(customerRoom(tenantId, phone)); // connected customer sockets join this business's room
  io.to(customerRoom(tenantId, phone)).emit(event, data);
}
const get = () => io;
const close = async () => { if (io) { await io.close(); io = null; } };

module.exports = { init, emitToTenant, emitToCustomer, ownerRoom, customerRoom, get, close };
