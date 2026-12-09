// Round results to golfers' phones, through Firebase Cloud Messaging.
// When the organiser closes a round, the app writes each golfer's result into the month (comps/{id}.resultsPush[round]):
// a message for everyone in the month (where they finished, or the winner if they didn't play) and one for anyone else.
// Run by .github/workflows/results.yml every 15 minutes; each round is sent once (pushLog/results_{comp}_{round}).
// The same job also sends organiser announcements from the Chat tab (messages with kind 'announce' that aren't marked pushed yet),
// and posts each round's results into the Chat tab (messages/result_{comp}_{round}).
// Notifications are on for everyone in the league (no opt-out in the app). Logs show counts only: the repository is public.
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

setTimeout(() => { console.log('Gave up after 4 minutes.'); process.exit(1); }, 4 * 60 * 1000).unref();
process.on('unhandledRejection', e => { console.log('Failed: ' + ((e && e.message) || e)); process.exit(1); });
const sa = (() => { try { return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}'); } catch (_) { return {}; } })();
if (!sa.project_id) { console.log('No FIREBASE_SERVICE_ACCOUNT secret yet, so nothing was sent.'); process.exit(0); }
initializeApp({ credential: cert(sa) });
const db = getFirestore(); const fcm = getMessaging();
const APP = process.env.APP_URL || 'https://paulk82-ai.github.io/Pot-of-Gold/';
const FRESH = 36 * 3600e3;   // only rounds closed in the last day and a half

const compsSnap = await db.collection('comps').get();
const due = [];
for (const cs of compsSnap.docs) { const c = cs.data(); if (c.test || !c.resultsPush) continue;
  for (const [n, r] of Object.entries(c.resultsPush)) { if (!r || !r.at || Date.now() - Number(r.at) > FRESH) continue;
    const log = db.doc(`pushLog/results_${cs.id}_${n}`); if ((await log.get()).exists) continue; due.push({ cid: cs.id, n, r, log }); } }
// Organiser announcements from the Chat tab that haven't been sent to phones yet.
const annSnap = await db.collection('messages').where('kind', '==', 'announce').get();
const anns = annSnap.docs.filter(d => { const m = d.data(); return m && !m.pushed && m.text && Date.now() - Number(m.at || 0) < FRESH; });
if (!due.length && !anns.length) { console.log('No new round results or announcements to send.'); process.exit(0); }

const pushSnap = await db.collection('push').get();
const byGolfer = new Map();
pushSnap.docs.forEach(d => { const x = d.data(); if (!x || !Array.isArray(x.tokens) || !x.tokens.length || !x.golferId) return;
  const o = byGolfer.get(x.golferId) || { tokens: [], prefs: { results: true }, uids: new Set() };
  x.tokens.forEach(t => { if (!o.tokens.includes(t)) o.tokens.push(t); }); Object.assign(o.prefs, x.prefs || {}); if (x.uid) o.uids.add(x.uid); byGolfer.set(x.golferId, o); });

let sent = 0, failed = 0, people = 0, chatPosted = 0, annSent = 0; const dead = new Set();
for (const d of due) {
  // Mark it first, so a slow or repeated run can never send the same round twice.
  await d.log.set({ at: Date.now(), kind: 'results', comp: d.cid, round: Number(d.n) });
  // The same result goes into the Chat tab (one fixed id per round, so it can only ever be there once).
  if (d.r.all && d.r.all.title) { await db.doc(`messages/result_${d.cid}_${d.n}`).set({ text: `${d.r.all.title}\n${d.r.all.body || ''}`.slice(0, 1000), by: 'Pot of Gold', uid: 'system', at: Date.now(), kind: 'result' }); chatPosted++; }
  for (const [gid, o] of byGolfer) {
    const m = (d.r.msgs && d.r.msgs[gid]) || d.r.all; if (!m || !m.title) continue; people++;
    const res = await fcm.sendEachForMulticast({ tokens: o.tokens, webpush: { headers: { Urgency: 'normal', TTL: '86400' }, data: { title: String(m.title), body: String(m.body || ''), tag: `results-${d.cid}-${d.n}`, url: APP }, fcmOptions: { link: APP } } });
    res.responses.forEach((x, i) => { if (x.success) sent++; else { failed++; const code = x.error && x.error.code;
      if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') dead.add(o.tokens[i]); } }); }
  await d.log.set({ sent, failed }, { merge: true });
}
// Announcements: mark each one first (so it can never be sent twice), then send it to everyone except the person who wrote it.
for (const a of anns) {
  const m = a.data(); await a.ref.update({ pushed: Date.now() });
  const body = String(m.text).replace(/\s+/g, ' ').trim(); const note = { title: 'Pot of Gold', body: body.length > 180 ? body.slice(0, 177) + '…' : body };
  for (const [gid, o] of byGolfer) {
    if ((m.gid && gid === m.gid) || (m.uid && o.uids.has(m.uid))) continue; people++;
    const res = await fcm.sendEachForMulticast({ tokens: o.tokens, webpush: { headers: { Urgency: 'high', TTL: '86400' }, data: { title: note.title, body: note.body, tag: `announce-${a.id}`, url: APP + '#chat' }, fcmOptions: { link: APP + '#chat' } } });
    res.responses.forEach((x, i) => { if (x.success) { sent++; } else { failed++; const code = x.error && x.error.code;
      if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') dead.add(o.tokens[i]); } }); }
  annSent++;
}
if (dead.size) await Promise.all(pushSnap.docs.filter(d => (d.data().tokens || []).some(t => dead.has(t))).map(d => d.ref.update({ tokens: FieldValue.arrayRemove(...[...dead].filter(t => (d.data().tokens || []).includes(t))) })));
console.log(`Results for ${due.length} round${due.length === 1 ? '' : 's'}, ${chatPosted} posted to Chat; ${anns.length} announcement${anns.length === 1 ? '' : 's'}: ${people} golfer${people === 1 ? '' : 's'} with notifications on, ${sent} delivered to phones, ${failed} failed, ${dead.size} old token${dead.size === 1 ? '' : 's'} removed.`);
process.exit(0);
