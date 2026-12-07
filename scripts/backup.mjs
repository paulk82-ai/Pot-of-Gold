// Nightly backup of Pot of Gold, run by .github/workflows/backup.yml at 3am.
// 1. Everything except card photos and phone tokens goes into Firestore as backups/{date}: the data as JSON (Firestore
//    timestamps written as {"__ts": milliseconds}), split into parts under backups/{date}/parts so no document is too big.
//    Organisers can read these in the app (More → Backups) to compare a round and put cards back. The last 30 are kept.
// 2. A full copy, card photos included, is encrypted (AES-256-GCM, key made from the service account key, which is
//    already secret) and kept as a GitHub Actions artifact for 30 days, in case Firebase itself loses data.
//    scripts/backup-decrypt.mjs opens it. The repository is public, so logs show counts only.
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

setTimeout(() => { console.log('Gave up after 8 minutes.'); process.exit(1); }, 8 * 60 * 1000).unref();
process.on('unhandledRejection', e => { console.log('Failed: ' + ((e && e.message) || e)); process.exit(1); });
const sa = (() => { try { return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}'); } catch (_) { return {}; } })();
if (!sa.project_id) { console.log('No FIREBASE_SERVICE_ACCOUNT secret, so no backup.'); process.exit(0); }
initializeApp({ credential: cert(sa) });
const db = getFirestore();
const KEEP = 30; const PART = 300000;   // characters: well under Firestore's 1 MB a document, even for non-English names

const enc = v => {
  if (v instanceof Timestamp) return { __ts: v.toMillis() };
  if (Array.isArray(v)) return v.map(enc);
  if (v && typeof v === 'object' && v.constructor === Object) { const o = {}; for (const k of Object.keys(v)) o[k] = enc(v[k]); return o; }
  if (v && typeof v === 'object' && typeof v.toMillis === 'function') return { __ts: v.toMillis() };
  return v;
};
const docs = {}, photos = {};
const take = (snap, into) => snap.docs.forEach(d => { into[d.ref.path] = enc(d.data()); });
for (const name of ['config', 'golfers', 'members', 'requests']) take(await db.collection(name).get(), docs);
const comps = await db.collection('comps').get(); take(comps, docs);
for (const c of comps.docs) {
  for (const sub of ['entries', 'cards', 'twos']) take(await c.ref.collection(sub).get(), docs);
  take(await c.ref.collection('photos').get(), photos);
}
const now = new Date(); const at = now.getTime(); const id = now.toISOString().slice(0, 10);
const json = JSON.stringify({ v: 1, at, docs });
const parts = []; for (let i = 0; i < json.length;) { let j = Math.min(json.length, i + PART); const cc = json.charCodeAt(j - 1); if (j < json.length && cc >= 0xD800 && cc <= 0xDBFF) j--; parts.push(json.slice(i, j)); i = j; }

// Write the parts first and the summary last, so a backup only shows in the app once it's complete.
const ref = db.doc(`backups/${id}`);
const old = await ref.collection('parts').get(); for (const d of old.docs) await d.ref.delete();
for (const [i, t] of parts.entries()) await ref.collection('parts').doc(String(i).padStart(3, '0')).set({ i, json: t });
await ref.set({ at, date: id, docs: Object.keys(docs).length, parts: parts.length, bytes: json.length, photos: Object.keys(photos).length });

// Keep the last 30 nights.
const all = await db.collection('backups').orderBy('date', 'desc').get(); let removed = 0;
for (const d of all.docs.slice(KEEP)) { const ps = await d.ref.collection('parts').get(); for (const p of ps.docs) await p.ref.delete(); await d.ref.delete(); removed++; }

// The locked copy, photos included, for the workflow to keep as an artifact.
const key = createHash('sha256').update('pot-of-gold-backup:' + sa.private_key).digest();
const iv = randomBytes(12); const ci = createCipheriv('aes-256-gcm', key, iv);
const body = Buffer.concat([ci.update(gzipSync(JSON.stringify({ v: 1, at, docs, photos }))), ci.final()]);
mkdirSync('out', { recursive: true });
writeFileSync(`out/pot-of-gold-${id}.bin`, Buffer.concat([Buffer.from('POG1'), iv, ci.getAuthTag(), body]));

console.log(`Backup ${id}: ${Object.keys(docs).length} records in ${parts.length} part${parts.length === 1 ? '' : 's'} (${Math.round(json.length / 1024)} KB), ${Object.keys(photos).length} photos in the locked copy (${Math.round(body.length / 1024)} KB), ${removed} old backup${removed === 1 ? '' : 's'} removed.`);
process.exit(0);
