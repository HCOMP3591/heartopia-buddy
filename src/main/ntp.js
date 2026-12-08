'use strict';
// Minimal SNTP client: how far this PC's clock is from internet time, so ensemble players start together.
const dgram = require('dgram');
const NTP_EPOCH = 2208988800; // seconds between 1900 and 1970

function readTimestamp(buf, at) {
  const sec = buf.readUInt32BE(at), frac = buf.readUInt32BE(at + 4);
  return (sec - NTP_EPOCH) * 1000 + (frac * 1000) / 2 ** 32;
}

// offset = ((t1 - t0) + (t2 - t3)) / 2, the standard NTP formula.
function offsetFrom(t0, t1, t2, t3) {
  return { offsetMs: ((t1 - t0) + (t2 - t3)) / 2, rttMs: (t3 - t0) - (t2 - t1) };
}

function queryOnce(host, timeoutMs = 1500, now = () => Date.now()) {
  return new Promise((resolve) => {
    const sock = dgram.createSocket('udp4');
    const req = Buffer.alloc(48); req[0] = 0x1b; // LI 0, version 3, client mode
    let t0 = 0, done = false;
    const finish = (v) => { if (done) return; done = true; clearTimeout(timer); try { sock.close(); } catch { /* closed */ } resolve(v); };
    const timer = setTimeout(() => finish(null), timeoutMs);
    sock.on('error', () => finish(null));
    sock.on('message', (msg) => {
      const t3 = now();
      if (msg.length < 48) return finish(null);
      finish({ host, ...offsetFrom(t0, readTimestamp(msg, 32), readTimestamp(msg, 40), t3) });
    });
    t0 = now();
    sock.send(req, 123, host, (err) => { if (err) finish(null); });
  });
}

// Ask a few servers a few times and keep the answer with the shortest round trip.
async function syncClock(hosts = ['time.windows.com', 'pool.ntp.org', 'time.google.com'], tries = 3) {
  const results = [];
  for (const host of hosts) {
    for (let i = 0; i < tries; i++) { const r = await queryOnce(host); if (r) results.push(r); }
    if (results.length >= tries) break;
  }
  if (!results.length) return null;
  results.sort((a, b) => a.rttMs - b.rttMs);
  return { offsetMs: Math.round(results[0].offsetMs), rttMs: Math.round(results[0].rttMs), host: results[0].host };
}

module.exports = { syncClock, offsetFrom, readTimestamp };
