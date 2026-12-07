// Read-only, one-off: for a finished month (MONTH, e.g. "November"), each golfer's Stableford points in every counting
// round, best round, nett birdies (holes scoring 3+ points) and nett eagles (4+). For trying out new prize ideas.
// No names in the logs (this repository is public): each golfer shows as a short hash of their name. Changes nothing.
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
setTimeout(() => { console.log('Gave up after 3 minutes.'); process.exit(1); }, 180000).unref();
initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) }); const db = getFirestore();
const COURSE = { parM:[5,4,4,3,4,5,3,4,4,4,5,4,3,4,4,5,3,4], siM:[14,3,8,11,9,7,12,5,6,1,15,13,17,18,10,4,16,2], parL:[5,4,4,3,4,5,3,4,4,5,5,4,3,4,4,5,3,4], siL:[9,1,13,17,7,5,15,3,11,8,10,12,14,18,6,2,16,4] };
const TEES = { white:{cr:71.0, slope:126, par:72}, blue:{cr:72.3, slope:130, par:72}, black:{cr:74.2, slope:132, par:72}, red:{cr:67.9, slope:119, par:72} }; const RED = {cr:72.0, slope:124, par:73};
const settings = (await db.doc('config/settings').get()).data() || {}; const sc = settings.course || {};
const ok = (a, d) => Array.isArray(a) && a.length === 18 ? a.map(Number) : d;
const course = { parM: ok(sc.parM, COURSE.parM), siM: ok(sc.siM, COURSE.siM), parL: ok(sc.parL, COURSE.parL), siL: ok(sc.siL, COURSE.siL) };
const golfers = Object.fromEntries((await db.collection('golfers').get()).docs.map(d => [d.id, d.data()]));

import { createHash } from 'node:crypto';
const tag = n => createHash('sha256').update(String(n || '').toLowerCase().replace(/[^a-z]/g, '')).digest('hex').slice(0, 6);
const want = String(process.env.MONTH || 'November').toLowerCase();
for (const cs of (await db.collection('comps').get()).docs) {
  const c = cs.data(); if (c.test || !String(c.name || '').toLowerCase().includes(want)) continue;
  const ents = new Set((await cs.ref.collection('entries').get()).docs.map(d => d.id));
  const cards = (await cs.ref.collection('cards').get()).docs.map(d => d.data());
  const per = {};
  for (const r of c.rounds || []) {
    const holes = (Array.isArray(r.holes) && r.holes.length ? r.holes : c.holes).map(Number); const tee = r.tee || c.tee || 'white'; const allow = isFinite(r.allowance) ? r.allowance : isFinite(c.allowance) ? c.allowance : 95;
    cards.filter(k => Number(k.round) === r.n && ents.has(k.golferId)).forEach(k => {
      const g = golfers[k.golferId] || {}; const L = g.gender === 'L'; const par = L ? course.parL : course.parM, si = L ? course.siL : course.siM;
      const hi = k.hi != null && isFinite(k.hi) ? Number(k.hi) : (g.hcp ?? g.hi ?? null); const t = L ? RED : (TEES[tee] || TEES.white);
      const shots = k.shots != null && k.shots !== '' && isFinite(k.shots) ? Number(k.shots) : hi == null ? 0 : Math.round((hi * t.slope / 113 + (t.cr - t.par)) * allow / 100 * holes.length / 18);
      const alloc = {}; const ranked = [...holes].sort((a, b) => si[a - 1] - si[b - 1]); const tt = Math.abs(shots), base = Math.floor(tt / holes.length), extra = tt % holes.length, sign = shots >= 0 ? 1 : -1;
      (sign > 0 ? ranked : ranked.slice().reverse()).forEach((h, i) => { alloc[h] = sign * (base + (i < extra ? 1 : 0)); });
      const pts = holes.map(h => { const v = (k.scores || {})[h]; if (v === 'P') return 0; if (!(typeof v === 'number' && v > 0)) return null; return Math.max(0, 2 + par[h - 1] - (v - (alloc[h] || 0))); });
      const complete = pts.every(x => x !== null); const marked = (k.signed === true || k.approved === true) && String(k.marker || '').trim();
      const photo = !!(k.photoAt || k.photoOk); if (!(complete && marked && photo && !k.twosOnly)) return;
      const o = per[k.golferId] = per[k.golferId] || { tag: tag(g.name), rounds: [], bird: 0, eagle: 0, grossBird: 0 };
      const tot = pts.reduce((a, b) => a + b, 0); const back = [Math.ceil(holes.length / 2), Math.round(holes.length / 3), Math.round(holes.length / 6), 1].map(n => pts.slice(-n).reduce((a, b) => a + b, 0));
      o.rounds.push({ n: r.n, tot, back, holes: holes.length });
      pts.forEach((p, i) => { if (p >= 3) o.bird++; if (p >= 4) o.eagle++; const v = (k.scores || {})[holes[i]]; if (typeof v === 'number' && v < par[holes[i] - 1]) o.grossBird++; });
    });
  }
  const pot = ents.size * (Number(c.fee) || 10);
  console.log(`\n${c.name}: ${ents.size} entries, status ${c.status}, ${Object.keys(per).length} golfers with counting cards`);
  Object.values(per).sort((a, b) => Math.max(...b.rounds.map(x => x.tot)) - Math.max(...a.rounds.map(x => x.tot))).forEach(o => {
    const best = o.rounds.slice().sort((a, b) => b.tot - a.tot || b.back.join() .localeCompare(a.back.join()))[0];
    console.log(`  ${o.tag}  rounds ${o.rounds.map(x => `R${x.n}:${x.tot}`).join(' ')}  best ${best.tot} (R${best.n}, back ${best.back.join('/')})  nett birdies ${o.bird}  nett eagles ${o.eagle}  gross birdies ${o.grossBird}`); });
}
process.exit(0);
