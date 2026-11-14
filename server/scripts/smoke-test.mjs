// End-to-end check of the lobby server with two simulated clients.
// Usage: node scripts/smoke-test.mjs [baseUrl]   (default http://127.0.0.1:8787)
const base = process.argv[2] ?? 'http://127.0.0.1:8787';
const wsBase = base.replace(/^http/, 'ws');
const results = [];
const check = (name, ok, extra = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
};

function client(code, name, livery) {
  const ws = new WebSocket(`${wsBase}/api/lobbies/${code}/ws`);
  const inbox = [];
  const waiters = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    inbox.push(msg);
    for (const w of [...waiters]) if (w.pred(msg)) {
      waiters.splice(waiters.indexOf(w), 1);
      w.resolve(msg);
    }
  };
  const opened = new Promise((r) => (ws.onopen = r));
  return {
    ws,
    inbox,
    async hello() {
      await opened;
      ws.send(JSON.stringify({ t: 'hello', v: 3, name, livery, car: name === 'Alice' ? 'aurion' : 'nope' }));
    },
    send: (m) => ws.send(JSON.stringify(m)),
    wait(pred, ms = 3000) {
      const hit = inbox.find(pred);
      if (hit) return Promise.resolve(hit);
      return new Promise((resolve, reject) => {
        const w = { pred, resolve };
        waiters.push(w);
        setTimeout(() => reject(new Error('timeout')), ms);
      });
    },
  };
}

const health = await (await fetch(`${base}/api/health`)).json();
check('health', health.ok === true);

const { code } = await (await fetch(`${base}/api/lobbies`, { method: 'POST', body: JSON.stringify({ name: 'Smoke Test', public: true }) })).json();
check('create lobby', /^[A-Z0-9]{5}$/.test(code), code);

const a = client(code, 'Alice', 'aurora');
await a.hello();
const wa = await a.wait((m) => m.t === 'welcome');
check('host welcome', wa.lobby.hostId === wa.id, wa.id);

const b = client(code, 'Bob<script>', 'solaris');
await b.hello();
const wb = await b.wait((m) => m.t === 'welcome');
check('second player joins', wb.lobby.players.length === 2 && wb.lobby.hostId === wa.id);
check('name sanitised', wb.lobby.players.find((p) => p.id === wb.id).name === 'Bobscript');

const list = await (await fetch(`${base}/api/lobbies`)).json();
check('listed publicly', list.some((l) => l.code === code && l.players === 2));

b.send({ t: 'settings', settings: { laps: 9 } });
a.send({ t: 'settings', settings: { laps: 99, aiCount: 3, handling: 'sim', layoutId: 'nope', tyreWear: 'bogus' } });
const lob = await b.wait((m) => m.t === 'lobby' && m.lobby.settings.aiCount === 3);
check('only host changes settings, values clamped', lob.lobby.settings.laps === 20 && lob.lobby.settings.layoutId === 'kestrel-gp' && lob.lobby.settings.handling === 'sim' && lob.lobby.settings.tyreWear === 'normal');

a.send({ t: 'start' });
const sb = await b.wait((m) => m.t === 'start');
check('race start broadcast', sb.grid.length === 5 && sb.grid.filter((g) => g.kind === 'ai').length === 3, sb.grid.map((g) => g.id).join(','));
check('cars on grid (valid kept, invalid -> vf26)', sb.grid.find((g) => g.id === wa.id).carId === 'aurion' && sb.grid.find((g) => g.id === wb.id).carId === 'vf26');

const pose = [1, 2, 0.1, 50, 0, 0, 1, 100, -1, -1, -1];
a.send({ t: 'pose', poses: [[wa.id, pose], ['ai1', pose], [wb.id, pose]] });
const pb = await b.wait((m) => m.t === 'pose');
check('pose relay (host may move AI, not other players)', pb.poses.length === 2 && !pb.poses.some((p) => p[0] === wb.id));
b.send({ t: 'pose', poses: [['ai1', pose]] });
let leaked = false;
try {
  await a.wait((m) => m.t === 'pose', 500);
  leaked = true;
} catch {
  /* expected: nothing relayed */
}
check('non-host cannot move AI', !leaked);

const c = client(code, 'Late', 'ion');
await c.hello();
const ec = await c.wait((m) => m.t === 'error');
check('join refused mid-race', /in progress/.test(ec.message));

a.ws.close();
const left = await b.wait((m) => m.t === 'left');
check('host leaving drops its AI', left.ids.includes(wa.id) && left.ids.includes('ai1'));
const newHost = await b.wait((m) => m.t === 'lobby' && m.lobby.hostId === wb.id);
check('host migrates', !!newHost);

b.ws.close();
await new Promise((r) => setTimeout(r, 300));
const list2 = await (await fetch(`${base}/api/lobbies`)).json();
check('empty lobby unlisted', !list2.some((l) => l.code === code));

const missing = client('ZZZZZ', 'X', 'ion');
const closed = await new Promise((r) => {
  missing.ws.onerror = () => r(true);
  missing.ws.onclose = () => r(true);
  setTimeout(() => r(false), 3000);
});
check('unknown code rejected', closed);

const failed = results.filter((r) => !r).length;
console.log(failed ? `\n${failed} check(s) failed` : `\nAll ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
