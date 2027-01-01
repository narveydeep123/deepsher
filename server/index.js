import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import compression from 'compression';
import { Server as SocketIOServer } from 'socket.io';
import { attachSignaling } from './signaling.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MAX_ROOM_PARTICIPANTS = Math.max(2, Number(process.env.MAX_ROOM_PARTICIPANTS) || 10);
const DIST_DIR = path.resolve(__dirname, '../dist');
const INDEX_HTML = path.join(DIST_DIR, 'index.html');

const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

function buildIceServers() {
  const iceServers = [
    {
      urls: [
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:19302',
        'stun:stun2.l.google.com:19302',
        'stun:stun.cloudflare.com:3478',
      ],
    },
  ];

  const turnUrlRaw = (process.env.TURN_URL || '').trim();
  const turnUsername = (process.env.TURN_USERNAME || '').trim();
  const turnCredential = (process.env.TURN_CREDENTIAL || '').trim();

  if (turnUrlRaw) {
    const urls = turnUrlRaw
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);

    if (urls.length > 0) {
      const turnEntry = { urls };
      if (turnUsername) turnEntry.username = turnUsername;
      if (turnCredential) turnEntry.credential = turnCredential;
      iceServers.push(turnEntry);
    }
  }

  return iceServers;
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(compression());
app.use(express.json({ limit: '10mb' }));

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader(
    'Permissions-Policy',
    'camera=(self), microphone=(self), display-capture=(self), speaker-selection=(self)'
  );
  next();
});

const server = http.createServer(app);

const io = new SocketIOServer(server, {
  cors: {
    origin: allowedOrigins.length > 0 ? allowedOrigins : true,
    methods: ['GET', 'POST'],
    credentials: true,
  },
  pingInterval: 10000,
  pingTimeout: 20000,
  maxHttpBufferSize: 12e6, // allow cropped avatars, letterhead & image board sync
});

const roomApi = attachSignaling(io, { maxParticipants: MAX_ROOM_PARTICIPANTS });

app.get('/api/health', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    status: 'ok',
    service: 'deepu-sher',
    uptimeSeconds: Math.floor(process.uptime()),
    turnConfigured: Boolean((process.env.TURN_URL || '').trim()),
    ...roomApi.getStats(),
  });
});

app.get('/api/ice-servers', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const iceServers = buildIceServers();
  res.json({
    iceServers,
    turnConfigured: iceServers.length > 1,
    iceCandidatePoolSize: 4,
  });
});

app.get('/api/rooms/:roomId', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const info = roomApi.getRoomSummary(req.params.roomId, req.query.hostToken);
  if (!info) {
    return res.status(404).json({ exists: false, error: 'Room not found.' });
  }
  return res.json({ exists: true, ...info });
});

if (fs.existsSync(DIST_DIR)) {
  app.use(
    express.static(DIST_DIR, {
      index: false,
      maxAge: '1d',
      setHeaders(res, filePath) {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    })
  );
}

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io/')) {
    return next();
  }
  if (fs.existsSync(INDEX_HTML)) {
    res.setHeader('Cache-Control', 'no-cache');
    return res.sendFile(INDEX_HTML);
  }
  return res
    .status(503)
    .send('deepu sher frontend is not built yet. Run "npm run build" first.');
});

app.use('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

server.listen(PORT, '0.0.0.0', () => {
  const turnStatus = (process.env.TURN_URL || '').trim() ? 'enabled' : 'not set (STUN only)';
  console.log(`\n  deepu sher server running on http://localhost:${PORT}`);
  console.log(`  TURN relay: ${turnStatus}`);
  console.log(`  Frontend dist: ${fs.existsSync(INDEX_HTML) ? 'ready' : 'not built (run npm run build)'}\n`);
});

function shutdown(signal) {
  console.log(`\nReceived ${signal}, shutting down deepu sher server...`);
  io.close(() => {
    server.close(() => {
      process.exit(0);
    });
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
