// Sample backend: keeps everything in this browser only. Used for "Try with sample data"
// and for testing. It copies the main Firestore rules so the app behaves the same way.
export async function init(cfg){
  const KEY = 'rgc-sample-v2';
  let store = {};
  try { store = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (_) {}
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (_) {} };
  let user = null; try { user = JSON.parse(sessionStorage.getItem(KEY + '-user') || 'null'); } catch (_) {}
  const authCbs = new Set(); const docW = new Map(); const colW = new Map(); const grpW = new Map();
  const segs = p => p.split('/');
  const fire = path => {
    setTimeout(() => {
      (docW.get(path) || []).forEach(f => f(store[path] ? { id: segs(path).pop(), path, data: store[path] } : null));
      const col = segs(path).slice(0, -1).join('/');
      (colW.get(col) || []).forEach(f => f(listCol(col)));
      const name = segs(path).slice(-2, -1)[0];
      (grpW.get(name) || []).forEach(f => f(listGroup(name)));
    }, 0);
  };
  const listCol = col => Object.keys(store).filter(k => { const s = segs(k); return s.length === segs(col).length + 1 && k.startsWith(col + '/'); }).map(k => ({ id: segs(k).pop(), path: k, data: store[k] }));
  const listGroup = name => Object.keys(store).filter(k => { const s = segs(k); return s.length >= 2 && s[s.length - 2] === name; }).map(k => ({ id: segs(k).pop(), path: k, data: store[k] }));
  const setUser = u => { user = u; try { sessionStorage.setItem(KEY + '-user', JSON.stringify(u)); } catch (_) {} authCbs.forEach(f => f(user)); };
  const deny = msg => { const e = new Error(msg || 'Missing or insufficient permissions.'); e.code = 'permission-denied'; return e; };

  // ---- rules copy ----
  const email = () => user && user.email;
  const isAdmin = () => !!(user && user.emailVerified && store['config/admins'] && (store['config/admins'].emails || []).includes(email()));
  const myGid = () => { const m = user && user.emailVerified && store['members/' + email()]; return m ? m.golferId : null; };
  const roundOpen = (comp, n) => { const r = (comp.rounds || [])[n - 1]; if (!r) return false; const now = Date.now(); return now >= r.opens && now < r.closes; };
  const twosEarly = (comp, n) => { const r = (comp.rounds || [])[n - 1]; return !!(r && n > 1 && Date.now() < r.opens && comp.twosClosed && comp.twosClosed[String(n - 1)]); };
  function check(path, data){
    if (!user) throw deny();
    const s = segs(path);
    if (isAdmin()) return;
    if (path === 'config/admins' && !store[path] && data && JSON.stringify(data.emails) === JSON.stringify([email()]) && user.emailVerified) return;
    // Phone reminders: each signed-in person keeps their own push/{uid} doc (tokens and choices).
    if (s[0] === 'push' && s.length === 2) { if (s[1] !== user.uid) throw deny(); return; }
    // Asking to join: anyone with a confirmed email can send (or cancel) their own request.
    if (s[0] === 'requests' && s.length === 2) {
      if (!user.emailVerified || s[1] !== email()) throw deny();
      if (data === null) return;
      const keysOk = Object.keys(data).every(k => ['name', 'hi', 'gender', 'email', 'createdAt'].includes(k));
      if (keysOk && typeof data.name === 'string' && data.name.length > 0 && data.name.length <= 60 && data.email === email() && ['M', 'L'].includes(data.gender) && (data.hi === null || typeof data.hi === 'number')) return;
      throw deny();
    }
    const g = myGid(); if (!g) throw deny();
    // Message board: post as yourself (chat only), delete your own. Organisers (handled above) can announce, pin and delete any.
    if (s[0] === 'messages' && s.length === 2) {
      const cur = store[path];
      if (data === null) { if (cur && cur.uid === user.uid) return; throw deny(); }
      const ok = !cur && Object.keys(data).every(k => ['text', 'by', 'gid', 'uid', 'at', 'kind'].includes(k)) && data.kind === 'chat' && data.uid === user.uid
        && typeof data.text === 'string' && data.text.length > 0 && data.text.length <= 1000 && typeof data.by === 'string' && data.by.length > 0 && data.by.length <= 60
        && Number.isInteger(data.at) && Math.abs(data.at - Date.now()) < 3600000 && (data.gid == null ? false : data.gid === g);
      if (ok) return; throw deny();
    }
    if (s[0] === 'comps' && s.length === 4) {
      const comp = store['comps/' + s[1]]; if (!comp || comp.status !== 'open') throw deny('This competition is closed.');
      if (s[2] === 'entries') {
        const cur = store[path];
        if (data && !cur && s[3] === g && data.golferId === g && data.paid === false) return;
        // A golfer can say they've paid; only the organiser marks an entry as paid.
        if (data && cur && s[3] === g && typeof data.claimed === 'boolean') {
          const keys = new Set(Object.keys(cur).concat(Object.keys(data)));
          for (const k of keys) if (!['claimed', 'claimedAt', 'claimMethod'].includes(k) && JSON.stringify(cur[k]) !== JSON.stringify(data[k])) throw deny('Only the organiser can mark an entry as paid.');
          if (![null, undefined, 'revolut', 'card'].includes(data.claimMethod)) throw deny();
          return;
        }
        throw deny();
      }
      if (s[2] === 'photos') {
        // A photo of the golfer's own signed card, while their card is still open.
        if (!data) throw deny();
        const card = store[`comps/${s[1]}/cards/${s[3]}`];
        if (Object.keys(data).some(k => !['compId', 'golferId', 'round', 'img', 'w', 'h', 'at', 'by'].includes(k))) throw deny();
        if (data.golferId !== g || data.compId !== s[1] || s[3] !== `${data.round}_${g}` || typeof data.img !== 'string' || data.img.length >= 1000000) throw deny();
        if (!card || !(card.deadline > Date.now())) throw deny('This card locked at midnight.');
        return;
      }
      if (s[2] === 'twos') {
        // 2's club: join a round before starting it or within 10 minutes of starting; say you've paid. Only the organiser marks it paid.
        const cur = store[path]; if (!data) throw deny();
        if (!cur) {
          const keysOk = Object.keys(data).every(k => ['compId', 'golferId', 'round', 'paid', 'method', 'paidAt', 'createdAt', 'claimed', 'claimMethod', 'claimedAt'].includes(k));
          const card = store[`comps/${s[1]}/cards/${s[3]}`];
          if (!keysOk || data.golferId !== g || data.compId !== s[1] || s[3] !== `${data.round}_${g}` || data.paid !== false) throw deny();
          if (!roundOpen(comp, data.round) && !twosEarly(comp, data.round)) throw deny('This round is not open.');
          if (typeof data.createdAt !== 'number' || Math.abs(data.createdAt - Date.now()) > 600000) throw deny();
          if (card && !(card.startedAt > Date.now() - 600000)) throw deny("Join the 2's before you tee off.");
          return;
        }
        if (cur.golferId !== g || typeof data.claimed !== 'boolean') throw deny();
        // Saying you've paid is only allowed before teeing off (round open, not started or started under 10 minutes ago).
        const card = store[`comps/${s[1]}/cards/${s[3]}`];
        if ((!roundOpen(comp, cur.round) && !twosEarly(comp, cur.round)) || (card && !(card.startedAt > Date.now() - 600000))) throw deny("Too late: the 2's has to be paid before you tee off.");
        const keys = new Set(Object.keys(cur).concat(Object.keys(data)));
        for (const k of keys) if (!['claimed', 'claimedAt', 'claimMethod'].includes(k) && JSON.stringify(cur[k]) !== JSON.stringify(data[k])) throw deny('Only the organiser can mark the 2\'s as paid.');
        if (![null, undefined, 'revolut', 'card'].includes(data.claimMethod)) throw deny();
        return;
      }
      if (s[2] === 'cards') {
        if (!data) throw deny();
        const entered = x => !!store[`comps/${s[1]}/entries/${x}`]; const cur = store[path];
        // The player enters their own card while the round is open, with the marker's name and a signed tick.
        if (data.golferId !== g) throw deny('You can only enter your own card.');
        if (!entered(g) && !store[`comps/${s[1]}/twos/${s[3]}`]) throw deny('Enter this month first.');
        if (s[3] !== `${data.round}_${data.golferId}`) throw deny();
        if (!roundOpen(comp, data.round)) throw deny('This round is not open.');
        if (typeof data.marker !== 'string' || data.marker.length > 60 || typeof data.signed !== 'boolean') throw deny();
        if (Object.keys(data).some(k => !['compId', 'golferId', 'round', 'marker', 'signed', 'scores', 'hi', 'shots', 'updatedAt', 'updatedBy', 'scanned', 'startedAt', 'deadline', 'twosOnly', 'photoAt', 'photoOk'].includes(k))) throw deny();
        if (data.photoAt && !store[`comps/${s[1]}/photos/${s[3]}`]) throw deny('Add the photo first.');
        if (!!data.photoOk !== !!(cur && cur.photoOk)) throw deny();
        if (cur && JSON.stringify(cur.shots == null ? null : cur.shots) !== JSON.stringify(data.shots == null ? null : data.shots)) throw deny();
        // Started before teeing off, and locked at the deadline (midnight that day).
        const now = Date.now();
        if (!cur) {
          if (typeof data.startedAt !== 'number' || Math.abs(data.startedAt - now) > 600000) throw deny('Tap Start my round first.');
          const en = store[`comps/${s[1]}/entries/${g}`];
          if (en && comp.payDeadline !== false && !comp.test && !en.paid && !en.claimed && !(en.letPlay && en.letPlay[String(data.round)])) throw deny('Pay your entry first.');
          if (typeof data.deadline !== 'number' || data.deadline <= now || data.deadline > now + 864e5) throw deny();
          if (!!data.twosOnly !== !entered(g)) throw deny();
        } else {
          if (cur.startedAt !== data.startedAt || cur.deadline !== data.deadline || !!cur.twosOnly !== !!data.twosOnly) throw deny();
          if (!(now < cur.deadline)) throw deny('This card locked at midnight.');
        }
        return;
      }
    }
    throw deny();
  }

  return {
    kind: 'mock',
    onAuth(cb){ authCbs.add(cb); setTimeout(() => cb(user), 0); return () => authCbs.delete(cb); },
    async signInGoogle(){ setUser({ uid: 'u-' + (cfg.mockEmail || 'organiser@example.com'), email: (cfg.mockEmail || 'organiser@example.com').toLowerCase(), emailVerified: true, name: 'Sample user', provider: 'google.com' }); },
    async signInEmail(e){ setUser({ uid: 'u-' + e.toLowerCase(), email: e.toLowerCase(), emailVerified: true, name: '', provider: 'password' }); },
    async signUpEmail(e){ setUser({ uid: 'u-' + e.toLowerCase(), email: e.toLowerCase(), emailVerified: true, name: '', provider: 'password' }); },
    async sendVerify(){}, async reloadUser(){ return user; }, async resetPassword(){},
    async signOut(){ setUser(null); },
    watch(path, cb){
      const isDoc = segs(path).length % 2 === 0; const m = isDoc ? docW : colW;
      if (!m.has(path)) m.set(path, new Set()); m.get(path).add(cb);
      setTimeout(() => cb(isDoc ? (store[path] ? { id: segs(path).pop(), path, data: store[path] } : null) : listCol(path)), 0);
      return () => m.get(path).delete(cb);
    },
    // The latest n documents of a collection, newest first (the message board only reads what it shows).
    watchRecent(path, n, cb){
      const wrap = list => list.slice().sort((a, b) => (b.data.at || 0) - (a.data.at || 0)).slice(0, n);
      const f = list => cb(wrap(list));
      if (!colW.has(path)) colW.set(path, new Set()); colW.get(path).add(f);
      setTimeout(() => f(listCol(path)), 0);
      return () => colW.get(path).delete(f);
    },
    watchGroup(name, cb){ if (!grpW.has(name)) grpW.set(name, new Set()); grpW.get(name).add(cb); setTimeout(() => cb(listGroup(name)), 0); return () => grpW.get(name).delete(cb); },
    async set(path, data){ check(path, data); store[path] = JSON.parse(JSON.stringify(data)); persist(); fire(path); },
    async del(path){ check(path, null); delete store[path]; persist(); fire(path); },
    // All or nothing. Each write is checked as if the ones before it in the batch were already saved (the real rules do the same
    // with existsAfter, which is how a card can name a photo saved in the same batch).
    async batch(ops){
      const before = {}; ops.forEach(o => { if (!(o.path in before)) before[o.path] = store[o.path]; });
      try { ops.forEach(o => { check(o.path, o.del ? null : o.data); if (o.del) delete store[o.path]; else store[o.path] = JSON.parse(JSON.stringify(o.data)); }); }
      catch (e) { Object.keys(before).forEach(k => { if (before[k] === undefined) delete store[k]; else store[k] = before[k]; }); throw e; }
      persist(); ops.forEach(o => fire(o.path)); },
    newId: () => Math.random().toString(36).slice(2, 12) + Date.now().toString(36).slice(-4),
    async pushToken(){ return 'mock-token-' + (user ? user.uid : 'x'); }, async pushDrop(){},
    stamp: date => date.getTime(),
    async scan(promptText, _img, _mime, _check, onTry){
      if (window.__mockSlow) { if (onTry) onTry(1, 3); await new Promise(r => setTimeout(r, window.__mockSlow)); }
      await new Promise(r => setTimeout(r, 700));
      if (window.__mockScan) return JSON.stringify(window.__mockScan(promptText));
      return JSON.stringify({ golfers: [], notes: 'Sample mode does not read real photos.' });
    },
    // Sample mode only: what the nightly backup job does, from this phone's sample data.
    _backupNow(){
      const docs = {}; Object.keys(store).filter(p => !/^(backups|push|pushLog)\//.test(p) && !/\/photos\//.test(p)).forEach(p => { docs[p] = store[p]; });
      const d = new Date(); const id = d.toISOString().slice(0, 10); const json = JSON.stringify({ v: 1, at: d.getTime(), docs });
      const parts = []; for (let i = 0; i < json.length; i += 200000) parts.push(json.slice(i, i + 200000));
      store[`backups/${id}`] = { at: d.getTime(), date: id, docs: Object.keys(docs).length, parts: parts.length, bytes: json.length };
      parts.forEach((t, i) => { store[`backups/${id}/parts/${String(i).padStart(3, '0')}`] = { i, json: t }; });
      persist(); fire(`backups/${id}`); parts.forEach((_, i) => fire(`backups/${id}/parts/${String(i).padStart(3, '0')}`));
    },
    _seed(data){ store = data; persist(); Object.keys(store).forEach(fire); },
    _store: () => store
  };
}
