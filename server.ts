import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer, WebSocket } from 'ws';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const SERVER_VERSION = String(Date.now());
const ROOT_DIR = process.cwd();
const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads');
const CHUNKS_DIR = path.join(UPLOADS_DIR, '.chunks');

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}
if (!fs.existsSync(CHUNKS_DIR)) {
  fs.mkdirSync(CHUNKS_DIR, { recursive: true });
}

const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic', '.heif', '.avif', '.bmp']);
const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.3gp', '.3g2', '.mkv', '.ogv', '.avi']);

const EXT_MAP: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/heic': '.heic',
  'image/heif': '.heif',
  'image/avif': '.avif',
  'image/bmp': '.bmp',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/x-m4v': '.m4v',
  'video/3gpp': '.3gp',
  'video/3gpp2': '.3g2',
  'video/x-matroska': '.mkv',
  'video/ogg': '.ogv',
};

function detectMediaType(mimeType: string, originalName: string): 'image' | 'video' | null {
  const mime = (mimeType || '').toLowerCase();
  const ext = path.extname(originalName || '').toLowerCase();
  if (mime.startsWith('image/') || IMAGE_EXTS.has(ext)) return 'image';
  if (mime.startsWith('video/') || VIDEO_EXTS.has(ext)) return 'video';
  return null;
}

