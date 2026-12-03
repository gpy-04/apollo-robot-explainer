import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

// Local static preview only. The delivered HTML has no server dependency.
const root = path.resolve(import.meta.dirname, '..');
const port = Number(process.env.PORT || 4786);
const server = http.createServer((request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname;
  if (!['/', '/index.html', '/Apollo%E6%9C%BA%E5%99%A8%E4%BA%BA%E6%8E%A2%E7%B4%A2%E5%AE%9E%E9%AA%8C%E5%AE%A4.html'].includes(pathname)) {
    response.writeHead(404); response.end('Not found'); return;
  }
  const file = path.join(root, 'dist/index.html');
  if (!fs.existsSync(file)) {response.writeHead(503);response.end('Run npm run build first.');return;}
  response.writeHead(200, {'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'no-cache'});
  if (request.method === 'HEAD') response.end();
  else fs.createReadStream(file).pipe(response);
});
server.on('error', error => {console.error(error.code === 'EADDRINUSE' ? `Port ${port} is busy. Set PORT to another local port.` : error.message);process.exitCode = 1;});
server.listen(port, '127.0.0.1', () => console.log(`Apollo preview: http://127.0.0.1:${port}`));
