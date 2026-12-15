// Serve one validated document in the installed editor. Never serve the input HTML.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { readBoardFile } from './scripts/src/board-file.mjs';
import { packageHtmlWithDocument } from './scripts/src/storage/file-packer.mjs';

function preview(file) {
  const doc = readBoardFile(readFileSync(file, 'utf8'));
  const editor = readFileSync(new URL('./sabura.html', import.meta.url), 'utf8');
  const packed = packageHtmlWithDocument(editor, doc);
  if (!packed.success) throw new Error(packed.error);

  const route = '/' + randomUUID();
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    if (req.headers.host !== '127.0.0.1:' + server.address().port || req.url !== route) {
      res.writeHead(404).end();
    } else if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    } else {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(packed.html);
    }
  });
  server.on('error', fail);
  server.listen(0, '127.0.0.1', () => {
    console.log('http://127.0.0.1:' + server.address().port + route);
  });
  // Bound abandoned previews too. The loaded tab remains self-contained.
  const stop = () => {
    server.close();
    server.closeAllConnections();
  };
  setTimeout(stop, 60 * 60 * 1000).unref();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

function fail(error) {
  console.error(error.message);
  process.exitCode = 1;
}

try {
  if (process.argv.length !== 3) throw new Error('Usage: node preview.mjs <board.html>');
  preview(process.argv[2]);
} catch (error) {
  fail(error);
}
