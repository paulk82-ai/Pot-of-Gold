// Read-only: recomputes each open month's round boards from the raw cards, on its own (not the app's code), and checks
// every tie: total points, then the last half, third, sixth of the holes and the last hole. Prints positions and
// points only, no names (this repository's logs are public). Changes nothing.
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
const segs = n => [Math.ceil(n / 2), Math.round(n / 3), Math.round(n / 6), 1].filter(k => k > 0);
for (const cs of (await db.collection('comps').where('status', '==', 'open').get()).docs) {
  const c = cs.data(); if (c.test) continue;
  const ents = new Set((await cs.ref.collection('entries').get()).docs.map(d => d.id));
  const cards = (await cs.ref.collection('cards').get()).docs.map(d => d.data());
  for (const r of c.rounds || []) {
    const holes = (Array.isArray(r.holes) && r.holes.length ? r.holes : c.holes).map(Number); const tee = r.tee || c.tee || 'white'; const allow = isFinite(r.allowance) ? r.allowance : isFinite(c.allowance) ? c.allowance : 95;
    const rows = cards.filter(k => Number(k.round) === r.n && ents.has(k.golferId)).map(k => {
      const g = golfers[k.golferId] || {}; const L = g.gender === 'L'; const par = L ? course.parL : course.parM, si = L ? course.siL : course.siM;
      const hi = k.hi != null && isFinite(k.hi) ? Number(k.hi) : (g.hcp ?? g.hi ?? null); const t = L ? RED : (TEES[tee] || TEES.white);
      const shots = k.shots != null && k.shots !== '' && isFinite(k.shots) ? Number(k.shots) : hi == null ? 0 : Math.round((hi * t.slope / 113 + (t.cr - t.par)) * allow / 100 * holes.length / 18);
      const alloc = {}; const ranked = [...holes].sort((a, b) => si[a - 1] - si[b - 1]); const tt = Math.abs(shots), base = Math.floor(tt / holes.length), extra = tt % holes.length, sign = shots >= 0 ? 1 : -1;
      (sign > 0 ? ranked : ranked.slice().reverse()).forEach((h, i) => { alloc[h] = sign * (base + (i < extra ? 1 : 0)); });
      const pts = holes.map(h => { const v = (k.scores || {})[h]; if (v === 'P') return 0; if (!(typeof v === 'number' && v > 0)) return null; return Math.max(0, 2 + par[h - 1] - (v - (alloc[h] || 0))); });
      const complete = pts.every(x => x !== null); const marked = (k.signed === true || k.approved === true) && String(k.marker || '').trim();
      const photo = !!(k.photoAt || k.photoOk); const valid = complete && marked && photo && !k.twosOnly;
      const keys = [pts.reduce((a, b) => a + (b || 0), 0)].concat(segs(holes.length).map(n => pts.slice(-n).reduce((a, b) => a + (b || 0), 0)));
      return { valid, keys, shots, pts, gross: holes.map(h => (k.scores || {})[h]), holes };
    }).filter(x => x.valid).sort((a, b) => { for (let i = 0; i < a.keys.length; i++) if (a.keys[i] !== b.keys[i]) return b.keys[i] - a.keys[i]; return 0; });
    if (!rows.length) continue;
    const labels = ['Total'].concat(segs(holes.length).map(n => n === 1 ? 'last hole' : `last ${n}`));
    console.log(`\n${c.name} · round ${r.n} · ${holes.length} holes (last holes = ${holes.slice(-segs(holes.length)[0]).join(',')}) · ${rows.length} counting cards`);
    rows.forEach((x, i) => console.log(`  ${i + 1}. ${x.keys[0]} pts   [${labels.slice(1).map((l, j) => `${l}: ${x.keys[j + 1]}`).join(' · ')}]   shots ${x.shots}`));
    const byTot = {}; rows.forEach((x, i) => (byTot[x.keys[0]] = byTot[x.keys[0]] || []).push(i + 1));
    Object.entries(byTot).filter(([, v]) => v.length > 1).forEach(([t, v]) => {
      const grp = v.map(p => rows[p - 1]); let msg = `  TIE on ${t} pts (positions ${v.join(', ')}): `;
      for (let i = 1; i < labels.length; i++) { const vals = grp.map(x => x.keys[i]); if (new Set(vals).size > 1) { msg += `decided on ${labels[i]} (${vals.join(' v ')})`; break; } if (i === labels.length - 1) msg += 'still level after every step: shared'; }
      console.log(msg);
      v.forEach(p => { const x = rows[p - 1]; console.log(`     pos ${p}: hole ${x.holes.map((h, i) => `${h}:${x.gross[i]}/${x.pts[i]}`).join(' ')}  (strokes/points)`); }); });
  }
}
process.exit(0);