function getSafeExtension(mimeType: string, originalName: string): string {
  const mime = (mimeType || '').toLowerCase();
  const fromMime = EXT_MAP[mime];
  const rawExt = path.extname(originalName || '').toLowerCase();
  const ext = fromMime || (IMAGE_EXTS.has(rawExt) || VIDEO_EXTS.has(rawExt) ? rawExt : '.bin');
  return ext.replace(/[^a-zA-Z0-9.]/g, '') || '.bin';
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const safeExt = getSafeExtension(file.mimetype, file.originalname);
    cb(null, `${Date.now()}-${crypto.randomUUID()}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 150 * 1024 * 1024, // 150 MB max
  },
  fileFilter: (_req, file, cb) => {
    const kind = detectMediaType(file.mimetype, file.originalname);
    if (kind) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported media format. Please choose a photo or video file.'));
    }
  },
});

const activeChunkUploads = new Map<
  string,
  {
    userId: string;
    fileName: string;
    mimeType: string;
    mediaType: 'image' | 'video';
    totalChunks: number;
    tempFilePath: string;
    receivedChunks: Set<number>;
    createdAt: number;
  }
>();

// Clean up stale chunk sessions older than 30 minutes
setInterval(() => {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [uploadId, session] of activeChunkUploads.entries()) {
    if (session.createdAt < cutoff) {
      activeChunkUploads.delete(uploadId);
      fs.rm(session.tempFilePath, { force: true }, () => {});
    }
  }
}, 5 * 60 * 1000);

async function startServer() {
  const app = express();
  const server = http.createServer(app);

  app.use(express.json({ limit: '2mb' }));

  // Serve uploaded photos & videos with byte-range streaming support
  app.use(
    '/uploads',
    express.static(UPLOADS_DIR, {
      maxAge: '7d',
      setHeaders: (res) => {
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        res.setHeader('Accept-Ranges', 'bytes');
      },
    })
  );

  // Prevent browsers / Android WebAPK from serving stale SW, manifest, or entry HTML
  app.use((req, res, next) => {
    const p = req.path;
    if (
      p === '/' ||
      p === '/index.html' ||
      p === '/sw.js' ||
      p === '/dev-sw.js' ||
      p === '/registerSW.js' ||
      p === '/manifest.webmanifest' ||
      p.startsWith('/@vite-plugin-pwa/')
    ) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
    next();
  });

  // Health & version endpoint
  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, service: 'probashi-media', version: SERVER_VERSION });
  });

  // Single-request media upload endpoint (for <= 3 MB photos/clips)
  app.post('/api/upload', (req, res) => {
    const authHeader = req.headers.authorization;
    const userId = req.headers['x-user-id'];
    if (!authHeader?.startsWith('Bearer ') || typeof userId !== 'string' || userId.length < 3) {
      res.status(401).json({ error: 'Authentication required to upload media.' });
      return;
    }

    upload.single('file')(req, res, (err) => {
      if (err) {
        const message = err instanceof Error ? err.message : 'Upload failed.';
        res.status(400).json({ error: message });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'No media file received.' });
        return;
      }

      const mediaType = detectMediaType(req.file.mimetype, req.file.originalname) || 'image';
      res.json({
        url: `/uploads/${req.file.filename}`,
        mediaType,
        size: req.file.size,
        mimeType: req.file.mimetype || (mediaType === 'video' ? 'video/mp4' : 'image/jpeg'),
      });
    });
  });

  // Chunked upload initialization (avoids Cloud Run 32 MB single-request limit for videos)
  app.post('/api/upload/init', (req, res) => {
    const authHeader = req.headers.authorization;
    const userId = req.headers['x-user-id'];
    if (!authHeader?.startsWith('Bearer ') || typeof userId !== 'string' || userId.length < 3) {
      res.status(401).json({ error: 'Authentication required to upload media.' });
      return;
    }

    const { fileName, mimeType, totalChunks, totalSize } = req.body as {
      fileName?: string;
      mimeType?: string;
      totalChunks?: number;
      totalSize?: number;
    };

    if (
      typeof fileName !== 'string' ||
      typeof totalChunks !== 'number' ||
      totalChunks < 1 ||
      totalChunks > 200 ||
      typeof totalSize !== 'number' ||
      totalSize <= 0 ||
      totalSize > 150 * 1024 * 1024
    ) {
      res.status(400).json({ error: 'Invalid upload metadata or file exceeds 150 MB limit.' });
      return;
    }

    const mediaType = detectMediaType(mimeType || '', fileName);
    if (!mediaType) {
      res.status(400).json({ error: 'Unsupported media format. Please choose a photo or video file.' });
      return;
    }

    const uploadId = crypto.randomUUID();
    const safeExt = getSafeExtension(mimeType || '', fileName);
    const tempFilePath = path.join(CHUNKS_DIR, `${uploadId}${safeExt}.part`);
    fs.writeFileSync(tempFilePath, Buffer.alloc(0));

    activeChunkUploads.set(uploadId, {
      userId,
      fileName,
      mimeType: mimeType || (mediaType === 'video' ? 'video/mp4' : 'image/jpeg'),
      mediaType,
      totalChunks,
      tempFilePath,
      receivedChunks: new Set(),
      createdAt: Date.now(),
    });

    res.json({ uploadId });
  });

  // Receive individual binary chunk (up to 5 MB per request)
  app.post(
    '/api/upload/chunk',
    express.raw({ type: 'application/octet-stream', limit: '5mb' }),
    async (req, res) => {
      const authHeader = req.headers.authorization;
      const userId = req.headers['x-user-id'];
      const uploadId = req.headers['x-upload-id'];
      const chunkIndexRaw = req.headers['x-chunk-index'];

      if (!authHeader?.startsWith('Bearer ') || typeof userId !== 'string' || userId.length < 3) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (typeof uploadId !== 'string' || typeof chunkIndexRaw !== 'string') {
        res.status(400).json({ error: 'Missing chunk headers.' });
        return;
      }

      const session = activeChunkUploads.get(uploadId);
      if (!session || session.userId !== userId) {
        res.status(404).json({ error: 'Upload session expired or not found.' });
        return;
      }

      const chunkIndex = Number(chunkIndexRaw);
      if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= session.totalChunks) {
        res.status(400).json({ error: 'Invalid chunk index.' });
        return;
      }

      if (!Buffer.isBuffer(req.body)) {
        res.status(400).json({ error: 'Invalid chunk payload.' });
        return;
      }

      try {
        if (!session.receivedChunks.has(chunkIndex)) {
          await fs.promises.appendFile(session.tempFilePath, req.body);
          session.receivedChunks.add(chunkIndex);
        }
        res.json({ ok: true, received: session.receivedChunks.size, total: session.totalChunks });
      } catch (writeErr) {
        res.status(500).json({
          error: writeErr instanceof Error ? writeErr.message : 'Failed to store media chunk.',
        });
      }
    }
  );

  // Finalize chunked upload
  app.post('/api/upload/complete', async (req, res) => {
    const authHeader = req.headers.authorization;
    const userId = req.headers['x-user-id'];
    if (!authHeader?.startsWith('Bearer ') || typeof userId !== 'string' || userId.length < 3) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const { uploadId } = req.body as { uploadId?: string };
    if (typeof uploadId !== 'string') {
      res.status(400).json({ error: 'Missing uploadId.' });
      return;
    }

    const session = activeChunkUploads.get(uploadId);
    if (!session || session.userId !== userId) {
      res.status(404).json({ error: 'Upload session not found.' });
      return;
    }

    if (session.receivedChunks.size !== session.totalChunks) {
      res.status(400).json({
        error: `Upload incomplete (${session.receivedChunks.size}/${session.totalChunks} chunks).`,
      });
      return;
    }

    try {
      const safeExt = getSafeExtension(session.mimeType, session.fileName);
      const finalName = `${Date.now()}-${crypto.randomUUID()}${safeExt}`;
      const finalPath = path.join(UPLOADS_DIR, finalName);
      await fs.promises.rename(session.tempFilePath, finalPath);
      const stat = await fs.promises.stat(finalPath);
      activeChunkUploads.delete(uploadId);

      res.json({
        url: `/uploads/${finalName}`,
        mediaType: session.mediaType,
        size: stat.size,
        mimeType: session.mimeType,
      });
    } catch (completeErr) {
      activeChunkUploads.delete(uploadId);
      res.status(500).json({
        error: completeErr instanceof Error ? completeErr.message : 'Failed to finalize upload.',
      });
    }
  });

  const gofileUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: 150 * 1024 * 1024,
    },
  });

  // Real GoFile (gofile.io) upload proxy returning public shareable link
  app.post('/api/gofile/upload', (req, res) => {
    const authHeader = req.headers.authorization;
    const userId = req.headers['x-user-id'];
    if (!authHeader?.startsWith('Bearer ') || typeof userId !== 'string' || userId.length < 3) {
      res.status(401).json({ error: 'Authentication required to create a GoFile link.' });
      return;
    }

    gofileUpload.single('file')(req, res, async (err) => {
      if (err) {
        const message = err instanceof Error ? err.message : 'GoFile upload failed.';
        res.status(400).json({ error: message });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'No file received.' });
        return;
      }

      try {
        const uploadToEndpoint = async (endpoint: string) => {
          const form = new FormData();
          const blob = new Blob([new Uint8Array(req.file!.buffer)], {
            type: req.file!.mimetype || 'application/octet-stream',
          });
          form.append('file', blob, req.file!.originalname || 'file');
          const gfRes = await fetch(endpoint, { method: 'POST', body: form });
          const gfJson = (await gfRes.json()) as {
            status?: string;
            data?: {
              downloadPage?: string;
              name?: string;
              size?: number;
              id?: string;
            };
          };
          return { ok: gfRes.ok, json: gfJson };
        };

        let result = await uploadToEndpoint('https://upload.gofile.io/contents/uploadfile');
        if (!result.ok || result.json.status !== 'ok' || !result.json.data?.downloadPage) {
          const srvRes = await fetch('https://api.gofile.io/servers');
          const srvJson = (await srvRes.json()) as {
            status?: string;
            data?: { servers?: Array<{ name: string }> };
          };
          const bestServer = srvJson.data?.servers?.[0]?.name;
          if (bestServer) {
            result = await uploadToEndpoint(`https://${bestServer}.gofile.io/contents/uploadfile`);
          }
        }

        if (!result.ok || result.json.status !== 'ok' || !result.json.data?.downloadPage) {
          res.status(502).json({ error: 'GoFile server did not return a valid link.' });
          return;
        }

        res.json({
          downloadPage: result.json.data.downloadPage,
          fileName: result.json.data.name || req.file.originalname,
          size: result.json.data.size || req.file.size,
          id: result.json.data.id || '',
        });
      } catch (uploadErr) {
        const message =
          uploadErr instanceof Error ? uploadErr.message : 'Failed to connect to GoFile.';
        res.status(502).json({ error: message });
      }
    });
  });

  // Ensure /api/* errors always return JSON instead of Express default HTML
  app.use('/api', (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const message = err instanceof Error ? err.message : 'Server error while processing request.';
    res.status(500).json({ error: message });
  });

  // WebSocket server for real-time online presence, typing indicators, and WebRTC call signaling
  const wss = new WebSocketServer({ noServer: true });
  const clientUsers = new Map<WebSocket, string>();
  const userSockets = new Map<string, Set<WebSocket>>();

  function broadcastPresence() {
    const onlineUserIds = Array.from(userSockets.keys());
    const payload = JSON.stringify({
      type: 'presence:list',
      onlineUserIds,
    });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  }

  function sendToUser(targetUid: string, payloadObj: Record<string, unknown>): boolean {
    const targets = userSockets.get(targetUid);
    if (!targets || targets.size === 0) return false;
    const payload = JSON.stringify(payloadObj);
    let sent = false;
    for (const targetSocket of targets) {
      if (targetSocket.readyState === WebSocket.OPEN) {
        targetSocket.send(payload);
        sent = true;
      }
    }
    return sent;
  }

  const CALL_SIGNAL_TYPES = new Set([
    'call:offer',
    'call:answer',
    'call:ice',
    'call:ringing',
    'call:reject',
    'call:end',
  ]);

  wss.on('connection', (ws) => {
    ws.on('message', (raw) => {
      try {
        const data = JSON.parse(raw.toString()) as {
          type?: string;
          uid?: string;
          chatId?: string;
          recipientId?: string;
          isTyping?: boolean;
          callId?: string;
          callType?: 'audio' | 'video';
          callerName?: string;
          callerPhoto?: string;
          sdp?: unknown;
          candidate?: unknown;
          reason?: string;
        };

        if (data.type === 'auth' && typeof data.uid === 'string' && data.uid.length > 0) {
          const prevUid = clientUsers.get(ws);
          if (prevUid && prevUid !== data.uid) {
            userSockets.get(prevUid)?.delete(ws);
            if (userSockets.get(prevUid)?.size === 0) {
              userSockets.delete(prevUid);
            }
          }
          clientUsers.set(ws, data.uid);
          if (!userSockets.has(data.uid)) {
            userSockets.set(data.uid, new Set());
          }
          userSockets.get(data.uid)?.add(ws);
          broadcastPresence();
        } else if (
          data.type === 'typing' &&
          typeof data.chatId === 'string' &&
          typeof data.recipientId === 'string'
        ) {
          const senderId = clientUsers.get(ws);
          if (!senderId) return;
          sendToUser(data.recipientId, {
            type: 'typing',
            chatId: data.chatId,
            senderId,
            isTyping: Boolean(data.isTyping),
          });
        } else if (
          data.type &&
          CALL_SIGNAL_TYPES.has(data.type) &&
          typeof data.recipientId === 'string' &&
          typeof data.callId === 'string'
        ) {
          const senderId = clientUsers.get(ws);
          if (!senderId) return;
          const delivered = sendToUser(data.recipientId, {
            ...data,
            senderId,
          });
          if (!delivered && data.type === 'call:offer') {
            ws.send(
              JSON.stringify({
                type: 'call:unavailable',
                callId: data.callId,
                recipientId: data.recipientId,
                reason: 'offline',
              })
            );
          }
        }
      } catch {
        // Ignore malformed WebSocket frames
      }
    });

    ws.on('close', () => {
      const uid = clientUsers.get(ws);
      if (uid) {
        clientUsers.delete(ws);
        const set = userSockets.get(uid);
        if (set) {
          set.delete(ws);
          if (set.size === 0) {
            userSockets.delete(uid);
          }
        }
        broadcastPresence();
      }
    });
  });

  server.on('upgrade', (req, socket, head) => {
    const reqPath = (req.url || '').split('?')[0];
    if (reqPath === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    }
  });

  // Vite dev middleware or production static assets
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server },
        allowedHosts: true,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Probashi Media server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Probashi Media server:', err);
  process.exit(1);
});
