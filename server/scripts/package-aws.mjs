// Builds server/dist/velocity-server-aws.zip: an AWS Elastic Beanstalk (Node.js
// platform) bundle containing the self-contained server and a package.json.
// Usage: npm run package:aws   (runs build:node first)
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const files = {
  'node-server.cjs': readFileSync(resolve(root, 'dist/node-server.cjs')),
  'package.json': Buffer.from(
    JSON.stringify(
      { name: 'velocity-server', private: true, version: '1.0.0', scripts: { start: 'node node-server.cjs' }, engines: { node: '>=20' } },
      null,
      2,
    ),
  ),
  // Elastic Beanstalk's nginx: replace the default location block so WebSocket
  // upgrades pass through and idle race connections are not cut after 60 s.
  '.platform/nginx/conf.d/elasticbeanstalk/00_application.conf': Buffer.from(
    [
      'location / {',
      '    proxy_pass          http://127.0.0.1:8080;',
      '    proxy_http_version  1.1;',
      '    proxy_set_header    Upgrade $http_upgrade;',
      '    proxy_set_header    Connection "upgrade";',
      '    proxy_set_header    Host $host;',
      '    proxy_set_header    X-Real-IP $remote_addr;',
      '    proxy_set_header    X-Forwarded-For $proxy_add_x_forwarded_for;',
      '    proxy_read_timeout  3600s;',
      '    proxy_send_timeout  3600s;',
      '}',
      '',
    ].join('\n'),
  ),
};

// --- minimal ZIP writer (stored, no compression) ---
const table = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const local = [];
const central = [];
let offset = 0;
for (const [name, data] of Object.entries(files)) {
  const nameBuf = Buffer.from(name);
  const crc = crc32(data);
  const h = Buffer.alloc(30);
  h.writeUInt32LE(0x04034b50, 0);
  h.writeUInt16LE(20, 4);
  h.writeUInt16LE(0, 6);
  h.writeUInt16LE(0, 8);
  h.writeUInt32LE(0, 10);
  h.writeUInt32LE(crc, 14);
  h.writeUInt32LE(data.length, 18);
  h.writeUInt32LE(data.length, 22);
  h.writeUInt16LE(nameBuf.length, 26);
  h.writeUInt16LE(0, 28);
  local.push(h, nameBuf, data);
  const c = Buffer.alloc(46);
  c.writeUInt32LE(0x02014b50, 0);
  c.writeUInt16LE(20, 4);
  c.writeUInt16LE(20, 6);
  c.writeUInt32LE(0, 8);
  c.writeUInt32LE(0, 12);
  c.writeUInt32LE(crc, 16);
  c.writeUInt32LE(data.length, 20);
  c.writeUInt32LE(data.length, 24);
  c.writeUInt16LE(nameBuf.length, 28);
  c.writeUInt32LE(0, 30);
  c.writeUInt32LE(0, 34);
  c.writeUInt32LE(0, 38);
  c.writeUInt32LE(offset, 42);
  central.push(c, nameBuf);
  offset += 30 + nameBuf.length + data.length;
}
const centralBuf = Buffer.concat(central);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(Object.keys(files).length, 8);
end.writeUInt16LE(Object.keys(files).length, 10);
end.writeUInt32LE(centralBuf.length, 12);
end.writeUInt32LE(offset, 16);
const out = resolve(root, 'dist/velocity-server-aws.zip');
writeFileSync(out, Buffer.concat([...local, centralBuf, end]));
console.log(`Wrote ${out}`);
