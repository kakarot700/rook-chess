import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname } from 'node:path';
const root = 'dist/client';
const mime = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.wasm':'application/wasm','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json','.woff2':'font/woff2','.json':'application/json'};
const defaults = { theme: 'green', pieces: 'classic', sound: true, confirmMoves: false, coordinates: true };
const server = http.createServer(async (req,res)=>{
  try {
    let p = decodeURIComponent(new URL(req.url,'http://x').pathname);
    if (p === '/' ) p = '/index.html';
    const file = join(root, p);
    const st = await stat(file).catch(()=>null);
    if (!st || !st.isFile()) {
      if (req.url.startsWith('/api/')) {
        // Valid guest-shaped JSON so the built app boots clean in the static proof.
        let body = {};
        if (p.startsWith('/api/session')) body = { name: 'Guest', signedIn: false, authEnabled: false, realtime: false, ratings: null };
        else if (p.startsWith('/api/language')) body = { choice: 'auto', stored: false, signedIn: false };
        else if (p.startsWith('/api/moderation/me')) body = { moderator: false, bootstrapOpen: false };
        else if (p.startsWith('/api/settings')) body = { settings: defaults, defaults };
        else if (p.startsWith('/api/bots')) body = { bots: [], tiers: [], engine: { source: 'stockfish', detail: 'static proof' } };
        else if (p.startsWith('/api/games')) body = [];
        res.writeHead(200, {'Content-Type':'application/json', 'Cache-Control':'no-store'}); return res.end(JSON.stringify(body));
      }
      const html = await readFile(join(root,'index.html')); res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'}); return res.end(html);
    }
    const buf = await readFile(file);
    const type = mime[extname(file)] || 'application/octet-stream';
    // long cache for hashed assets + engine (production workers tag is in the reply; headers here only prove browser cache use)
    res.writeHead(200, {'Content-Type': type, 'Cache-Control': 'public, max-age=31536000, immutable'});
    res.end(buf);
  } catch(e){ res.writeHead(500); res.end(String(e)); }
});
const port = Number(process.env.STAGEF_PORT || 4174);
server.listen(port, '0.0.0.0', ()=>console.log('stagef static on ' + port));
