import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { GoogleGenAI } from '@google/genai';

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '100mb' }));
  app.use(express.raw({ type: 'application/octet-stream', limit: '500mb' }));

  // In-memory stream room signaling and media relay hub
  interface StreamRoom {
    code: string;
    offerToken: string;
    answerToken: string | null;
    meta: {
      name: string;
      size: number;
      type: string;
      duration: number;
      time: number;
    };
    chunks: Buffer[];
    totalBytes: number;
    isComplete: boolean;
    createdAt: number;
  }

  const rooms = new Map<string, StreamRoom>();

  // Cleanup rooms older than 1 hour
  setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms.entries()) {
      if (now - room.createdAt > 3600 * 1000) {
        rooms.delete(code);
      }
    }
  }, 10 * 60 * 1000);

  // 1. Create or register room
  app.post('/api/stream/room', (req, res) => {
    const { code, offerToken, meta } = req.body;
    if (!code) return res.status(400).json({ error: 'Code is required' });

    rooms.set(code, {
      code,
      offerToken: offerToken || '',
      answerToken: null,
      meta: meta || { name: 'Stream Video', size: 0, type: 'video/mp4', duration: 0, time: 0 },
      chunks: [],
      totalBytes: 0,
      isComplete: false,
      createdAt: Date.now()
    });

    res.json({ success: true, code });
  });

  // 2. Get room details (Receiver gets offer by 6-digit code)
  app.get('/api/stream/room/:code', (req, res) => {
    const code = req.params.code.replace(/[-\s]/g, '');
    const room = rooms.get(code);
    if (!room) return res.status(404).json({ error: 'Room not found or expired' });

    res.json({
      code: room.code,
      offerToken: room.offerToken,
      answerToken: room.answerToken,
      meta: room.meta,
      hasVideo: room.chunks.length > 0 || room.isComplete
    });
  });

  // 3. Post answer from Receiver
  app.post('/api/stream/room/:code/answer', (req, res) => {
    const code = req.params.code.replace(/[-\s]/g, '');
    const room = rooms.get(code);
    if (!room) return res.status(404).json({ error: 'Room not found' });

    room.answerToken = req.body.answerToken;
    res.json({ success: true });
  });

  // 4. Poll answer from Sender
  app.get('/api/stream/room/:code/answer', (req, res) => {
    const code = req.params.code.replace(/[-\s]/g, '');
    const room = rooms.get(code);
    if (!room) return res.status(404).json({ error: 'Room not found' });

    res.json({ answerToken: room.answerToken });
  });

  // 5. Binary chunk stream upload
  app.post('/api/stream/room/:code/chunk', (req, res) => {
    const code = req.params.code.replace(/[-\s]/g, '');
    const room = rooms.get(code);
    if (!room) return res.status(404).json({ error: 'Room not found' });

    if (Buffer.isBuffer(req.body)) {
      room.chunks.push(req.body);
      room.totalBytes += req.body.length;
    }
    if (req.query.complete === 'true') {
      room.isComplete = true;
    }
    res.json({ success: true, totalBytes: room.totalBytes, isComplete: room.isComplete });
  });

  // 6. Direct HTTP Video Streaming endpoint (supports Range requests for flawless seeking and native audio/video playback)
  app.get('/api/stream/video/:code', (req, res) => {
    const code = req.params.code.replace(/[-\s]/g, '');
    const room = rooms.get(code);
    if (!room || room.chunks.length === 0) {
      return res.status(404).send('Stream media not ready yet');
    }

    const fullBuffer = Buffer.concat(room.chunks);
    const total = fullBuffer.length;
    const mime = room.meta?.type || 'video/mp4';

    const range = req.headers.range;
    if (range) {
      const parts = range.replace(/bytes=/, "").split("-");
      const rawStart = parts[0] ? parseInt(parts[0], 10) : NaN;
      const rawEnd = parts[1] ? parseInt(parts[1], 10) : NaN;
      let start = isNaN(rawStart) ? (isNaN(rawEnd) ? 0 : Math.max(0, total - rawEnd)) : rawStart;
      let end = isNaN(rawStart) ? total - 1 : (isNaN(rawEnd) ? total - 1 : Math.min(total - 1, rawEnd));
      if (isNaN(start) || isNaN(end) || start < 0 || start >= total || start > end) {
        return res.status(416).set('Content-Range', `bytes */${total}`).end();
      }
      const chunksize = (end - start) + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunksize,
        'Content-Type': mime,
      });
      res.end(fullBuffer.subarray(start, end + 1));
    } else {
      res.writeHead(200, {
        'Content-Length': total,
        'Content-Type': mime,
        'Accept-Ranges': 'bytes'
      });
      res.end(fullBuffer);
    }
  });

  // 7. Live AI Auto-Sinhala Subtitle Translation Proxy (Gemini 4 Hydrogen)
  app.post('/api/subtitles/translate', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(503).json({ error: 'Gemini API key is not configured on the server.', code: 'MISSING_API_KEY' });
    }
    const { audioBase64, mimeType, startTime, endTime } = req.body || {};
    if (!audioBase64 || typeof audioBase64 !== 'string') {
      return res.status(400).json({ error: 'Missing audioBase64 payload' });
    }
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
      });
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            { inlineData: { mimeType: mimeType || 'audio/wav', data: audioBase64 } },
            { text: 'Analyze this audio chunk. Transcribe the foreign speech and instantly translate it into natural, authentic movie-style Sinhala conversational subtitles. Return ONLY the translated Sinhala text string without metadata. If there is no speech (only silence, music, or background noise), return NONE.' }
          ]
        }
      });
      const raw = (response.text || '').trim();
      const text = /^none$/i.test(raw) ? '' : raw;
      res.json({ text, startTime, endTime });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Translation failed';
      const status = /403|401|API_KEY_INVALID|PERMISSION_DENIED/i.test(msg) ? 403 : /429|RESOURCE_EXHAUSTED/i.test(msg) ? 429 : 500;
      res.status(status).json({ error: msg });
    }
  });

  // 8. Server-side YouTube stream & audio resolver (CORS-free mirror aggregator)
  app.get('/api/yt/resolve', async (req, res) => {
    const vid = String(req.query.v || '').trim();
    if (!/^[A-Za-z0-9_-]{11}$/.test(vid)) return res.status(400).json({ error: 'Invalid video ID' });
    const mirrors = [
      'https://api.piped.private.coffee',
      'https://pipedapi.ducks.party',
      'https://pipedapi.kavin.rocks',
      'https://pipedapi.leptons.xyz',
      'https://pipedapi.reallyaweso.me'
    ];
    const invMirrors = ['https://inv.nadeko.net', 'https://yewtu.be', 'https://invidious.nerdvpn.de'];
    const rank = (q: string) => { const m = String(q || '').match(/(\d{3,4})p/i); const n = m ? parseInt(m[1], 10) : 0; return n === 480 ? 5 : n === 360 ? 4 : n === 720 ? 3 : n === 1080 ? 2 : n > 0 ? 1 : 0; };
    const fetchJson = async (u: string) => {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 3800);
      try {
        const r = await fetch(u, { signal: ac.signal, headers: { 'User-Agent': 'Mozilla/5.0' } });
        clearTimeout(t);
        return r.ok ? await r.json() : null;
      } catch { clearTimeout(t); return null; }
    };
    const metaP = fetchJson(`https://www.youtube.com/oembed?url=${encodeURIComponent('https://www.youtube.com/watch?v=' + vid)}&format=json`);
    const urls: string[] = [];
    const audioUrls: string[] = [];
    let title = '';
    let artist = '';
    await Promise.allSettled([
      ...mirrors.map(async h => {
        const d: any = await fetchJson(`${h}/streams/${vid}`);
        if (!d) return;
        if (!title && d.title) title = d.title;
        if (!artist && d.uploader) artist = d.uploader;
        (d.videoStreams || []).filter((s: any) => !s.videoOnly && s.url && /mp4|webm/i.test(s.mimeType || '')).sort((a: any, b: any) => rank(b.quality) - rank(a.quality)).forEach((s: any) => urls.push(s.url));
        (d.audioStreams || []).filter((s: any) => s.url && /audio/i.test(s.mimeType || '')).sort((a: any, b: any) => (b.bitrate || 0) - (a.bitrate || 0)).forEach((s: any) => audioUrls.push(s.url));
      }),
      ...invMirrors.map(async h => {
        const d: any = await fetchJson(`${h}/api/v1/videos/${vid}`);
        if (!d) return;
        if (!title && d.title) title = d.title;
        if (!artist && d.author) artist = d.author;
        (d.formatStreams || []).filter((s: any) => s.url && /mp4|webm/i.test(s.type || '')).sort((a: any, b: any) => rank(b.qualityLabel) - rank(a.qualityLabel)).forEach((s: any) => urls.push(s.url));
        (d.adaptiveFormats || []).filter((s: any) => s.url && /^audio\//i.test(s.type || '')).sort((a: any, b: any) => parseInt(b.bitrate || '0', 10) - parseInt(a.bitrate || '0', 10)).forEach((s: any) => audioUrls.push(s.url));
      })
    ]);
    const meta: any = await metaP;
    res.json({
      title: title || meta?.title || `YouTube (${vid})`,
      artist: artist || meta?.author_name || 'YouTube',
      urls: [...new Set(urls)],
      audioUrls: [...new Set(audioUrls)]
    });
  });

  // 9. Share Target / Open With POST fallback (when Service Worker has not claimed client yet)
  app.post('/', express.urlencoded({ extended: false }), (req, res) => {
    const redir = new URL('/', 'http://localhost');
    redir.searchParams.set('shared', 'true');
    for (const k of ['title', 'text', 'url']) {
      const v = req.body?.[k] ?? req.query?.[k];
      if (typeof v === 'string' && v.trim()) redir.searchParams.set(k, v.trim());
    }
    res.redirect(303, redir.pathname + redir.search);
  });

  // Explicit PWA headers for manifest.json, service worker & TWA assetlinks
  app.use((req, res, next) => {
    if (req.path === '/manifest.json') {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
    } else if (req.path === '/sw.js' || req.path === '/public/sw.js') {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Service-Worker-Allowed', '/');
    } else if (req.path === '/.well-known/assetlinks.json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'public, max-age=3600');
    }
    next();
  });

  // Mount Vite middleware in dev or static files in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve('dist')));
    app.get('*', (req, res) => {
      if (
        req.path === '/manifest.json' ||
        req.path === '/sw.js' ||
        req.path.startsWith('/.well-known/') ||
        req.path.startsWith('/api/') ||
        /\.(png|svg|ico|js|json|webmanifest|css|woff2?)$/i.test(req.path)
      ) {
        return res.status(404).end();
      }
      res.sendFile(path.resolve('dist', 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on port ${PORT}`);
  });
}

startServer().catch(err => {
  console.error('Failed to start server:', err);
});
