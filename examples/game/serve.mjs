// node examples/game/serve.mjs [port]     a small file server for the demo. Only this computer can reach it, and it only reads this package.
import { createServer } from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wav': 'audio/wav', '.png': 'image/png', '.svg': 'image/svg+xml' };
const HOME = '/examples/game/';

export async function serve({ port = 4173, root = fileURLToPath(new URL('../../', import.meta.url)) } = {}) {
  root = await realpath(root);
  const server = createServer(async (q, a) => {
    const say = (code, text, head = {}) => { a.writeHead(code, { 'content-type': 'text/plain; charset=utf-8', ...head }); a.end(text); };
    if (q.method !== 'GET' && q.method !== 'HEAD') return say(405, 'Only GET');
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(q.headers.host || '')) return say(403, 'Only for this computer');
    try {
      const path = decodeURIComponent(q.url.split(/[?#]/)[0]); if (path === '/') return say(302, '', { location: HOME });
      if (path.includes('\0') || path.split(/[\\/]/).some((p) => p.startsWith('.') || p === 'node_modules')) return say(404, 'Not here');
      let file = await realpath(join(root, path)); if (!file.startsWith(root + sep)) return say(404, 'Not here'); // also after following links
      if ((await stat(file)).isDirectory()) { if (!path.endsWith('/')) return say(302, '', { location: `${path.replace(/^\/+/, '/')}/` }); file = join(file, 'index.html'); }
      const data = await readFile(file); a.writeHead(200, { 'content-type': `${TYPE[extname(file)] || 'application/octet-stream'}${/html|css|java|json/.test(TYPE[extname(file)]) ? '; charset=utf-8' : ''}`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); a.end(q.method === 'HEAD' ? undefined : data);
    } catch { say(404, 'Not here'); }
  });
  await new Promise((yes, no) => { server.once('error', no); server.listen(port, '127.0.0.1', yes); });
  return { url: `http://127.0.0.1:${server.address().port}${HOME}`, origin: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((done) => { server.close(done); server.closeAllConnections(); }) };
}

if (process.argv[1] && (await realpath(process.argv[1])) === fileURLToPath(import.meta.url)) {
  const wanted = Number(process.argv[2] || process.env.PORT) || 4173;
  const s = await serve({ port: wanted }).catch((e) => { if (e.code !== 'EADDRINUSE') throw e; return serve({ port: 0 }); });
  console.log(`Night Shift: ${s.url}\nCtrl+C stops it.`);
}
