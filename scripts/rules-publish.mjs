// Publishes firestore.rules from this repository as the live Firestore security rules (the same as pasting them into
// the Firebase console and tapping Publish). Run by hand from .github/workflows/rules-publish.yml. Rules aren't secret.
import { initializeApp, cert } from 'firebase-admin/app';
import { readFileSync } from 'node:fs';
setTimeout(() => { console.log('Gave up after 3 minutes.'); process.exit(1); }, 180000).unref();
const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}'); if (!sa.project_id) { console.log('No secret'); process.exit(0); }
const app = initializeApp({ credential: cert(sa) });
const { access_token } = await app.options.credential.getAccessToken();
const api = async (method, u, body) => { const r = await fetch('https://firebaserules.googleapis.com/v1/' + u, { method, headers: { Authorization: 'Bearer ' + access_token, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json(); if (!r.ok) throw new Error(r.status + ' ' + JSON.stringify(j).slice(0, 400)); return j; };
const P = `projects/${sa.project_id}`;
const rs = await api('POST', `${P}/rulesets`, { source: { files: [{ name: 'firestore.rules', content: readFileSync('../firestore.rules', 'utf8') }] } });
const rel = await api('PATCH', `${P}/releases/cloud.firestore`, { release: { name: `${P}/releases/cloud.firestore`, rulesetName: rs.name } });
console.log(`Published: ${rel.rulesetName} at ${rel.updateTime}`);
process.exit(0);
