// Read-only: compares the security rules live in Firebase with firestore.rules in this repository, and prints
// the lines that differ. Rules aren't secret (this repository is public), and nothing is changed.
import { initializeApp, cert } from 'firebase-admin/app';
import { readFileSync } from 'node:fs';
setTimeout(() => { console.log('Gave up after 3 minutes.'); process.exit(1); }, 180000).unref();
const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}'); if (!sa.project_id) { console.log('No secret'); process.exit(0); }
const app = initializeApp({ credential: cert(sa) });
const { access_token } = await app.options.credential.getAccessToken();
const api = async u => { const r = await fetch('https://firebaserules.googleapis.com/v1/' + u, { headers: { Authorization: 'Bearer ' + access_token } }); const j = await r.json(); if (!r.ok) throw new Error(r.status + ' ' + JSON.stringify(j).slice(0, 300)); return j; };
const rel = await api(`projects/${sa.project_id}/releases/cloud.firestore`);
const rs = await api(rel.rulesetName);
const live = rs.source.files.map(f => f.content).join('\n'); const repo = readFileSync('../firestore.rules', 'utf8');
const norm = t => t.split('\n').map(l => l.trimEnd()).filter(l => l.trim());
const L = norm(live), Rp = norm(repo);
console.log(`Live rules published ${rel.updateTime}. ${L.length} lines live, ${Rp.length} in the repo. Same: ${L.join('\n') === Rp.join('\n') ? 'YES' : 'NO'}`);
const inLive = new Set(L), inRepo = new Set(Rp);
Rp.filter(l => !inLive.has(l)).forEach(l => console.log('ONLY IN REPO: ' + l));
L.filter(l => !inRepo.has(l)).forEach(l => console.log('ONLY LIVE:    ' + l));
process.exit(0);
