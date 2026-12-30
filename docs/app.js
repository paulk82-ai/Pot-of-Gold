// Pot of Gold — installable monthly golf competition app (played at Rathsallagh).
// Data lives in Firebase (or in this browser in sample mode). See README.md for setup.
'use strict';

const CFG = window.RGC_CONFIG || {};
const PARAMS = new URLSearchParams(location.search);
const CONFIGURED = !!(CFG.firebase && CFG.firebase.apiKey && CFG.firebase.projectId);
const SAMPLE = PARAMS.has('sample');

/* ---------- Course & rules ---------- */
// Par and stroke index from the current Rathsallagh scorecard (Nov 2026): men's index from the white column,
// ladies' from the red column.
const COURSE = {
  parM:[5,4,4,3,4,5,3,4,4, 4,5,4,3,4,4,5,3,4],
  siM:[14,3,8,11,9,7,12,5,6, 1,15,13,17,18,10,4,16,2],
  parL:[5,4,4,3,4,5,3,4,4, 5,5,4,3,4,4,5,3,4],
  siL:[9,1,13,17,7,5,15,3,11, 8,10,12,14,18,6,2,16,4]
};
// The old (out of date) index, which earlier saved settings may still hold: treated as "use the current card".
const OLD_SI = {siM:[13,2,15,11,9,6,17,4,7, 1,10,12,18,14,8,5,16,3], siL:[15,1,13,11,9,5,17,7,3, 10,4,14,12,18,8,6,16,2]};
// Men's tees. Ladies always play off the red tees with the ladies' rating (RED below).
// Yards per hole from the published Rathsallagh scorecard (red = forward tees, used by ladies and by men who play the reds).
const YARDS = {
  black:[571,454,400,173,396,502,176,382,416, 465,519,390,153,351,382,536,170,449],
  blue: [506,436,367,157,373,490,177,351,370, 439,510,355,135,332,374,516,170,427],
  white:[488,414,353,147,362,460,154,341,359, 424,478,336,124,317,329,495,160,359],
  red:  [432,393,304,127,342,424,135,309,302, 399,402,308,115,260,309,423,126,373]
};
// Course ratings and slopes from Golf Ireland (Christy O'Connor course, Nov 2026).
const TEES = { white:{name:'White', cr:71.0, slope:126, par:72}, blue:{name:'Blue', cr:72.3, slope:130, par:72}, black:{name:'Black', cr:74.2, slope:132, par:72}, red:{name:'Red', cr:67.9, slope:119, par:72} };
const RED = {name:'Red', cr:72.0, slope:124, par:73};
const FORMATS = {
  stableford:{name:'Stableford', short:'Stableford', better:'high'},
  medal:{name:'Stroke play (nett)', short:'Medal', better:'low'},
  gross:{name:'Stroke play (gross)', short:'Gross', better:'low'},
  parbogey:{name:'v Par', short:'v Par', better:'high'}
};
// Hole sets: winter is holes 1–13 then 18; straight is 1–18; anything else is a custom pick.
const WINTER = [1,2,3,4,5,6,7,8,9,10,11,12,13,18];
function holeSet(v, picked){ return v === 'winter' ? WINTER.slice() : v === '18' ? range(1,18) : v === 'custom' ? [...new Set((picked || []).map(Number).filter(h => h >= 1 && h <= 18))].sort((a, b) => a - b) : null; }
function holeKind(hs){ const j = (hs || []).join(); return j === WINTER.join() ? 'winter' : j === range(1,18).join() ? '18' : 'custom'; }
const DEFAULTS = { pointsSystem:'field', fee:10, revtag:'paul3d7qv', points:[5,4,3,2], entryPoint:1, prize:[60,40], allowance:95, tee:'white', rounds:4, best:3, roundDay:5, roundDays:3, bands:[10,20], cutWin:[1,2,3], cutRun:[0.5,1,1.5], riseBy:0.5, riseAfter:1, holdMonths:1, hcpMax:54, twosOn:false, twosFee:2, photoRequired:true };
// Entries are paid through Revolut only: in the Revolut app, or by debit card on the Revolut payment page.
const METHODS = {revolut:'Revolut', card:'Card (Revolut)', credit:'Paid from credit'};

/* ---------- State ---------- */
let be = null;
const D = { golfers:{}, comps:{}, entries:{}, cards:{}, twos:{}, photos:{}, messages:[], members:{}, requests:{}, settings:null, admins:undefined, adminCode:undefined, member:undefined, myReq:undefined };
const S = {
  phase:'boot', user:null, myGid:null, isAdmin:false, view:'home', compId:null, compTab:'entries', boardSel:'month',
  card:null, activeHole:null, playerId:null, season:String(new Date().getFullYear()), sheet:null, loaded:{},
  adminHash:null, pin:null, changing:false, golferTab:'list', hcpSynced:false, leagueTab:'month', leagueMonth:null, pinRemember:true, courseOpen:false, adminRole:false, golferMode:false, installEvt:null, signinMode:'signin', busy:false
};
let BULK_CTX = null; let MEMO = {}, CONFIRM_FN = null, unsubs = [], SCAN_CTL = null, SCAN_PENDING = null, PHOTO_PENDING = null, SCAN_TICK = null;
const cardTimers = {};

/* ---------- Helpers ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const range = (a,b) => Array.from({length:Math.max(0, b-a+1)}, (_,i)=>a+i);
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const MON3 = MONTHS.map(m=>m.slice(0,3));
const DOW3 = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const byName = (a,b) => String(a.name).localeCompare(String(b.name));
function euro(n){ const v = Math.round((Number(n)||0)*100)/100; return '€' + (Number.isInteger(v) ? v : v.toFixed(2)); }
function parseDate(s){ const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s||''); return m ? new Date(+m[1], +m[2]-1, +m[3]) : null; }
function dParts(s){ const d = parseDate(s); return d ? {dow:DOW3[d.getDay()], day:d.getDate(), mon:MON3[d.getMonth()], month:MONTHS[d.getMonth()], year:d.getFullYear()} : {dow:'', day:'–', mon:'', month:'', year:''}; }
function iso(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function addDays(s, n){ const d = parseDate(s); d.setDate(d.getDate() + n); return iso(d); }
function ord(n){ const s=['th','st','nd','rd'], v=n%100; return n + (s[(v-20)%10] || s[v] || s[0]); }
function fmtHi(hi){ if (hi === null || hi === undefined || hi === '' || !isFinite(hi)) return '–'; const v = Number(hi); return v < 0 ? '+' + Math.abs(v).toFixed(1) : v.toFixed(1); }
function parseHi(v){ v = String(v == null ? '' : v).trim().replace(',', '.'); if (!v) return null; let neg = false; if (v[0] === '+') { neg = true; v = v.slice(1); } const n = parseFloat(v); if (!isFinite(n)) return null; return neg ? -n : n; }
function num(v, d){ const n = parseFloat(v); return isFinite(n) ? n : d; }
function toPar(n){ return n === 0 ? 'E' : n > 0 ? '+' + n : '−' + Math.abs(n); }
function pbStr(n){ return n === 0 ? 'Level' : n > 0 ? '+' + n : '−' + Math.abs(n); }
function toParDec(v){ const r = Math.round(v*100)/100; return r === 0 ? 'E' : (r > 0 ? '+' : '−') + Math.abs(r).toFixed(2); }
function firstName(name){ return String(name || '').trim().split(/\s+/)[0] || ''; }
function initials(name){ return String(name||'?').split(/\s+/).map(w => w.replace(/[^\p{L}]/gu, '')).filter(Boolean).slice(0,2).map(w=>w[0].toUpperCase()).join('') || '?'; }
function normEmail(e){ return String(e || '').trim().toLowerCase(); }
function newId(){ return be ? be.newId() : Math.random().toString(36).slice(2, 12); }
function cfg(){
  const s = D.settings || {}; const c = s.course || {};
  const okArr = (a, d) => Array.isArray(a) && a.length === 18 && a.every(x => isFinite(x)) ? a.map(Number) : d;
  return Object.assign({}, DEFAULTS, s, {
    revtag: s.revtag || DEFAULTS.revtag,
    bands: Array.isArray(s.bands) && s.bands.length === 2 && s.bands.every(x => isFinite(x)) && Number(s.bands[0]) < Number(s.bands[1]) ? s.bands.map(Number) : DEFAULTS.bands,
    cutWin: Array.isArray(s.cutWin) && s.cutWin.length === 3 && s.cutWin.every(x => isFinite(x)) ? s.cutWin.map(Number) : DEFAULTS.cutWin,
    cutRun: Array.isArray(s.cutRun) && s.cutRun.length === 3 && s.cutRun.every(x => isFinite(x)) ? s.cutRun.map(Number) : DEFAULTS.cutRun,
    points: Array.isArray(s.points) && s.points.length ? s.points.map(Number) : DEFAULTS.points,
    prize: Array.isArray(s.prize) && s.prize.length ? s.prize.map(Number) : DEFAULTS.prize,
    entryPoint: isFinite(s.entryPoint) ? Number(s.entryPoint) : DEFAULTS.entryPoint,
    // Settings saved before the handicap protection rules (hcpV 2) had "rise after 2 months": those move to 1.
    riseAfter: s.hcpV >= 2 && isFinite(s.riseAfter) ? Number(s.riseAfter) : DEFAULTS.riseAfter,
    // holdMonths: months missed before a golfer comes back on the lower of held and Golf Ireland (6 before hcpV 3, now 1).
    holdMonths: s.hcpV >= 3 && isFinite(s.holdMonths) && Number(s.holdMonths) >= 1 ? Math.round(Number(s.holdMonths)) : DEFAULTS.holdMonths,
    pointsSystem: s.pointsSystem === 'fixed' || s.pointsSystem === 'field' ? s.pointsSystem : DEFAULTS.pointsSystem,
    course: { parM: okArr(c.parM, COURSE.parM), siM: freshSi(okArr(c.siM, COURSE.siM), 'siM'), parL: okArr(c.parL, COURSE.parL), siL: freshSi(okArr(c.siL, COURSE.siL), 'siL') }
  });
}
function freshSi(a, k){ return JSON.stringify(a) === JSON.stringify(OLD_SI[k]) ? COURSE[k] : a; }
function gName(gid){ const g = D.golfers[gid]; return g ? g.name : 'Unknown golfer'; }
// Names typed in all lower case (or all capitals) shown with proper capitals: "gordon cronin" → "Gordon Cronin",
// "o'brien" → "O'Brien". A word with its own mix of capitals ("McDonald") is left alone.
function nice(name){ return String(name || '').replace(/[^\s'’-]+/g, w => (w === w.toLowerCase() || (w === w.toUpperCase() && w.length > 2)) && /[a-z]/i.test(w) ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w); }
function sortedGolfers(){ return Object.values(D.golfers).sort(byName); }
function inSeason(c, season){ return season === 'all' || String(c.date||'').slice(0,4) === season; }
function seasonList(){ const ys = new Set(Object.values(D.comps).map(c => String(c.date||'').slice(0,4)).filter(Boolean)); ys.add(String(new Date().getFullYear())); return [...ys].sort().reverse(); }

/* ---------- Rounds ----------
   Each round runs from its first day (from) to its last day (to), both inclusive: any days the organiser picks.
   New months default to the Admin setting: rounds start on roundDay (5 = Friday) and last roundDays days (3: Fri to Sun). */
function compRounds(c){ return Array.isArray(c.rounds) && c.rounds.length ? c.rounds : [{n:1, from:c.date, to:c.date}]; }
function compBest(c){ const n = compRounds(c).length; return Math.min(n, Math.max(1, Number(c.best) || n)); }
// A round's own settings: format, tees, holes and allowance, falling back to the month's.
function rcfg(c, n){
  const r = compRounds(c).find(x => x.n === n) || {};
  const allow = r.allowance !== null && r.allowance !== undefined && r.allowance !== '' && isFinite(r.allowance) ? Number(r.allowance) : (isFinite(c.allowance) ? Number(c.allowance) : 95);
  return {id:c.id, n, name:c.name, status:c.status, format: r.format || c.format || 'stableford', tee: r.tee || c.tee || 'white', holes: Array.isArray(r.holes) && r.holes.length ? r.holes : (c.holes || range(1,18)), allowance: allow};
}
function roundsVary(c){ const rs = compRounds(c).map(r => rcfg(c, r.n)); const a = rs[0]; return rs.some(x => x.format !== a.format || x.tee !== a.tee || x.holes.join() !== a.holes.join() || x.allowance !== a.allowance); }
// Same format and number of holes every round: the month adds up that format. Otherwise it adds up Stableford points.
function monthMode(c){ const rs = compRounds(c).map(r => rcfg(c, r.n)); const f = rs[0].format, n = rs[0].holes.length; return rs.every(x => x.format === f && x.holes.length === n) ? {mixed:false, format:f} : {mixed:true, format:'stableford'}; }
function unitFor(format){ return format === 'stableford' ? 'pts' : format === 'medal' ? 'nett' : format === 'gross' ? 'gross' : ''; }
function firstFriday(y, m, dow){ const w = dow === undefined ? 5 : dow; const d = new Date(y, m, 1); d.setDate(1 + ((w - d.getDay() + 7) % 7)); return d; }
function roundDays(){ const k = cfg(); return {dow: Math.max(0, Math.min(6, Math.round(num(k.roundDay, 5)))), len: Math.max(1, Math.min(7, Math.round(num(k.roundDays, 3))))}; }
function defaultFirstFri(){ const {dow, len} = roundDays(); const now = new Date(); let f = firstFriday(now.getFullYear(), now.getMonth(), dow); if (addDays(iso(f), len - 1) < iso(now)) f = firstFriday(now.getFullYear(), now.getMonth() + 1, dow); return iso(f); }
function weekendRounds(first, count){ const {len} = roundDays(); return range(1, count).map(i => { const from = addDays(first, 7*(i-1)); return {n:i, from, to:addDays(from, len - 1)}; }); }
// "Friday to Sunday", "Tuesday", "Saturday and Sunday"
const DOWL = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
function daysText(r){ const a = parseDate(r.from), b = parseDate(r.to || r.from); if (!a || !b) return ''; const n = Math.round((b - a) / 864e5) + 1; if (n <= 1) return DOWL[a.getDay()]; if (n === 2) return `${DOWL[a.getDay()]} and ${DOWL[b.getDay()]}`; if (n >= 7) return `${n} days`; return `${DOWL[a.getDay()]} to ${DOWL[b.getDay()]}`; }
function usualDaysText(){ const {dow, len} = roundDays(); const d = new Date(2026, 0, 4 + dow); return daysText({from: iso(d), to: addDays(iso(d), len - 1)}); }
function roundState(r){ const t = iso(new Date()); return t < r.from ? 'upcoming' : (t > r.to || r.closedAt) ? 'played' : 'open'; }
// The organiser can close a round before its last day ends (say that evening, once everyone's in): golfers can't start,
// enter or send cards for it any more, its 2's closes too, and Home moves on to the next round. It can be reopened.
function roundCloseDue(c, r){ return !!(c && r && c.status === 'open' && !r.closedAt && roundState(r) === 'open' && iso(new Date()) === r.to && new Date().getHours() >= 18); }
function roundShut(card){ const c = card && D.comps[card.compId]; const r = c ? compRounds(c).find(x => x.n === Number(card.round)) : null; return !!(r && r.closedAt); }
function openRoundOf(c){ return c ? compRounds(c).find(r => roundState(r) === 'open') || null : null; }
function roundOpenNow(c, n){ const r = compRounds(c).find(x => x.n === n); return !!r && roundState(r) === 'open'; }
function currentRound(c){ const rs = compRounds(c); const o = rs.find(r => roundState(r) === 'open'); if (o) return o.n; const p = rs.filter(r => roundState(r) === 'played'); return p.length ? p[p.length-1].n : rs[0].n; }
function roundLabel(r){ const a = dParts(r.from), b = dParts(r.to); if (r.from === r.to) return `${a.dow} ${a.day} ${a.mon}`; return `${a.dow} ${a.day}${a.mon !== b.mon ? ' ' + a.mon : ''} – ${b.dow} ${b.day} ${b.mon}`; }
function shortRange(r){ const a = dParts(r.from), b = dParts(r.to); return a.mon === b.mon ? `${a.day}–${b.day} ${a.mon}` : `${a.day} ${a.mon}–${b.day} ${b.mon}`; }

/* ---------- Data access ---------- */
function entriesFor(cid){ return Object.values(D.entries).filter(e => e.compId === cid && D.golfers[e.golferId]); }
function entryOf(cid, gid){ return D.entries[cid + '/' + gid] || null; }
function cardOf(cid, round, gid){ return D.cards[`${cid}/${round}_${gid}`] || null; }
function compFee(c){ return Number(c && c.fee != null ? c.fee : cfg().fee) || 0; }
function revUrl(){ return 'https://revolut.me/' + encodeURIComponent(cfg().revtag); }
function payRef(c, g){ return `${dParts(c.date).mon} comp - ${g ? g.name : ''}`; }
function shortDay(ms){ const d = new Date(ms); return isFinite(d) ? `${DOW3[d.getDay()]} ${d.getDate()} ${MON3[d.getMonth()]}` : ''; }
function payState(e){ return !e ? 'none' : e.paid ? 'paid' : e.claimed ? 'claimed' : 'unpaid'; }
/* ---------- Payment deadline ----------
   Entry is due by the night before each round. Once a round opens, a golfer whose entry isn't paid (or at least
   marked "I've paid") can't start it, unless the organiser lets them play that round (entry.letPlay[round]).
   The month form can switch the deadline off (comp.payDeadline === false). Test months never have one. */
function payDeadlineOn(c){ return !!c && !c.test && c.payDeadline !== false; }
function letPlay(e, n){ return !!(e && e.letPlay && e.letPlay[String(n)]); }
function payLocked(cid, n, gid){ const c = D.comps[cid]; const e = entryOf(cid, gid); return !!(payDeadlineOn(c) && e && payState(e) === 'unpaid' && !letPlay(e, n)); }
function payDueRound(c){ const rs = compRounds(c); return rs.find(r => roundState(r) === 'open') || rs.find(r => roundState(r) === 'upcoming') || null; }
function payByText(r){ const d = addDays(r.from, -1); const x = parseDate(d); return `${DOWL[x.getDay()]} night (${dParts(d).day} ${dParts(d).mon})`; }
// The red warning on a golfer's page (and the organiser's view of it) while their entry isn't paid.
function payWarnHtml(c, gid){
  const e = c && entryOf(c.id, gid); if (!payDeadlineOn(c) || c.status !== 'open' || !e || payState(e) !== 'unpaid') return '';
  const r = payDueRound(c); if (!r) return '';
  const mine = gid === S.myGid && !S.isAdmin; const fee = euro(compFee(c)); const nm = firstName(gName(gid));
  const open = roundState(r) === 'open'; let t;
  if (open && letPlay(e, r.n)) t = `${mine ? 'Your' : nm + "'s"} ${fee} entry isn't paid. The organiser has let ${mine ? 'you' : 'them'} play round ${r.n}, but it still needs paying.`;
  else if (open) t = `${mine ? 'Your' : nm + "'s"} ${fee} entry isn't paid, so round ${r.n} is locked. ${mine ? 'Pay now and you can start straight away.' : 'They can start once they pay, or you can let them play.'}`;
  else t = `${mine ? 'Your' : nm + "'s"} ${fee} entry isn't paid. ${mine ? 'Pay' : 'It has to be paid'} by ${payByText(r)} to play round ${r.n}.`;
  const btn = mine ? `<button class="btn small primary" data-act="pay" data-id="${esc(c.id + '/' + gid)}">Pay now</button>`
    : S.isAdmin ? `<button class="btn small" data-act="letPlay" data-id="${esc(c.id + '/' + gid)}" data-round="${r.n}">${letPlay(e, r.n) ? `Lock round ${r.n} again` : `Let them play round ${r.n}`}</button>` : '';
  return `<div class="paywarn" role="alert"><b>${mine ? 'Pay your entry' : 'Entry not paid'}</b><span>${esc(t)}</span>${btn}</div>`;
}
function claimText(e){ return `Says paid${e.claimMethod && METHODS[e.claimMethod] ? ' by ' + METHODS[e.claimMethod] : ''}${e.claimedAt ? ' · ' + shortDay(e.claimedAt) : ''}`; }

/* ---------- Handicaps & scoring ---------- */
function parsFor(g){ const c = cfg().course; const L = g && g.gender === 'L'; return {par: L ? c.parL : c.parM, si: L ? c.siL : c.siM}; }
function defaultShots(g, comp, hi){
  hi = hi === undefined ? snapHcp(g) : hi;
  if (!g || hi === null || hi === '' || !isFinite(hi)) return 0;
  const t = g.gender === 'L' ? RED : (TEES[comp.tee] || TEES.white);
  const ch = Number(hi) * t.slope / 113 + (t.cr - t.par);
  const ph = ch * (isFinite(comp.allowance) ? Number(comp.allowance) : 95) / 100;
  return Math.round(ph * (comp.holes || []).length / 18);
}
function cardHi(card, g){ return card && card.hi !== null && card.hi !== undefined && isFinite(card.hi) ? Number(card.hi) : snapHcp(g); }
function cardShots(card, comp, g){ return card && card.shots !== null && card.shots !== undefined && card.shots !== '' && isFinite(card.shots) ? Number(card.shots) : defaultShots(g, comp, cardHi(card, g)); }
function allocShots(holes, si, total){
  const res = {}; holes.forEach(h => res[h] = 0);
  const n = holes.length; if (!n || !total) return res;
  const ranked = [...holes].sort((a,b) => si[a-1] - si[b-1]);
  const t = Math.abs(total), base = Math.floor(t/n), extra = t % n, sign = total > 0 ? 1 : -1;
  (sign > 0 ? ranked : ranked.slice().reverse()).forEach((h,i) => { res[h] = sign * (base + (i < extra ? 1 : 0)); });
  return res;
}
// A card counts once it's complete and the paper card is signed by a marker (anyone).
// The player adds the marker's name and ticks that it's signed. Older cards used markerId/approved.
function markerName(card){ return card ? nice(String(card.marker || (card.markerId ? gName(card.markerId) : '') || '').trim()) : ''; }
function isSigned(card){ return !!card && (card.signed === true || card.approved === true); }
function markedOK(card){ return isSigned(card) && !!markerName(card); }
function signText(card){
  const m = markerName(card);
  if (markedOK(card)) return `Signed by ${m}`;
  if (m) return `Marker ${m} · not ticked as signed yet`;
  return isSigned(card) ? "Add your marker's name" : 'Not signed by a marker yet';
}
// Golfers tap "Start my round" before teeing off. The card must then be entered and ticked as signed
// by midnight that day; after that it locks and can't be changed (the organiser can still fix or delete it).
function msOf(t){ return typeof t === 'number' ? t : t && typeof t.toMillis === 'function' ? t.toMillis() : t && isFinite(t.seconds) ? t.seconds * 1000 : null; }
function endOfDay(ms){ const d = new Date(ms); d.setHours(24, 0, 0, 0); return d.getTime(); }
function roundCloses(c, n){ const r = compRounds(c).find(x => x.n === n); if (!r) return Infinity; const m = msOf(r.closes); return m != null ? m : parseDate(addDays(r.to, 1)).getTime(); }
function cardStarted(card){ return !!(card && card.startedAt); }
function cardLocked(card){ return !!(card && card.deadline && Date.now() >= card.deadline); }
function whenText(ms){ const d = new Date(ms); return `${DOW3[d.getDay()]} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
function deadlineText(card){ if (!card || !card.deadline) return ''; const d = new Date(card.deadline - 1); const today = iso(new Date()) === iso(d); return today ? 'midnight tonight' : `midnight ${DOW3[d.getDay()]}`; }
// The fields a card keeps when it's saved (older cards are converted to the new fields).
function cardBase(cid, round, gid){
  const prev = cardOf(cid, round, gid) || {}; const g = D.golfers[gid];
  const out = {compId:cid, golferId:gid, round, marker: markerName(prev), signed: isSigned(prev), scores: Object.assign({}, prev.scores || {}), hi: prev.hi != null ? prev.hi : snapHcp(g), shots: prev.shots != null ? prev.shots : null};
  if (prev.scanned) out.scanned = typeof prev.scanned === 'object' ? JSON.parse(JSON.stringify(prev.scanned)) : true;
  if (prev.startedAt) { out.startedAt = prev.startedAt; out.deadline = prev.deadline; }
  // A card started by a golfer who isn't in the month is for the 2's only, and never counts for the month.
  if (prev.twosOnly || (!prev.compId && !entryOf(cid, gid))) out.twosOnly = true;
  if (prev.photoAt) out.photoAt = prev.photoAt; if (prev.photoOk) out.photoOk = true;
  return out;
}
function scoreCard(comp, round, gid, over){
  const g = D.golfers[gid]; const card = over !== undefined ? over : cardOf(comp.id, round, gid);
  const rc = rcfg(comp, round);
  const {par, si} = parsFor(g); const holes = rc.holes;
  const total = cardShots(card, rc, g); const alloc = allocShots(holes, si, total);
  const scores = (card && card.scores) || {};
  let gross = 0, runNett = 0, runPar = 0, pts = 0, pb = 0, filled = 0, pickups = 0, parSum = 0;
  const rows = holes.map(h => {
    const p = par[h-1], s = si[h-1], sh = alloc[h], v = scores[h];
    const r = {h, par:p, si:s, shots:sh, g:v, nett:null, pts:null, pb:null};
    parSum += p;
    if (v === 'P') { filled++; pickups++; r.pts = 0; r.pb = -1; }
    else if (typeof v === 'number' && v > 0) { filled++; gross += v; runPar += p; r.nett = v - sh; runNett += r.nett; r.pts = Math.max(0, 2 + p - r.nett); r.pb = r.nett < p ? 1 : r.nett === p ? 0 : -1; }
    if (r.pts != null) pts += r.pts; if (r.pb != null) pb += r.pb;
    return r;
  });
  const complete = holes.length > 0 && filled === holes.length;
  const stroke = rc.format === 'medal' || rc.format === 'gross';
  const marked = markedOK(card);
  const nr = stroke && pickups > 0;
  const twosOnly = !!(card && card.twosOnly); const pOk = photoOk(card);
  return {comp, rc, round, gid, golfer:g, card, rows, total, gross, runNett, runPar, pts, pb, filled, complete, nr, pickups, parSum, marked, twosOnly, photoOk: pOk, valid: complete && !nr && marked && !twosOnly && pOk};
}
// Card check: a scanned card also has the points and totals written on the paper card read off it,
// which are compared with the app's own sums. The organiser can clear a check once they've looked at it.
function writtenOf(card){ const s = card && card.scanned; return s && typeof s === 'object' ? s : null; }
function holePtsWith(sc, t){
  const al = allocShots(sc.rows.map(r => r.h), parsFor(sc.golfer).si, t); const out = {};
  sc.rows.forEach(r => { out[r.h] = r.g === 'P' ? 0 : typeof r.g === 'number' ? Math.max(0, 2 + r.par - (r.g - al[r.h])) : null; });
  return out;
}
function holeRuns(hs){ const out = []; [...hs].sort((a, b) => a - b).forEach(h => { const l = out[out.length - 1]; if (l && h === l[1] + 1) l[1] = h; else out.push([h, h]); }); return out.map(([a, b]) => a === b ? String(a) : `${a}–${b}`).join(', '); }
function holesText(hs){ return `hole${hs.length > 1 ? 's' : ''} ${hs.length > 1 ? hs.slice(0, -1).join(', ') + ' and ' + hs[hs.length - 1] : hs[0]}`; }
function cardCheck(sc){
  const w = writtenOf(sc.card); if (!w || w.ok) return null;
  const wh = w.holes || {}; const has = h => wh[h] !== undefined && wh[h] !== null;
  const known = sc.rows.filter(r => has(r.h) && r.pts != null).map(r => r.h);
  const holes = known.filter(h => Number(wh[h]) !== sc.rows.find(r => r.h === h).pts);
  const ptsOff = sc.complete && w.pts != null && w.pts !== sc.pts;
  const grossOff = sc.complete && !sc.pickups && w.gross != null && w.gross !== sc.gross;
  if (!holes.length && !ptsOff && !grossOff) return null;
  // Every hole's points match but the total doesn't: the card was added up wrong.
  const addErr = ptsOff && !holes.length && known.length === sc.rows.length;
  // Would the card's points fit these strokes with a different number of shots?
  let alt = null;
  if (!addErr && (holes.length || ptsOff) && (known.length || ptsOff)) {
    for (const d of [1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6]) {
      const p = holePtsWith(sc, sc.total + d); const tot = Object.values(p).reduce((a, v) => a + (v || 0), 0);
      if (known.every(h => p[h] === Number(wh[h])) && (!ptsOff || tot === w.pts)) { alt = sc.total + d; break; }
    }
  }
  const lines = [];
  if (grossOff) lines.push(`The card's total is ${w.gross} strokes, but the holes add up to ${sc.gross}.`);
  if (ptsOff) lines.push(`The card says ${w.pts} points. The app makes it ${sc.pts}.`);
  if (holes.length) lines.push(`Points differ on ${holesText(holes)}.`);
  const short = grossOff ? `card total ${w.gross}, holes add up to ${sc.gross}` : ptsOff ? `card says ${w.pts} pts, app ${sc.pts}` : `points differ on ${holesText(holes)}`;
  return {w, lines, holes, alt, addErr, grossOff, short};
}
function checkBoxHtml(k, sc, where){
  if (!k) return '';
  let tip;
  if (k.grossOff) tip = where === 'scan' ? 'A hole may have been misread. Check each hole against the card before adding it.' : 'A hole may have been misread, or the card added up wrong. Check each hole against the card.';
  else if (k.addErr) tip = "Every hole's points match, so the total on the card looks added up wrong. The app's total is right.";
  else if (k.alt != null) tip = `The card's points fit these strokes with ${k.alt} shots, but the app gives ${sc.total}. The app works out the shots from the handicap, so its points stand${where === 'admin' ? '. If the shots are wrong, tap Shots to change them.' : '.'}`;
  else tip = where === 'scan' ? `Check the strokes on ${k.holes.length ? 'those holes' : 'each hole'} against the card before adding it.` : `Check the strokes on ${k.holes.length ? 'those holes' : 'each hole'} against the card${where === 'admin' ? ' photo' : ''} and fix any that are wrong.`;
  return `<div class="cardcheck"><b>${k.grossOff ? "Total doesn't match the card" : "Points don't match the card"}</b>${k.lines.map(l => `<p>${esc(l)}</p>`).join('')}<p class="hint">${esc(tip)}</p>${where === 'admin' ? `<button class="btn small" data-act="checkOk">Looked at it, clear this</button>` : ''}</div>`;
}
function metric(comp, rows){
  switch (comp.format) {
    case 'parbogey': return rows.reduce((a,r) => a + (r.pb || 0), 0);
    case 'medal': return rows.reduce((a,r) => a + (r.nett == null ? 99 : r.nett), 0);
    case 'gross': return rows.reduce((a,r) => a + (typeof r.g === 'number' ? r.g : 99), 0);
    default: return rows.reduce((a,r) => a + (r.pts || 0), 0);
  }
}
const higher = c => (FORMATS[c.format] || FORMATS.stableford).better === 'high';
function cbSegments(n){ return [Math.ceil(n/2), Math.round(n/3), Math.round(n/6), 1].filter(k => k > 0); }
// Countback: the whole card, then the last half, third and sixth of the holes and the last hole. If still level, hole by hole
// back from the last hole; if level on every hole, the golfer getting fewer shots (the lower handicap) goes ahead.
function cbKeys(comp, sc){ const shots = sc.rows.reduce((a, r) => a + (r.shots || 0), 0);
  return [metric(comp, sc.rows)].concat(cbSegments(sc.rows.length).map(n => metric(comp, sc.rows.slice(-n))), sc.rows.slice().reverse().map(r => metric(comp, [r])), [higher(comp) ? -shots : shots]); }
function cardStatus(sc){ const c = sc.card; const late = cardLocked(c) || roundShut(c);
  if (!c || (!sc.filled && !cardStarted(c))) return 'No card';
  if (!sc.filled) return late ? 'Missed: nothing entered by midnight' : `Started ${whenText(c.startedAt)}`;
  if (!sc.complete) return (late ? 'Missed: ' : '') + 'Thru ' + sc.filled; if (sc.nr) return 'NR';
  if (!sc.marked) return late ? 'Missed: not signed by midnight' : 'Not signed';
  if (!sc.photoOk) return late ? 'Missed: no photo of the card by midnight' : 'No photo of the card yet'; return ''; }
function cardValueText(sc){
  const c = sc.rc;
  if (c.format === 'medal') return String(sc.runNett);
  if (c.format === 'gross') return String(sc.gross);
  if (c.format === 'parbogey') return pbStr(sc.pb);
  return String(sc.pts);
}
// Blind rounds: while a round is open, a golfer sees nobody else's score or 2 for it until their own card is in
// (complete, signed and photo uploaded), so nobody plays to a target or skips the 2's because of an early hole-in-one.
// Organisers see everything. Once the round closes, everyone sees everything.
function blindRound(c, n){ if (!c || S.isAdmin) return false; const r = compRounds(c).find(x => x.n === Number(n)); if (!r || roundState(r) !== 'open') return false;
  return !(S.myGid && cardCounts(c.id, Number(n), S.myGid)); }
const seenCard = (comp, n, gid) => blindRound(comp, n) && gid !== S.myGid ? scoreCard(comp, n, gid, null) : scoreCard(comp, n, gid);
function roundBoard(comp, n){
  const key = `rb:${comp.id}:${n}${blindRound(comp, n) ? ':blind' : ''}`; if (MEMO[key]) return MEMO[key];
  const rc = rcfg(comp, n); const hi = higher(rc);
  const all = entriesFor(comp.id).map(e => seenCard(comp, n, e.golferId));
  const ranked = all.filter(sc => sc.valid);
  ranked.forEach(sc => sc.keys = cbKeys(rc, sc));
  const cmp = (a,b) => { for (let i = 0; i < a.keys.length; i++) { const d = b.keys[i] - a.keys[i]; if (d) return hi ? d : -d; } return 0; };
  ranked.sort((a,b) => cmp(a,b) || byName(a.golfer, b.golfer));
  let pos = 0; ranked.forEach((sc,i) => { if (i === 0 || cmp(ranked[i-1], sc) !== 0) pos = i + 1; sc.pos = pos; });
  ranked.forEach((sc,i) => { const p = ranked[i-1], q = ranked[i+1]; sc.tied = (p && p.pos === sc.pos) || (q && q.pos === sc.pos); sc.onCb = !sc.tied && ((p && p.keys[0] === sc.keys[0]) || (q && q.keys[0] === sc.keys[0])); });
  const rest = all.filter(sc => !sc.valid).sort((a,b) => b.filled - a.filled || byName(a.golfer, b.golfer));
  return (MEMO[key] = {ranked, rest});
}
// League points are given each round: 1st to 4th on the round's board get 5/4/3/2,
// every other counting card gets 1. A golfer's best rounds count (the month's "best" number, usually 3).
// They're provisional until the month is finalised.
function roundPoints(comp, n){
  const key = `rp:${comp.id}:${n}`; if (MEMO[key]) return MEMO[key]; const k = cfg(); const out = {};
  if (comp.pointsSystem === 'field') { const N = fieldSize(comp); roundBoard(comp, n).ranked.forEach(sc => { out[sc.gid] = Math.max(1, N - sc.pos + 1) + (sc.pos === 1 ? 1 : 0); }); return (MEMO[key] = out); }
  roundBoard(comp, n).ranked.forEach(sc => { out[sc.gid] = sc.pos <= k.points.length ? Math.max(k.points[sc.pos-1], k.entryPoint) : k.entryPoint; });
  return (MEMO[key] = out);
}
// "By players" league points (from December 2026): the round winner gets one point for every paid player in the month,
// plus a bonus point for winning; second gets one fewer, and so on down to 1. Tied golfers share the place's points.
function fieldSize(comp){ return Math.max(1, entriesFor(comp.id).filter(e => e.paid).length); }
function monthPoints(comp){
  const key = 'mp:' + comp.id; if (MEMO[key]) return MEMO[key]; const out = {};
  compRounds(comp).forEach(r => Object.entries(roundPoints(comp, r.n)).forEach(([gid, p]) => { const o = out[gid] || (out[gid] = {pts:0, rounds:0, byRound:{}, counted:new Set()}); o.rounds++; o.byRound[r.n] = p; }));
  const best = compBest(comp);
  Object.values(out).forEach(o => { const top = Object.entries(o.byRound).map(([n, p]) => [Number(n), p]).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, best);
    top.forEach(([n, p]) => { o.counted.add(n); o.pts += p; }); });
  return (MEMO[key] = out);
}
function leaderboard(comp){
  const key = 'lb:' + comp.id + ':' + compRounds(comp).filter(r => blindRound(comp, r.n)).map(r => r.n).join(','); if (MEMO[key]) return MEMO[key];
  const k = cfg(); const rs = compRounds(comp); const best = compBest(comp); const mm = monthMode(comp); const mf = {format: mm.format}; const hi = higher(mf); const final = comp.status === 'final';
  const rows = entriesFor(comp.id).map(e => {
    const cards = rs.map(r => seenCard(comp, r.n, e.golferId));
    // Mixed formats: a complete, marked card counts in Stableford points even if it was a no return in its own round.
    const ok = sc => !sc.twosOnly && (mm.mixed ? (sc.complete && sc.marked && sc.photoOk) : sc.valid);
    cards.forEach(sc => { sc.counts = ok(sc); });
    const valid = cards.filter(ok).map(sc => ({sc, v: metric(mf, sc.rows)}));
    valid.sort((a,b) => hi ? b.v - a.v : a.v - b.v);
    const counted = valid.slice(0, best);
    const countedNs = new Set(counted.map(x => x.sc.round));
    const total = counted.reduce((a,x) => a + x.v, 0);
    const last = counted.slice().sort((a,b) => b.sc.round - a.sc.round)[0];
    return {entry:e, gid:e.golferId, golfer:D.golfers[e.golferId], cards, valid, counted, countedNs, count:counted.length, total, keys: last ? cbKeys(mf, last.sc) : [], parSum: counted.reduce((a,x) => a + x.sc.runPar, 0), started: cards.some(c => c.filled > 0)};
  });
  const ranked = rows.filter(r => r.count > 0);
  const mp = monthPoints(comp); rows.forEach(r => { r.points = mp[r.gid] ? mp[r.gid].pts : 0; r.prize = 0; });
  // The month is decided by league points earned round by round (comp.rankBy 'league', the default), level on
  // points by the best rounds' total, then countback. comp.rankBy 'score' puts the best rounds' total first instead.
  const byLeague = rankByLeague(comp);
  const cmp = (a,b) => { if (byLeague && b.points !== a.points) return b.points - a.points; if (b.count !== a.count) return b.count - a.count; if (a.total !== b.total) return hi ? b.total - a.total : a.total - b.total; for (let i = 0; i < Math.min(a.keys.length, b.keys.length); i++) { const d = b.keys[i] - a.keys[i]; if (d) return hi ? d : -d; } return 0; };
  ranked.sort((a,b) => cmp(a,b) || byName(a.golfer, b.golfer));
  let pos = 0; ranked.forEach((r,i) => { if (i === 0 || cmp(ranked[i-1], r) !== 0) pos = i + 1; r.pos = pos; });
  const level = (x, y) => x && y && (!byLeague || x.points === y.points) && x.count === y.count && x.total === y.total;
  ranked.forEach((r,i) => { const p = ranked[i-1], q = ranked[i+1]; r.tied = (p && p.pos === r.pos) || (q && q.pos === r.pos); r.onCb = !r.tied && (level(p, r) || level(q, r)); });
  const rest = rows.filter(r => r.count === 0).sort((a,b) => byName(a.golfer, b.golfer));
  rest.forEach(r => r.status = final ? 'No counting cards' : r.started ? 'Cards in progress' : 'No cards yet');
  const st = compStats(comp);
  for (let i = 0; i < ranked.length;) { const p = ranked[i].pos; const grp = ranked.filter(r => r.pos === p); const cov = st.prizes.slice(p-1, p-1+grp.length).reduce((a,b) => a+b, 0); grp.forEach(r => r.prize = cov / grp.length); i += grp.length; }
  // Best score of the month: the best single round (any round that counts, not only the golfer's best three), level on the
  // score by countback, then shared. With one prize per golfer, anyone already in the winner or runner-up money is skipped.
  let bestRound = null;
  if (st.hasBest) {
    const mpz = monthPrize(comp); const placed = new Set(ranked.filter(r => r.prize > 0.004).map(r => r.gid));
    const cand = []; rows.forEach(r => r.valid.forEach(x => cand.push({gid: r.gid, golfer: r.golfer, round: x.sc.round, v: x.v, keys: cbKeys(mf, x.sc)})));
    const cmpC = (a, b) => { for (let i = 0; i < Math.min(a.keys.length, b.keys.length); i++) { const d = b.keys[i] - a.keys[i]; if (d) return hi ? d : -d; } return 0; };
    cand.sort((a, b) => cmpC(a, b) || byName(a.golfer, b.golfer)); const seen = new Set(); const board = cand.filter(x => !seen.has(x.gid) && seen.add(x.gid));
    const elig = board.filter(x => !(mpz.onePer && placed.has(x.gid)));
    const top = elig.filter(x => cmpC(elig[0], x) === 0);
    top.forEach(x => { x.share = st.bestAmt / top.length; });
    bestRound = {amount: st.bestAmt, winners: top, board: board.slice(0, 5), skipped: mpz.onePer ? board.filter(x => placed.has(x.gid) && (!top.length || cmpC(top[0], x) >= 0)).slice(0, 2) : []};
  }
  return (MEMO[key] = {ranked, rest, all: ranked.concat(rest), stats: st, best, rounds: rs, mode: mm, bestRound});
}
function rankByLeague(comp){ return !!comp && comp.rankBy !== 'score'; }
// League points a golfer would get for finishing in place p of a round.
function pointsForPlace(comp, p){ const k = cfg(); if (comp.pointsSystem === 'field') return Math.max(1, fieldSize(comp) - p + 1) + (p === 1 ? 1 : 0); return p <= k.points.length ? Math.max(k.points[p-1], k.entryPoint) : k.entryPoint; }
function monthText(r, comp){
  if (!r.count) return '–';
  if (monthMode(comp).format === 'parbogey') return pbStr(r.total);
  return String(r.total);
}
function monthUnit(comp){ return unitFor(monthMode(comp).format); }
// A month's prize rules. By default the Admin split applies (winner and runner-up, as percentages of the pot). A month can instead
// pay winner, runner-up AND the best score of the month (the best single round of the month), set on that month: c.bestPrize =
// {on, w, r, b, onePer}. onePer: someone already in the prize money for the month can't also take the best-score prize.
function monthPrize(c){ const b = c && c.bestPrize; const k = cfg();
  if (b && b.on) return {pcts: [Number(b.w) || 0, Number(b.r) || 0], best: Number(b.b) || 0, onePer: b.onePer !== false, custom: true};
  return {pcts: k.prize, best: 0, onePer: true, custom: false}; }
function compStats(c){
  const es = entriesFor(c.id); const k = cfg(); const mpz = monthPrize(c);
  const fee = Number(c.fee != null ? c.fee : k.fee) || 0;
  const paid = es.filter(e => e.paid).length; const pot = paid * fee;
  return {entries: es.length, paid, pot, fee, prizes: mpz.pcts.map(p => pot * (Number(p)||0) / 100), bestAmt: pot * mpz.best / 100, hasBest: mpz.best > 0, onePer: mpz.onePer};
}
function leagueComps(season){ return Object.values(D.comps).filter(c => !c.test && inSeason(c, season)).sort((a,b) => String(a.date||'').localeCompare(String(b.date||''))); }
function league(season){
  const key = 'lg:' + season; if (MEMO[key]) return MEMO[key];
  const rows = {};
  const row = gid => rows[gid] || (rows[gid] = {id:gid, pts:0, played:0, months:0, wins:0, seconds:0, top4:0, won:0, provisional:0});
  leagueComps(season).forEach(comp => {
    const fin = comp.status === 'final';
    Object.entries(monthPoints(comp)).forEach(([gid, m]) => { const o = row(gid); o.pts += m.pts; o.played += m.rounds; o.months++; if (!fin) o.provisional += m.pts; });
    if (fin) { const br = leaderboard(comp).bestRound; if (br) br.winners.forEach(w => { row(w.gid).won += w.share || 0; }); }
    if (fin) leaderboard(comp).ranked.forEach(r => { const o = row(r.gid); o.won += r.prize || 0; if (r.pos === 1) o.wins++; if (r.pos === 2) o.seconds++; if (r.pos <= 4) o.top4++; });
  });
  const list = Object.values(rows).filter(r => D.golfers[r.id]);
  const c2 = (a,b) => b.pts - a.pts || b.wins - a.wins || b.seconds - a.seconds;
  list.sort((a,b) => c2(a,b) || byName(D.golfers[a.id], D.golfers[b.id]));
  let pos = 0; list.forEach((r,i) => { if (i === 0 || c2(list[i-1], r) !== 0) pos = i + 1; r.pos = pos; });
  return (MEMO[key] = list);
}
function playerStats(gid, season){
  const out = {counts:{eagle:0, birdie:0, par:0, bogey:0, double:0, pickup:0}, holes:0, byPar:{3:[],4:[],5:[]}, perHole:{}, months:[], bests:{}, cards:0};
  Object.values(D.comps).filter(c => !c.test && inSeason(c, season)).sort((a,b) => String(b.date||'').localeCompare(String(a.date||''))).forEach(c => {
    if (!entryOf(c.id, gid)) return;
    const lb = leaderboard(c); const row = lb.all.find(r => r.gid === gid);
    compRounds(c).forEach(r => {
      const sc = seenCard(c, r.n, gid); if (!sc.filled) return;
      out.cards++;
      sc.rows.forEach(x => {
        if (x.g === 'P') { out.counts.pickup++; out.holes++; return; }
        if (typeof x.g !== 'number') return;
        out.holes++; const d = x.g - x.par;
        out.counts[d <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 0 ? 'par' : d === 1 ? 'bogey' : 'double']++;
        (out.byPar[x.par] || (out.byPar[x.par] = [])).push(x.g);
        (out.perHole[x.h] || (out.perHole[x.h] = [])).push(d);
      });
      if (sc.complete) {
        const n = sc.rows.length; const b = out.bests[n] || (out.bests[n] = {pts:null, gross:null, nett:null});
        if (b.pts === null || sc.pts > b.pts) b.pts = sc.pts;
        if (!sc.pickups) { if (b.gross === null || sc.gross < b.gross) b.gross = sc.gross; if (b.nett === null || sc.runNett < b.nett) b.nett = sc.runNett; }
      }
    });
    if (row) out.months.push({comp:c, row, tied: row.pos ? lb.ranked.filter(x => x.pos === row.pos).length > 1 : false});
  });
  const avgs = Object.entries(out.perHole).filter(([,a]) => a.length >= 2).map(([h,a]) => ({h:+h, avg:a.reduce((x,y)=>x+y,0)/a.length, n:a.length})).sort((a,b) => a.avg - b.avg || a.h - b.h);
  out.bestHole = avgs[0] || null; out.worstHole = avgs.length > 1 ? avgs[avgs.length-1] : null;
  return out;
}

/* ---------- Competition handicaps ----------
   A golfer's Pot of Gold handicap is locked when they join (golfers/{id}.hcpStart). After that only the app moves it:
   the winner and runner-up are cut, everyone else who played goes up after "rise after" months without a cut, and a month
   not entered changes nothing: it's held, and their Golf Ireland handicap (golfers/{id}.hi) can't raise it. When they come
   back after missing a month (R.hold competitions, default 1), they're on whichever is lower, the held handicap or Golf Ireland's. */
const r1 = x => Math.round(x * 10) / 10;
const isNum = v => v !== null && v !== undefined && v !== '' && isFinite(v);
// Cuts depend on the golfer's handicap at the time: lower handicaps are cut less.
function hcpRules(){ const k = cfg(); return {bands: k.bands, win: k.cutWin, second: k.cutRun, rise: num(k.riseBy, 0.5), after: Math.max(1, Math.round(num(k.riseAfter, 1))), hold: Math.max(1, Math.round(num(k.holdMonths, 1))), max: num(k.hcpMax, 54)}; }
function bandOf(R, hcp){ return hcp < R.bands[0] ? 0 : hcp < R.bands[1] ? 1 : 2; }
function bandLabels(R){ const f = x => String(x).replace(/\.0$/, ''); return [`Under ${f(R.bands[0])}`, `${f(R.bands[0])} to ${f(r1(R.bands[1] - 0.1))}`, `${f(R.bands[1])} and over`]; }
function fmtChange(x){ return (x > 0 ? '+' : '−') + Math.abs(x).toFixed(1).replace(/\.0$/, ''); }
// Competitions a golfer missed: real months that started after they last played (or joined) and before before.
// Only finalised months count when before is open-ended, so the month running now isn't missed yet.
function missedComps(since, before){ return since ? Object.values(D.comps).filter(c => !c.test && c.date > since && (before ? c.date < before : c.status === 'final')).length : 0; }
function monthsBetween(a, b){ const x = parseDate(a), y = parseDate(b); if (!x || !y) return 0; return (y.getFullYear() - x.getFullYear()) * 12 + y.getMonth() - x.getMonth(); }
function monthName(s, n){ const d = parseDate(s); if (!d) return ''; d.setDate(1); d.setMonth(d.getMonth() + (n || 0)); return MONTHS[d.getMonth()] + ' ' + d.getFullYear(); }
function todayIso(){ return iso(new Date()); }
function hcpBase(g){ return isNum(g.hcpStart) ? Number(g.hcpStart) : isNum(g.hi) ? Number(g.hi) : null; }
function hcpStartDay(g){ return /^\d{4}-\d{2}-\d{2}$/.test(g.hcpStartAt || '') ? g.hcpStartAt : g.createdAt && isFinite(g.createdAt) ? iso(new Date(Number(g.createdAt))) : null; }
// The handicap each of this golfer's cards in a month was played off (lowest, if it changed during the month).
function cardHiIn(c, gid){ let lo = null; Object.values(D.cards || {}).forEach(k => { if (k && k.compId === c.id && k.golferId === gid && isNum(k.hi) && (lo === null || Number(k.hi) < lo)) lo = Number(k.hi); }); return lo; }
// Worked out fresh from every finalised month, oldest first, so reopening or editing a month corrects itself.
function hcpLedger(){
  if (MEMO.ledger) return MEMO.ledger;
  const R = hcpRules(); const L = {}; const today = todayIso();
  Object.values(D.golfers).forEach(g => { const b = hcpBase(g); L[g.id] = {base:b, current:b, events:[], streak:0, played:0, since: hcpStartDay(g), lastPlayed:null}; });
  const back = (l, g, c, day) => { // returning after more than R.hold months away: the lower of held and Golf Ireland
    const missed = missedComps(l.since, c ? c.date : null); if (missed < R.hold) return;
    const gui = c ? cardHiIn(c, g.id) : null; const v = gui !== null ? gui : isNum(g.hi) ? Number(g.hi) : null;
    if (v === null || v >= l.current) return;
    const before = l.current; l.current = r1(v); 
    l.events.push({compId: c ? c.id : null, date: c ? c.date : day, name: c ? c.name : '', change: r1(l.current - before), reason: `Back after missing ${missed} month${missed === 1 ? '' : 's'}. Golf Ireland ${fmtHi(v)} is lower`, before, after: l.current, back: true, pending: !c});
  };
  // Cuts the organiser makes from the watch list (golfers/{id}.hcpAdj), applied in date order among the months.
  const adj = (upTo) => Object.values(D.golfers).forEach(g => { const l = L[g.id]; if (!l || l.base === null) return; l.adjAt = l.adjAt || 0;
    const list = (Array.isArray(g.hcpAdj) ? g.hcpAdj : []).filter(a => a && isNum(a.change) && a.at).sort((a, b) => String(a.at).localeCompare(String(b.at)));
    while (l.adjAt < list.length && (upTo === null || list[l.adjAt].at <= upTo)) { const a = list[l.adjAt++]; const before = l.current; l.current = r1(Math.max(-10, Math.min(R.max, before + Number(a.change))));
      l.events.push({compId:null, date:a.at, name:'', change:r1(l.current - before), reason: a.note || 'Organiser review', before, after:l.current, review:true}); } });
  Object.values(D.comps).filter(c => c.status === 'final' && !c.test).sort((a,b) => String(a.date||'').localeCompare(String(b.date||''))).forEach(c => {
    adj(c.date);
    leaderboard(c).all.forEach(r => {
      // Played = at least one card that counts. Entering and handing in nothing is a missed month.
      const l = L[r.gid]; const g = D.golfers[r.gid]; if (!l || l.base === null || !(r.count > 0)) return;
      back(l, g, c, c.date);
      l.played++; let change = 0, reason = '';
      const band = bandOf(R, l.current);
      if (r.pos === 1) { change = -R.win[band]; reason = `Won ${c.name}`; l.streak = 0; }
      else if (r.pos === 2) { change = -R.second[band]; reason = `Runner-up in ${c.name}`; l.streak = 0; }
      else { l.streak++; if (l.streak >= R.after) { change = R.rise; reason = R.after === 1 ? `Played ${c.name}, no win` : `No cut in ${R.after} months (to ${c.name})`; l.streak = 0; } }
      if (change) { const before = l.current; l.current = r1(Math.max(-10, Math.min(R.max, before + change))); const real = r1(l.current - before); if (real) l.events.push({compId:c.id, date:c.date, name:c.name, change:real, reason, before, after:l.current}); }
      l.since = l.lastPlayed = c.date;
    });
  });
  adj(null);
  Object.values(D.golfers).forEach(g => { const l = L[g.id]; if (!l || l.base === null) return;
    l.toRise = R.after - l.streak;
    // Held: the handicap stays put however long they're away. Back after the hold: the lower one, ready for their next card.
    // If they've already started a card in a month that isn't finalised, that card's handicap stands.
    const open = Object.values(D.comps).filter(c => c.status !== 'final' && !c.test && cardHiIn(c, g.id) !== null).sort((a,b) => String(a.date||'').localeCompare(String(b.date||'')))[0];
    if (open) { if (missedComps(l.since, open.date) >= R.hold) { const v = cardHiIn(open, g.id); if (v < l.current) back(l, {id:g.id, hi:v}, null, today); } }
    else back(l, g, null, today);
    l.away = missedComps(l.since, null); // months missed since they last played (or joined)
  });
  return (MEMO.ledger = L);
}
function curHcp(gid){ const l = hcpLedger()[gid]; return l ? l.current : null; }
// The handicap a new card is played off (kept on the golfer record so the security rules can check it).
function snapHcp(g){ return g ? (g.hcp !== undefined && g.hcp !== null ? g.hcp : (g.hi !== undefined ? g.hi : null)) : null; }
function holdText(gid){
  const l = hcpLedger()[gid]; const R = hcpRules(); if (!l || l.base === null || !l.since) return '';
  const last = l.events[l.events.length - 1];
  if (last && last.pending) return `Missed ${l.away} month${l.away === 1 ? '' : 's'}, so back on the lower of the held handicap and Golf Ireland's.`;
  if (l.away < 1) return '';
  return `Held: ${l.lastPlayed ? 'last played ' + monthName(l.since) : 'joined ' + monthName(l.since)}. It can't go up while away, whatever Golf Ireland says. When back: the lower of the two.`;
}
function riseText(gid, short){
  const l = hcpLedger()[gid]; const R = hcpRules(); if (!l || l.base === null) return '';
  const n = l.toRise; const open = Object.values(D.comps).filter(c => c.status !== 'final').sort((a,b) => String(a.date||'').localeCompare(String(b.date||'')));
  if (short) return n === 1 ? `+${R.rise} if no win` : `+${R.rise} in ${n} months`;
  const next = open[0] ? open[0].name : 'the next month';
  const who = gid === S.myGid ? 'you' : 'they';
  return n === 1 ? `Goes up ${R.rise} after ${next} if ${who} play and don't win or finish runner-up. A month ${who} don't play changes nothing.` : `Goes up ${R.rise} after ${n} more months played without a cut.`;
}
function hcpOps(){
  const L = hcpLedger(); const ops = []; const today = todayIso();
  Object.values(D.golfers).forEach(g => { const l = L[g.id]; if (!l || l.base === null) return;
    const lock = !isNum(g.hcpStart) || !g.hcpStartAt;
    if (snapHcp(g) !== l.current || lock) { const data = Object.assign({}, g, {hcp:l.current}); delete data.id;
      if (lock) { data.hcpStart = l.base; data.hcpStartAt = g.hcpStartAt || hcpStartDay(g) || today; }
      ops.push({path:`golfers/${g.id}`, data}); } });
  return ops;
}
async function syncHandicaps(){ if (!S.adminRole) return; const ops = hcpOps(); if (ops.length) { ops.forEach(o => localSet(o.path, o.data)); await batch(ops); } }
function previewHcp(cid, status){
  const before = hcpLedger(); const c = D.comps[cid]; const saved = c.status;
  c.status = status; MEMO = {}; const after = hcpLedger(); c.status = saved; MEMO = {};
  return Object.keys(after).map(gid => ({gid, from: before[gid] && before[gid].current, to: after[gid].current})).filter(x => x.from !== null && x.from !== x.to);
}

/* ---------- Who can do what (mirrors firestore.rules) ---------- */
// Players enter their own card while the round is open; the organiser can enter any card.
function canEnter(cid, round, gid){
  const c = D.comps[cid]; if (!c) return false;
  if (S.isAdmin) return true;
  const card = cardOf(cid, round, gid);
  return !!(S.myGid && gid === S.myGid && c.status === 'open' && roundOpenNow(c, round) && (entryOf(cid, S.myGid) || twosOf(cid, round, S.myGid)) && cardStarted(card) && !cardLocked(card));
}
function canStart(cid, round){
  const c = D.comps[cid]; const card = cardOf(cid, round, S.myGid);
  return !!(c && S.myGid && c.status === 'open' && roundOpenNow(c, round) && (entryOf(cid, S.myGid) || (twosOn() && twosOf(cid, round, S.myGid))) && !payLocked(cid, round, S.myGid) && !cardStarted(card) && !(card && card.scores && Object.keys(card.scores).length));
}
function errText(e){
  const code = e && e.code || '';
  if (code === 'permission-denied' || /permission/i.test(e && e.message || '')) return (e && e.message && !/Missing or insufficient/i.test(e.message)) ? e.message : "That isn't allowed. You can enter your own card while the round is open.";
  if (code === 'unavailable') return "You're offline. It will save when you're back online.";
  return 'Something went wrong. Check your connection and try again.';
}
function noId(data){ if (data && Object.prototype.hasOwnProperty.call(data, 'id')) { data = Object.assign({}, data); delete data.id; } return data; }
async function put(path, data){ try { await be.set(path, noId(data)); return true; } catch (e) { toast(errText(e)); return false; } }
async function drop(path){ try { await be.del(path); return true; } catch (e) { toast(errText(e)); return false; } }
async function batch(ops){ try { await be.batch(ops.map(o => o.del ? o : Object.assign({}, o, {data: noId(o.data)}))); return true; } catch (e) { toast(errText(e)); return false; } }
function localSet(path, data){
  const s = path.split('/');
  if (s[0] === 'golfers') D.golfers[s[1]] = Object.assign({}, data, {id:s[1]}, data && data.name ? {name: nice(data.name)} : {});
  else if (s[0] === 'comps' && s.length === 2) D.comps[s[1]] = Object.assign({}, data, {id:s[1]});
  else if (s[0] === 'comps' && s[2] === 'cards') D.cards[`${s[1]}/${s[3]}`] = Object.assign({}, data, {id:s[3]});
  else if (s[0] === 'comps' && s[2] === 'entries') D.entries[`${s[1]}/${s[3]}`] = Object.assign({}, data, {id:s[3], compId:s[1]});
  else if (s[0] === 'comps' && s[2] === 'twos') { if (data) D.twos[`${s[1]}/${s[3]}`] = Object.assign({}, data, {id:s[3], compId:s[1]}); else delete D.twos[`${s[1]}/${s[3]}`]; }
  MEMO = {};
}

/* ---------- Boot, sign-in, subscriptions ---------- */
async function boot(){
  render();
  if (!CONFIGURED && !SAMPLE) { S.phase = 'setup'; render(); return; }
  try {
    const mod = SAMPLE ? await import('./backend-mock.js') : await import('./backend-firebase.js');
    be = await mod.init(CFG);
  } catch (e) {
    console.error(e); S.phase = 'error'; S.bootError = String(e && e.message || e); render(); return;
  }
  if (SAMPLE && be._store && !Object.keys(be._store()).length) be._seed(sampleData());
  be.onAuth(u => onUser(u));
}
function stopData(){ unsubs.forEach(f => { try { f(); } catch (_) {} }); unsubs = []; }
function onUser(u){
  stopData();
  Object.assign(D, { golfers:{}, comps:{}, entries:{}, cards:{}, members:{}, requests:{}, settings:null, admins:undefined, adminCode:undefined, member:undefined, myReq:undefined });
  S.loaded = {}; S.user = u; S.myGid = null; S.isAdmin = false; S.adminRole = false; MEMO = {};
  if (!u) { S.phase = 'signin'; render(); return; }
  if (!u.emailVerified) { S.phase = 'verify'; render(); return; }
  S.phase = 'checking'; render();
  const err = e => { console.warn(e); if (S.phase === 'checking') { S.phase = 'nomember'; render(); } };
  unsubs.push(be.watch('config/admins', d => { D.admins = d ? d.data : null; resolveRole(); }, err));
  unsubs.push(be.watch('members/' + u.email, d => { D.member = d ? d.data : null; resolveRole(); }, () => { D.member = null; resolveRole(); }));
  // A request to join, if this email isn't on the golfer list yet.
  unsubs.push(be.watch('requests/' + u.email, d => { D.myReq = d ? d.data : null; if (S.phase === 'nomember') render(); }, () => { D.myReq = null; }));
}
// S.adminRole: really an organiser. S.isAdmin: showing the organiser's screens (off in golfer view).
function applyMode(){ S.isAdmin = S.adminRole && !(S.golferMode && S.myGid); }
function setMode(golfer){
  S.golferMode = !!golfer; try { localStorage.setItem('rgc-golfer-view', golfer ? '1' : '0'); } catch (_) {}
  applyMode(); closeSheetQuiet(); S.card = null; S.compId = null; S.playerId = null; S.view = 'home'; MEMO = {}; top(); render();
}
function resolveRole(){
  if (D.admins === undefined || D.member === undefined) return;
  const email = S.user.email;
  const wasAdmin = S.adminRole, wasGid = S.myGid;
  S.adminRole = !!(D.admins && (D.admins.emails || []).includes(email));
  S.myGid = D.member ? D.member.golferId : null;
  try { S.golferMode = localStorage.getItem('rgc-golfer-view') === '1'; } catch (_) {}
  try { S.testFocus = sessionStorage.getItem('rgc-test-focus') === '1'; } catch (_) {}
  applyMode();
  if (!S.adminRole && !S.myGid) { S.phase = D.admins ? 'nomember' : 'bootstrap'; stopDataOnly(); render(); return; }
  if (S.phase !== 'app' || wasAdmin !== S.adminRole || wasGid !== S.myGid) { S.phase = 'app'; startData(); }
  render();
}
let dataUnsubs = [];
function stopDataOnly(){ dataUnsubs.forEach(f => { try { f(); } catch (_) {} }); dataUnsubs = []; }
function startData(){
  stopDataOnly(); D.messages = []; delete S.loaded.messages; Object.keys(OBX).forEach(k => delete OBX[k]); obLoad().then(flushOutbox);
  const err = e => { console.warn(e); toast('Some data could not load. Pull to refresh or reopen the app.'); };
  const coll = (path, key) => dataUnsubs.push(be.watch(path, docs => { D[key] = {}; docs.forEach(d => D[key][d.id] = Object.assign({}, d.data, {id:d.id}, key === 'golfers' && d.data && d.data.name ? {name: nice(d.data.name)} : {})); S.loaded[key] = true; MEMO = {}; render(); if (key === 'comps' || key === 'golfers') scheduleCreditSync(); }, err));
  const group = (name, key) => dataUnsubs.push(be.watchGroup(name, docs => { D[key] = {}; docs.forEach(d => { const s = d.path.split('/'); const cid = s[1]; D[key][cid + '/' + d.id] = Object.assign({}, d.data, {id:d.id, compId:cid}); }); S.loaded[key] = true; MEMO = {}; render(); if (key === 'entries') scheduleCreditSync(); if (key === 'cards' && Object.keys(OBX).length) flushOutbox(); }, err));
  coll('golfers', 'golfers'); coll('comps', 'comps');
  if (S.adminRole) { const wait = setInterval(() => { if (S.loaded.golfers && S.loaded.comps && S.loaded.entries && S.loaded.cards && S.loaded.settings) { clearInterval(wait); if (!S.hcpSynced) { S.hcpSynced = true; syncHandicaps(); } } }, 800); dataUnsubs.push(() => clearInterval(wait)); }
  group('entries', 'entries'); group('cards', 'cards');
  if (S.adminRole) { const tick = setInterval(() => { if (S.loaded.golfers && S.loaded.comps && S.loaded.entries) { clearInterval(tick); syncCredit(); } }, 900); dataUnsubs.push(() => clearInterval(tick)); }
  // The 2's club: quiet if the security rules for it haven't been added yet.
  dataUnsubs.push(be.watchGroup('twos', docs => { D.twos = {}; docs.forEach(d => { const s = d.path.split('/'); D.twos[s[1] + '/' + d.id] = Object.assign({}, d.data, {id:d.id, compId:s[1]}); }); MEMO = {}; render(); }, e => console.warn('2s club', e)));
  if (S.user && S.user.uid) dataUnsubs.push(be.watch('push/' + S.user.uid, d => { S.push = d ? d.data : null; render(); recordApp(); }, () => { S.push = null; }));
  // The message board: only the latest messages. Quiet if its security rules haven't been published yet.
  S.chatErr = false; dataUnsubs.push(be.watchRecent('messages', CHAT_MAX, docs => { D.messages = docs.map(d => Object.assign({}, d.data, {id:d.id})).filter(m => m && typeof m.text === 'string' && isFinite(m.at)).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)); S.chatErr = false; S.loaded.messages = true; chatUpdated(); }, e => { console.warn('messages', e); D.messages = []; S.chatErr = true; S.loaded.messages = true; if (S.view === 'chat') render(); }));
  dataUnsubs.push(be.watch('config/settings', d => { D.settings = d ? d.data : null; S.loaded.settings = true; MEMO = {}; render(); }, err));
  if (S.adminRole) {
    dataUnsubs.push(be.watch('config/admin', d => { D.adminCode = d ? d.data : null; restoreAdmin(); S.loaded.adminCode = true; render(); }, () => { D.adminCode = null; S.loaded.adminCode = true; render(); }));
    dataUnsubs.push(be.watch('push', docs => { D.pushAll = docs.map(d => d.data).filter(Boolean); render(); }, () => { D.pushAll = null; }));
    dataUnsubs.push(be.watch('members', docs => { D.members = {}; docs.forEach(d => D.members[d.id] = d.data); render(); }, () => {}));
    dataUnsubs.push(be.watch('requests', docs => { D.requests = {}; docs.forEach(d => D.requests[d.id] = d.data); render(); }, () => {}));
  }
}

/* ---------- Rendering ---------- */
let rq = false, deferred = false;
function render(){ if (rq) return; rq = true; requestAnimationFrame(() => { rq = false; doRender(); }); }
const ICONS = {
  cards:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>',
  money:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/></svg>',
  more:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/></svg>',
  comps:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 21V3"/><path d="M7 4h10l-2.5 3.5L17 11H7"/><path d="M4 21h9"/></svg>',
  table:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20h18"/><path d="M5 20v-6h4v6"/><path d="M10 20V8h4v12"/><path d="M15 20v-4h4v4"/></svg>',
  league:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20h18"/><path d="M5 20v-6h4v6"/><path d="M10 20V8h4v12"/><path d="M15 20v-4h4v4"/></svg>',
  home:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-7 8 7"/><path d="M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/></svg>',
  me:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M5 20c1-4 4-6 7-6s6 2 7 6"/></svg>',
  golfers:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 19c.8-3.3 3.2-5 6-5s5.2 1.7 6 5"/><path d="M15.5 14.2c2.2.1 4 1.6 4.5 4.3"/></svg>',
  admin:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  back:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  camera:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 8h3.5l2-3h6l2 3h3.5v11h-17z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  group:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 19c.8-3.3 3.2-5 6-5s5.2 1.7 6 5"/><path d="M15.5 14.2c2.2.1 4 1.6 4.5 4.3"/></svg>',
  chat:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 9h8M8 13h5"/></svg>',
  share:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3L10 14"/><path d="M21 3l-7 18-4-7-7-4z"/></svg>',
  image:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M4 18l5-5 4 4 2.5-2.5L20 19"/></svg>'
};
function doRender(){
  const ae = document.activeElement; const main = $('#main');
  if (ae && ae.matches && ae.matches('input:not([type=checkbox]):not([type=radio]),select,textarea') && main.contains(ae)) { deferred = true; return; }
  MEMO = {};
  $('#acct').innerHTML = S.user && S.phase === 'app' ? `<button class="acct" data-act="account" aria-label="Account">${esc(initials(S.myGid ? gName(S.myGid) : (S.user.name || S.user.email)))}</button>` : '';
  $('#role').textContent = SAMPLE ? 'Sample' : S.isAdmin ? 'Organiser' : S.myGid ? 'Golfer' : '';
  $('#role').hidden = !(S.phase === 'app' || SAMPLE);
  const banner = $('#banner');
  banner.hidden = !SAMPLE && !S.updateReady;
  if (S.updateReady) banner.innerHTML = `<div class="wrap"><span>A new version of the app is ready.</span><button data-act="reload">Update now</button></div>`;
  else if (SAMPLE) banner.innerHTML = `<div class="wrap"><span>Sample data, kept on this phone only.</span>${CONFIGURED ? '<a href="./">Open the real league</a>' : ''}</div>`;
  const inApp = S.phase === 'app';
  // Golfers: Home, Table, Chat, Me, Golfers. Organisers: Home, Cards, Money, Chat, Table, More (golfers, months and settings live in More).
  const tabs = S.isAdmin ? [['home','Home'],['cards','Cards'],['money','Money'],['chat','Chat'],['table','Table'],['more','More']]
    : [['home','Home'],['table','Table'],['chat','Chat']].concat(S.myGid ? [['me','Me']] : [], [['golfers','Golfers']]);
  if (S.view === 'league') S.view = 'table';
  if (['admin', 'comps', 'cards', 'money', 'more', 'ledger', 'backups'].includes(S.view) && !S.isAdmin) S.view = S.view === 'more' ? 'golfers' : 'home';
  if (S.view === 'me' && !S.myGid) S.view = 'home';
  const fresh = inApp && S.loaded.cards ? newActivity() : 0;
  try { if (navigator.setAppBadge) { if (fresh) navigator.setAppBadge(fresh); else navigator.clearAppBadge(); } } catch (_) {}
  const navOn = S.isAdmin && ['golfers', 'comps', 'admin', 'backups'].includes(S.view) ? 'more' : S.view === 'ledger' ? 'money' : S.view;
  const cu = inApp ? chatUnread() : 0;
  const tc = inApp && S.isAdmin && S.loaded.cards ? cardsToCheck().filter(x => x.sent).length : 0;
  $('#tabsIn').innerHTML = inApp ? tabs.map(([k,l]) => `<button class="tab" data-act="tab" data-v="${k}" ${navOn === k ? 'aria-current="page"' : ''}>${ICONS[k]}<span>${l}</span>${k === 'home' && fresh && !S.isAdmin ? `<i class="tbadge">${fresh > 9 ? '9+' : fresh}</i>` : k === 'cards' && tc ? `<i class="tbadge">${tc > 9 ? '9+' : tc}</i>` : k === 'chat' && cu && S.view !== 'chat' ? `<i class="tbadge">${cu > 9 ? '9+' : cu}</i>` : ''}</button>`).join('') : '';
  let html;
  if (S.phase === 'boot' || S.phase === 'checking') html = '<p class="loading">Loading…</p>';
  else if (S.phase === 'error') html = viewError();
  else if (S.phase === 'setup') html = viewSetupNeeded();
  else if (S.phase === 'signin') html = viewSignin();
  else if (S.phase === 'verify') html = viewVerify();
  else if (S.phase === 'nomember') html = viewNoMember();
  else if (S.phase === 'bootstrap') html = viewBootstrap();
  else if (!(S.loaded.golfers && S.loaded.comps && S.loaded.entries && S.loaded.cards)) html = '<p class="loading">Loading the league…</p>';
  else html = S.card ? viewCard() : nudgeHtml() + mainHtml();
  main.innerHTML = html;
  const kp = !!main.querySelector('.keypad');
  document.body.classList.toggle('with-keypad', kp);
  $('#tabs').hidden = kp || !inApp;
  const inChat = !!main.querySelector('#chatList'); document.body.classList.toggle('in-chat', inChat); if (!inChat) document.body.classList.remove('typing');
  if (inChat) chatAfterRender(); else S.chatShown = false;
}
function mainHtml(){
  if (S.view === 'table') return viewTable();
  if (S.view === 'chat') return viewChat();
  if (S.view === 'me') return viewMe();
  if (S.view === 'golfers') return S.playerId ? viewPlayer() : viewGolfers();
  if (S.view === 'admin') return viewAdmin();
  if (S.view === 'cards') return viewCardsTab();
  if (S.view === 'money') return viewMoney();
  if (S.view === 'ledger') return viewLedger();
  if (S.view === 'backups') return viewBackups();
  if (S.view === 'more') return viewMore();
  if (S.view === 'comps') return S.compId ? viewComp() : viewComps();
  return viewHome();
}
function backBtn(label, act){ return `<button class="back" data-act="${act}">${ICONS.back}${esc(label)}</button>`; }
function chipsFor(c){ return (c.test ? '<span class="chip testchip">Test month</span>' : '') + chipsFor0(c); }
function chipsFor0(c){
  const k = cfg(); const rs = compRounds(c); const best = rs.length > 1 ? `<span class="chip">Best ${compBest(c)} of ${rs.length}</span>` : ''; const fee = `<span class="chip">${euro(c.fee != null ? c.fee : k.fee)} entry</span>`;
  if (roundsVary(c)) { const fs = [...new Set(rs.map(r => (FORMATS[rcfg(c, r.n).format] || FORMATS.stableford).short))]; return `<span class="chip">${esc(fs.join(' · '))}</span><span class="chip">Varies by round</span>${best}${fee}`; }
  const rc = rcfg(c, rs[0].n); const t = TEES[rc.tee] || TEES.white;
  return `<span class="chip">${esc((FORMATS[rc.format]||FORMATS.stableford).short)}</span><span class="chip">${rc.holes.length} holes</span>${best}<span class="chip">${t.name} tees</span>${fee}`;
}

/* ----- Signed-out screens ----- */
function viewError(){ return `<section class="empty"><span class="eyebrow">Couldn't start</span><h2>The app couldn't load</h2><p class="hint">Check your internet connection and reopen the app. (${esc(S.bootError || '')})</p></section>`; }
function viewSetupNeeded(){
  return `<section class="empty"><span class="eyebrow">Almost there</span><h2>Connect the app to Firebase</h2><p class="hint">This copy of the app hasn't been linked to its Firebase project yet. Follow the setup guide, then reload.</p><a class="btn primary" href="?sample=1">Try it with sample data</a></section>`;
}
// Opened inside another app's browser (WhatsApp, Facebook, the Google app…)? Google won't let you sign in there.
function inAppBrowser(){
  const ua = navigator.userAgent || '';
  try { if ((window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone) return null; } catch (_) {}
  if (/WhatsApp/i.test(ua)) return 'WhatsApp';
  if (/FBAN|FBAV|FB_IAB|FBIOS/i.test(ua)) return 'Facebook';
  if (/Instagram/i.test(ua)) return 'Instagram';
  if (/Messenger/i.test(ua)) return 'Messenger';
  if (/Snapchat/i.test(ua)) return 'Snapchat';
  if (/GSA\//.test(ua)) return 'the Google app';
  if (/Android/.test(ua) && /; wv\)/.test(ua)) return 'another app';
  if (/iPhone|iPad|iPod/.test(ua) && !/Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua)) return 'another app';
  return null;
}
function inAppHtml(){
  const where = inAppBrowser(); if (!where) return '';
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent || ''); const url = location.href.split('#')[0];
  const open = ios ? `x-safari-${url}` : `intent://${location.host}${location.pathname}${location.search}#Intent;scheme=https;package=com.android.chrome;end`;
  return `<div class="inapp"><b>You've opened this inside ${esc(where)}</b><p>Google sign-in doesn't work here. Open the app in ${ios ? 'Safari' : 'Chrome'} instead, then add it to your Home Screen so you go straight in next time.</p>
    <div class="inapp-btns"><a class="btn primary" href="${esc(open)}">Open in ${ios ? 'Safari' : 'Chrome'}</a><button class="btn" data-act="copy" data-text="${esc(url)}">Copy link</button></div>
    <p class="hint">If the button doesn't work, tap ${ios ? '<b>⋯</b> or the share button' : '<b>⋮</b>'} and choose <b>Open in ${ios ? 'Safari' : 'Chrome'}</b>, or copy the link into ${ios ? 'Safari' : 'Chrome'}. Signing in with email below works here too.</p></div>`;
}
function viewSignin(){
  if (SAMPLE) {
    const ids = [['organiser@example.com','Organiser (admin)']].concat(sampleGolfers().map(g => [g[3], g[0]]), [['newgolfer@example.com','Someone new (not on the list yet)']]);
    return `<section class="signin"><span class="eyebrow">Sample league</span><h1>Sign in as…</h1><p class="hint">Pick someone to see the app from their side. In the real app everyone signs in with their own Google account or email.</p>${inAppHtml()}
      <ul class="list">${ids.map(([e,n]) => `<li><button class="row" data-act="sampleSignin" data-email="${esc(e)}"><span class="avatar">${esc(initials(n))}</span><span class="row-main"><span class="row-title">${esc(n)}</span><span class="row-sub">${esc(e)}</span></span><span></span></button></li>`).join('')}</ul></section>`;
  }
  const up = S.signinMode === 'signup';
  return `<section class="signin">
    <span class="eyebrow">Welcome</span><h1>${up ? 'Create your account' : 'Sign in'}</h1>
    <p class="hint">Use the email address the organiser has for you. That's how the app knows which golfer you are.</p>
    ${inAppHtml()}
    <button class="btn block gbtn" data-act="google"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.5 12.3c0-.8-.1-1.5-.2-2.3H12v4.3h5.9a5 5 0 0 1-2.2 3.3v2.7h3.5c2.1-1.9 3.3-4.7 3.3-8z"/><path fill="#34A853" d="M12 23c3 0 5.4-1 7.2-2.7l-3.5-2.7c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.2v2.8A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.8 14.2a6.6 6.6 0 0 1 0-4.2V7.2H2.2a11 11 0 0 0 0 9.8l3.6-2.8z"/><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.1-3.1A11 11 0 0 0 2.2 7.2L5.8 10C6.7 7.3 9.1 5.4 12 5.4z"/></svg>Continue with Google</button>
    <div class="or"><span>or with email</span></div>
    <form data-form="${up ? 'signup' : 'signin'}" class="stack">
      <label class="field"><span>Email</span><input type="email" id="si-email" name="email" autocomplete="email" required></label>
      <label class="field"><span>Password</span><input type="password" id="si-pw" name="pw" autocomplete="${up ? 'new-password' : 'current-password'}" minlength="6" required></label>
      <button class="btn primary block" type="submit" ${S.busy ? 'disabled' : ''}>${up ? 'Create account' : 'Sign in'}</button>
    </form>
    <div class="signin-links">${up ? '<button class="textbtn" data-act="signinMode" data-v="signin">I already have an account</button>' : '<button class="textbtn" data-act="signinMode" data-v="signup">Create an account</button><button class="textbtn" data-act="forgot">Forgot password</button>'}</div>
  </section>`;
}
function viewVerify(){
  return `<section class="signin"><span class="eyebrow">One more step</span><h1>Check your email</h1><p class="hint">We sent a link to <b>${esc(S.user.email)}</b>. Tap it to confirm your address, then come back here.</p>
    <button class="btn primary block" data-act="verified">I've confirmed my email</button><button class="btn block" data-act="resendVerify">Send the link again</button><button class="textbtn" data-act="signout">Use a different account</button></section>`;
}
function viewNoMember(){
  const r = D.myReq;
  if (r) return `<section class="signin"><span class="eyebrow">Request sent</span><h1>Waiting for the organiser</h1><p class="hint">You asked to join as <b>${esc(r.name)}</b>${r.hi != null ? `, handicap ${esc(fmtHi(r.hi))}` : ''}. The app opens by itself as soon as the organiser lets you in, so you can leave this screen and come back.</p>
    <p class="hint">Signed in as <b>${esc(S.user.email)}</b>.</p>
    <button class="btn block" data-act="recheck">Check again</button><button class="textbtn" data-act="cancelReq">Cancel my request</button><button class="textbtn" data-act="signout">Sign out</button></section>`;
  return `<section class="signin"><span class="eyebrow">Not on the list yet</span><h1>Ask to join</h1><p class="hint">You're signed in as <b>${esc(S.user.email)}</b>, which isn't on the golfer list yet. Send your details and the organiser will let you in.</p>
    <form data-form="joinReq" class="stack">
      <label class="field"><span>Your name</span><input type="text" id="jr-name" name="name" autocomplete="name" maxlength="60" value="${esc(S.user.name || '')}" required></label>
      <label class="field"><span>Handicap index</span><input type="text" id="jr-hi" name="hi" inputmode="decimal" placeholder="e.g. 14.2"></label>
      <div class="field"><span>Card</span><div class="radios">${radio('jgender','M',"Men's", true)}${radio('jgender','L',"Ladies' (red)", false)}</div></div>
      <button class="btn primary block" type="submit">Ask to join</button>
    </form>
    <p class="hint">Already on the list under a different email? Say so to the organiser and they'll link this one to you.</p>
    <button class="textbtn" data-act="signout">Use a different account</button></section>`;
}
function viewBootstrap(){
  return `<section class="signin"><span class="eyebrow">First-time setup</span><h1>Set yourself up as organiser</h1><p class="hint">Nobody runs this league yet. If you're the organiser, tap below. You'll be able to add golfers, competitions and other organisers.</p>
    <button class="btn primary block" data-act="bootstrap">I'm the organiser</button><button class="textbtn" data-act="signout">Sign out</button></section>`;
}

/* ----- Competitions ----- */
function viewComps(){
  const comps = Object.values(D.comps).sort((a,b) => String(b.date||'').localeCompare(String(a.date||'')));
  if (!comps.length) return backBtn('More', 'toMore') + emptyComps();
  let h = backBtn('More', 'toMore');
  h += `<div class="sec-head" style="margin-top:0px"><h2>All competitions</h2>${S.isAdmin ? '<button class="btn small" data-act="newComp">+ New competition</button>' : ''}</div>`;
  h += '<ul class="list">' + comps.map(c => {
    const p = dParts(c.date); const fin = c.status === 'final';
    const lb = fin ? leaderboard(c) : null;
    const win = lb && lb.ranked[0] ? ' · Won by ' + esc(lb.ranked.filter(r => r.pos === 1).map(r => r.golfer.name).join(' & ')) : '';
    const rs = compRounds(c);
    return `<li><button class="row" data-act="openComp" data-id="${esc(c.id)}"><span class="row-date"><b>${p.day}</b>${p.mon}</span><span class="row-main"><span class="row-title">${esc(c.name)}</span><span class="row-sub">${roundsVary(c) ? 'Mixed formats' : esc((FORMATS[rcfg(c, rs[0].n).format]||FORMATS.stableford).short)} · ${rs.length > 1 ? `best ${compBest(c)} of ${rs.length}` : `${rcfg(c, rs[0].n).holes.length} holes`}${win}</span></span><span class="pill ${fin ? 'final' : 'open'}">${fin ? 'Final' : 'Open'}</span></button></li>`;
  }).join('') + '</ul>';
  return h;
}
/* ---------- Organiser notifications (free ntfy app) and the activity list ---------- */
// The private channel name lives on config/admins, which every signed-in user can read, so even people
// asking to join can send a notification. The organiser's own actions don't notify anyone.
function notifyTopic(){ const t = D.admins && D.admins.notify; return typeof t === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(t) ? t : null; }
function sendNotify(title, msg, tags, force){
  const topic = notifyTopic(); if (!topic || (S.adminRole && !force)) return;
  if (SAMPLE) { (window.__notifyLog = window.__notifyLog || []).push({title, msg, tags}); return; }
  const url = `https://ntfy.sh/${encodeURIComponent(topic)}?title=${encodeURIComponent(title)}${tags ? '&tags=' + encodeURIComponent(tags) : ''}`;
  try { fetch(url, {method:'POST', body:msg, mode:'no-cors', keepalive:true}).catch(() => {}); } catch (_) {}
}
function cardCounts(cid, round, gid){ const c = D.comps[cid]; if (!c) return false; const sc = scoreCard(c, round, gid); return !!(sc.valid || (sc.twosOnly && sc.complete && sc.marked && sc.photoOk)); }
// Tell the organiser when a golfer's card has just started counting (complete and ticked as signed).
function notifyIfDone(cid, round, gid, before){
  if (before || !cardCounts(cid, round, gid)) return;
  const c = D.comps[cid]; const sc = scoreCard(c, round, gid); const u = unitFor(sc.rc.format);
  const k = cardCheck(sc);
  sendNotify(`${gName(gid)} · round ${round} ${sc.twosOnly ? "2's card" : 'card'} in`, `${sc.twosOnly ? "2's only · " : ''}${cardValueText(sc)}${u ? ' ' + u : ''}, signed by ${markerName(sc.card)} · ${c.name}${k ? `\n⚠ Check the card: ${k.short}` : ''}`, k ? 'warning' : 'white_check_mark');
}
function seenAt(){ try { return Number(localStorage.getItem('rgc-activity-seen')) || 0; } catch (_) { return 0; } }
function activityItems(){
  const out = []; const since = Date.now() - 14 * 864e5; const t = x => msOf(x);
  Object.entries(D.requests || {}).forEach(([email, r]) => { if (t(r.createdAt)) out.push({t:t(r.createdAt), text:`${r.name} asked to join`, act:'joinList'}); });
  Object.values(D.entries).forEach(e => { const g = D.golfers[e.golferId], c = D.comps[e.compId]; if (!g || !c) return;
    if (t(e.createdAt)) out.push({t:t(e.createdAt), text:`${g.name} entered ${c.name}`});
    if (e.claimed && !e.paid && t(e.claimedAt)) out.push({t:t(e.claimedAt), text:`${g.name} says they've paid${e.claimMethod && METHODS[e.claimMethod] ? ' by ' + METHODS[e.claimMethod] : ''}`, act:'payments', id:c.id}); });
  Object.values(D.twos).forEach(x => { const g = D.golfers[x.golferId], c = D.comps[x.compId]; if (!g || !c) return;
    if (x.claimed && !x.paid && t(x.claimedAt)) out.push({t:t(x.claimedAt), text:`${g.name} is in the 2's for round ${x.round} · says they paid${x.claimMethod && METHODS[x.claimMethod] ? ' by ' + METHODS[x.claimMethod] : ''}`, act:'twosOpen', cid:c.id, round:x.round}); });
  Object.values(D.cards).forEach(card => { const g = D.golfers[card.golferId], c = D.comps[card.compId]; if (!g || !c) return;
    if (t(card.startedAt)) out.push({t:t(card.startedAt), text:`${g.name} started round ${card.round}`, card});
    if (t(card.updatedAt) && card.updatedBy !== (S.user && S.user.uid)) { const sc = scoreCard(c, card.round, card.golferId); const u = unitFor(sc.rc.format);
      if (sc.valid) { const k = cardCheck(sc); out.push({t:t(card.updatedAt), text:`${g.name}'s round ${card.round} card counts: ${cardValueText(sc)}${u ? ' ' + u : ''}, signed by ${markerName(card)}${k ? ` · ⚠ check the card (${k.short})` : ''}`, card}); } } });
  return out.filter(x => x.t > since && x.t <= Date.now() + 60000).sort((a, b) => b.t - a.t);
}
function agoText(ms){ const m = Math.round((Date.now() - ms) / 60000); if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`; const h = Math.round(m / 60); if (h < 24 && new Date(ms).getDate() === new Date().getDate()) return `${h} hr ago`; return whenText(ms); }
function newActivity(){ if (!S.isAdmin) return 0; const seen = seenAt(); return activityItems().filter(x => x.t > seen).length; }
function activityHtml(){
  const items = activityItems(); if (!items.length) return '';
  const seen = seenAt(); const fresh = items.filter(x => x.t > seen).length; const shown = items.slice(0, S.actMore ? 25 : 6);
  let h = `<div class="sec-head"><h2>Activity${fresh ? ` <span class="newpill">${fresh} new</span>` : ''}</h2>${fresh ? '<button class="btn small" data-act="actSeen">Mark as seen</button>' : ''}</div><ul class="list act">`;
  h += shown.map(x => { const attrs = x.card ? `data-act="openCard" data-cid="${esc(x.card.compId)}" data-round="${x.card.round}" data-gid="${esc(x.card.golferId)}"` : x.act ? `data-act="${x.act}" ${x.id ? `data-id="${esc(x.id)}"` : ''}${x.cid ? ` data-cid="${esc(x.cid)}" data-round="${x.round}"` : ''}` : '';
    const inner = `<span class="act-dot ${x.t > seen ? 'on' : ''}"></span><span class="act-text">${esc(x.text)}</span><span class="act-time">${esc(agoText(x.t))}</span>`;
    return `<li>${attrs ? `<button class="act-row" ${attrs}>${inner}</button>` : `<div class="act-row">${inner}</div>`}</li>`; }).join('') + '</ul>';
  if (items.length > shown.length) h += `<button class="textbtn" data-act="actMore">Show more</button>`;
  return h;
}

/* ----- Home: this month at a glance, with the golfer's own card first ----- */
// Test competitions are only seen by organisers, and only become Home's month while an organiser is trying one out.
function testComp(){ return Object.values(D.comps).find(c => c.test && c.status !== 'final') || null; }
function testing(){ return !!(S.adminRole && S.testFocus && testComp()); }
function openComps(){ return Object.values(D.comps).filter(c => c.status !== 'final' && (!c.test || S.adminRole)).sort((a,b) => String(a.date||'').localeCompare(String(b.date||''))); }
// The month that's running now: one with a round open, else one with a round coming up, else the latest unfinished one.
function currentComp(){
  if (testing()) return testComp();
  const open = openComps().filter(c => !c.test); const has = st => c => compRounds(c).some(r => roundState(r) === st);
  return open.find(has('open')) || open.find(has('upcoming')) || open[open.length - 1] || null;
}
function lastFinal(){ return Object.values(D.comps).filter(c => c.status === 'final' && !c.test).sort((a,b) => String(b.date||'').localeCompare(String(a.date||'')))[0] || null; }
function potLine(c){ const st = compStats(c); return `Pot ${euro(st.pot)} · Winner ${euro(st.prizes[0] || 0)} · Runner-up ${euro(st.prizes[1] || 0)}${st.hasBest ? ` · Best score ${euro(st.bestAmt)}` : ''}`; }
function roundInfo(c, n){ const rc = rcfg(c, n); return `${(FORMATS[rc.format] || FORMATS.stableford).short} · ${rc.holes.length} holes · ${(TEES[rc.tee] || TEES.white).name} tees`; }
function viewHome(){
  let h = pushNagHtml() + todoHtml(openComps());
  const c = currentComp();
  if (!c) {
    if (!Object.keys(D.comps).length) return h + emptyComps();
    h += `<section class="hero"><span class="eyebrow">Pot of Gold</span><h1 class="hero-title">No month running</h1><p class="hero-sub">${S.isAdmin ? 'Create the next month and it shows here for everyone.' : 'The organiser will post the next month here.'}</p>${S.isAdmin ? '<button class="btn primary block" data-act="newComp">New competition</button>' : ''}</section>`;
    const last = lastFinal(); return h + (last ? miniTable(last) : '');
  }
  if (c.test) h += `<p class="banner testbanner"><b>Test competition.</b> Nothing here counts or shows to golfers. <button class="textbtn" data-act="testEnd">Finish testing</button></p>`;
  h += homeHero(c) + creditHomeNote(c) + (twosOn() ? (() => { const x = twosNow(); return x ? twosPanelHtml(x) : ''; })() : '') + miniTable(c) + (S.isAdmin ? activityHtml() : '');
  const last = lastFinal(); if (last && last.id !== c.id) h += lastMonthHtml(last);
  return h;
}
// "Next step" on Home: the one thing a golfer needs to do now, as one big button, with a row showing how far along they are.
function nextStep(c){
  const me = S.myGid; if (!c || !me || S.isAdmin || c.status !== 'open') return null;
  const e = entryOf(c.id, me); const ps = payState(e); const rs = compRounds(c);
  const open = rs.find(r => roundState(r) === 'open'); const next = rs.find(r => roundState(r) === 'upcoming');
  const tw = open && twosOn() ? twosOf(c.id, open.n, me) : null; const only = !e && !!tw;
  const steps = only ? ['Start', 'Scores', 'Signed', 'Sent'] : ['Enter', 'Pay', 'Start', 'Scores', 'Signed', 'Sent'];
  const payBtn = e && ps === 'unpaid' ? `<button class="btn block" style="margin-top:8px" data-act="pay" data-id="${esc(c.id + '/' + me)}">Pay my ${euro(compFee(c))} entry</button>` : '';
  const mk = (at, title, text, btn, extra) => ({at: only ? Math.max(0, at - 2) : at, steps, title, text, btn: btn && at > 1 && at < 6 && !btn.includes('data-act="pay"') ? btn + payBtn : btn, extra, unpaid: !only && ps === 'unpaid'});
  const cid = esc(c.id);
  if (!e && !tw) return stillToPlay(c) ? mk(0, `Enter ${c.name}`, `${euro(compFee(c))} covers all ${rs.length} rounds, and your best ${compBest(c)} count.`, `<button class="btn primary block big" data-act="selfEnter" data-cid="${cid}">Enter now</button>`) : null;
  if (e && ps === 'unpaid' && !open) return mk(1, `Pay your ${euro(compFee(c))} entry`, payDeadlineOn(c) && next ? `Pay by ${payByText(next)} to play round ${next.n}. Pay on Revolut, then tap I've paid.` : 'Pay on Revolut, then tap I\'ve paid.', `<button class="btn primary block big" data-act="pay" data-id="${esc(c.id + '/' + me)}">Pay now</button>`);
  if (!open) return next ? mk(2, `Next: round ${next.n}, ${dParts(next.from).dow} ${dParts(next.from).day} ${dParts(next.from).mon}`, 'When you get to the course, tap Start my round here before you tee off.', '', 'wait') : null;
  const card = cardOf(c.id, open.n, me); const sc = scoreCard(c, open.n, me); const at = `data-cid="${cid}" data-round="${open.n}" data-gid="${esc(me)}"`;
  const tw2 = twosOn() ? (twosIn(twosOf(c.id, open.n, me)) ? " You're in the 2's this round." : twosWindowOpen(c.id, open.n, me) ? " It'll ask about the 2's club." : '') : '';
  if (!cardStarted(card) && payLocked(c.id, open.n, me)) return Object.assign(mk(1, `Pay to play round ${open.n}`, `Your ${euro(compFee(c))} entry was due by the night before. Pay now, tap I've paid, and you can start straight away.`, `<button class="btn primary block big" data-act="pay" data-id="${esc(c.id + '/' + me)}">Pay now</button>`), {locked:true});
  if (!cardStarted(card)) return canStart(c.id, open.n) ? mk(2, `Start round ${open.n}`, `Tap this at the course, before you tee off. You get one go at this round.${tw2}`, `<button class="btn primary block big" data-act="startRound" data-cid="${cid}" data-round="${open.n}">Start my round</button>`) : null;
  if (cardLocked(card) || roundShut(card)) return sc.valid || cardCounts(c.id, open.n, me) ? mk(6, `Round ${open.n} done`, 'Your card counts. Well played!', '', 'done') : mk(6, `Round ${open.n} is closed`, "Your card wasn't finished in time, so this round doesn't count. Your best rounds still count.", '', 'missed');
  if (!sc.complete) return mk(3, 'Enter your scores', sc.filled ? `${sc.filled} of ${sc.rc.holes.length} holes in. Carry on from where you left off.` : `Type in your score for each hole, by ${deadlineText(card) || 'midnight'}.`, `<button class="btn primary block big" data-act="nextScores" ${at}>${sc.filled ? 'Carry on entering' : 'Enter my scores'}</button>`);
  if (!sc.marked) return mk(4, 'Add your marker', "Type your marker's name and tick that they've signed your card.", `<button class="btn primary block big" data-act="openCard" ${at}>Add my marker</button>`);
  if (!sc.photoOk && photoPending(card)) return mk(5, 'Photo saved on your phone', `It hasn't gone up yet, probably no signal. It uploads by itself as soon as you have signal, so there's nothing to send and nobody to chase. It needs to be up by ${deadlineText(card) || 'midnight'}, so keep the app on your phone. Your card counts once it's uploaded.`, `<button class="btn primary block big" data-act="uploadNow">Try uploading now</button>`);
  if (!sc.photoOk) return mk(5, 'Upload a photo of your card', 'Take a photo of your signed card and upload it here. The organiser checks it against your scores. It only counts once it\'s uploaded.', `<button class="btn primary block big" data-act="sendCard" ${at}>${ICONS.camera}Upload my card</button>`);
  return mk(6, `All done for round ${open.n}`, 'Your card counts. Well played!', '', 'done');
}
function nextStepHtml(c){
  const n = nextStep(c); if (!n) return '';
  const done = n.extra === 'done', missed = n.extra === 'missed';
  return `<section class="nextstep ${done ? 'done' : missed ? 'missed' : ''}"><span class="eyebrow">${done ? 'Done' : missed ? 'Missed' : 'Your next step'}</span><h2>${esc(n.title)}</h2><p>${esc(n.text)}</p>${n.btn || ''}
    <ol class="ns-steps" aria-label="Your progress">${n.steps.map((t, i) => `<li class="${i < n.at && !(t === 'Pay' && n.unpaid) ? 'ok' : i === n.at && !done && !missed && n.extra !== 'wait' ? 'now' : ''}">${t}</li>`).join('')}</ol></section>`;
}
function homeHero(c){
  const rs = compRounds(c); const open = rs.find(r => roundState(r) === 'open'); const next = rs.find(r => roundState(r) === 'upcoming');
  const me = S.myGid; const e = me ? entryOf(c.id, me) : null; const fee = compFee(c); const cid = esc(c.id);
  let h = `<section class="hero"><span class="eyebrow">${esc(c.name)}${rs.length > 1 ? ` · best ${compBest(c)} of ${rs.length} rounds` : ''}</span>`;
  if (open) h += `<h1 class="hero-title">Round ${open.n} is open</h1><p class="hero-sub">${esc(roundLabel(open))} · ${esc(roundInfo(c, open.n))}</p>`;
  else if (next) { const d = dParts(next.from); h += `<h1 class="hero-title">Round ${next.n} opens ${d.dow} ${d.day} ${d.mon}</h1><p class="hero-sub">Open ${esc(daysText(next))} · ${esc(roundInfo(c, next.n))}</p>`; }
  else h += `<h1 class="hero-title">All rounds played</h1><p class="hero-sub">The results are final once the organiser finalises the month.</p>`;
  const t2only = me && !e && open && twosOn() ? twosOf(c.id, open.n, me) : null; const ns = !!nextStep(c);
  h += nextStepHtml(c);
  if (t2only) h += myRoundHtml(c, open, true);
  if (me && !e && ns && !t2only) { h += `<p class="hero-text">Entry is ${euro(fee)} and covers all ${rs.length} round${rs.length === 1 ? '' : 's'}. Your best ${compBest(c)} card${compBest(c) === 1 ? '' : 's'} count.</p>${payNote(c)}`; }
  else if (me && !e) {
    h += `<p class="hero-text">${t2only ? `You're playing the 2's only this round. To play for the monthly prize too, enter ${esc(c.name)}. ` : ''}Entry is ${euro(fee)} and covers all ${rs.length} round${rs.length === 1 ? '' : 's'}. Your best ${compBest(c)} card${compBest(c) === 1 ? '' : 's'} count.</p><button class="btn primary block big" data-act="selfEnter" data-cid="${cid}">Enter ${esc(c.name)}</button>${payNote(c)}`;
  } else if (me && e) {
    if (open) h += myRoundHtml(c, open, false);
    const ps = payState(e);
    if (ps === 'unpaid' && !ns) h += payWarnHtml(c, me) || `<div class="paynote"><span>Your ${euro(fee)} entry isn't paid yet.</span><button class="btn small primary" data-act="pay" data-id="${esc(c.id + '/' + me)}">Pay now</button></div>`;
    else if (ps === 'claimed') h += `<p class="hint">Payment sent. The organiser is checking it.</p>`;
    h += positionHtml(c);
  } else if (S.isAdmin) {
    const st = compStats(c); h += `<dl class="figs"><div><dt>Entries</dt><dd>${st.entries}</dd></div><div><dt>Paid</dt><dd>${st.paid}</dd></div><div><dt>Pot</dt><dd>${euro(st.pot)}</dd></div></dl>`;
  }
  if (S.isAdmin) h += `<button class="btn block" data-act="openComp" data-id="${cid}">Manage ${esc(c.name)}</button>`;
  if (S.isAdmin && open && c.status === 'open' && iso(new Date()) === open.to) h += `<button class="btn block" style="margin-top:8px" data-act="roundClose" data-cid="${cid}" data-round="${open.n}">Close round ${open.n}</button>`;
  return h + '</section>';
}
function myRoundHtml(c, open, only){
  const me = S.myGid; const cid = esc(c.id); let h = ''; const ns = !!nextStep(c);
  const sc = scoreCard(c, open.n, me); const done = sc.complete && sc.marked && sc.photoOk; const needPhoto = sc.complete && sc.marked && !sc.photoOk; const u = unitFor(sc.rc.format); const card = sc.card;
  const val = `${cardValueText(sc)}${u ? ' ' + u : ''}`; const late = cardLocked(card); const label = only ? `Your 2's card · round ${open.n}` : `Your round ${open.n} card`;
  if (canStart(c.id, open.n)) {
    h += `<div class="mycard"><span class="label">${label}</span><b>Not started yet</b></div>`;
    if (ns) return h;
    h += `<button class="btn primary block big" data-act="startRound" data-cid="${cid}" data-round="${open.n}">Start my round</button>`;
    h += only ? `<p class="hint">Tap this before you tee off. This card is just for the 2's, not the monthly competition. ${signRule('Enter it')} by midnight that day.</p>`
      : `<p class="hint">Tap this before you tee off. You get one go at this round. ${signRule('Enter it')} by midnight that day, or it doesn't count.${twosOn() ? (twosIn(twosOf(c.id, open.n, me)) ? " You're in the 2's this round." : twosWindowOpen(c.id, open.n, me) ? " It'll ask about the 2's club." : '') : ''}</p>`;
  } else if (cardStarted(card) || (card && card.scores && Object.keys(card.scores).length)) {
    const status = done ? `${val} · signed by ${markerName(card)}` : late ? "Not finished by midnight, so it doesn't count" : !sc.filled ? 'No scores yet' : !sc.complete ? `Thru ${sc.filled} of ${sc.rows.length} holes` : sc.nr ? 'No return (picked up)' : needPhoto ? (photoPending(card) ? `${val} · photo saved on your phone, uploading when you have signal` : `${val} · upload a photo of your card`) : `${val} · not ticked as signed yet`;
    const timing = cardStarted(card) ? (late ? `Started ${whenText(card.startedAt)} · locked at midnight` : `Started ${whenText(card.startedAt)} · enter by ${deadlineText(card)}`) : '';
    h += `<div class="mycard ${done ? 'ok' : late || sc.complete ? 'warn' : ''}"><span class="label">${label}</span><b>${esc(status)}</b>${timing ? `<small>${esc(timing)}</small>` : ''}${done ? `<span class="okmark">${only ? 'In' : 'Counts'}</span>` : ''}</div>`;
    if (late) h += `<button class="btn block" data-act="openCard" data-cid="${cid}" data-round="${open.n}" data-gid="${esc(me)}">View my card</button>`;
    else if (ns) { if (sc.filled) h += `<button class="btn block" data-act="openCard" data-cid="${cid}" data-round="${open.n}" data-gid="${esc(me)}">Open my card</button>`; }
    else {
      if (needPhoto) h += photoPending(card) ? `<button class="btn primary block big" data-act="uploadNow">Try uploading now</button>` : `<button class="btn primary block big" data-act="sendCard" data-cid="${cid}" data-round="${open.n}" data-gid="${esc(me)}">${ICONS.camera}Upload a photo of my card</button>`;
      h += `<button class="btn ${needPhoto ? '' : 'primary'} block big" style="margin-top:8px" data-act="openCard" data-cid="${cid}" data-round="${open.n}" data-gid="${esc(me)}">${sc.filled ? 'Open my card' : 'Enter my scores'}</button>`;
      if (!done) h += `<p class="hint">Get your card signed by your marker, then enter your scores by ${esc(deadlineText(card) || 'midnight')}. Add the marker's name, tick that it's signed${photoRequired(card) ? ', and upload a photo of the card' : ''}.</p>`;
    }
  } else if (!only) {
    h += `<div class="mycard warn"><span class="label">${label}</span><b>Not started</b></div>`;
  }
  return h;
}
function positionHtml(c){
  const lb = leaderboard(c); const row = lb.all.find(r => r.gid === S.myGid); if (!row) return '';
  if (!row.count) return `<div class="mypos"><span class="label">This month</span><b class="mypos-none">No counting cards yet</b></div>`;
  const u = monthUnit(c); const best = compBest(c); const leader = lb.ranked[0];
  const lg = rankByLeague(c); const val = r => lg ? `${r.points} league pt${r.points === 1 ? '' : 's'}` : `${monthText(r, c)}${u ? ' ' + u : ''}`;
  const sub = lg ? `${val(row)} · ${monthText(row, c)}${u ? ' ' + u : ''} from ${row.count} of ${best} card${best === 1 ? '' : 's'}` : `${monthText(row, c)}${u ? ' ' + u : ''} from ${row.count} of ${best} card${best === 1 ? '' : 's'}`;
  let lead = '';
  if (row.pos === 1 && !row.tied) { const second = lb.ranked.find(r => r.pos === 2); lead = second ? `Ahead of ${second.golfer.name}, ${val(second)}` : ''; }
  else if (leader && leader.gid !== row.gid) lead = `Leader: ${leader.golfer.name}, ${val(leader)}`;
  return `<div class="mypos"><span class="label">This month</span><div class="mypos-line"><b class="mypos-place">${row.tied ? 'T' : ''}${ord(row.pos)}</b><span class="mypos-sub">${esc(sub)}</span></div><div class="rcells">${roundCells(c, row)}</div>${lead ? `<p class="hint">${esc(lead)}</p>` : ''}${needHtml(c)}</div>`;
}
// "What you need": the score in the next round that would take this golfer past the place above them, as the table
// stands now (others still to play, so it's a target, not a promise). Only for formats where a higher score is better.
function needText(c){
  const lb = leaderboard(c); const row = lb.ranked.find(r => r.gid === S.myGid); const mf = {format: monthMode(c).format};
  if (!row || !higher(mf) || c.status !== 'open' || row.pos === 1) return null;
  const nr = compRounds(c).find(r => { const st = roundState(r); const card = cardOf(c.id, r.n, S.myGid); return (st === 'open' && !cardStarted(card)) || st === 'upcoming'; }); if (!nr) return null;
  const T = row.pos > 3 ? lb.ranked.find(r => r.pos <= 3 && r.pos === Math.max(...lb.ranked.filter(x => x.pos <= 3).map(x => x.pos))) : lb.ranked.find(r => r.pos === 1);
  if (!T || T.gid === row.gid) return null;
  const goal0 = T.pos === 1 ? 'top of the table' : `${ord(T.pos)} place`;
  if (rankByLeague(c)) {
    // League points: the worst place in the next round that would lift this golfer's points above the target's,
    // using their best rounds' points (the new round only counts if it's one of their best).
    const mine = monthPoints(c)[row.gid] || {byRound: {}}; const best = compBest(c);
    const total = p => Object.values(Object.assign({}, mine.byRound, {[nr.n]: pointsForPlace(c, p)})).sort((a, b) => b - a).slice(0, best).reduce((a, x) => a + x, 0);
    const field = Math.max(1, roundBoard(c, compRounds(c)[0].n).ranked.length, fieldSize(c));
    let place = 0; for (let p = field; p >= 1; p--) if (total(p) > T.points) { place = p; break; }
    if (!place) return null;
    return {x: null, place, text: place >= field ? `As it stands, any card that counts in round ${nr.n} would take you past ${T.golfer.name} into ${goal0}.` : `As it stands, finishing ${place === 1 ? '1st' : ord(place) + ' or better'} in round ${nr.n} would take you past ${T.golfer.name} into ${goal0}.`};
  }
  const best = compBest(c); const vals = row.counted.map(x => x.v); const worst = vals.length ? Math.min(...vals) : 0;
  const full = row.count >= best; const nCount = full ? row.count : row.count + 1; const base = full ? row.total - worst : row.total;
  if (nCount < T.count) return null;
  const goal = T.pos === 1 ? 'top of the table' : `${ord(T.pos)} place`; const u = unitFor(rcfg(c, nr.n).format) || 'points';
  if (nCount > T.count) return {x: null, text: `As it stands, any card that counts in round ${nr.n} would take you past ${T.golfer.name} into ${goal}.`};
  let x = Math.floor(T.total - base) + 1; if (full) x = Math.max(x, Math.floor(worst) + 1);
  const max = Math.round(rcfg(c, nr.n).holes.length * 2.6); if (x > max) return null;
  return {x, text: `As it stands, ${x} ${u} in round ${nr.n} would take you past ${T.golfer.name} into ${goal}.`};
}
function needHtml(c){
  const n = needText(c); if (!n) return '';
  return `<div class="need"><span class="label">What you need</span><b>${esc(n.text)}</b><span class="hint">Others still have rounds to play, so treat it as a target.${n.x !== null && compBest(c) > 1 ? ` Your best ${compBest(c)} count.` : ''}</span></div>`;
}
function miniTable(c){
  const lb = leaderboard(c); const fin = c.status === 'final'; const lg = rankByLeague(c); const u = lg ? 'pts' : monthUnit(c);
  let rows = lb.ranked.slice(0, 5); const mine = lb.ranked.find(r => r.gid === S.myGid); if (mine && !rows.includes(mine)) rows = rows.concat(mine);
  let h = `<div class="sec-head"><h2>${fin ? `${esc(c.name)} · final` : 'Table so far'}</h2><button class="btn small" data-act="openTable" data-id="${esc(c.id)}">Full table</button></div>`;
  const bl = compRounds(c).filter(r => blindRound(c, r.n));
  if (bl.length) h += `<p class="blindline">Round ${bl.map(r => r.n).join(', ')} scores are hidden until your card is in.</p>`;
  if (!rows.length) return h + `<div class="panel"><p class="hint">${bl.length ? 'Nothing to show yet. Hand in your card and the scores show straight away.' : 'The table fills in as signed cards come in.'}</p></div><p class="potline">${esc(potLine(c))}</p>`;
  h += `<ul class="list">${rows.map(r => `<li><button class="mini-row ${r.pos === 1 ? 'first' : ''} ${r.gid === S.myGid ? 'me' : ''}" data-act="openTable" data-id="${esc(c.id)}"><span class="lb-pos">${r.tied ? 'T' : ''}${r.pos}</span><span class="mini-name">${esc(r.golfer.name)}${r.gid === S.myGid ? ' <small>(you)</small>' : ''}</span><span class="mini-score">${lg ? r.points : esc(monthText(r, c))}${u ? `<small>${u}</small>` : ''}</span></button></li>`).join('')}</ul>`;
  return h + `<p class="potline">${esc(potLine(c))}</p>`;
}
function lastMonthHtml(c){
  const lb = leaderboard(c); const names = p => lb.ranked.filter(r => r.pos === p).map(r => r.golfer.name).join(' & ');
  const w = names(1), ru = names(2); if (!w) return ''; const d = dParts(c.date);
  return `<div class="sec-head"><h2>Last month</h2></div><ul class="list"><li><button class="row" data-act="openTable" data-id="${esc(c.id)}"><span class="row-date"><b>${d.day}</b>${d.mon}</span><span class="row-main"><span class="row-title">${esc(c.name)}</span><span class="row-sub">Won by ${esc(w)}${ru ? ' · runner-up ' + esc(ru) : ''}</span></span><span class="pill final">Final</span></button></li></ul>`;
}
// What's next in a month, for reminders: the open round, or the next one coming up.
function roundLine(c){
  const rs = compRounds(c); const open = rs.find(r => roundState(r) === 'open'); const next = rs.find(r => roundState(r) === 'upcoming');
  if (open) return `Round ${open.n} is open now (${roundLabel(open)}).`;
  if (next) return `Round ${next.n} is on ${roundLabel(next)}.`;
  return '';
}
function stillToPlay(c){ return compRounds(c).some(r => roundState(r) !== 'played'); }
// Golfers who haven't entered the month yet, and entries not paid (and not marked as paid by the golfer).
function chaseLists(c){
  const notEntered = stillToPlay(c) ? sortedGolfers().filter(g => !entryOf(c.id, g.id)) : [];
  const unpaid = entriesFor(c.id).filter(e => payState(e) === 'unpaid').map(e => D.golfers[e.golferId]).filter(Boolean).sort(byName);
  return {notEntered, unpaid};
}
// A reminder strip at the top of every tab (Home already shows the same buttons) for a golfer who hasn't entered or paid.
function nudgeHtml(){
  if (!S.myGid || S.view === 'home') return '';
  const c = currentComp(); if (!c) return '';
  const e = entryOf(c.id, S.myGid); const line = roundLine(c);
  if (!e && stillToPlay(c)) return `<div class="nudge"><span><b>You haven't entered ${esc(c.name)} yet</b>${line ? `<small>${esc(line)}</small>` : ''}</span><button class="btn small primary" data-act="selfEnter" data-cid="${esc(c.id)}">Enter now</button></div>`;
  if (e && payState(e) === 'unpaid') return `<div class="nudge"><span><b>Your ${euro(compFee(c))} entry isn't paid yet</b><small>Pay through Revolut, then tap I've paid.</small></span><button class="btn small primary" data-act="pay" data-id="${esc(c.id + '/' + S.myGid)}">Pay now</button></div>`;
  if (twosOn()) { const t = Object.values(D.twos).find(x => x.golferId === S.myGid && twosPayState(x) === 'unpaid' && D.comps[x.compId] && (twosItem(x.compId, x.round) || {}).state === 'open');
    if (t) return `<div class="nudge"><span><b>Pay ${euro(twosFee())} to be in the 2's</b><small>Round ${t.round}. It has to be paid before you tee off.</small></span><button class="btn small primary" data-act="twosPay" data-id="${esc(t.compId + '/' + t.round + '_' + S.myGid)}">Pay ${euro(twosFee())}</button></div>`; }
  return '';
}
// Organiser's list of things waiting on them: join requests and payments golfers say they've made.
function todoHtml(open){
  if (!S.isAdmin) return '';
  const items = []; const reqs = Object.keys(D.requests || {}).length;
  if (!S.myGid) items.push(`<li><span class="grp-main"><b>Playing too? Add yourself as a golfer</b><small>Then you can enter your own cards and see the app as golfers do</small></span><button class="btn small primary" data-act="addMe">Add me</button></li>`);
  if (reqs) items.push(`<li><span class="grp-main"><b>${reqs} ${reqs === 1 ? 'person is' : 'people are'} asking to join</b><small>Add them to the golfer list so they can sign in</small></span><button class="btn small primary" data-act="joinList">Review</button></li>`);
  open.forEach(c => { const chk = entriesFor(c.id).filter(e => payState(e) === 'claimed').length;
    if (chk) items.push(`<li><span class="grp-main"><b>${chk} payment${chk === 1 ? '' : 's'} to check</b><small>${esc(c.name)} · check your Revolut, then confirm</small></span><button class="btn small primary" data-act="payments" data-id="${esc(c.id)}">Check</button></li>`); });
  openComps().forEach(c => compRounds(c).filter(r => roundCloseDue(c, r)).forEach(r => items.push(`<li><span class="grp-main"><b>Close round ${r.n}</b><small>${esc(c.name)} · stops new cards${twosOn() ? ", closes the 2's" : ''} and moves everyone on</small></span><button class="btn small primary" data-act="roundClose" data-cid="${esc(c.id)}" data-round="${r.n}">Close</button></li>`)));
  if (twosOn()) { const due = twosLedger().filter(x => twosCloseDue(x) && !roundCloseDue(x.c, x.r));
    if (due.length > 1) items.push(`<li><span class="grp-main"><b>Close the 2's for ${due.length} rounds</b><small>${esc(due.map(x => 'R' + x.r.n).join(', '))} · ${esc(twosResult(due[0]))} first</small></span><button class="btn small primary" data-act="twosOpen" data-cid="${esc(due[0].c.id)}" data-round="${due[0].r.n}">Start</button></li>`);
    else due.forEach(x => items.push(`<li><span class="grp-main"><b>Close the 2's for round ${x.r.n}</b><small>${esc(x.c.name)} · ${esc(twosResult(x))}</small></span><button class="btn small primary" data-act="twosOpen" data-cid="${esc(x.c.id)}" data-round="${x.r.n}">Close</button></li>`)); }
  if (twosOn()) twosLedger().filter(x => x.toConfirm > 0 && x.state !== 'played').forEach(x => items.push(`<li><span class="grp-main"><b>${x.toConfirm} 2's payment${x.toConfirm === 1 ? '' : 's'} to confirm</b><small>${esc(x.c.name)} · round ${x.r.n} · check Revolut, then tick them off</small></span><button class="btn small primary" data-act="twosOpen" data-cid="${esc(x.c.id)}" data-round="${x.r.n}">Confirm</button></li>`));
  const tc = cardsToCheck().filter(x => x.sent).length;
  if (tc) items.push(`<li><span class="grp-main"><b>${tc} card${tc === 1 ? '' : 's'} to check</b><small>Photo${tc === 1 ? '' : 's'} in · check ${tc === 1 ? 'it' : 'them'} against what was entered</small></span><button class="btn small primary" data-act="tab" data-v="cards">Check</button></li>`);
  const cur = currentComp();
  if (cur) { const L = chaseLists(cur); const a = L.notEntered.length, b = L.unpaid.length;
    if (a || b) items.push(`<li><span class="grp-main"><b>${[a ? `${a} not entered` : '', b ? `${b} not paid` : ''].filter(Boolean).join(' · ')}</b><small>${esc(cur.name)} · send the group a reminder</small></span><button class="btn small primary" data-act="remindAll" data-id="${esc(cur.id)}">${ICONS.share}Remind</button></li>`); }
  return items.length ? `<section class="todo"><span class="eyebrow">Needs you · ${items.length}</span><ul class="grp">${items.join('')}</ul></section>` : `<p class="notebox ok" style="margin:0 0 14px"><b>Nothing needs you right now.</b> Cards, payments and the 2's are all up to date.</p>`;
}
function emptyComps(){
  if (!S.isAdmin) return `<section class="empty"><span class="eyebrow">Nothing posted yet</span><h2>No competitions yet</h2><p class="hint">The organiser will post this month's competition here.</p></section>`;
  return `<section class="empty"><span class="eyebrow">Getting started</span><h2>Set up your first month</h2>
    <ol class="steps">
      <li><div><span><b>Add your golfers</b> with their handicap index and email, or share the app link and approve them as they ask to join.</span><span style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn small" data-act="newGolfer">Add a golfer</button><button class="btn small" data-act="invite">Invite</button></span></div></li>
      <li><div><span><b>Create the month.</b> ${cfg().rounds} rounds, open ${esc(usualDaysText())} (you can pick any days); the best ${cfg().best} count.</span><button class="btn small primary" data-act="newComp">New competition</button></div></li>
      <li><div><span><b>Check the settings</b> in Admin: entry fee, Revolut link, prizes and points.</span><button class="btn small" data-act="settingsTab" data-v="money">Open Settings</button></div></li>
    </ol></section>`;
}
function roundsStrip(c){
  const vary = roundsVary(c);
  return `<div class="rstrip">${compRounds(c).map(r => { const st = roundState(r); const rc = rcfg(c, r.n); return `<button class="rtile ${st}" data-act="boardSel" data-v="${r.n}"><span class="rt-n">R${r.n}</span><span class="rt-d">${esc(shortRange(r))}</span>${vary ? `<span class="rt-f">${esc((FORMATS[rc.format] || FORMATS.stableford).short)} · ${rc.holes.length}h · ${esc((TEES[rc.tee] || TEES.white).name)}</span>` : ''}<span class="rt-s">${st === 'open' ? 'Open now' : st === 'played' ? 'Played' : 'Upcoming'}</span></button>`; }).join('')}</div>${monthMode(c).mixed ? `<p class="hint" style="margin-top:6px">Rounds use different formats, so the monthly table adds up Stableford points from each golfer's best ${compBest(c)} cards.</p>` : ''}`;
}
function viewComp(){
  const c = D.comps[S.compId]; if (!c) { S.compId = null; return viewComps(); }
  const lb = leaderboard(c); const st = lb.stats; const k = cfg(); const A = S.isAdmin; const fin = c.status === 'final';
  const kitty = st.pot - st.prizes.reduce((a,b) => a+b, 0) - st.bestAmt; const rs = compRounds(c);
  let h = backBtn('All competitions', 'closeComp');
  h += `<span class="eyebrow">${fin ? 'Final results' : rs.length > 1 ? `${rs.length} rounds · best ${compBest(c)} count` : 'Open'}</span>
    <h1 class="comp-name">${esc(c.name)}</h1><div class="chips">${chipsFor(c)}</div>`;
  if (rs.length > 1) h += roundsStrip(c);
  h += `<dl class="figs four money"><div><dt>Entries</dt><dd>${st.entries}</dd></div><div><dt>Paid</dt><dd>${st.paid}</dd></div><div><dt>Fee</dt><dd>${euro(st.fee)}</dd></div><div><dt>Pot</dt><dd>${euro(st.pot)}</dd></div></dl>
    <div class="prizes">${st.prizes.map((p,i) => `<span class="prize">${i === 0 ? 'Winner' : i === 1 ? 'Runner-up' : ord(i+1)} <b>${euro(p)}</b></span>`).join('')}${st.hasBest ? `<span class="prize">Best score <b>${euro(st.bestAmt)}</b></span>` : ''}${kitty > 0.004 ? `<span class="prize kitty">Kitty <b>${euro(kitty)}</b></span>` : ''}</div>`;
  if (A && st.entries) { const es = entriesFor(c.id); const chk = es.filter(e => payState(e) === 'claimed').length, un = es.filter(e => payState(e) === 'unpaid').length;
    h += `<button class="btn block paysum ${chk ? 'alert' : ''}" data-act="payments" data-id="${esc(c.id)}">Payments${chk ? ` · ${chk} to check` : ''}${un ? ` · ${un} unpaid` : ''}${!chk && !un ? ' · all paid' : ''}</button>`; }
  h += twosSummaryBtn(c);
  h += `<div class="seg" role="group" aria-label="View"><button data-act="compTab" data-v="entries" aria-pressed="${S.compTab === 'entries'}">Entries (${st.entries})</button><button data-act="compTab" data-v="board" aria-pressed="${S.compTab === 'board'}">Leaderboard</button></div>`;
  h += S.compTab === 'board' ? boardHtml(c, lb) : entriesHtml(c, lb);
  if (A) {
    h += `<div class="actions">${fin ? '<button class="btn" data-act="reopen">Reopen scoring</button>' : '<button class="btn primary" data-act="finalise">Finalise results</button>'}<button class="btn" data-act="editComp">Edit details</button><button class="btn danger" data-act="delComp">Delete</button></div>`;
    if (!fin) h += `<p class="hint" style="margin-top:10px">Finalising locks the month's scores, sets the prize money and makes the handicap changes. League points are given each round (${pointsKeyText(c)}), each golfer's best ${compBest(c)} rounds count, and they become final too.</p>`;
  }
  return h;
}
function pointsKeyText(c){ const k = cfg(); if (c && c.pointsSystem === 'field') { const N = fieldSize(c); return `${N} paid player${N === 1 ? '' : 's'}: winner ${N} + 1 bonus = ${N + 1}, 2nd ${Math.max(1, N - 1)}, then one fewer each place, down to 1`; }
  return k.points.map((p,i) => `${ord(i+1)} ${p}`).join(', ') + `, every other card ${k.entryPoint}`; }
function payNote(c){
  return `<p class="hint">Entry is ${euro(compFee(c))} for the month, paid through Revolut: in the Revolut app, or by debit card, Apple Pay or Google Pay if you don't have Revolut.</p>`;
}
function roundCells(c, row){
  const mixed = monthMode(c).mixed; const val = sc => mixed ? String(sc.pts) : cardValueText(sc);
  return compRounds(c).map(r => { const sc = row.cards.find(x => x.round === r.n); let v = '–', cls = '';
    if (!(sc && sc.filled)) cls = 'none';
    if (sc && sc.filled) { if (sc.counts) { v = val(sc); cls = 'counts'; if (!row.countedNs.has(r.n)) { cls = 'dropped'; } } else { v = sc.complete && (!sc.marked || !sc.photoOk) && (mixed || !sc.nr) ? val(sc) + '*' : (!mixed && sc.nr) ? 'NR' : '…'; cls = 'pending'; } }
    // The golfer's place in that round, once their card counts ("1st", or "T2" when level after countback too).
    const rp = sc && sc.counts ? roundBoard(c, r.n).ranked.find(x => x.gid === row.gid) : null;
    const pl = rp ? `<b class="rp" aria-label="${rp.tied ? 'tied ' : ''}${ord(rp.pos)} in round ${r.n}">${rp.tied ? 'T' + rp.pos : ord(rp.pos)}</b>` : '';
    const un = S.isAdmin && c.status !== 'final' && sc && sc.counts && sc.card && sc.card.photoAt && !checkedBy(sc.card);
    return `<span class="rc ${cls}${un ? ' unchk' : ''}"${un ? ' title="Not checked yet"' : ''}><i>R${r.n}</i>${un ? '<em aria-label="not checked yet">⚠</em>' : ''}${esc(v)}${pl}</span>`; }).join('');
}
function entriesHtml(c, lb){
  const A = S.isAdmin; const fin = c.status === 'final'; const cur = currentRound(c);
  const all = lb.all.slice().sort((a,b) => byName(a.golfer, b.golfer));
  let h = '';
  if (A && !fin) h += `<div class="entry-tools"><button class="btn primary" data-act="tab" data-v="cards">${ICONS.camera}Check cards</button><button class="btn" data-act="addEntry">+ Add entries</button></div>`;
  if (A && !fin) { const o = openRoundOf(c); const shut = compRounds(c).filter(r => r.closedAt && iso(new Date()) <= r.to);
    if (o) h += `<button class="btn block" style="margin-top:8px" data-act="roundClose" data-cid="${esc(c.id)}" data-round="${o.n}">Close round ${o.n}</button>`;
    shut.forEach(r => { h += `<p class="hint" style="margin:8px 0 0">Round ${r.n} was closed ${esc(whenText(r.closedAt))}. <button class="textbtn" data-act="roundReopen" data-cid="${esc(c.id)}" data-round="${r.n}">Reopen round ${r.n}</button></p>`; }); }
  if (!all.length) return h + `<div class="empty" style="margin-top:12px"><p class="hint">No entries yet.</p></div>`;
  h += `<p class="hint entry-hint">Tap a golfer to see their cards. A * means the card isn't ticked as signed by a marker yet${photoRule() ? " or has no photo of the card yet" : ''}, so it doesn't count. Scores in dashed boxes are dropped rounds.</p>`;
  h += '<ul class="list">' + all.map(r => {
    const e = r.entry; const ps = payState(e); const own = r.gid === S.myGid;
    const label = ps === 'paid' ? (A ? METHODS[e.method] || 'Paid' : 'Paid') : ps === 'claimed' ? (A ? 'Check' : 'Checking') : 'Unpaid';
    const pay = A || own ? `<button class="paytag ${ps}" data-act="pay" data-id="${esc(c.id + '/' + r.gid)}">${esc(label)}</button>` : `<span class="paytag ${ps}">${esc(label)}</span>`;
    return `<li class="entry"><button class="entry-main" data-act="openCard" data-cid="${esc(c.id)}" data-round="${cur}" data-gid="${esc(r.gid)}"><span class="entry-name">${esc(r.golfer.name)}<span class="rcells">${roundCells(c, r)}</span></span><span class="entry-score ${r.count ? '' : 'dim'}">${r.count ? esc(monthText(r, c)) + (monthUnit(c) ? `<small>${monthUnit(c)}</small>` : '') : 'No total'}</span></button>${pay}</li>`;
  }).join('') + '</ul>';
  return h;
}
// Countback, spelled out: for a pair level on the main score, each step until one is ahead.
function cbSteps(a, b, rows, firstLabel){
  rows = rows || []; const segs = cbSegments(rows.length); const labels = [firstLabel].concat(segs.map(k => k === 1 ? 'Last hole' : `Last ${k} holes`), rows.slice().reverse().map(r => `Hole ${r.h}`), ['Shots received']);
  const out = []; for (let i = 0; i < Math.min(a.length, b.length, labels.length); i++) { const hc = labels[i] === 'Shots received'; out.push({label: labels[i], a: hc ? Math.abs(a[i]) : a[i], b: hc ? Math.abs(b[i]) : b[i]}); if (a[i] !== b[i]) break; }
  return out.length && out[out.length - 1].a !== out[out.length - 1].b ? out : [];
}
function cbHtml(top, bottom, steps, unit){
  if (!steps.length) return '';
  const f = v => Number.isInteger(v) ? String(v) : (Math.round(v * 10) / 10).toFixed(1);
  return `<li class="lb-cb"><details><summary>How the countback went</summary><table><thead><tr><th></th><th>${esc(firstName(top))}</th><th>${esc(firstName(bottom))}</th></tr></thead><tbody>${steps.map((x, i) => `<tr class="${i === steps.length - 1 ? 'dec' : ''}"><td>${esc(x.label)}</td><td>${f(x.a)}</td><td>${f(x.b)}</td></tr>`).join('')}</tbody></table><p class="hint">${(() => { const L = steps[steps.length - 1].label; return steps.length < 2 ? '' : L === 'Shots received' ? 'Level on every hole, so the lower handicap (fewer shots) goes ahead: ' : /^Hole /.test(L) ? `Level on every step, so counted back hole by hole: level until ${esc(L.toLowerCase())}, where ` : 'Level until the ' + esc(L.toLowerCase()) + ', where '; })()}${esc(firstName(top))}${steps[steps.length - 1].label === 'Shots received' ? '' : ' was ahead'}${unit === 'nett' ? ' (lower nett wins)' : ''}.</p></details></li>`;
}
// Where each golfer stood before the latest round with cards in, to show who's moved up or down.
function monthMoves(c, lb){
  const key = 'mv:' + c.id; if (MEMO[key]) return MEMO[key];
  const out = {}; const last = Math.max(0, ...lb.ranked.map(r => Math.max(0, ...[...r.countedNs]))); if (last < 2) return (MEMO[key] = out);
  const best = compBest(c); const hi = higher({format: monthMode(c).format});
  const lg = rankByLeague(c);
  const prev = lb.all.map(r => { const v = r.cards.filter(sc => sc.counts && sc.round < last).map(sc => metric({format: monthMode(c).format}, sc.rows)).sort((a, b) => hi ? b - a : a - b).slice(0, best);
    const pts = lg ? compRounds(c).filter(x => x.n < last).map(x => roundPoints(c, x.n)[r.gid] || 0).sort((a, b) => b - a).slice(0, best).reduce((a, x) => a + x, 0) : 0;
    return {gid: r.gid, count: v.length, total: v.reduce((a, x) => a + x, 0), pts}; }).filter(x => x.count);
  prev.sort((a, b) => b.pts - a.pts || b.count - a.count || (hi ? b.total - a.total : a.total - b.total));
  let pos = 0; prev.forEach((x, i) => { if (!i || prev[i-1].pts !== x.pts || prev[i-1].count !== x.count || prev[i-1].total !== x.total) pos = i + 1; x.pos = pos; });
  const was = {}; prev.forEach(x => was[x.gid] = x.pos);
  lb.ranked.forEach(r => { out[r.gid] = was[r.gid] ? was[r.gid] - r.pos : null; });
  return (MEMO[key] = out);
}
function moveHtml(m){
  if (m === undefined) return '';
  if (m === null) return '<span class="mv new">new</span>';
  if (!m) return '<span class="mv same" aria-label="same place">–</span>';
  return m > 0 ? `<span class="mv up" aria-label="up ${m}"><svg viewBox="0 0 10 10" aria-hidden="true"><path d="M5 1 9 8H1z"/></svg>${m}</span>` : `<span class="mv down" aria-label="down ${-m}"><svg viewBox="0 0 10 10" aria-hidden="true"><path d="M5 9 9 2H1z"/></svg>${-m}</span>`;
}
// The best score of the month prize: who's top so far (or who won it), and the next best rounds behind them.
function bestRoundHtml(c, lb){
  const br = lb.bestRound; if (!br) return ''; const fin = c.status === 'final'; const u = monthUnit(c); const unit = u ? ' ' + u : '';
  const w = br.winners; const nm = x => esc(x.golfer ? x.golfer.name : gName(x.gid));
  const head = w.length ? `${w.map(nm).join(' and ')} · <b>${w[0].v}${unit}</b> in round ${w[0].round}${w.length > 1 ? ' (level on countback)' : ''}` : 'No counting round yet';
  const rest = br.board.filter(x => !w.some(y => y.gid === x.gid)).slice(0, 3);
  return `<section class="bestcard ${fin ? 'final' : ''}"><div class="bc-top"><span class="eyebrow">Best score of the month</span><b class="bc-amt">${euro(br.amount)}</b></div>
    <p class="bc-lead">${fin ? '' : w.length ? 'Leading: ' : ''}${head}</p>
    ${w.length && w.some(x => x.share) && w.length > 1 ? `<p class="hint" style="margin:0">Prize shared: ${euro(w[0].share)} each.</p>` : ''}
    ${br.skipped && br.skipped.length ? `<p class="hint" style="margin:4px 0 0">${br.skipped.map(nm).join(' and ')} had the ${br.skipped.length > 1 ? 'next best rounds' : 'next best round'} but ${br.skipped.length > 1 ? 'are' : 'is'} already in the winner or runner-up money (one prize each).</p>` : ''}
    ${rest.length ? `<ol class="bc-rest">${rest.map(x => `<li><span>${nm(x)}</span><span>${x.v}${unit} <small>R${x.round}</small></span></li>`).join('')}</ol>` : ''}
    <p class="hint" style="margin:6px 0 0">The best single round in the month. ${fin ? '' : 'Provisional until the month is finalised. '}Level scores are split by countback, then shared.</p></section>`;
}
function boardHtml(c, lb){
  const rs = compRounds(c); const sel = S.boardSel;
  let h = rs.length > 1 ? `<div class="bsel"><button data-act="boardSel" data-v="month" aria-pressed="${sel === 'month'}">Month</button>${rs.map(r => `<button data-act="boardSel" data-v="${r.n}" aria-pressed="${String(sel) === String(r.n)}">R${r.n}</button>`).join('')}</div>` : '';
  if (sel !== 'month' && rs.length > 1) return h + roundBoardHtml(c, Number(sel));
  const nun = S.isAdmin && c.status !== 'final' ? cardsToCheck().filter(x => x.c.id === c.id && x.sent).length : 0;
  if (nun) h += `<p class="unchkbar"><span>⚠ ${nun} card${nun === 1 ? '' : 's'} not checked yet. Check ${nun === 1 ? 'it' : 'them'} before the prizes.</span><button class="btn small" data-act="tab" data-v="cards">Check</button></p>`;
  return h + bestRoundHtml(c, lb) + monthListHtml(c, lb) + (lb.ranked.length ? `<button class="btn block" style="margin-top:12px" data-act="shareTable" data-id="${esc(c.id)}">${ICONS.share}Share the table</button>` : '');
}
function monthListHtml(c, lb){
  const rs = compRounds(c); const bl = rs.filter(r => blindRound(c, r.n));
  const bnote = bl.length ? `<p class="blindline">Round ${bl.map(r => r.n).join(', ')} isn't in this table for you yet: it shows once your card is in.</p>` : '';
  return bnote + monthListInner(c, lb);
}
function monthListInner(c, lb){
  const rs = compRounds(c);
  if (!lb.all.length) return '<div class="empty"><p class="hint">The table fills in as marked cards come in.</p></div>';
  const fin = c.status === 'final';
  const lgSort = rankByLeague(c) ? ' class="sorted" aria-sort="descending"' : '';
  const head = `<div class="lb-head"><span>Pos</span><span>Golfer</span><span${lgSort ? '' : ' class="sorted"'}>${rs.length > 1 ? 'Best ' + compBest(c) : 'Score'}</span><span${lgSort}>League</span></div>`;
  const mv = rs.length > 1 ? monthMoves(c, lb) : {};
  const rows = lb.ranked.map((r, i) => {
    const nx = lb.ranked[i + 1]; const cb = nx && !r.tied && nx.pos !== r.pos && (!rankByLeague(c) || nx.points === r.points) && nx.count === r.count && nx.total === r.total && r.keys.length
      ? cbHtml(r.golfer.name, nx.golfer.name, cbSteps(r.keys, nx.keys, (r.counted.slice().sort((a, b) => b.sc.round - a.sc.round)[0] || {sc:{rows:[]}}).sc.rows, 'Last counting card'), monthUnit(c)) : '';
    const tag = r.pos === 1 ? (fin ? 'Winner' : 'Leading') : r.pos === 2 ? 'Runner-up' : '';
    const note = r.count < compBest(c) ? `${r.count} of ${compBest(c)} rounds` : r.onCb ? 'on countback' : r.tied ? 'tied' : '';
    return `<li class="lb-row ${r.pos === 1 ? 'first' : ''} ${r.gid === S.myGid ? 'me' : ''}"><span class="lb-pos">${r.tied ? 'T' : ''}${r.pos}${moveHtml(mv[r.gid])}</span><button class="lb-name" data-act="openPlayer" data-id="${esc(r.gid)}">${esc(r.golfer.name)}${rs.length > 1 ? `<span class="rcells">${roundCells(c, r)}</span>` : ''}${note ? `<small>${note}</small>` : ''}${tag ? `<span class="tag">${tag}</span>` : ''}${(lb.bestRound && lb.bestRound.winners.find(w => w.gid === r.gid)) ? `<span class="tag">Best score ${lb.bestRound.winners.find(w => w.gid === r.gid).v}</span>` : ''}</button><span class="lb-score">${esc(monthText(r, c))}<small>${monthUnit(c)}</small></span><span class="lb-pts"><b>${r.points} pt${r.points === 1 ? '' : 's'}</b>${r.prize > 0.004 ? euro(r.prize) : ''}</span></li>${cb}`;
  }).join('');
  const rest = lb.rest.map(r => `<li class="lb-row lb-rest"><span class="lb-pos">–</span><button class="lb-name" data-act="openPlayer" data-id="${esc(r.gid)}">${esc(r.golfer.name)}<small>${esc(r.status)}</small></button><span class="lb-score"></span><span class="lb-pts"><b>${r.points} pt${r.points === 1 ? '' : 's'}</b></span></li>`).join('');
  const mixNote = lb.mode && lb.mode.mixed ? `<p class="hint" style="margin-top:10px">Rounds use different formats, so this table adds up Stableford points from each golfer's best ${compBest(c)} cards.</p>` : '';
  const note = mixNote + (fin ? '' : `<p class="hint" style="margin-top:10px">Provisional. Only complete cards signed by a marker count. Golfers with fewer than ${compBest(c)} counting cards rank below those with ${compBest(c)}. League points are given each round (${pointsKeyText(c)}). Each golfer's best ${compBest(c)} rounds count, and they stay provisional until the organiser finalises the month.</p>`);
  return `<ul class="list">${head}${rows}${rest}</ul>${note}`;
}
function blindNote(c, n){
  const hid = entriesFor(c.id).filter(e => e.golferId !== S.myGid && cardCounts(c.id, n, e.golferId)).length;
  const mine = S.myGid ? cardOf(c.id, n, S.myGid) : null;
  return `<div class="blindbox"><b>Round ${n} scores are hidden until your card is in</b><span>${hid ? `${hid} card${hid === 1 ? ' is' : 's are'} in so far. ` : ''}${cardStarted(mine) ? 'Finish your card (all holes, marker ticked, photo uploaded) and the scores and 2\'s show straight away.' : entryOf(c.id, S.myGid) ? 'Play your round and hand in your card, and the scores and 2\'s show straight away. If you\'re not playing this round, they show when it closes.' : 'They show when the round closes.'}</span></div>`;
}
function roundBoardHtml(c, n){
  if (blindRound(c, n)) { const r = compRounds(c).find(x => x.n === n); return `<p class="hint" style="margin-bottom:10px">Round ${n}${r ? ' · ' + esc(roundLabel(r)) : ''}</p>` + blindNote(c, n); }
  const rb = roundBoard(c, n); const lb = leaderboard(c); const rc = rcfg(c, n); const r = compRounds(c).find(x => x.n === n);
  const info = `<p class="hint" style="margin-bottom:10px">Round ${n}${r ? ' · ' + esc(roundLabel(r)) : ''} · ${esc((FORMATS[rc.format] || FORMATS.stableford).name)} · ${rc.holes.length} holes · ${esc((TEES[rc.tee] || TEES.white).name)} tees</p><p class="hint" style="margin:-6px 0 10px">League points: ${pointsKeyText(c)}. Each golfer's best ${compBest(c)} rounds count; brackets show points that don't. Counts or dropped is for the month total.</p>`;
  const head = `<div class="lb-head"><span>Pos</span><span>Golfer</span><span>Score</span><span>League</span></div>`; const rp = roundPoints(c, n); const mp = monthPoints(c);
  const rows = rb.ranked.map((sc, i) => { const nx = rb.ranked[i + 1]; const cb = nx && !sc.tied && nx.pos !== sc.pos && nx.keys[0] === sc.keys[0] ? cbHtml(sc.golfer.name, nx.golfer.name, cbSteps(sc.keys, nx.keys, sc.rows, 'Whole card'), unitFor(rc.format)) : ''; const row = lb.all.find(r => r.gid === sc.gid); const counts = row && row.countedNs.has(n); const pp = rp[sc.gid] || 0; const lgIn = mp[sc.gid] && mp[sc.gid].counted.has(n); const ptxt = `${pp} pt${pp === 1 ? '' : 's'}`;
    return `<li class="lb-row ${sc.pos === 1 ? 'first' : ''}"><span class="lb-pos">${sc.tied ? 'T' : ''}${sc.pos}</span><button class="lb-name" data-act="openCard" data-cid="${esc(c.id)}" data-round="${n}" data-gid="${esc(sc.gid)}">${esc(sc.golfer.name)}<small>Marker ${esc(markerName(sc.card))}${cardStarted(sc.card) ? ' · started ' + esc(whenText(sc.card.startedAt)) : ''}${sc.onCb ? ' · on countback' : ''}${S.isAdmin && cardCheck(sc) ? ' · <span class="cardpts">⚠ check card</span>' : ''}</small></button><span class="lb-score">${esc(cardValueText(sc))}<small>${unitFor(rc.format)}</small></span><span class="lb-pts"><b>${lgIn ? ptxt : '(' + ptxt + ')'}</b>${counts ? 'counts' : 'dropped'}</span></li>${cb}`; }).join('');
  const rest = rb.rest.map(sc => `<li class="lb-row lb-rest"><span class="lb-pos">–</span><button class="lb-name" data-act="openCard" data-cid="${esc(c.id)}" data-round="${n}" data-gid="${esc(sc.gid)}">${esc(sc.golfer.name)}<small>${esc(cardStatus(sc))}${S.isAdmin && cardCheck(sc) ? ' · <span class="cardpts">⚠ check card</span>' : ''}</small></button><span class="lb-score"></span><span class="lb-pts"></span></li>`).join('');
  return `${info}<ul class="list">${head}${rows}${rest}</ul>${S.isAdmin && rb.ranked.length ? `<button class="btn block" style="margin-top:12px" data-act="shareRound" data-cid="${esc(c.id)}" data-round="${n}">${ICONS.share}Share round ${n} results</button><button class="btn block" style="margin-top:8px" data-act="roundReport" data-cid="${esc(c.id)}" data-round="${n}">Round ${n} report for WhatsApp</button>` : ''}`;
}

/* ----- Scorecard ----- */
function viewCard(){
  const {cid, round, gid} = S.card; const c = D.comps[cid]; const g = D.golfers[gid];
  if (!c || !g) { S.card = null; return mainHtml(); }
  if (gid !== S.myGid && blindRound(c, round)) return backBtn('Back', 'closeCard') + `<div class="phead"><span class="avatar">${esc(initials(g.name))}</span><div><h1>${esc(g.name)}</h1><p>Round ${round} · ${esc(c.name)}</p></div></div>` + blindNote(c, round);
  const sc = scoreCard(c, round, gid); const fin = c.status === 'final';
  const mine = gid === S.myGid && !S.isAdmin;
  const W = !fin && canEnter(cid, round, gid);
  // A golfer's own card opens simple: the holes, plus Enter my scores. The keypad shows once they choose
  // to enter scores (or tap a hole). Organisers always get the full card.
  const golferMode = mine && W; const editing = !golferMode || !!S.cardEdit; const simple = golferMode && !S.cardEdit && !sc.filled;
  const KP = W && editing;
  const rc = sc.rc; const fmt = rc.format;
  if (!rc.holes.includes(S.activeHole)) S.activeHole = rc.holes.find(h => !(sc.card && sc.card.scores && sc.card.scores[h] !== undefined)) || rc.holes[0];
  const resHead = fmt === 'stableford' ? 'Pts' : fmt === 'medal' ? 'Nett' : fmt === 'parbogey' ? '±' : 'vs Par';
  const t = g.gender === 'L' ? RED : (TEES[rc.tee] || TEES.white); const rs = compRounds(c);
  const yds = YARDS[g.gender === 'L' ? 'red' : (TEES[rc.tee] ? rc.tee : 'white')];
  let h = backBtn('Back', 'closeCard');
  if (rs.length > 1) h += `<div class="bsel rtabs">${rs.map(r => `<button data-act="cardRound" data-v="${r.n}" aria-pressed="${r.n === round}">R${r.n}<small>${esc(shortRange(r))}</small></button>`).join('')}</div>`;
  if (sc.twosOnly) h += `<p class="notebox">2's only card. It doesn't count for the monthly competition.</p>`;
  h += `<div class="card-head"><div><span class="eyebrow">${g.gender === 'L' ? "Ladies' card" : "Men's card"} · ${t.name} tees · Round ${round}</span><h1 class="card-name">${esc(g.name)}</h1><p class="hint">Hcp ${fmtHi(cardHi(sc.card, g))} · ${rc.holes.length} holes · ${esc((FORMATS[fmt]||FORMATS.stableford).name)}</p></div>
    ${S.isAdmin && !fin ? `<button class="shotsbtn" data-act="editShots"><b>${sc.total}</b><span>Shots ✎</span></button>` : `<div class="shotsbtn" style="cursor:default"><b>${sc.total}</b><span>Shots</span></div>`}</div>`;
  // Marker: anyone who signed the paper card. The player adds their name and ticks that it's signed.
  let mk = `<div class="marker ${sc.marked ? 'ok' : sc.filled ? 'warn' : ''}"><span><b>${esc(signText(sc.card))}</b></span>`;
  if (W) mk += `<label class="field" style="margin:8px 0 0"><span>Marker's name</span><input type="text" id="markerName" maxlength="60" autocomplete="off" list="markerNames" value="${esc(markerName(sc.card))}" placeholder="Who marked the card?"></label><datalist id="markerNames">${sortedGolfers().filter(x => x.id !== gid).map(x => `<option value="${esc(x.name)}">`).join('')}</datalist>
    <label class="signchk"><input type="checkbox" id="signedChk" ${isSigned(sc.card) ? 'checked' : ''}><span>${mine ? 'My marker has signed my card' : 'The marker has signed this card'}</span></label>`;
  if (cardStarted(sc.card)) mk += `<small class="timing">Started ${esc(whenText(sc.card.startedAt))} · ${cardLocked(sc.card) ? 'locked at midnight' : 'enter by ' + esc(deadlineText(sc.card))}</small>`;
  h += mk + '</div>';
  if (mine && !fin && canStart(cid, round)) h += `<div class="startbox"><p><b>Start your round before you tee off.</b> You get one go at this round. ${signRule('Enter it')} by midnight that day, or it doesn't count.</p><button class="btn primary block big" data-act="startRound" data-cid="${esc(cid)}" data-round="${round}">Start my round</button></div>`;
  else if (mine && W && !sc.valid) h += `<p class="hint" style="margin:-4px 0 12px">Your card counts once all ${rc.holes.length} holes are in, it's ticked as signed${photoRequired(sc.card) ? " and you've uploaded a photo of it" : ''}, by ${esc(deadlineText(sc.card))}.</p>`;
  else if (!W && !fin && !S.isAdmin && mine) h += `<p class="hint" style="margin:-4px 0 12px">${cardLocked(sc.card) ? (sc.valid ? 'Locked at midnight. This card counts.' : "Locked at midnight. It wasn't entered and signed in time, so it doesn't count.") : !entryOf(cid, S.myGid) ? 'Enter this month to add your card.' : 'This round is closed. Cards can only be entered on the round\'s days.'}</p>`;
  if ((S.isAdmin || gid === S.myGid) && sc.card) { watchPhoto(cid, round, gid); h += photoBlockHtml(sc, cid, round, gid, W); }
  const chk = (S.isAdmin || gid === S.myGid) ? cardCheck(sc) : null;
  if (chk) h += checkBoxHtml(chk, sc, S.isAdmin ? 'admin' : 'card');
  const wpts = chk ? chk.w.holes || {} : {};
  if (S.isAdmin && !fin && sc.card) h += `<button class="textbtn" style="margin:-6px 0 10px" data-act="delCard">Delete this card (lets ${esc(firstName(g.name))} start the round again)</button>`;
  if (golferMode && !S.cardEdit) h += `<div class="card-actions"><button class="btn ${sc.filled ? '' : 'primary'} block big" data-act="cardEdit">${sc.filled ? 'Edit my scores' : 'Enter my scores'}</button></div>`;
  if (simple) {
    const plainRow = r => `<button class="hole plain" data-act="hole" data-h="${r.h}" aria-label="Hole ${r.h}, par ${r.par}, stroke index ${r.si}: enter score"><span class="h-num">${r.h}</span><span class="h-info"><span><b>Par ${r.par}</b> · SI ${r.si}${yds ? ` · ${yds[r.h-1]} yds` : ''}</span></span><span class="h-shots">${r.shots > 0 ? `${r.shots} shot${r.shots === 1 ? '' : 's'}` : r.shots < 0 ? `gives ${-r.shots}` : ''}</span></button>`;
    const plainSub = (label, rows) => { const y = yds ? rows.reduce((a, r) => a + (yds[r.h-1] || 0), 0) : 0; const sh = rows.reduce((a, r) => a + r.shots, 0);
      return `<div class="subtotal"><span class="st-label">${label} · Par ${rows.reduce((a, r) => a + r.par, 0)}${y ? ` · ${y} yds` : ''}</span><span class="h-shots">${sh} shot${sh === 1 ? '' : 's'}</span></div>`; };
    const o = sc.rows.filter(r => r.h <= 9), i = sc.rows.filter(r => r.h > 9);
    h += `<div class="holes plainholes"><div class="hole-head"><span>Hole</span><span>Par · SI</span><span class="h-shots">Your shots</span></div>`;
    h += o.map(plainRow).join('') + (o.length && i.length ? plainSub('Out', o) : '') + i.map(plainRow).join('') + (o.length && i.length ? plainSub('In', i) : '') + plainSub('Total', sc.rows) + '</div>';
    return h;
  }
  const nettRel = sc.runNett - sc.runPar;
  const cells = [['Gross', sc.gross || '–', '']];
  if (fmt === 'stableford') cells.push(['Nett', sc.filled ? sc.runNett : '–', ''], ['Thru', sc.filled, ''], ['Points', sc.pts, '']);
  else if (fmt === 'medal') cells.push(['Nett', sc.filled ? sc.runNett : '–', ''], ['To par', sc.filled ? toPar(nettRel) : '–', nettRel < 0 ? 'under' : ''], ['Thru', sc.filled, '']);
  else if (fmt === 'gross') cells.push(['To par', sc.filled ? toPar(sc.gross - sc.runPar) : '–', sc.gross - sc.runPar < 0 ? 'under' : ''], ['Points', sc.pts, ''], ['Thru', sc.filled, '']);
  else cells.push(['Nett', sc.filled ? sc.runNett : '–', ''], ['Result', pbStr(sc.pb), ''], ['Thru', sc.filled, '']);
  h += `<dl class="totals">${cells.map(([l,v,cl]) => `<div><dt>${l}</dt><dd class="${cl}">${esc(String(v))}</dd></div>`).join('')}</dl>`;
  if (sc.nr) h += `<p class="hint" style="margin-bottom:10px">A pick-up in stroke play is a no return (NR) for this round.</p>`;
  const rowHtml = r => {
    let cls = 'empty', val = '–';
    if (r.g === 'P') { cls = 'pickup'; val = 'P'; }
    else if (typeof r.g === 'number') { const d = r.g - r.par; cls = d <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 0 ? 'par' : d === 1 ? 'bogey' : 'double'; val = r.g; }
    let res = '', rc = '';
    if (r.g !== undefined) {
      if (fmt === 'stableford') { res = r.pts; if (r.pts === 0) rc = 'zero'; }
      else if (fmt === 'medal') res = r.nett == null ? '–' : r.nett;
      else if (fmt === 'parbogey') res = r.pb > 0 ? '+' : r.pb === 0 ? '0' : '−';
      else res = typeof r.g === 'number' ? toPar(r.g - r.par) : '–';
    }
    const dots = r.shots > 0 ? '•'.repeat(r.shots) : r.shots < 0 ? 'gives ' + (-r.shots) : '';
    const off = chk && chk.holes.includes(r.h);
    return `<button class="hole ${KP && S.activeHole === r.h ? 'active' : ''} ${off ? 'differ' : ''}" data-act="hole" data-h="${r.h}" ${W ? '' : 'disabled'} aria-label="Hole ${r.h}, par ${r.par}, score ${val}"><span class="h-num">${r.h}</span><span class="h-info"><span><b>Par ${r.par}</b> · SI ${r.si}${yds ? ` · ${yds[r.h-1]} yds` : ''}${off ? ` · <span class="cardpts">card ${esc(String(wpts[r.h]))} pts</span>` : ''}</span><span class="dots">${dots}</span></span><span class="h-score"><span class="sc ${cls}">${val}</span></span><span class="h-res ${rc}">${esc(String(res))}</span></button>`;
  };
  const sub = (label, rows) => {
    const y = yds ? rows.reduce((a, r) => a + (yds[r.h-1] || 0), 0) : 0;
    const gr = rows.reduce((a,r) => a + (typeof r.g === 'number' ? r.g : 0), 0); let res = '';
    if (fmt === 'stableford') res = rows.reduce((a,r) => a + (r.pts || 0), 0);
    else if (fmt === 'medal') res = rows.reduce((a,r) => a + (r.nett || 0), 0);
    else if (fmt === 'parbogey') res = pbStr(rows.reduce((a,r) => a + (r.pb || 0), 0));
    return `<div class="subtotal"><span class="st-label">${label} · Par ${rows.reduce((a,r)=>a+r.par,0)}${y ? ` · ${y} yds` : ''}</span><span class="st-val">${gr || '–'}</span><span class="st-val">${esc(String(res))}</span></div>`;
  };
  const out = sc.rows.filter(r => r.h <= 9), inn = sc.rows.filter(r => r.h > 9);
  h += `<div class="holes"><div class="hole-head"><span>Hole</span><span>Par · SI · Shots</span><span>Score</span><span>${resHead}</span></div>`;
  h += out.map(rowHtml).join('') + (out.length && inn.length ? sub('Out', out) : '') + inn.map(rowHtml).join('') + (out.length && inn.length ? sub('In', inn) : '') + sub('Total', sc.rows) + '</div>';
  h += `<p class="hint lockednote">Circle = birdie, double circle = eagle, square = bogey, double square = double bogey or worse. P = picked up.</p>`;
  if (golferMode && sc.filled) h += `<button class="btn primary block big finishbtn" data-act="cardFinish">Done: hand in my card</button>`;
  if (KP) {
    const r = sc.rows.find(x => x.h === S.activeHole) || sc.rows[0];
    h += `<div class="keypad"><div class="wrap"><div class="kp-label"><b>Hole ${r.h}</b><span>Par ${r.par} · ${r.shots} shot${Math.abs(r.shots) === 1 ? '' : 's'}</span>${golferMode ? '<button class="btn small" data-act="cardDone">Done</button>' : ''}</div><div class="kp-grid">${range(1,12).map(n => `<button data-act="key" data-v="${n}" class="${n === r.par ? 'par' : ''}" aria-label="${n}">${n}</button>`).join('')}<button class="fn" data-act="key" data-v="P" aria-label="Picked up">P</button><button class="fn" data-act="key" data-v="X" aria-label="Clear hole">Clear</button></div></div></div>`;
  }
  return h;
}

/* ----- League, golfers, stats ----- */
function seasonSelect(){ const ys = seasonList(); return `<select id="season" aria-label="Season">${ys.map(y => `<option value="${y}" ${S.season === y ? 'selected' : ''}>${y}</option>`).join('')}<option value="all" ${S.season === 'all' ? 'selected' : ''}>All time</option></select>`; }
function viewTable(){
  let h = `<div class="pagehead"><div><span class="eyebrow">Pot of Gold</span><h1>Table</h1></div>${S.leagueTab === 'year' ? seasonSelect() : ''}</div>`;
  h += `<div class="seg ${twosOn() ? "three" : ""}" role="group" aria-label="Table" style="margin-top:0"><button data-act="leagueTab" data-v="month" aria-pressed="${S.leagueTab !== 'year' && S.leagueTab !== 'twos'}">This month</button><button data-act="leagueTab" data-v="year" aria-pressed="${S.leagueTab === 'year'}">Year</button>${twosOn() ? `<button data-act="leagueTab" data-v="twos" aria-pressed="${S.leagueTab === 'twos'}">2's club</button>` : ''}</div>`;
  return h + (S.leagueTab === 'year' ? yearTableHtml() : S.leagueTab === 'twos' && twosOn() ? twosTableHtml() : monthTableHtml());
}
function monthTableHtml(){
  const comps = Object.values(D.comps).filter(c => !c.test || S.adminRole).sort((a,b) => String(b.date||'').localeCompare(String(a.date||'')));
  if (!comps.length) return `<section class="empty"><p class="hint">No months yet. The monthly table appears once the organiser creates a month.</p></section>`;
  let c = D.comps[S.leagueMonth]; if (!c) c = currentComp() || comps[0];
  const lb = leaderboard(c); const rs = compRounds(c); const fin = c.status === 'final';
  const played = rs.filter(r => roundState(r) !== 'upcoming').length;
  let h = `<div class="mt-head"><label class="field" style="margin:0"><span>Month</span><select id="leagueMonth">${comps.map(x => `<option value="${esc(x.id)}" ${x.id === c.id ? 'selected' : ''}>${esc(x.name)}${x.status === 'final' ? '' : ' (open)'}</option>`).join('')}</select></label>
    <div class="mt-meta"><span class="pill ${fin ? 'final' : 'open'}">${fin ? 'Final' : 'Provisional'}</span><span class="hint">${rs.length > 1 ? `${played} of ${rs.length} rounds started · best ${compBest(c)} count${rankByLeague(c) ? ' · ranked on league points' : ''}` : esc((FORMATS[rcfg(c, rs[0].n).format] || FORMATS.stableford).short)}${lb.mode.mixed ? ' · Stableford points' : ''}</span></div>
    <p class="potline left">${esc(potLine(c))}</p></div>`;
  h += boardHtml(c, lb);
  if (S.isAdmin) h += `<button class="btn block" style="margin-top:10px" data-act="openComp" data-id="${esc(c.id)}">Manage ${esc(c.name)}</button>`;
  return h;
}
function yearTableHtml(){
  const rows = league(S.season); const k = cfg(); const cc = currentComp();
  let h = cc && cc.pointsSystem === 'field' ? `<div class="pointskey"><span class="chip">Winner · ${fieldSize(cc)} + 1 bonus</span><span class="chip">2nd · ${Math.max(1, fieldSize(cc) - 1)}</span><span class="chip">One fewer each place, down to 1</span></div><p class="hint" style="margin:-4px 0 6px">${esc(cc.name)}: ${fieldSize(cc)} paid players, so the round winner gets ${fieldSize(cc)} points plus a bonus point. Points are given each round, and your best ${compBest(cc)} rounds each month count.</p>` : '';
  if (!h) h = `<div class="pointskey">${k.points.map((p,i) => `<span class="chip">${ord(i+1)} · ${p} pts</span>`).join('')}<span class="chip">Every other card · ${k.entryPoint} pt</span></div><p class="hint" style="margin:-4px 0 10px">Points are given each round, on that round's leaderboard. Your best ${k.best} rounds each month count.</p>`;
  const open = Object.values(D.comps).filter(c => c.status !== 'final' && !c.test && inSeason(c, S.season) && Object.keys(monthPoints(c)).length);
  if (!rows.length) return h + `<section class="empty"><p class="hint">No league points ${S.season === 'all' ? 'yet' : 'in ' + S.season + ' yet'}. They're added after each round as signed cards come in.</p></section>`;
  h += `<ul class="list"><li class="lg-head"><span>Pos</span><span>Golfer</span><span>P</span><span>W</span><span>Pts</span></li>` + rows.map(r => {
    const p = D.golfers[r.id]; const tied = rows.filter(x => x.pos === r.pos).length > 1;
    return `<li><button class="lg-row ${r.pos === 1 ? 'p1' : ''}" data-act="openPlayer" data-id="${esc(r.id)}"><span class="lb-pos">${tied ? 'T' : ''}${r.pos}</span><span class="lg-name">${esc(p.name)}<small>${r.seconds ? r.seconds + '× runner-up · ' : ''}${r.won > 0.004 ? euro(r.won) + ' won' : 'Hcp ' + fmtHi(curHcp(p.id))}</small></span><span class="lg-n">${r.played}</span><span class="lg-n">${r.wins}</span><span class="lg-pts">${r.pts}</span></button></li>`;
  }).join('') + '</ul>';
  if (open.length) h += `<p class="hint" style="margin-top:10px">Includes ${open.map(c => esc(c.name)).join(' and ')}, still open, so ${open.length === 1 ? 'its' : 'their'} points are provisional until finalised.</p>`;
  h += seasonHtml(S.season);
  // month-by-month grid
  const months = leagueComps(S.season).filter(c => Object.keys(monthPoints(c)).length);
  const pts = {}; months.forEach(c => leaderboard(c).all.forEach(r => { (pts[r.gid] || (pts[r.gid] = {}))[c.id] = r; }));
  h += `<div class="sec-head"><h2>Points by month</h2></div><div class="tscroll"><table class="mgrid"><thead><tr><th>Golfer</th>${months.map(c => `<th title="${esc(c.name)}">${esc(dParts(c.date).mon)}${c.status === 'final' ? '' : '*'}</th>`).join('')}<th>Total</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(D.golfers[r.id].name)}</td>${months.map(c => { const x = pts[r.id] && pts[r.id][c.id]; const f = c.status === 'final'; return `<td class="${f && x && x.pos === 1 ? 'win' : f && x && x.pos === 2 ? 'second' : ''}">${x && x.points ? x.points : '–'}</td>`; }).join('')}<td class="tot">${r.pts}</td></tr>`).join('')}</tbody></table></div>`;
  h += `<p class="hint" style="margin-top:10px">Gold = monthly winner, outlined = runner-up, * = still open. P = rounds played, W = monthly wins. Tap a golfer above for their stats.</p>`;
  return h;
}
// "Download the app to your phone": install steps for Android and iPhone, on the Golfers and Me pages. Hidden once the
// app is opened from the phone's home screen. Chrome on Android gets a one-tap Install when the phone offers it.
function isInstalled(){ try { return !!((window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone); } catch (_) { return false; } }
const INSTALL_STEPS = () => `📲 Download the Pot of Gold app to your phone, it makes life easier:\n${appUrl()}\n\nAndroid: open the link in Chrome, tap ⋮ (top right), then Add to Home screen (or Install app).\niPhone: open the link in Safari, tap the Share button (square with an arrow), then Add to Home Screen.\n\nIf you opened it from WhatsApp, tap ⋮ or ⋯ and Open in browser first.`;
function installPanelHtml(){
  // Organisers who already have the app installed still see it (folded up), with a button to send the steps to golfers.
  if (isInstalled() && !S.isAdmin) return '';
  if (isInstalled() && !S.installOpen) return `<section class="installbox mini"><div class="ib-head"><span class="ib-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M12 7v7M9 11l3 3 3-3M10 18h4"/></svg></span><div><b>Download the app to your phone</b><small>Golfers who haven't installed it see the steps here. You have it installed, so it's folded up for you.</small></div></div><div class="confirm-actions"><button class="btn" data-act="installOpen">Show the steps</button><button class="btn primary" data-act="installShare">${ICONS.share}Send the steps</button></div></section>`;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent); const tab = S.installTab || (ios ? 'ios' : 'android'); const iab = inAppBrowser();
  const android = S.installEvt && !ios ? `<button class="btn primary block big" data-act="install">Install on this phone</button><p class="hint" style="margin:8px 0 0">Tap it, then <b>Install</b>. The Pot of Gold icon goes on your home screen.</p>`
    : `<ol class="isteps"><li>Open the app's link in <b>Chrome</b>.</li><li>Tap the <b>⋮</b> menu at the top right.</li><li>Tap <b>Add to Home screen</b> (or <b>Install app</b>), then <b>Install</b>.</li></ol>`;
  const iphone = `<ol class="isteps"><li>Open the app's link in <b>Safari</b>.</li><li>Tap the <b>Share</b> button at the bottom (the square with an arrow).</li><li>Scroll down, tap <b>Add to Home Screen</b>, then <b>Add</b>.</li></ol>`;
  return `<section class="installbox"><div class="ib-head"><span class="ib-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M12 7v7M9 11l3 3 3-3M10 18h4"/></svg></span><div><b>Download the app to your phone</b><small>Makes life easier: one tap to open it, and reminders for each round.</small></div></div>
    <div class="seg" role="group" aria-label="Your phone"><button data-act="installTab" data-v="android" aria-pressed="${tab === 'android'}">Android</button><button data-act="installTab" data-v="ios" aria-pressed="${tab === 'ios'}">iPhone</button></div>
    ${S.isAdmin ? `<button class="btn block" style="margin:0 0 10px" data-act="installShare">${ICONS.share}Send these steps to golfers</button>` : ''}${iab ? `<p class="notebox" style="margin:0 0 10px">You've opened this inside ${esc(iab)}. Open the link in ${tab === 'ios' ? 'Safari' : 'Chrome'} first (tap ⋮ or ⋯, then Open in browser).</p>` : ''}${tab === 'ios' ? iphone : android}</section>`;
}
function viewGolfers(){
  const ps = sortedGolfers(); const A = S.isAdmin;
  let h = (A ? backBtn('More', 'toMore') : '') + `<div class="pagehead"><div><span class="eyebrow">${ps.length} golfer${ps.length === 1 ? '' : 's'}</span><h1>Golfers</h1></div><span style="display:flex;gap:8px"><button class="btn small" data-act="invite">${ICONS.share}Invite</button>${A ? '<button class="btn small primary" data-act="newGolfer">+ Add</button>' : ''}</span></div>`;
  h += installPanelHtml();
  const reqs = A ? Object.entries(D.requests || {}).sort((a, b) => (a[1].createdAt || 0) - (b[1].createdAt || 0)) : [];
  if (reqs.length) h += `<section class="approvals joinreqs"><span class="eyebrow">Asking to join (${reqs.length})</span><ul class="grp">${reqs.map(([email, r]) => `<li><span class="avatar sm">${esc(initials(r.name))}</span><span class="grp-main"><b>${esc(r.name)}</b><small>${esc(email)}${r.hi != null ? ' · Hcp ' + esc(fmtHi(r.hi)) : ''}</small></span><button class="btn small primary" data-act="reviewJoin" data-email="${esc(email)}">Review</button></li>`).join('')}</ul></section>`;
  if (!ps.length) return h + `<section class="empty"><p class="hint">${A ? 'Add each golfer with their handicap and the email they sign in with, or tap Invite to share the app link. People who sign in with an email that isn\'t on the list can ask to join, and you let them in here.' : 'No golfers yet.'}</p></section>`;
  h += `<div class="seg" role="group" aria-label="View" style="margin-top:0"><button data-act="golferTab" data-v="list" aria-pressed="${S.golferTab !== 'hcp'}">Golfers</button><button data-act="golferTab" data-v="hcp" aria-pressed="${S.golferTab === 'hcp'}">Handicaps</button></div>`;
  if (S.golferTab === 'hcp') return h + handicapsHtml(ps);
  const lg = league(S.season); const emails = golferEmails(); const L = hcpLedger();
  if (A && D.pushAll) { const inf = ps.map(p => appInfo(p.id)); const na = inf.filter(x => x.app).length, nr = inf.filter(x => x.rem).length;
    h += `<p class="appsum"><span class="tag app">📱 ${na} of ${ps.length} seen in the app</span><span class="tag rem">🔔 ${nr} with reminders on</span></p><p class="hint" style="margin:-6px 0 12px">A golfer shows once they open the app from their home screen on the latest version. If you know someone has it, open their page and tap <b>Has the app</b>.</p>`; }
  h += '<ul class="list">' + ps.map(p => { const r = lg.find(x => x.id === p.id); const l = L[p.id]; const last = l && l.events[l.events.length - 1];
    const ai = A && D.pushAll ? appInfo(p.id) : null;
    const tags = ai ? `<span class="apptags">${ai.app ? `<span class="tag app" title="${ai.marked ? 'You marked this' : 'Last opened from the home screen ' + esc(whenText(ai.at))}">📱 App${ai.app === 'iphone' ? ' · iPhone' : ai.app === 'android' ? ' · Android' : ai.marked ? ' · you marked' : ''}</span>` : '<span class="tag none" title="Shows once they open the app from their home screen">Not seen in the app</span>'}${ai.rem ? '<span class="tag rem">🔔</span>' : ''}</span>` : '';
    const sub = A ? (emails[p.id] ? esc(emails[p.id]) : '<span class="warntext">No email, so they can\'t sign in</span>') + tags : r ? `${ord(r.pos)} in the ${S.season === 'all' ? 'all-time' : S.season} league · ${r.pts} pts` : 'No league points yet';
    return `<li><button class="row" data-act="openPlayer" data-id="${esc(p.id)}"><span class="avatar">${esc(initials(p.name))}</span><span class="row-main"><span class="row-title">${esc(p.name)}${p.id === S.myGid ? ' (you)' : ''}</span><span class="row-sub">${sub}</span></span><span class="hi">${fmtHi(curHcp(p.id))}<small>${last ? `<span class="${last.change < 0 ? 'cut' : 'rise'}">${fmtChange(last.change)}</span>` : 'Hcp'}</small></span></button></li>`; }).join('') + '</ul>';
  return h;
}
function handicapsHtml(ps){
  const R = hcpRules(); const L = hcpLedger();
  const BL = bandLabels(R);
  let h = `<div class="panel hcprules"><table class="bandtbl"><thead><tr><th>Handicap</th><th>Winner</th><th>Runner-up</th></tr></thead><tbody>${BL.map((l, i) => `<tr><td>${esc(l)}</td><td class="cut">cut ${R.win[i]}</td><td class="cut">cut ${R.second[i]}</td></tr>`).join('')}</tbody></table>
    <p><b class="rise">+${R.rise}</b> ${R.after === 1 ? 'for each month played without a win or runner-up' : `after ${R.after} months played without a cut`}.</p>
    <p><b>Miss a month</b> and it's held: a higher Golf Ireland handicap can't raise it. ${R.hold === 1 ? 'Back after missing a month' : `Back after missing ${R.hold} months`}: on whichever is lower, the held handicap or Golf Ireland's.</p>
    <p class="hint">Everyone starts on the handicap they joined with, and plays off the Pot of Gold handicap, not Golf Ireland's. The band is the handicap going into the month. Changes are made when the organiser finalises a month. Cards are played off the handicap on the day they're marked.</p></div>`;
  h += `<ul class="list" style="margin-top:12px"><li class="hc-head"><span>Golfer</span><span>Hcp</span><span>Last change</span><span>Rises</span></li>` + ps.map(p => { const l = L[p.id]; if (!l) return '';
    const last = l.events[l.events.length - 1]; const due = l.base !== null && l.toRise === 1;
    return `<li><button class="hc-row" data-act="openPlayer" data-id="${esc(p.id)}"><span class="hc-name">${esc(p.name)}<small>Started ${fmtHi(l.base)}</small></span><span class="hc-now">${fmtHi(l.current)}</span><span class="hc-last">${last ? `<b class="${last.change < 0 ? 'cut' : 'rise'}">${fmtChange(last.change)}</b><small>${esc(dParts(last.date).mon)} ${dParts(last.date).year}</small>` : '<small>None yet</small>'}</span><span class="hc-due ${due && !(l.away >= 1) ? 'soon' : ''}">${l.base === null ? '–' : l.away >= 1 ? `Missed ${l.away}` : esc(riseText(p.id, true))}</span></button></li>`; }).join('') + '</ul>';
  return h;
}
function golferEmails(){ const out = {}; Object.entries(D.members || {}).forEach(([email, m]) => { if (m && m.golferId) out[m.golferId] = email; }); return out; }
function hcpPanel(gid){
  const l = hcpLedger()[gid]; if (!l || l.base === null) return '';
  const ev = l.events.slice().reverse();
  return `<section class="panel hcp-panel"><div class="hcp-top"><div><span class="label">Competition handicap</span><b class="hcp-big">${fmtHi(l.current)}</b></div><div class="hcp-side"><span class="label">Started at</span><b>${fmtHi(l.base)}</b></div></div>
    <p class="hcp-due ${l.toRise === 1 ? 'soon' : ''}">${esc(riseText(gid))}</p>${holdText(gid) ? `<p class="hcp-due held">${esc(holdText(gid))}</p>` : ''}
    ${ev.length ? `<ul class="hcp-hist">${ev.slice(0, 8).map(e => `<li><span class="${e.change < 0 ? 'cut' : 'rise'}">${fmtChange(e.change)}</span><span>${esc(e.reason)}</span><span>${fmtHi(e.before)} → ${fmtHi(e.after)}</span></li>`).join('')}</ul>` : '<p class="hint">No changes yet.</p>'}</section>`;
}
function viewPlayer(){
  const p = D.golfers[S.playerId]; if (!p) { S.playerId = null; return viewGolfers(); }
  let h = backBtn('All golfers', 'closePlayer');
  h += `<div class="phead"><span class="avatar">${esc(initials(p.name))}</span><div><h1>${esc(p.name)}</h1><p>Handicap ${fmtHi(curHcp(p.id))} · ${p.gender === 'L' ? "Ladies'" : "Men's"} card</p></div></div>`;
  const cc = currentComp(); if (cc && (S.isAdmin || p.id === S.myGid)) h += payWarnHtml(cc, p.id);
  if (S.isAdmin && D.pushAll) { const ai = appInfo(p.id);
    h += `<div class="panel row-panel appmark"><p style="margin:0"><b>${ai.app && !ai.marked ? `📱 Using the app${ai.app === 'iphone' ? ' on iPhone' : ai.app === 'android' ? ' on Android' : ''}` : ai.marked ? '📱 Has the app (you marked it)' : 'Not seen in the app yet'}</b><br><small class="hint">${ai.app && !ai.marked ? 'Last opened from the home screen ' + esc(whenText(ai.at)) : ai.marked ? `Marked ${esc(whenText(ai.at))}. It switches to automatic once they open the latest version.` : "Shows by itself once they open the app from their home screen on the latest version. If you know they have it, mark it."}${ai.rem ? ' · 🔔 reminders on' : ''}</small></p>${ai.app && !ai.marked ? '' : `<button class="btn small ${ai.marked ? '' : 'primary'}" data-act="appMark" data-id="${esc(p.id)}" data-v="${ai.marked ? '' : '1'}">${ai.marked ? 'Unmark' : 'Has the app'}</button>`}</div>`; }
  if (S.isAdmin || p.id === S.myGid) h += mySeasonHtml(p.id) + myMoneyHtml(p.id);
  h += hcpPanel(p.id);
  if (S.isAdmin || p.id === S.myGid) h += myStatsHtml(p.id);
  return h + playerStatsHtml(p, S.isAdmin);
}
function playerStatsHtml(p, canEdit){
  const st = playerStats(p.id, S.season); const lg = league(S.season).find(r => r.id === p.id);
  let h = `<div class="pagehead" style="margin:${p.id === S.myGid && S.view === 'me' ? 28 : 0}px 0 10px"><span class="label">Stats for</span><span style="display:flex;gap:8px">${canEdit ? `<button class="btn small" data-act="editGolfer" data-id="${esc(p.id)}">Edit</button>` : ''}${seasonSelect()}</span></div>`;
  h += `<dl class="tiles"><div class="tile"><dt>League</dt><dd>${lg ? lg.pts : 0}<small>${lg ? ord(lg.pos) : ''}</small></dd></div><div class="tile"><dt>Months</dt><dd>${lg ? lg.months : 0}</dd></div><div class="tile"><dt>Wins</dt><dd>${lg ? lg.wins : 0}</dd></div><div class="tile"><dt>Runner-up</dt><dd>${lg ? lg.seconds : 0}</dd></div><div class="tile"><dt>Cards</dt><dd>${st.cards}</dd></div><div class="tile"><dt>Winnings</dt><dd>${euro(lg ? lg.won : 0)}</dd></div></dl>`;
  if ((S.isAdmin || p.id === S.myGid) && creditText(p.id)) h += `<p class="notebox" style="margin-top:12px"><b>Prepaid credit:</b> ${esc(creditText(p.id))}</p>`;
  if (!st.holes) return h + `<section class="empty" style="margin-top:16px"><p class="hint">No scores ${S.season === 'all' ? 'yet' : 'in ' + S.season + ' yet'}.</p></section>`;
  const C = st.counts, tot = st.holes;
  const segs = [['eagle','Eagle or better','var(--gold)','eagle','3'],['birdie','Birdies','var(--birdie)','birdie','3'],['par','Pars','var(--fairway)','par','4'],['bogey','Bogeys','var(--bogey)','bogey','5'],['double','Double bogey +','var(--double)','double','6'],['pickup','Pick-ups','var(--line)','pickup','P']];
  h += `<div class="sec-head"><h2>Scoring · ${tot} holes</h2></div><div class="panel"><div class="bar" role="img" aria-label="Score breakdown">${segs.filter(s => C[s[0]]).map(s => `<span style="width:${(C[s[0]]/tot*100).toFixed(2)}%;background:${s[2]}"></span>`).join('')}</div><ul class="legend">${segs.filter(s => s[0] !== 'pickup' || C.pickup).map(s => `<li><span class="sw"><span class="sc ${s[3]}">${s[4]}</span></span><span>${s[1]}</span><span class="cnt">${C[s[0]]}</span><span class="pct">${Math.round(C[s[0]]/tot*100)}%</span></li>`).join('')}</ul></div>`;
  const avg = a => a.length ? a.reduce((x,y)=>x+y,0)/a.length : null;
  h += `<div class="sec-head"><h2>Average score</h2></div><div class="panel"><dl class="kv">${[3,4,5].map(pp => { const v = avg(st.byPar[pp]||[]); return `<div><dt>Par ${pp}s</dt><dd>${v === null ? '–' : v.toFixed(2)}${v === null ? '' : `<small>${toParDec(v - pp)}</small>`}</dd></div>`; }).join('')}</dl></div>`;
  if (st.bestHole) h += `<div class="sec-head"><h2>Holes</h2></div><div class="duo"><div class="panel"><h3>Best hole</h3><p>No. ${st.bestHole.h}</p><small>${toParDec(st.bestHole.avg)} on average over ${st.bestHole.n} rounds</small></div>${st.worstHole ? `<div class="panel"><h3>Toughest hole</h3><p>No. ${st.worstHole.h}</p><small>${toParDec(st.worstHole.avg)} on average over ${st.worstHole.n} rounds</small></div>` : ''}</div>`;
  const bk = Object.keys(st.bests).sort((a,b) => b - a);
  if (bk.length) h += `<div class="sec-head"><h2>Personal bests</h2></div><div class="panel">${bk.map(n => { const b = st.bests[n]; return `<div class="pb-row"><span class="label">${n} holes</span><span><b>${b.pts}</b><small>pts</small></span><span><b>${b.gross == null ? '–' : b.gross}</b><small>gross</small></span><span><b>${b.nett == null ? '–' : b.nett}</b><small>nett</small></span></div>`; }).join('')}</div>`;
  if (st.months.length) h += `<div class="sec-head"><h2>Months</h2></div><ul class="list">${st.months.map(m => { const c = m.comp, r = m.row, d = dParts(c.date), fin = c.status === 'final'; const place = r.pos ? (m.tied ? 'T' + r.pos : ord(r.pos)) : '–';
    return `<li><button class="row" data-act="openComp" data-id="${esc(c.id)}"><span class="row-date"><b>${d.day}</b>${d.mon}</span><span class="row-main"><span class="row-title">${esc(c.name)}</span><span class="row-sub">${r.count ? esc(monthText(r, c)) + ' ' + monthUnit(c) + ` from ${r.count} card${r.count === 1 ? '' : 's'}` : 'No counting cards'}${r.points ? ` · ${r.points} league pt${r.points === 1 ? '' : 's'}${fin ? '' : ' so far'}` : ''}${r.prize > 0.004 ? ' · ' + euro(r.prize) : ''}</span></span><span class="pill ${fin ? 'final' : 'open'}">${fin ? place : 'Open'}</span></button></li>`; }).join('')}</ul>`;
  return h;
}

/* ----- Me: this month's cards and payment, handicap, stats, account ----- */
/* ---------- Card statistics ----------
   Every complete card (test months left out), worked in Stableford points per hole so 14- and 18-hole rounds mix. */
function allCards(filter){
  const out = []; Object.values(D.cards).forEach(k => { if (!k || !k.golferId || !D.golfers[k.golferId]) return; const c = D.comps[k.compId]; if (!c || c.test) return;
    if (filter && !filter(k, c)) return; const sc = scoreCard(c, Number(k.round), k.golferId); if (sc.complete && !sc.twosOnly) out.push(sc); });
  return out;
}
const per18 = sc => sc.rows.length ? sc.pts * 18 / sc.rows.length : 0;
function myStats(gid){
  const cards = allCards(k => k.golferId === gid); if (cards.length < 2) return null;
  const rows = cards.flatMap(sc => sc.rows.filter(r => r.pts != null)); const holes = rows.length;
  const byPar = {}; [3, 4, 5].forEach(p => { const rr = rows.filter(r => r.par === p); byPar[p] = rr.length ? rr.reduce((a, r) => a + r.pts, 0) / rr.length : null; });
  const byHole = {}; rows.forEach(r => { const o = byHole[r.h] || (byHole[r.h] = {h:r.h, par:r.par, n:0, pts:0}); o.n++; o.pts += r.pts; });
  const hs = Object.values(byHole).filter(o => o.n >= 2).map(o => Object.assign(o, {avg: o.pts / o.n})).sort((a, b) => b.avg - a.avg || a.h - b.h);
  const half = f => { const rr = rows.filter(r => f(r.h)); return rr.length ? rr.reduce((a, r) => a + r.pts, 0) / rr.length * 9 : null; };
  return {cards: cards.length, avg18: rows.reduce((a, r) => a + r.pts, 0) / holes * 18, blobs: rows.filter(r => r.pts === 0).length / holes * 18,
    birdies: rows.filter(r => typeof r.g === 'number' && r.g < r.par).length, byPar, best: hs.slice(0, 3), worst: hs.slice(-3).reverse(), front: half(h => h <= 9), back: half(h => h > 9)};
}
function myStatsHtml(gid){
  const st = myStats(gid); const mine = gid === S.myGid;
  if (!st) return mine ? `<div class="sec-head"><h2>My game</h2></div><div class="panel"><p class="hint" style="margin:0">Your stats show here once you have 2 finished cards.</p></div>` : '';
  const f1 = v => v === null ? '–' : (Math.round(v * 10) / 10).toFixed(1); const ord3 = n => ord(n);
  const bar = (label, v) => `<div class="pbar"><span>${label}</span><span class="pbar-t"><span style="width:${v === null ? 0 : Math.min(100, v / 3 * 100)}%"></span></span><b>${f1(v)}</b></div>`;
  const best = st.byPar[5] !== null && st.byPar[5] >= Math.max(st.byPar[3] || 0, st.byPar[4] || 0) ? 'Par 5s are your scoring holes.' : st.byPar[3] !== null && st.byPar[3] >= Math.max(st.byPar[4] || 0, st.byPar[5] || 0) ? 'Par 3s are your scoring holes.' : 'Par 4s are your scoring holes.';
  const diff = st.front !== null && st.back !== null ? st.back - st.front : null;
  return `<div class="sec-head"><h2>${mine ? 'My game' : 'Their game'}</h2><span class="hint" style="margin:0">From ${st.cards} cards</span></div><div class="panel stack mystats">
    <div class="tiles3"><div><b>${f1(st.avg18)}</b><span>avg points per 18</span></div><div><b>${f1(st.blobs)}</b><span>blobs per 18 (0 pts)</span></div><div><b>${st.birdies}</b><span>birdies or better</span></div></div>
    <div><span class="label">Points a hole, by par</span>${bar('Par 3s', st.byPar[3])}${bar('Par 4s', st.byPar[4])}${bar('Par 5s', st.byPar[5])}<p class="hint" style="margin:4px 0 0">${best}</p></div>
    ${st.best.length >= 3 ? `<div class="grid2 holes2"><div><span class="label">Best holes</span>${st.best.map(o => `<p><span>${ord3(o.h)} · par ${o.par}</span><b>${f1(o.avg)}</b></p>`).join('')}</div><div><span class="label">Hardest for ${mine ? 'you' : 'them'}</span>${st.worst.map(o => `<p><span>${ord3(o.h)} · par ${o.par}</span><b>${f1(o.avg)}</b></p>`).join('')}</div></div>` : ''}
    ${diff !== null ? `<p class="hint" style="margin:0">Front 9: <b>${f1(st.front)}</b> · Back 9: <b>${f1(st.back)}</b> points on average. ${Math.abs(diff) < 0.5 ? 'Steady all the way round.' : diff < 0 ? `${mine ? 'You drop' : 'They drop'} about ${f1(-diff)} coming home.` : `${mine ? 'You finish' : 'They finish'} stronger, about ${f1(diff)} better on the back.`}</p>` : ''}</div>`;
}
// How the holes really play: the field's average points on each hole against its stroke index (men's card).
function holePlayHtml(){
  const cards = allCards(k => (D.golfers[k.golferId] || {}).gender !== 'L');
  let h = `<section><div class="sec-head"><h2>How the holes play</h2></div><div class="panel">`;
  const by = {}; cards.forEach(sc => sc.rows.forEach(r => { if (r.pts == null) return; const o = by[r.h] || (by[r.h] = {h:r.h, par:r.par, si:r.si, n:0, pts:0}); o.n++; o.pts += r.pts; }));
  const list = Object.values(by).filter(o => o.n >= 5);
  if (cards.length < 10 || list.length < 9) return h + `<p class="hint" style="margin:0">Needs at least 10 finished men's cards (${cards.length} so far). Then this shows how the field actually scores on each hole next to the stroke index on the card.</p></div></section>`;
  list.forEach(o => o.avg = o.pts / o.n); const hard = list.slice().sort((a, b) => a.avg - b.avg || a.si - b.si); hard.forEach((o, i) => o.rank = i + 1);
  const siRank = list.slice().sort((a, b) => a.si - b.si); siRank.forEach((o, i) => o.siRank = i + 1);
  const flagged = hard.filter(o => Math.abs(o.rank - o.siRank) >= 6);
  h += `<p class="hint" style="margin-top:0">From ${cards.length} men's cards. Average Stableford points on each hole, hardest first, next to its stroke index. Holes playing 6 or more places away from their index are marked.</p>
    <table class="holetab"><thead><tr><th>Hole</th><th>Par</th><th>Avg pts</th><th>Card SI</th><th>Plays</th></tr></thead><tbody>${hard.map(o => { const fl = Math.abs(o.rank - o.siRank) >= 6 ? (o.rank < o.siRank ? 'harder' : 'easier') : '';
      return `<tr class="${fl}"><td>${ord(o.h)}</td><td>${o.par}</td><td>${(Math.round(o.avg * 10) / 10).toFixed(1)}</td><td>${o.si}</td><td>${ord(o.rank)}${fl ? ` · ${fl}` : ''}</td></tr>`; }).join('')}</tbody></table>`;
  h += flagged.length ? `<p class="notebox" style="margin:10px 0 0">${flagged.length} hole${flagged.length === 1 ? ' plays' : 's play'} very differently from the card: ${flagged.map(o => `the ${ord(o.h)} (SI ${o.si}, plays ${ord(o.rank)})`).join(', ')}. Worth raising with the club. The app keeps using the official card.</p>` : `<p class="hint" style="margin:10px 0 0">Every hole plays close to its stroke index.</p>`;
  return h + `</div></section>`;
}
// Handicap watch: golfers averaging 37+ points per 18 over their last 3 finished cards. Nothing changes unless the
// organiser cuts them (golfers/{id}.hcpAdj) or taps Leave it (hidden until their next card).
const WATCH_AT = 37;
function watchList(){
  const out = [];
  Object.values(D.golfers).forEach(g => { const cards = allCards(k => k.golferId === g.id).filter(sc => sc.marked).sort((a, b) => String(a.comp.date || '').localeCompare(String(b.comp.date || '')) || a.round - b.round).slice(-3);
    if (cards.length < 3) return; const v = cards.map(per18); const avg = v.reduce((a, x) => a + x, 0) / v.length; if (avg < WATCH_AT) return;
    const key = cards.map(sc => sc.comp.id + ':' + sc.round).join('|'); if (g.watchOk === key) return;
    out.push({g, avg, v, key, cards}); });
  return out.sort((a, b) => b.avg - a.avg);
}
function watchHtml(){
  const L = watchList(); const led = hcpLedger();
  let h = `<section><div class="sec-head"><h2>Handicap watch</h2></div><div class="panel">`;
  if (!L.length) return h + `<p class="hint" style="margin:0">Nobody to look at. This lists golfers averaging ${WATCH_AT} or more points per 18 holes over their last 3 cards.</p></div></section>`;
  h += `<p class="hint" style="margin-top:0">Golfers averaging <b>${WATCH_AT} or more per 18</b> over their last 3 cards. Nothing changes unless you tap.</p>`;
  L.forEach(w => { const l = led[w.g.id] || {}; const last = (l.events || []).slice(-1)[0];
    h += `<div class="watch"><div class="watch-top"><span><b>${esc(w.g.name)}</b><small>Handicap ${fmtHi(curHcp(w.g.id))}${last ? ` · last change ${last.change > 0 ? '+' : ''}${last.change} (${esc(last.reason)})` : ''}</small></span><span class="watch-avg"><b>${(Math.round(w.avg * 10) / 10).toFixed(1)}</b><small>avg per 18</small></span></div>
      <p class="hint" style="margin:4px 0 8px">Last 3 cards: ${w.v.map(x => (Math.round(x * 10) / 10).toFixed(1)).join(', ')} per 18</p>
      <div class="watch-btns"><button class="btn small primary" data-act="watchCut" data-id="${esc(w.g.id)}" data-v="1">Cut 1.0</button><button class="btn small" data-act="watchCut" data-id="${esc(w.g.id)}" data-v="0.5">Cut 0.5</button><button class="btn small" data-act="watchOk" data-id="${esc(w.g.id)}" data-key="${esc(w.key)}">Leave it</button></div></div>`; });
  return h + `</div></section>`;
}
/* ---------- Phone reminders (golfers) ----------
   Firebase Cloud Messaging. The phone's token goes in push/{uid} with the golfer's choices; a scheduled job
   (scripts/notify.mjs, run by GitHub Actions) sends "round opens tomorrow" at 7pm the evening before and
   "card not sent" at 9pm on the day. Needs the web push key in config.js (vapidKey). */
function vapidKey(){ return (window.RGC_CONFIG && window.RGC_CONFIG.vapidKey) || (SAMPLE ? 'sample' : ''); }
function pushSupported(){ return 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window; }
function myPushToken(){ try { return localStorage.getItem('rgc-push-token') || ''; } catch (_) { return ''; } }
function pushOnHere(){ const t = myPushToken(); return !!(t && S.push && Array.isArray(S.push.tokens) && S.push.tokens.includes(t) && (!('Notification' in window) || Notification.permission === 'granted')); }
// When a golfer opens the app from their phone's home screen, note it (once a day) in their push/{uid} doc, inside prefs
// (prefs.app = 'android' / 'iphone', prefs.appAt), so the organiser can see who has the app. Needs no rule changes.
function appPlatform(){ const ua = navigator.userAgent || ''; return /iphone|ipad|ipod/i.test(ua) ? 'iphone' : /android/i.test(ua) ? 'android' : 'other'; }
async function recordApp(){
  if (S.appRecorded || !S.user || !S.user.uid || !S.myGid || !isInstalled()) return; S.appRecorded = true; S.appRecordedAt = Date.now();
  const cur = S.push || {}; const pr = pushPrefs(); const plat = appPlatform();
  if (pr.app === plat && pr.appAt && Date.now() - pr.appAt < 20 * 3600e3) return;
  const data = {uid: S.user.uid, golferId: S.myGid, email: S.user.email, tokens: (cur.tokens || []).slice(0, 5), prefs: Object.assign(pr, {app: plat, appAt: Date.now()}), updatedAt: Date.now()};
  try { await be.set('push/' + S.user.uid, data); } catch (e) { console.warn('app note', e); }
}
// Who has the app / reminders, from the push docs (organiser only).
function appInfo(gid){ const ds = (D.pushAll || []).filter(x => x && x.golferId === gid); const g = D.golfers[gid] || {}; const mk = g.appMark && g.appMark.at ? g.appMark : null;
  const a = ds.map(x => x.prefs || {}).filter(p => p.app).sort((x, y) => (y.appAt || 0) - (x.appAt || 0))[0];
  return {app: a ? a.app : mk ? 'marked' : null, at: a ? a.appAt : mk ? mk.at : null, marked: !a && !!mk, rem: ds.some(x => Array.isArray(x.tokens) && x.tokens.length)}; }
function pushPrefs(){ return Object.assign({eve: true, nudge: true, results: true}, (S.push && S.push.prefs) || {}); }
function pushPanelHtml(){
  if (!vapidKey() || !S.myGid) return '';
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent); const standalone = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
  let h = `<div class="sec-head"><h2>Notifications on this phone</h2>${pushOnHere() ? '<span class="pill open">On</span>' : ''}</div><div class="panel stack">`;
  if (!pushSupported() || (ios && !standalone)) return h + `<p class="hint" style="margin:0">${ios ? 'On iPhone, add the app to your Home Screen first: tap the Share button in Safari, then <b>Add to Home Screen</b>. Open it from there and turn reminders on here.' : "This browser can't show notifications. Open the app in Chrome, or install it, to get reminders."}</p></div>`;
  if (Notification.permission === 'denied') return h + `<p class="hint" style="margin:0">Notifications are blocked for this app. Allow them in your phone's settings (Settings → Notifications), then come back here.</p></div>`;
  if (!pushOnHere()) return h + `<p class="hint" style="margin:0">Notifications are on for everyone in the league: a reminder the evening before each round opens (and if your entry still needs paying), a nudge at 9pm if your card isn't finished or sent, and your result when each round closes.</p><button class="btn primary block" data-act="pushOn">Turn on notifications</button></div>`;
  return h + `<p class="hint" style="margin:0">Notifications are on for everyone in the league. You'll get:</p><ul class="pushlist"><li><b>7pm the evening before a round opens</b>, and if your entry is due that night.</li><li><b>9pm on the day you play</b> if your card isn't finished or sent.</li><li><b>Your result</b> when each round closes.</li></ul></div>`;
}
// Golfers' Home: a notice that stays until notifications are on for this phone (they're on for everyone, no opt-out).
function pushNagHtml(){
  if (!vapidKey() || !S.myGid || SAMPLE || pushOnHere()) return '';
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent); const standalone = isInstalled();
  const head = `<section class="pushnag"><b>Turn on notifications</b>`;
  if (!pushSupported() || (ios && !standalone)) return head + `<p>Everyone in the league gets the round reminders and results on their phone. ${ios ? 'On iPhone that needs the app on your Home Screen first: in Safari tap <b>Share</b>, then <b>Add to Home Screen</b>, and open it from there.' : 'Install the app (Chrome menu ⋮ → <b>Install app</b>) and open it from your home screen.'}</p><button class="btn block" data-act="tab" data-v="me">Show me how</button></section>`;
  if (Notification.permission === 'denied') return head + `<p>Notifications are blocked for Pot of Gold on this phone. Everyone in the league gets the reminders and results, so please allow them: ${ios ? '<b>Settings → Notifications → Pot of Gold → Allow Notifications</b>' : 'press and hold the Pot of Gold icon, tap <b>App info → Notifications</b> and turn them on'}, then open the app again.</p></section>`;
  return head + `<p>Everyone in the league gets them: a reminder the evening before each round, a nudge at 9pm if your card isn't sent, and your result when the round closes. Tap the button, then <b>Allow</b>.</p><button class="btn primary block" data-act="pushOn">Turn on notifications</button></section>`;
}
function pushAdminHtml(){
  let h = `<section class="setup"><div class="sec-head"><h2>Golfers' reminders</h2>${vapidKey() ? '<span class="pill open">On</span>' : ''}</div><div class="panel stack">`;
  if (!vapidKey()) return h + `<p class="hint" style="margin:0">Phone reminders for golfers (the evening before a round, and at 9pm if a card isn't sent) aren't switched on yet. They need two things from the Firebase console: a web push key, and a service account key saved in GitHub. The README has the steps.</p></div></section>`;
  const on = (D.pushAll || []).filter(x => x && Array.isArray(x.tokens) && x.tokens.length && x.golferId);
  const ids = [...new Set(on.map(x => x.golferId))].filter(id => D.golfers[id]);
  return h + `<p class="hint" style="margin:0"><b>${ids.length}</b> golfer${ids.length === 1 ? ' has' : 's have'} reminders on${ids.length ? ': ' + esc(ids.map(id => gName(id)).sort().join(', ')) : ''}. Golfers turn them on from their Me page.</p>
    <p class="hint" style="margin:0">Sent automatically at 7pm the evening before each round (with "entry due tonight" for anyone unpaid) and at 9pm on round days to anyone whose card isn't finished or sent.</p></div></section>`;
}
function viewMe(){
  const p = D.golfers[S.myGid]; if (!p) return viewHome();
  let h = `<div class="phead"><span class="avatar">${esc(initials(p.name))}</span><div><h1>${esc(p.name)}</h1><p>Handicap ${fmtHi(curHcp(p.id))} · ${p.gender === 'L' ? "Ladies'" : "Men's"} card</p></div></div>`;
  const c = currentComp(); if (c) h += payWarnHtml(c, p.id);
  h += installPanelHtml(); if (c) h += meMonthHtml(c);
  h += mySeasonHtml(p.id) + myMoneyHtml(p.id);
  h += hcpPanel(p.id);
  h += myStatsHtml(p.id);
  h += playerStatsHtml(p, S.isAdmin);
  h += pushPanelHtml();
  const iosTip = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.matchMedia('(display-mode: standalone)').matches;
  h += `<div class="sec-head"><h2>Account</h2></div><div class="panel stack"><p class="hint" style="margin:0">Signed in as <b>${esc(S.user.email)}</b></p>
    ${S.adminRole && !S.isAdmin ? '<button class="btn primary block" data-act="organiserView">Back to organiser view</button>' : ''}
    <button class="btn block danger" data-act="signout">Sign out</button></div>`;
  return h;
}
function meMonthHtml(c){
  const me = S.myGid; const e = entryOf(c.id, me); const cid = esc(c.id); const ps = payState(e);
  const pay = !e ? '' : ps === 'paid' ? `<span class="pill final">Paid · ${esc(METHODS[e.method] || 'Paid')}</span>` : `<button class="paytag ${ps}" data-act="pay" data-id="${esc(c.id + '/' + me)}">${ps === 'claimed' ? 'Checking' : 'Pay ' + euro(compFee(c))}</button>`;
  let h = `<div class="sec-head" style="margin-top:4px"><h2>${esc(c.name)}</h2>${pay}</div>`;
  if (!e) return h + `<div class="panel stack"><p class="hint" style="margin:0">You haven't entered this month yet.</p><button class="btn primary block" data-act="selfEnter" data-cid="${cid}">Enter ${esc(c.name)}</button></div>`;
  const row = leaderboard(c).all.find(r => r.gid === me);
  h += '<ul class="list">' + compRounds(c).map(r => {
    const sc = scoreCard(c, r.n, me); const st = roundState(r); const u = unitFor(sc.rc.format);
    const late = cardLocked(sc.card) && !sc.valid;
    const sub = st === 'upcoming' ? `Opens ${roundLabel(r)}` : late ? "Not entered and signed by midnight · doesn't count" : !sc.filled ? (st === 'open' ? (cardStarted(sc.card) ? `Started ${whenText(sc.card.startedAt)} · no scores yet` : 'Open now · tap Start my round before you tee off') : `${shortRange(r)} · not played`)
      : `${sc.complete ? (sc.nr ? 'NR' : cardValueText(sc) + (u ? ' ' + u : '')) : 'Thru ' + sc.filled} · ${sc.marked ? 'signed by ' + markerName(sc.card) : 'not ticked as signed'}`;
    const counted = row && row.countedNs.has(r.n); const tag = counted ? '<span class="pill open">Counts</span>' : sc.complete && sc.marked && !sc.nr ? '<span class="pill final">Dropped</span>' : late ? '<span class="pill final">Missed</span>' : st === 'open' ? '<span class="pill open">Open</span>' : '';
    const inner = `<span class="row-date"><b>R${r.n}</b>${esc(dParts(r.from).mon)}</span><span class="row-main"><span class="row-title">Round ${r.n}</span><span class="row-sub">${esc(sub)}</span></span>${tag}`;
    return `<li>${sc.filled || cardStarted(sc.card) || st === 'open' ? `<button class="row" data-act="openCard" data-cid="${cid}" data-round="${r.n}" data-gid="${esc(me)}">${inner}</button>` : `<div class="row">${inner}</div>`}</li>`;
  }).join('') + '</ul>';
  return h;
}

/* ----- Admin ----- */
function adminUnlocked(){ const a = D.adminCode; if (!a || !a.hash) return false; return S.adminHash === a.hash; }
async function sha(text){ const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)); return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2,'0')).join(''); }
function randHex(n){ const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(b => b.toString(16).padStart(2,'0')).join(''); }
function rememberAdmin(h){ try { if (h && S.pinRemember) localStorage.setItem('rgc-admin', JSON.stringify({h, until: Date.now() + 30*864e5})); else localStorage.removeItem('rgc-admin'); } catch (_) {} }
function restoreAdmin(){ const a = D.adminCode; if (!a || !a.hash || S.adminHash === a.hash) return; try { const r = JSON.parse(localStorage.getItem('rgc-admin') || 'null'); if (r && r.h === a.hash && r.until > Date.now()) S.adminHash = r.h; } catch (_) {} }
function viewLock(){
  const a = D.adminCode; const has = !!(a && a.hash); let P = S.pin;
  if (!P) P = S.pin = {mode: has && !S.changing ? 'unlock' : 'create', val:'', first:'', err:'', fails:0, until:0};
  if (P.mode === 'unlock' && !has) { P.mode = 'create'; P.val = ''; }
  if (P.mode !== 'unlock' && has && !S.changing) { P.mode = 'unlock'; P.val = ''; P.first = ''; }
  const titles = {unlock:'Enter admin code', create: S.changing ? 'Choose a new code' : 'Set an admin code', confirm:'Enter it again'};
  const subs = {unlock:'Admin holds the entry fee, Revolut link, prizes, points, organisers and course card.', create: S.changing ? 'Pick 4 to 8 digits. The old code stops working.' : 'Protect the Admin page with a code of 4 to 8 digits.', confirm:'Type the same code again to confirm it.'};
  const n = P.mode === 'unlock' ? (a.len || 4) : P.mode === 'confirm' ? P.first.length : Math.max(4, P.val.length);
  const dots = Array.from({length:n}, (_,i) => `<span class="pdot ${i < P.val.length ? 'on' : ''}"></span>`).join('');
  const keys = '123456789'.split('').map(d => `<button data-act="pin" data-v="${d}">${d}</button>`).join('') + `<button class="fn" data-act="pin" data-v="C">Clear</button><button data-act="pin" data-v="0">0</button><button class="fn" data-act="pin" data-v="B" aria-label="Delete last digit">Delete</button>`;
  return `<section class="lock"><span class="lock-icon">${ICONS.admin}</span><span class="eyebrow">Admin</span><h1>${titles[P.mode]}</h1><p class="hint">${subs[P.mode]}</p><div class="pdots">${dots}</div><p class="pinerr" role="alert">${esc(P.err || '')}</p><div class="pinpad">${keys}</div>
    ${P.mode === 'create' ? `<button class="btn primary block" data-act="pin" data-v="OK" ${P.val.length >= 4 ? '' : 'disabled'}>Continue</button>` : ''}
    ${P.mode === 'unlock' ? `<label class="remember"><input type="checkbox" id="pinRemember" ${S.pinRemember ? 'checked' : ''}>Remember on this device for 30 days</label><button class="textbtn" data-act="resetPin">Forgot the code? Reset it</button>` : ''}
    ${S.changing ? '<button class="textbtn" data-act="cancelPin">Cancel</button>' : ''}</section>`;
}
async function submitPin(){
  const P = S.pin; if (!P || P.busy) return; const a = D.adminCode;
  if (P.mode === 'unlock') {
    if (!a || !a.hash) return;
    P.busy = true; const h = await sha(a.salt + ':' + P.val); P.busy = false;
    if (h === a.hash) { S.adminHash = h; rememberAdmin(h); S.pin = null; toast('Admin unlocked'); }
    else { P.fails = (P.fails || 0) + 1; P.val = ''; P.err = "That code isn't right."; if (P.fails >= 5) { P.fails = 0; P.until = Date.now() + 30000; P.err = 'Too many tries. Wait 30 seconds.'; } }
  } else if (P.mode === 'create') {
    if (P.val.length < 4) { P.err = 'Use at least 4 digits.'; render(); return; }
    P.first = P.val; P.val = ''; P.mode = 'confirm'; P.err = '';
  } else {
    if (P.val !== P.first) { P.mode = 'create'; P.first = ''; P.val = ''; P.err = "Those didn't match. Start again."; }
    else { const salt = randHex(16); P.busy = true; const h = await sha(salt + ':' + P.val); P.busy = false; const changed = S.changing;
      if (await put('config/admin', {salt, hash:h, len:P.val.length, setAt:Date.now()})) { D.adminCode = {salt, hash:h, len:P.val.length}; S.adminHash = h; rememberAdmin(h); S.pin = null; S.changing = false; toast(changed ? 'Admin code changed' : 'Admin code set'); } }
  }
  render();
}
function notifySettingsHtml(){
  const t = notifyTopic();
  if (!t) return `<section class="setup"><div class="sec-head"><h2>Phone notifications</h2></div><div class="panel stack"><p class="hint" style="margin:0">Get a notification on your phone when someone asks to join, enters, says they've paid, starts a round or finishes a card. It uses ntfy, a free notification app for iPhone and Android.</p><button class="btn primary block" data-act="notifyOn">Turn on notifications</button></div></section>`;
  return `<section class="setup"><div class="sec-head"><h2>Phone notifications</h2><span class="pill open">On</span></div><div class="panel stack">
    <ol class="nsteps"><li>Install <b>ntfy</b> from the App Store or Google Play (it's free).</li><li>Open it, tap <b>+</b> and enter this channel name. Leave the server as ntfy.sh.</li></ol>
    <div class="refrow"><code>${esc(t)}</code><button class="btn small" data-act="copy" data-text="${esc(t)}">Copy</button></div>
    <ol class="nsteps" start="3"><li>Tap <b>Subscribe</b>, then <b>Send test</b> below.</li></ol>
    <div class="btnrow" style="margin-top:0"><button class="btn" data-act="notifyTest">Send test</button><button class="btn danger" data-act="notifyOff">Turn off</button></div>
    <p class="hint" style="margin:0">Keep the channel name to yourself: anyone who has it can see the notifications. Your own actions don't send notifications.</p></div></section>`;
}
// Add or take off credit. A picker, because the numeric keypad on many phones has no minus key.
function creditDirSel(neg){ return `<select name="dir"><option value="add"${neg ? '' : ' selected'}>Add credit</option><option value="off"${neg ? ' selected' : ''}>Take credit off</option></select>`; }
function creditAmount(fd){ const raw = Number(fd.get('amount')); return fd.get('dir') === 'off' ? -Math.abs(raw) : raw; }
function creditAdminHtml(){
  const gs = Object.values(D.golfers).sort(byName); const withCredit = gs.filter(g => (g.credits || []).length);
  return `<section class="setup"><div class="sec-head"><h2>Prepaid credit</h2></div><div class="panel">
    <p class="hint" style="margin-top:0">Record money a golfer has paid you in advance. <b>2's credit</b> puts them in the 2's automatically, paid, each round they start (${euro(twosFee())} a round). <b>Monthly credit</b> enters them in each new month and marks it paid (${euro(cfg().fee)} a month).</p>
    <form data-form="credit"><div class="grid2"><label class="field"><span>Golfer</span><select name="gid" required><option value="">Choose…</option>${gs.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('')}</select></label>
      <label class="field"><span>For</span><select name="type"><option value="twos">2's club</option><option value="comp">Monthly entry</option></select></label></div>
      <div class="grid2"><label class="field"><span>Amount (€)</span><input name="amount" type="number" step="1" inputmode="numeric" placeholder="e.g. 8"></label><label class="field"><span>Add or take off</span>${creditDirSel(false)}</label></div>
      <button class="btn primary block" type="submit">Save</button><p class="hint">To take credit off, for example after a refund, choose Take credit off and type the amount without a minus.</p></form>
    ${withCredit.length ? `<ul class="plain credit-list">${withCredit.map(g => `<li><span><b>${esc(g.name)}</b><small>${esc(creditText(g.id) || 'No credit left')}</small></span><button class="btn small" data-act="creditLog" data-id="${esc(g.id)}">Edit</button></li>`).join('')}</ul>` : ''}</div></section>`;
}
// A golfer's prepaid credit: every payment recorded, newest first. The organiser can change or remove any of them
// (a wrong amount, the wrong golfer, 2's instead of monthly) and add or take off credit here too. What's been used
// is worked out from the rounds and months it paid for, so the balance follows straight away.
function sheetCredit(){
  const g = D.golfers[S.sheet.id]; if (!g) return null; const list = (g.credits || []).map((x, i) => Object.assign({i}, x)).reverse(); const ed = S.sheet.edit;
  const typeSel = (v, name) => `<select name="${name || 'type'}"><option value="twos" ${v !== 'comp' ? 'selected' : ''}>2's club</option><option value="comp" ${v === 'comp' ? 'selected' : ''}>Monthly entry</option></select>`;
  const usedT = creditIn(g.id, 'twos') - twosCredit(g.id), usedM = creditIn(g.id, 'comp') - compCredit(g.id);
  let h = `<h3>${esc(g.name)}'s credit</h3><p class="sub">${esc(creditText(g.id) || 'No credit')}</p>`;
  if (usedT > 0.004 || usedM > 0.004) h += `<p class="hint" style="margin-top:0">Used so far: ${[usedT > 0.004 ? `${euro(usedT)} on 2's rounds` : '', usedM > 0.004 ? `${euro(usedM)} on monthly entries` : ''].filter(Boolean).join(', ')}. Changing a payment below changes what's left; rounds and months already paid stay paid.</p>`;
  h += `<form data-form="creditEdit" class="credit-add"><input type="hidden" name="i" value="new"><div class="grid2"><label class="field"><span>For</span>${typeSel('twos')}</label><label class="field"><span>Amount (€)</span><input name="amount" type="number" step="1" inputmode="numeric" placeholder="e.g. 8"></label></div><label class="field"><span>Add or take off</span>${creditDirSel(false)}</label><button class="btn primary block" type="submit">Save</button><p class="hint" style="margin:6px 0 0">Choose Take credit off to remove some, for example after a refund.</p></form>`;
  if (!list.length) return h + `<p class="hint">No payments recorded yet.</p>`;
  h += `<span class="label" style="margin-top:14px">Payments recorded</span><ul class="plain credit-log">${list.map(x => ed === x.i
    ? `<li class="editing"><form data-form="creditEdit"><input type="hidden" name="i" value="${x.i}"><div class="grid2"><label class="field"><span>For</span>${typeSel(x.type)}</label><label class="field"><span>Amount (€)</span><input name="amount" type="number" step="1" inputmode="numeric" value="${esc(Math.abs(Number(x.amount)))}"></label></div><label class="field"><span>Add or take off</span>${creditDirSel(Number(x.amount) < 0)}</label><div class="grid2"><button class="btn primary" type="submit">Save</button><button class="btn" type="button" data-act="creditEditCancel">Cancel</button></div></form></li>`
    : `<li><span><b>${x.type === 'twos' ? "2's club" : 'Monthly entry'} · ${Number(x.amount) < 0 ? '−' : '+'}${euro(Math.abs(Number(x.amount)))}</b><small>${esc(shortDay(x.at))}${x.edited ? ' · changed ' + esc(shortDay(x.edited)) : ''}</small></span><span class="credit-btns"><button class="btn small" data-act="creditEditOpen" data-i="${x.i}">Change</button><button class="btn small" data-act="creditDel" data-i="${x.i}">Remove</button></span></li>`).join('')}</ul>`;
  return h;
}
/* ---------- Organiser: Cards, Money and More ----------
   Cards: one round at a time, filtered by what needs doing. Money: what's in, what's owed, what's to pay out (behind the
   admin code). More: golfers, months and every setting, each as one short row with its current value. */
function cardsComp(){ const c = currentComp(); if (c) return c; return Object.values(D.comps).filter(x => x && !x.test && x.status === 'open').sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0] || null; }
function cardsRoundList(c, n){
  const gids = new Set(entriesFor(c.id).map(e => e.golferId)); Object.values(D.cards).forEach(k => { if (k && k.compId === c.id && Number(k.round) === n && D.golfers[k.golferId]) gids.add(k.golferId); });
  return [...gids].filter(g => D.golfers[g]).map(gid => { const card = cardOf(c.id, n, gid); const sc = scoreCard(c, n, gid); const started = cardStarted(card) || !!(card && card.scores && Object.keys(card.scores).length);
    const photo = !!(card && card.photoAt); const done = !!(card && checkedBy(card));
    const kind = !started ? 'notstarted' : done ? 'done' : photo && sc.complete && sc.marked ? 'check' : 'nophoto';
    return {gid, card, sc, kind, photo}; }).sort((a, b) => byName(D.golfers[a.gid], D.golfers[b.gid]));
}
function viewCardsTab(){
  const c = cardsComp(); let h = `<div class="pagehead"><div><span class="eyebrow">${c ? esc(c.name) : 'Cards'}</span><h1>Cards</h1></div></div>`;
  if (!c) return h + `<section class="empty"><p class="hint">No month running. Create one from Home.</p></section>`;
  const rs = compRounds(c).filter(r => roundState(r) !== 'upcoming'); if (!rs.length) return h + `<p class="notebox">Round 1 opens ${esc(shortRange(compRounds(c)[0] || {}))}. Cards show here once golfers start.</p>`;
  if (!rs.some(r => r.n === S.cardsRound)) S.cardsRound = (rs.find(r => roundState(r) === 'open') || rs[rs.length - 1]).n;
  const n = S.cardsRound; const L = cardsRoundList(c, n); const cnt = k => L.filter(x => x.kind === k).length;
  if (!S.cardsFilter || (!cnt(S.cardsFilter) && S.cardsFilter !== 'done')) S.cardsFilter = cnt('check') ? 'check' : cnt('nophoto') ? 'nophoto' : cnt('notstarted') ? 'notstarted' : 'done';
  h += `<div class="seg rsel" role="group" aria-label="Round" style="display:grid;grid-template-columns:repeat(${compRounds(c).length},minmax(0,1fr))">${compRounds(c).map(r => `<button data-act="cardsRound" data-v="${r.n}" aria-pressed="${r.n === n}" ${roundState(r) === 'upcoming' ? 'disabled' : ''}>R${r.n}${roundState(r) === 'open' ? ' · open' : ''}</button>`).join('')}</div>`;
  const F = [['check', 'To check'], ['nophoto', 'No photo'], ['notstarted', 'Not started'], ['done', 'Done']];
  h += `<div class="fchips" role="group" aria-label="Show">${F.map(([k, l]) => `<button class="fchip" data-act="cardsFilter" data-v="${k}" aria-pressed="${S.cardsFilter === k}">${l} <span>${cnt(k)}</span></button>`).join('')}</div>`;
  const at = x => `data-cid="${esc(c.id)}" data-round="${n}" data-gid="${esc(x.gid)}"`; const u = sc => unitFor(sc.rc.format) || '';
  const open = compRounds(c).find(r => r.n === n && roundState(r) === 'open');
  const remind = (x, why) => `<a class="btn small" href="${esc(wa(`Hi ${firstName(gName(x.gid))}, ${why} ${appUrl()}`))}" target="_blank" rel="noopener">${ICONS.share}Remind</a>`;
  const rows = L.filter(x => x.kind === S.cardsFilter).map(x => {
    const g = D.golfers[x.gid]; const val = x.sc.filled ? `${esc(cardValueText(x.sc))}${u(x.sc) ? ' ' + esc(u(x.sc)) : ''}` : '';
    let sub = '', act = '';
    if (x.kind === 'check') { sub = `${val} · photo in ${esc(whenText(x.card.photoAt))}${x.card.scanned && x.card.scanned.by === 'organiser' ? ' · changed since you checked it' : ''}`; act = `<button class="btn small primary" data-act="checkStored" ${at(x)}>Check</button>`; }
    else if (x.kind === 'nophoto') { sub = !x.sc.complete ? `${x.sc.filled} of ${x.sc.rc.holes.length} holes in` : !x.sc.marked ? `${val} · marker not ticked` : `${val} · no photo yet`;
      act = (open ? remind(x, !x.sc.complete || !x.sc.marked ? `your round ${n} card isn't finished. Enter your scores, add your marker and tick it signed, then upload a photo of the card before midnight.` : `there's no photo of your round ${n} card yet. Tap Upload a photo of my card before midnight, or it won't count.`) : '') + `<button class="btn small" data-act="uploadCard" ${at(x)}>${ICONS.camera}Upload</button>`; }
    else if (x.kind === 'notstarted') { sub = entryOf(c.id, x.gid) ? 'Entered · no card yet' : "2's only · no card yet"; act = open ? remind(x, `round ${n} of ${c.name} is open. Tap Start my round in the app before you tee off.`) : `<button class="btn small" data-act="uploadCard" ${at(x)}>${ICONS.camera}Upload</button>`; }
    else { sub = `${val} · checked${x.card.scanned && x.card.scanned.at ? ' ' + esc(whenText(x.card.scanned.at)) : ''}`; }
    return `<li><button class="grp-main linkrow" data-act="openCard" ${at(x)}><b>${esc(g.name)}</b><small>${sub}</small></button><span class="cbtns">${act}</span></li>`; });
  h += rows.length ? `<ul class="grp checklist tall">${rows.join('')}</ul>` : `<p class="notebox ok">${{check: 'No cards waiting to be checked.', nophoto: 'Every card that has started has a photo in.', notstarted: 'Everyone entered has started this round.', done: 'No cards checked yet.'}[S.cardsFilter]}</p>`;
  const ready = cardsToCheck().filter(x => x.c.id === c.id && Number(x.card.round) === n && cardCounts(c.id, n, x.card.golferId)).length;
  if (S.cardsFilter === 'check' && ready > 1) h += `<button class="btn block" style="margin-top:10px" data-act="checkAll">✓ Mark all ${ready} checked</button><p class="hint" style="margin-top:6px">Only for cards you've already checked another way: this skips the photo check.</p>`;
  h += `<section><div class="sec-head"><h2>Got a card on WhatsApp?</h2></div><div class="panel">${uploadToolsHtml(c).replace('margin-top:14px', 'margin-top:0')}</div></section>`;
  return h + startForHtml();
}
function viewMoney(){
  if (!S.loaded.adminCode) return '<p class="loading">Loading…</p>';
  if (!adminUnlocked() || S.changing) return viewLock();
  const c = currentComp(); const fee = c ? compFee(c) : 0; const es = c ? entriesFor(c.id) : [];
  const paid = es.filter(e => payState(e) === 'paid').length, claimed = es.filter(e => payState(e) === 'claimed').length;
  const owed = prizeList().filter(x => !x.paid).reduce((a, x) => a + (x.amt || 0), 0);
  let h = `<div class="pagehead"><div><span class="eyebrow">${c ? esc(c.name) : 'Organiser'}</span><h1>Money</h1></div><button class="btn small" data-act="lockAdmin">Lock</button></div>`;
  h += `<div class="mtot"><div><b>${euro(paid * fee)}</b><span>entries in${c ? ` · ${paid} of ${es.length}` : ''}</span></div><div><b>${claimed}</b><span>to confirm</span></div><div class="${owed ? 'due' : ''}"><b>${euro(owed)}</b><span>to pay out</span></div></div>`;
  h += ledgerSummaryHtml();
  h += moneyShortcutsHtml() + chaseHtml(['unpaid', 'notin', 'twos']) + prizesHtml();
  h += `<button class="btn block" style="margin-top:14px" data-act="settingsTab" data-v="money">Fee, prize split, 2's club and credit</button>`;
  return h;
}
function viewMore(){
  const k = cfg(); const ps = sortedGolfers(); const reqs = Object.keys(D.requests || {}).length; const admins = (D.admins && D.admins.emails) || [];
  const comps = Object.values(D.comps).filter(x => x && !x.test); const open = comps.filter(x => x.status === 'open').length;
  const row = (act, v, label, val, warn) => `<li><button class="morerow" data-act="${act}" ${v ? `data-v="${v}"` : ''}><span>${label}</span><small class="${warn ? 'warntext' : ''}">${val}</small><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button></li>`;
  const grp = (t, rows) => `<section><div class="sec-head"><h2>${t}</h2></div><ul class="morelist">${rows.join('')}</ul></section>`;
  let h = `<div class="pagehead"><div><span class="eyebrow">Organiser</span><h1>More</h1></div>${S.myGid ? '<button class="btn small" data-act="golferView">See it as a golfer</button>' : ''}</div>`;
  h += installPanelHtml();
  h += grp('People', [row('tab', 'golfers', 'Golfers', `${ps.length}${reqs ? ` · ${reqs} asking to join` : ''}`, reqs), row('settingsTab', 'rules', 'Handicap watch list', `${watchList().length || 'nobody'} to look at`)]);
  h += grp('Months', [row('tab', 'comps', 'Competitions', `${comps.length} month${comps.length === 1 ? '' : 's'}${open ? ` · ${open} running` : ''}`), row('settingsTab', 'rules', 'Rounds, points and handicaps', `${k.rounds} rounds · best ${k.best}`)]);
  h += grp('Money', [row('settingsTab', 'money', 'Entry fee and prizes', `${euro(k.fee)} · ${(k.prize || []).join(' / ')}`), row('settingsTab', 'money', "2's club", k.twosOn ? `${euro(k.twosFee)} a round · on` : 'off'), row('settingsTab', 'money', 'Revolut and credit', k.revtag ? '@' + esc(k.revtag) : 'not set', !k.revtag)]);
  h += grp('App', [row('settingsTab', 'setup', 'Reminders', 'phone notifications'), row('settingsTab', 'setup', 'Organisers', esc(admins.map(e => { const m = (D.members || {})[e]; return m && m.golferId && D.golfers[m.golferId] ? firstName(D.golfers[m.golferId].name) : e.split('@')[0]; }).join(', ') || 'you')), row('openBackups', '', 'Backups', 'every night · restore and download'), row('settingsTab', 'setup', 'Admin code, course card and tests', '')]);
  return h;
}
function viewAdmin(){
  if (!S.loaded.adminCode) return '<p class="loading">Loading…</p>';
  if (!adminUnlocked() || S.changing) return viewLock();
  const k = cfg(); const c = k.course;
  const siOk = arr => new Set(arr).size === 18 && arr.every(x => x >= 1 && x <= 18);
  const n = (id, v, extra) => `<input type="number" id="${id}" value="${esc(v)}" ${extra || ''}>`;
  const kittyPct = 100 - k.prize.reduce((a,b)=>a+b,0);
  const admins = (D.admins && D.admins.emails) || [];
  if (!['money', 'rules', 'setup'].includes(S.adminTab)) S.adminTab = 'money';
  return `${backBtn('More', 'toMore')}<div class="pagehead"><div><span class="eyebrow">Organiser</span><h1>Settings</h1></div><button class="btn small" data-act="lockAdmin">Lock</button></div>
  <div class="seg admintabs" role="tablist">${[["money","Money"],["rules","Rules"],["setup","Setup"]].map(([k2, l]) => `<button data-act="adminTab" data-v="${k2}" aria-pressed="${S.adminTab === k2}">${l}</button>`).join("")}</div>
  <div class="admin-tabs" data-show="${S.adminTab}">
  <div data-tab="setup">${testCompHtml()}${holePlayHtml()}</div>
  <div data-tab="rules">${watchHtml()}</div>
  <p class="hint" data-tab="money rules" style="margin:14px 0 14px">Settings: changes save as you go, and you'll see "Settings saved" each time. The button at the bottom saves everything again if you want to be sure.</p>
  <form id="setupForm" class="setup" onsubmit="return false">
    <section data-tab="money"><div class="sec-head" style="margin-top:0"><h2>Entry & payments</h2></div><div class="panel">
      <div class="grid2"><label class="field"><span>Entry fee (€)</span>${n('s-fee', k.fee, 'min="0" step="1"')}</label><label class="field"><span>Revolut username</span><input type="text" id="s-rev" value="${esc(k.revtag)}" placeholder="e.g. johnsmith" autocapitalize="off" autocorrect="off"></label></div>
      <details class="about"><summary>About Revolut payments</summary><p class="hint">Entries are paid through Revolut only. Golfers get a button for revolut.me/${esc(k.revtag)}, where they can pay in the Revolut app, or by debit card, Apple Pay or Google Pay without a Revolut account. They tap "I've paid" and you confirm it under Payments.</p>
      <p class="hint">For card payments from people without Revolut, turn on Revtag discoverability in your Revolut app's privacy settings. Revolut also limits how much you can receive by card through your link each week (the limit is shown in your Revolut app). Payments from other Revolut users have no limit.</p></details></div></section>
    <section data-tab="money"><div class="sec-head"><h2>Prize money</h2></div><div class="panel"><div class="grid2"><label class="field"><span>Winner %</span>${n('s-p1', k.prize[0] != null ? k.prize[0] : 60)}</label><label class="field"><span>Runner-up %</span>${n('s-p2', k.prize[1] != null ? k.prize[1] : 40)}</label></div>
      <p class="hint">${kittyPct > 0 ? `The other ${kittyPct}% of each pot stays in the kitty.` : kittyPct < 0 ? 'These add up to more than 100%.' : 'The whole pot goes to the top two.'}</p></div></section>
    <section data-tab="rules"><div class="sec-head"><h2>Cards</h2></div><div class="panel"><label class="check" style="margin:0"><input type="checkbox" id="s-photoReq" ${k.photoRequired !== false ? 'checked' : ''}><span><b>Golfers must upload a photo of their card</b><small>A golfer's card only counts once they've uploaded a photo of the signed card in the app, by midnight. Cards you enter or upload yourself don't need it.</small></span></label></div></section>
    <section data-tab="money"><div class="sec-head"><h2>2's club</h2></div><div class="panel"><label class="check" style="margin-bottom:10px"><input type="checkbox" id="s-twosOn" ${k.twosOn ? 'checked' : ''}><span><b>Run the 2's club</b><small>Golfers join and pay each round before they tee off, from Home or when they tap Start my round.</small></span></label>
      <div class="grid2"><label class="field"><span>Cost a round (€)</span>${n('s-twosFee', k.twosFee, 'min="1" step="1"')}</label></div>
      <details class="about"><summary>How the 2's club works</summary><p class="hint">Paid on Revolut before teeing off, and only paid golfers are in. A gross 2 on any hole wins, each 2 is a share of the pot, and a hole-in-one takes the whole pot. Shares are rounded down to the euro, with the leftover kept in the pot. With no 2s the pot rolls over to the next round.</p></details></div></section>
    <section data-tab="rules"><div class="sec-head"><h2>League points</h2></div><div class="panel"><p class="hint" style="margin-top:0"><b>New months use "By players"</b> (from December): the round winner gets 1 point for every paid player that month plus a bonus point, 2nd one fewer, and so on down to 1. You can change it in each month's settings. These fixed points are for months set to Fixed, like November:</p><div class="grid5"><label class="field"><span>1st</span>${n('s-pt1', k.points[0])}</label><label class="field"><span>2nd</span>${n('s-pt2', k.points[1])}</label><label class="field"><span>3rd</span>${n('s-pt3', k.points[2])}</label><label class="field"><span>4th</span>${n('s-pt4', k.points[3])}</label><label class="field"><span>Others</span>${n('s-pte', k.entryPoint)}</label></div><p class="hint">Given each round, on that round's leaderboard, and each golfer's best rounds count (the same number as "Best cards count" below). "Others" is the point for every other signed card.</p></div></section>
    <section data-tab="rules"><div class="sec-head"><h2>New months</h2></div><div class="panel"><div class="grid2"><label class="field"><span>Rounds</span>${n('s-rounds', k.rounds, 'min="1" max="5"')}</label><label class="field"><span>Best cards count</span>${n('s-best', k.best, 'min="1" max="5"')}</label>
      <label class="field"><span>Rounds usually start on</span><select id="s-rday">${DOWL.map((d, i) => `<option value="${i}" ${roundDays().dow === i ? 'selected' : ''}>${d}</option>`).join('')}</select></label><label class="field"><span>Days each round is open</span>${n('s-rdays', roundDays().len, 'min="1" max="7"')}</label></div><p class="hint">Now: ${esc(usualDaysText())}, one round a week. This only fills in the dates for a new month: you can still change any round's first and last day. One card per golfer per round.</p></div></section>
    <section data-tab="rules"><div class="sec-head"><h2>Handicap changes</h2></div><div class="panel"><div class="bandedit"><span class="label">Handicap</span><span class="label">Winner cut</span><span class="label">Runner-up cut</span>
        <label class="bandlbl">Under ${n('s-b1', k.bands[0], 'min="0" step="0.1" aria-label="First band ends at"')}</label>${n('s-w1', k.cutWin[0], 'min="0" step="0.1" aria-label="Winner cut, lowest band"')}${n('s-r1', k.cutRun[0], 'min="0" step="0.1" aria-label="Runner-up cut, lowest band"')}
        <label class="bandlbl">${esc(String(k.bands[0]))} to under ${n('s-b2', k.bands[1], 'min="0" step="0.1" aria-label="Second band ends at"')}</label>${n('s-w2', k.cutWin[1], 'min="0" step="0.1" aria-label="Winner cut, middle band"')}${n('s-r2', k.cutRun[1], 'min="0" step="0.1" aria-label="Runner-up cut, middle band"')}
        <span class="bandlbl">${esc(String(k.bands[1]))} and over</span>${n('s-w3', k.cutWin[2], 'min="0" step="0.1" aria-label="Winner cut, highest band"')}${n('s-r3', k.cutRun[2], 'min="0" step="0.1" aria-label="Runner-up cut, highest band"')}</div>
      <div class="grid2" style="margin-top:12px"><label class="field"><span>Rise by</span>${n('s-rb', k.riseBy, 'min="0" step="0.1"')}</label><label class="field"><span>Rise after (months)</span>${n('s-ra', k.riseAfter, 'min="1" step="1"')}</label><label class="field"><span>Lower of the two after missing (months)</span>${n('s-hold', k.holdMonths, 'min="1" step="1"')}</label><label class="field"><span>Highest handicap</span>${n('s-hm', k.hcpMax, 'min="0" step="1"')}</label></div>
      <p class="hint">Applied when a month is finalised. The band is the golfer's competition handicap going into that month, so lower handicaps are cut less. "Rise after" counts months a golfer played without a cut (winning or runner-up); a month they don't play changes nothing. A golfer's handicap is held while they're away, so a higher Golf Ireland handicap can't raise it. After missing that many months (see "Lower of the two after missing"), they come back on the lower of the held handicap and their Golf Ireland handicap. Changing these recalculates everyone's handicap.</p></div></section>
    <section data-tab="rules"><div class="sec-head"><h2>Handicaps</h2></div><div class="panel"><div class="grid2"><label class="field"><span>Allowance %</span>${n('s-allow', k.allowance, 'min="0" max="100"')}</label><label class="field"><span>Default men's tees</span><select id="s-tee">${Object.entries(TEES).map(([key,t]) => `<option value="${key}" ${k.tee === key ? 'selected' : ''}>${t.name} · ${t.cr} / ${t.slope}</option>`).join('')}</select></label></div>
      <p class="hint">Shots use index × slope ÷ 113 + (rating − par), times the allowance. Ladies use the red tees. Each card keeps the golfer's index from the day it was marked.</p></div></section>
    <section data-tab="rules"><div class="panel"><details class="course" id="courseDetails" ${S.courseOpen ? 'open' : ''}><summary>Course card: par and stroke index</summary>
      <p class="hint">From the current Rathsallagh scorecard (November 2026). Change it here if the club re-indexes the course.</p>
      <div class="ctable"><table><thead><tr><th>Hole</th><th>Men's par</th><th>Men's SI</th><th>Ladies' par</th><th>Ladies' SI</th></tr></thead><tbody>${range(1,18).map(h => `<tr><td>${h}</td><td>${n('c-pm-'+h, c.parM[h-1])}</td><td>${n('c-sm-'+h, c.siM[h-1])}</td><td>${n('c-pl-'+h, c.parL[h-1])}</td><td>${n('c-sl-'+h, c.siL[h-1])}</td></tr>`).join('')}</tbody></table></div>
      ${!siOk(c.siM) || !siOk(c.siL) ? '<p class="warnline">Each stroke index from 1 to 18 should appear once per card.</p>' : ''}</details></div></section>
    <button type="button" class="btn primary block" data-tab="money rules" style="margin-top:14px" data-act="saveSettings">Save settings</button>
  </form>
  <div data-tab="money">${creditAdminHtml()}</div>
  <section class="setup" data-tab="setup"><div class="sec-head"><h2>Organisers</h2></div><div class="panel"><ul class="plain">${admins.map(e => `<li><span>${esc(e)}${e === S.user.email ? ' (you)' : ''}</span>${admins.length > 1 && e !== S.user.email ? `<button class="btn small danger" data-act="removeAdmin" data-email="${esc(e)}">Remove</button>` : ''}</li>`).join('')}</ul>
    <form data-form="addAdmin" class="inline"><input type="email" id="aa-email" name="email" placeholder="organiser@email.com" required aria-label="Organiser email"><button class="btn small" type="submit">Add</button></form><p class="hint">Organisers can manage golfers, competitions, payments and every card.</p></div></section>
  <div data-tab="setup">${notifySettingsHtml()}${pushAdminHtml()}</div>
  <section class="setup" data-tab="setup"><div class="sec-head"><h2>Admin code</h2></div><div class="panel row-panel"><p class="hint">Anyone opening Admin needs the code. Locking also switches you to the golfer view; tap your initials (top right) to come back.</p><span style="display:flex;gap:8px"><button class="btn small" data-act="changePin">Change code</button><button class="btn small" data-act="lockAdmin">Lock now</button></span></div></section>
  ${SAMPLE ? '' : `<section class="setup" data-tab="setup"><div class="panel row-panel"><p class="hint">Try every screen with made-up golfers. Nothing is saved to the league.</p><a class="btn small" href="?sample=1">Sample data</a></div></section>`}</div>`;
}

/* ---------- Sheets ---------- */
function openSheet(s){ S.sheet = s; renderSheet(); document.body.classList.add('locked'); }
function closeSheetQuiet(){
  if (S.sheet && S.sheet.saveUrl) { try { URL.revokeObjectURL(S.sheet.saveUrl); } catch (_) {} }
  if (S.sheet && ['scan', 'send', 'upload'].includes(S.sheet.type)) { if (SCAN_CTL) { SCAN_CTL.aborted = true; SCAN_CTL = null; } (S.sheet.thumbs || []).forEach(u => { try { URL.revokeObjectURL(u); } catch (_) {} }); }
  S.sheet = null; CONFIRM_FN = null; $('#sheet').hidden = true; document.body.classList.remove('locked');
}
function closeSheet(){ closeSheetQuiet(); render(); }
function radio(name, val, label, checked){ return `<label class="radio"><input type="radio" id="f-${name}-${val}" name="${name}" value="${val}" ${checked ? 'checked' : ''}><span>${label}</span></label>`; }
function renderSheet(){
  const w = $('#sheet'); if (!S.sheet) { w.hidden = true; return; }
  MEMO = {}; let h = '';
  switch (S.sheet.type) {
    case 'comp': h = sheetComp(); break;
    case 'addEntry': h = sheetAddEntry(); break;
    case 'pay': h = sheetPay(); break;
    case 'resultsPic': h = sheetResultsPic(); break;
    case 'twosPay': h = sheetTwosPay(); break;
    case 'credit': h = sheetCredit(); break;
    case 'pickSrc': h = sheetPickSrc(); break;
    case 'twos': h = sheetTwos(); break;
    case 'start': h = sheetStart(); break;
    case 'payments': h = sheetPayments(); break;
    case 'joinReq': h = sheetJoinReq(); break;
    case 'golfer': h = sheetGolfer(); break;
    case 'shots': h = sheetShots(); break;
    case 'scan': h = sheetScan(); break;
    case 'send': h = sheetSend(); break;
    case 'finish': h = sheetFinish(); break;
    case 'report': h = sheetReport(); break;
    case 'stmt': h = sheetStmt(); break;
    case 'started': h = sheetStarted(); break;
    case 'upload': h = sheetUpload(); break;
    case 'photoView': { const ph = D.photos[photoPath(S.sheet.cid, S.sheet.round, S.sheet.gid)]; h = ph && ph.img ? `<h3>${esc(gName(S.sheet.gid))} · round ${S.sheet.round}</h3><p class="sub">Photo added ${esc(whenText(ph.at))}</p><img class="photo-full zoomable" src="${esc(ph.img)}" alt="Photo of the signed card"><p class="hint" style="margin-top:8px">Tap the photo to zoom in.</p>` : null; break; }
    case 'account': h = sheetAccount(); break;
    case 'confirm': h = `<h3>${esc(S.sheet.title)}</h3><p class="sub">${esc(S.sheet.text)}</p><div class="confirm-actions"><button class="btn" data-act="closeSheet">Cancel</button><button class="btn ${S.sheet.danger ? 'danger-fill' : 'primary'}" data-act="confirmOk">${esc(S.sheet.ok)}</button></div>`; break;
  }
  if (h === null) { closeSheet(); return; }
  $('#sheetIn').innerHTML = `<div class="sheet-top"><button class="x" data-act="closeSheet" aria-label="Close">✕</button></div>` + h;
  w.hidden = false; if (S.sheet.type === 'comp') bpSum();
}
function sheetStart(){
  const c = D.comps[S.sheet.cid]; if (!c) return null; const n = S.sheet.round; const x = twosItem(c.id, n); const fee = twosFee();
  const mine = twosOf(c.id, n, S.myGid); const ps = twosPayState(mine);
  const only = !entryOf(c.id, S.myGid);
  let h = `<h3>Start your round?</h3><p class="sub">${only ? `This is your 2's card for round ${n}. It's only for the 2's, not the monthly competition.` : `This is your round ${n} card for ${esc(c.name)}.`} You only get one for this round. ${signRule('Enter your scores')} by midnight tonight, or the round won't count.</p>`;
  const pot = `Pot now ${euro(x ? x.pot : 0)}${x && x.carryIn > 0.004 ? `, including ${euro(x.carryIn)} rolled over` : ''}.`;
  if (mine && (ps === 'paid' || ps === 'claimed')) return h + `<div class="twos-ask in"><span class="twos-badge sm" aria-hidden="true">2</span><span><b>You're in the 2's club this round</b><small>${pot} ${ps === 'paid' ? (twosByCredit(mine) ? `Paid from your credit (${euro(twosCredit(S.myGid))} left).` : `Your ${euro(fee)} is paid.`) : 'The organiser is confirming your payment.'}</small></span></div>
    <div class="confirm-actions"><button class="btn" data-act="closeSheet">Cancel</button><button class="btn primary" data-act="startGo" data-twos="0">Start my round</button></div>`;
  if (mine && ps === 'unpaid') return h + `<div class="twos-ask"><span class="twos-badge sm" aria-hidden="true">2</span><span><b>You haven't paid for the 2's yet · ${euro(fee)}</b><small>${pot} Pay now, before you tee off, or you're not in this round.</small></span></div>
    <div class="${only ? 'srcpick' : 'twos-choice'}"><button class="btn primary" data-act="startGo" data-twos="0" data-pay="1">Start &amp; pay ${euro(fee)}</button>${only ? '' : `<button class="btn" data-act="startGo" data-twos="0">Skip the 2's</button>`}</div>
    <button class="textbtn" style="display:block;margin:10px auto 0" data-act="closeSheet">Cancel</button>`;
  if (!canJoinTwos(c.id, n)) return h + `<div class="confirm-actions"><button class="btn" data-act="closeSheet">Cancel</button><button class="btn primary" data-act="startGo" data-twos="0">Start my round</button></div>`;
  const cr = twosCredit(S.myGid);
  if (cr >= fee - 1e-9) return h + `<div class="twos-ask in"><span class="twos-badge sm" aria-hidden="true">2</span><span><b>You're in the 2's club, paid from your credit</b><small>${pot} ${euro(fee)} comes off your credit, leaving ${euro(cr - fee)}.</small></span></div>
    <div class="twos-choice"><button class="btn primary" data-act="startGo" data-twos="1">Start my round</button><button class="btn" data-act="startGo" data-twos="0">Skip the 2's</button></div>
    <button class="textbtn" style="display:block;margin:10px auto 0" data-act="closeSheet">Cancel</button>`;
  return h + `<div class="twos-ask"><span class="twos-badge sm" aria-hidden="true">2</span><span><b>Are you in the 2's club this round? · ${euro(fee)}</b><small>${pot} A gross 2 on any hole wins it, and an ace takes the lot. You pay now, before you tee off.</small></span></div>
    <div class="twos-choice"><button class="btn primary" data-act="startGo" data-twos="1">Yes, I'm in · ${euro(fee)}</button><button class="btn" data-act="startGo" data-twos="0">No, just start</button></div>
    <button class="textbtn" style="display:block;margin:10px auto 0" data-act="closeSheet">Cancel</button>`;
}
async function doStartRound(cid, round, twos, pay){
  const c = D.comps[cid]; if (!c || !canStart(cid, round)) return;
  const now = Date.now(); const path = `comps/${cid}/cards/${round}_${S.myGid}`;
  const data = Object.assign(cardBase(cid, round, S.myGid), {startedAt: now, deadline: Math.min(endOfDay(now), roundCloses(c, round)), updatedAt: now, updatedBy: S.user.uid});
  if (!entryOf(cid, S.myGid)) data.twosOnly = true; else delete data.twosOnly;
  if (!(await put(path, data))) { render(); return; }
  localSet(path, data); S.card = {cid, round, gid: S.myGid}; S.activeHole = null;
  sendNotify(`${gName(S.myGid)} started round ${round}`, `${c.name} · ${whenText(now)}`, 'golf');
  const inTwos = twos && await joinTwos(cid, round, true);
  top(); render();
  const tw = twosOf(cid, round, S.myGid);
  if ((inTwos || pay) && tw && twosPayState(tw) === 'unpaid') { openSheet({type:'twosPay', id:`${cid}/${round}_${S.myGid}`}); toast(`Round started. Pay your ${euro(twosFee())} now to be in the 2's.`); }
  else openSheet({type:'started', cid, round, phase:'in'});
}
// After Start my round: "You're signed in" with Enter my scores, then the Step 3 page (what to do by midnight).
function sheetStarted(){
  const sh = S.sheet; const c = D.comps[sh.cid]; if (!c) return null; const n = sh.round; const card = cardOf(c.id, n, S.myGid); if (!card) return null;
  const tw = twosOf(c.id, n, S.myGid); const ps = twosPayState(tw);
  if (sh.phase === 'step3') return `<span class="eyebrow step-eb">Step 3</span><h3>By midnight tonight</h3><p class="sub">${esc(c.name)} · Round ${n}</p>
    <ol class="steps3"><li><b>Enter your scores</b><span>Tap Enter my scores and type them in, hole by hole.</span></li><li><b>Add your marker</b><span>Type your marker's name and tick <b>My marker has signed my card</b>.</span></li>${photoRequired(card) ? `<li><b>Upload a photo of your card</b><span>Tap <b>Upload a photo of my card</b> and take a photo of the signed card. The organiser checks it against your scores.</span></li>` : ''}</ol>
    <p class="notebox">Your card only counts once ${photoRequired(card) ? "it's entered, signed and sent" : "it's entered and signed"}, by ${esc(deadlineText(card) || 'midnight')}.</p>
    <button class="btn primary block big" data-act="startedGo">Enter my scores</button><button class="textbtn" style="display:block;margin:10px auto 0" data-act="closeSheet">Later</button>`;
  return `<div class="started-ok" aria-hidden="true">✓</div><h3 class="started-h">You're signed in for round ${n}</h3><p class="sub" style="text-align:center">${esc(c.name)} · started ${esc(whenText(card.startedAt))}</p>
    ${tw && (ps === 'paid' || ps === 'claimed') ? `<p class="notebox" style="text-align:center">You're in the 2's club this round${twosByCredit(tw) ? `, paid from your credit (${euro(twosCredit(S.myGid))} left)` : ''}.</p>` : ''}
    <p style="text-align:center;margin:6px 0 16px">Good luck! Enter your card by ${esc(deadlineText(card) || 'midnight tonight')}.</p>
    <button class="btn primary block big" data-act="startedNext">Enter my scores</button><button class="textbtn" style="display:block;margin:10px auto 0" data-act="closeSheet">Close</button>`;
}
function askConfirm(title, text, ok, fn, danger){ CONFIRM_FN = fn; openSheet({type:'confirm', title, text, ok, danger}); }
function sheetAccount(){
  const iosTip = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.matchMedia('(display-mode: standalone)').matches;
  return `<h3>Account</h3><p class="sub">${esc(S.myGid ? gName(S.myGid) : 'Organiser')} · ${esc(S.user.email)}</p>
    <p class="hint" style="margin-bottom:14px">${S.isAdmin ? 'You are an organiser.' : S.adminRole ? "You're an organiser, seeing the app as a golfer." : 'You are a golfer.'}${S.myGid ? ` Handicap ${fmtHi(curHcp(S.myGid))}.` : ''}</p>
    ${S.installEvt ? '<button class="btn primary block" data-act="install">Install the app</button>' : iosTip ? '<p class="notebox">To install on iPhone: tap the Share button in Safari, then <b>Add to Home Screen</b>.</p>' : ''}
    ${S.myGid ? `<button class="btn block" style="margin-top:8px" data-act="tab" data-v="me">My cards and stats</button>` : ''}
    ${S.adminRole ? (S.isAdmin ? `<button class="btn block" style="margin-top:8px" data-act="golferView">See the app as a golfer</button>` : `<button class="btn primary block" style="margin-top:8px" data-act="organiserView">Back to organiser view</button>`) : ''}
    <button class="btn block danger" style="margin-top:8px" data-act="signout">Sign out</button>`;
}
// Month form: how much of the pot the three prizes take.
function bpSum(){ const el = $('#bpsum'); if (!el) return; const v = id => parseFloat(($('#' + id) || {}).value) || 0; const w = v('f-bpw'), r = v('f-bpr'), b = v('f-bpb'); const t = w + r + b;
  el.textContent = t > 100 ? `That adds up to ${t}%, which is more than the pot.` : t === 100 ? 'Adds up to 100% of the pot.' : `Adds up to ${t}%. The other ${100 - t}% is kept back.`; el.style.color = t > 100 ? 'var(--warn)' : ''; }
function sheetComp(){
  const c = S.sheet.id ? D.comps[S.sheet.id] : null; const k = cfg();
  const rs = c ? compRounds(c) : weekendRounds(defaultFirstFri(), k.rounds);
  // A new month starts on the holes the last month used (winter or straight), so it's usually already right.
  const last = Object.values(D.comps).filter(x => x && !x.test && Array.isArray(x.holes) && x.holes.length).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0];
  const fmt = (c && c.format) || 'stableford'; const holes = (c && c.holes) || (last && last.holes.slice()) || range(1,18);
  const preset = holeKind(holes);
  const best = c ? compBest(c) : Math.min(k.best, rs.length);
  const perRound = !!(c && compRounds(c).some(r => r.format || r.tee || (Array.isArray(r.holes) && r.holes.length)));
  return `<form data-form="comp"><h3>${c ? 'Edit competition' : 'New month'}</h3><p class="sub">${c ? esc(c.name) : `Rounds open ${esc(usualDaysText())} to start with. Change any round's days below.`}</p>
    <label class="field"><span>Name</span><input type="text" id="f-name" name="name" value="${esc(c ? c.name : '')}" placeholder="${esc(dParts(rs[0].from).month + ' ' + FORMATS[fmt].short)}"></label>
    <div class="grid2"><label class="field"><span>Rounds</span><select id="f-rcount" name="rcount">${range(1,5).map(i => `<option value="${i}" ${i === rs.length ? 'selected' : ''}>${i}</option>`).join('')}</select></label>
    <label class="field"><span>Best cards count</span><select id="f-best" name="best">${range(1,5).map(i => `<option value="${i}" ${i === best ? 'selected' : ''}>${i}</option>`).join('')}</select></label></div>
    <label class="field"><span>League points</span><select id="f-points" name="pointsSystem">${(() => { const v = c ? (c.pointsSystem || 'fixed') : cfg().pointsSystem; return [['field', 'By players: winner gets 1 point per paid player + 1 bonus'], ['fixed', `Fixed: ${cfg().points.join(', ')}, others ${cfg().entryPoint}`]].map(([x, l]) => `<option value="${x}" ${v === x ? 'selected' : ''}>${l}</option>`).join(''); })()}</select></label>
    <label class="field"><span>Month won on</span><select id="f-rankby" name="rankBy">${[['league', 'League points from each round (level: best rounds\' total)'], ['score', 'Best rounds\' total score']].map(([x, l]) => `<option value="${x}" ${(c && c.rankBy === 'score' ? 'score' : 'league') === x ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <div class="field"><span>Rounds</span><div id="f-rounds" class="rrows">${rs.map(r => roundRow(r.n, r, perRound)).join('')}</div><p class="hint">Pick each round's first and last day: any days you like, even just one. Golfers can play once in that time.</p></div>
    <label class="check toggle"><input type="checkbox" id="f-paydl" name="payDeadline" ${!c || c.payDeadline !== false ? 'checked' : ''}><span><b>Pay by the night before each round.</b> Once a round opens, anyone who hasn't paid can't start it until they pay (you can let someone play from their payment).</span></label>
    <label class="check toggle"><input type="checkbox" id="f-test" name="test" ${c && c.test ? 'checked' : ''}><span><b>Test month.</b> For trying the app out. It never counts towards the league or handicaps. Delete it when you've finished.</span></label>
    <label class="check toggle"><input type="checkbox" id="f-perround" name="perround" ${perRound ? 'checked' : ''}><span>Different format, tees or holes for some rounds. "Default" uses the month's settings below.</span></label>
    <label class="field"><span>Entry fee for the month (€)</span><input type="number" id="f-fee" name="fee" min="0" step="1" value="${esc(c && c.fee != null ? c.fee : k.fee)}"></label>
    ${(() => { const bp = (c && c.bestPrize) || {}; const on = !!bp.on; const sp = k.prize;
      return `<label class="check toggle"><input type="checkbox" id="f-bp" name="bpOn" ${on ? 'checked' : ''}><span><b>Prize for the best score of the month.</b> On top of winner and runner-up, the best single round in the month wins a prize.</span></label>
      <div class="bpbox" id="bpbox" ${on ? '' : 'hidden'}><div class="grid3" style="grid-template-columns:repeat(3,minmax(0,1fr))"><label class="field"><span>Winner %</span><input type="number" id="f-bpw" name="bpW" min="0" max="100" value="${esc(on ? bp.w : 50)}"></label><label class="field"><span>Runner-up %</span><input type="number" id="f-bpr" name="bpR" min="0" max="100" value="${esc(on ? bp.r : 30)}"></label><label class="field"><span>Best score %</span><input type="number" id="f-bpb" name="bpB" min="0" max="100" value="${esc(on ? bp.b : 20)}"></label></div>
      <p class="hint" id="bpsum" style="margin:0 0 8px"></p>
      <label class="check toggle"><input type="checkbox" id="f-bp1" name="bpOne" ${!on || bp.onePer !== false ? 'checked' : ''}><span><b>One prize per golfer.</b> If the winner or runner-up also has the best round, the best-score prize goes to the next best round.</span></label></div>`; })()}
    <div class="field"><span>Format${'' /* default */}</span><div class="radios">${Object.entries(FORMATS).map(([key,f]) => radio('format', key, f.name, fmt === key)).join('')}</div></div>
    <div class="field"><span>Holes</span><div class="radios">${radio('holes','winter','Winter (1–13 & 18)', preset === 'winter')}${radio('holes','18','Straight (1–18)', preset === '18')}${radio('holes','custom','Custom holes', preset === 'custom')}</div>
      <div class="holepick" id="holepick" ${preset === 'custom' ? '' : 'hidden'}>${range(1,18).map(h => `<label class="hp"><input type="checkbox" id="f-h-${h}" name="h" value="${h}" ${holes.includes(h) ? 'checked' : ''}><span>${h}</span></label>`).join('')}</div></div>
    <div class="grid2"><label class="field"><span>Men's tees</span><select id="f-tee" name="tee">${Object.entries(TEES).map(([key,t]) => `<option value="${key}" ${((c && c.tee) || k.tee) === key ? 'selected' : ''}>${t.name}</option>`).join('')}</select></label>
    <label class="field"><span>Allowance %</span><input type="number" id="f-allow" name="allowance" min="0" max="100" value="${esc(c && c.allowance != null ? c.allowance : k.allowance)}"></label></div>
    <div class="field allowpick"><span>Handicap allowance</span><div class="seg3" role="group" aria-label="Allowance">${[85, 90, 95].map(v => `<button type="button" data-act="allowSet" data-v="${v}" aria-pressed="${Number(c && c.allowance != null ? c.allowance : k.allowance) === v}">${v}%${v === 95 ? '<small>Recommended</small>' : ''}</button>`).join('')}</div>
      <p class="hint">World Handicap System guidance for individual Stableford is 95%. A lower allowance takes more shots off the higher handicaps.</p>
      <div id="f-shots">${allowTableHtml(c && c.allowance != null ? c.allowance : k.allowance, (c && c.tee) || k.tee, holes.length)}</div></div>
    <button class="btn primary block" type="submit">${c ? 'Save changes' : 'Create month'}</button></form>`;
}
// What a month's allowance means in shots, for a few handicaps, so the organiser sees who it affects before saving.
function allowTableHtml(allow, tee, nholes){
  const a = Number(allow); if (!isFinite(a) || !nholes) return ''; const t = TEES[tee] || TEES.white;
  const shots = (hi, pct) => Math.round((hi * t.slope / 113 + (t.cr - t.par)) * pct / 100 * nholes / 18);
  const cmp = a !== 95;
  return `<table class="allowtab"><caption>Shots on ${nholes} holes, ${esc(t.name)} tees (${t.cr.toFixed(1)} / ${t.slope})</caption><thead><tr><th>Index</th><th>At ${a}%</th>${cmp ? '<th>At 95%</th>' : ''}</tr></thead><tbody>${[4.4, 12, 18, 24].map(hi => `<tr><td>${fmtHi(hi)}</td><td>${shots(hi, a)}</td>${cmp ? `<td>${shots(hi, 95)}</td>` : ''}</tr>`).join('')}</tbody></table>`;
}
function refreshAllowTable(){
  const box = $('#f-shots'); const f = box && box.closest('form'); if (!box || !f) return;
  const pick = f.querySelector('input[name=holes]:checked'); const v = pick ? pick.value : '18';
  const n = v === 'custom' ? f.querySelectorAll('input[name=h]:checked').length : holeSet(v).length;
  const a = Number(($('#f-allow') || {}).value); box.innerHTML = allowTableHtml(a, ($('#f-tee') || {}).value, n);
  f.querySelectorAll('[data-act=allowSet]').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.v) === a)));
}
// Rounds of the month being edited that have already started: their date and settings can't change,
// so scores already in are never re-scored by an edit.
// Rounds whose days can't be changed any more: finished ones, and open ones where someone has already started a card.
// An open round nobody has started can still be moved (say it opened on the Friday but should start Saturday).
function startedRounds(c){ return c ? compRounds(c).filter(r => { const st = roundState(r); if (st === 'upcoming') return false; if (st !== 'open') return true;
  return Object.values(D.cards).some(k => k && k.compId === c.id && Number(k.round) === r.n && (cardStarted(k) || (k.scores && Object.keys(k.scores).length))); }).map(r => r.n) : []; }
function roundRow(n, r, show){
  const ec = S.sheet && S.sheet.type === 'comp' && S.sheet.id ? D.comps[S.sheet.id] : null;
  const locked = startedRounds(ec).includes(n);
  if (locked) { const eff = rcfg(ec, n); r = Object.assign({}, compRounds(ec).find(x => x.n === n), {format: eff.format, tee: eff.tee, holes: eff.holes}); }
  r = r || {}; const rh = Array.isArray(r.holes) && r.holes.length ? r.holes.join() : ''; const mh = ec && Array.isArray(ec.holes) ? ec.holes.join() : '';
  // The month's own holes show as Default; 1–18 and 1–14 as themselves; any other set (say 1–13 and 18) is kept as it is unless changed.
  const hv = !rh || rh === mh ? '' : holeKind(r.holes); const dis = ''; const picked = hv === 'custom' ? r.holes : [];
  return `<div class="rrow ${locked ? 'locked' : ''}"><div class="rrow-top"><span class="rn">R${n}</span><label class="rd"><small>First day</small><input type="date" id="f-r-${n}" name="r${n}" value="${esc(r.from || '')}" data-len="${r.from && r.to ? Math.max(0, Math.round((parseDate(r.to) - parseDate(r.from)) / 864e5)) : roundDays().len - 1}" required ${locked ? 'readonly' : ''} aria-label="Round ${n} first day"></label><label class="rd"><small>Last day</small><input type="date" id="f-re-${n}" name="re${n}" value="${esc(r.to || r.from || '')}" required ${locked ? 'readonly' : ''} aria-label="Round ${n} last day"></label></div>
    ${locked ? `<p class="hint" style="margin:6px 0 0">Started, so its days stay as they are. You can still change its format, tees or holes${show ? '' : ' (tick "Different format, tees or holes" below)'}: cards already in are re-scored.</p>` : ''}
    <div class="rrow-opts" ${show ? '' : 'hidden'}>
      <label><span>Format</span><select id="f-rf-${n}" name="rf${n}" ${dis} aria-label="Round ${n} format"><option value="">Default</option>${Object.entries(FORMATS).map(([k, f]) => `<option value="${k}" ${r.format === k ? 'selected' : ''}>${f.short}</option>`).join('')}</select></label>
      <label><span>Tees</span><select id="f-rt-${n}" name="rt${n}" ${dis} aria-label="Round ${n} tees"><option value="">Default</option>${Object.entries(TEES).map(([k, t]) => `<option value="${k}" ${r.tee === k ? 'selected' : ''}>${t.name}</option>`).join('')}</select></label>
      <label><span>Holes</span><select id="f-rh-${n}" name="rh${n}" ${dis} aria-label="Round ${n} holes"><option value="">Default</option><option value="winter" ${hv === 'winter' ? 'selected' : ''}>Winter</option><option value="18" ${hv === '18' ? 'selected' : ''}>Straight</option><option value="custom" ${hv === 'custom' ? 'selected' : ''}>Custom</option></select></label>
      <div class="holepick rhp" id="f-rhp-${n}" ${hv === 'custom' ? '' : 'hidden'}>${range(1,18).map(h => `<label class="hp"><input type="checkbox" id="f-rhh-${n}-${h}" name="rhh${n}" value="${h}" ${picked.includes(h) ? 'checked' : ''}><span>${h}</span></label>`).join('')}</div>
    </div></div>`;
}
// What changes for rounds already under way when the month is saved, in words for the confirm box ('' if nothing does).
function rescoreText(oldC, newC, ns){
  const say = x => `${FORMATS[x.format] ? FORMATS[x.format].short : x.format}, ${TEES[x.tee] ? TEES[x.tee].name : x.tee} tees, holes ${holeRuns(x.holes)}`;
  const lines = []; let fewer = false, more = false, hand = false;
  ns.forEach(n => { const a = rcfg(oldC, n), b = rcfg(newC, n);
    if (a.format === b.format && a.tee === b.tee && a.holes.join() === b.holes.join()) return;
    const cards = Object.values(D.cards).filter(k => k && k.compId === oldC.id && Number(k.round) === n);
    const ins = cards.filter(k => cardStarted(k) || (k.scores && Object.keys(k.scores).length));
    if (b.holes.some(h => !a.holes.includes(h))) more = true; if (a.holes.some(h => !b.holes.includes(h))) fewer = true;
    if (ins.some(k => k.shots != null)) hand = true;
    lines.push(`Round ${n}: ${say(a)} → ${say(b)}. ${ins.length} card${ins.length === 1 ? '' : 's'} in.`); });
  if (!lines.length) return '';
  return lines.join(' ') + ' Every card in those rounds is worked out again with the new settings: shots, points and places can change.'
    + (more ? " Cards won't show as finished until the extra holes are filled in, so ask those golfers (or fill them in on their card)." : '')
    + (fewer ? ' Scores on the dropped holes are kept but no longer count.' : '')
    + (hand ? ' Shots you set by hand on a card stay as you set them.' : '');
}
function sheetAddEntry(){
  const c = D.comps[S.compId]; if (!c) return null;
  const avail = sortedGolfers().filter(g => !entryOf(c.id, g.id));
  return `<form data-form="addEntries"><h3>Add entries</h3><p class="sub">${esc(c.name)} · one entry covers the month.</p>
    ${avail.length ? `<div class="checklist">${avail.map(g => `<label class="check"><input type="checkbox" id="ae-${esc(g.id)}" name="gid" value="${esc(g.id)}"><span>${esc(g.name)}</span><small>Hcp ${fmtHi(curHcp(g.id))}</small></label>`).join('')}</div>` : '<p class="hint" style="margin-bottom:14px">Everyone on the golfer list is entered. Add new golfers on the Golfers tab.</p>'}
    <label class="field"><span>Payment</span><select id="ae-pay" name="pay"><option value="">Not paid yet</option><option value="revolut">Paid in the Revolut app</option><option value="card">Paid by card through Revolut</option></select></label>
    ${avail.length ? '<button class="btn primary block" type="submit">Add ticked golfers</button>' : ''}</form>`;
}
function sheetPay(){
  const e = D.entries[S.sheet.id]; if (!e) return null; const c = D.comps[e.compId]; const g = D.golfers[e.golferId]; const k = cfg(); if (!c || !g) return null;
  const fee = compFee(c); const ref = payRef(c, g); const ps = payState(e); const me = e.golferId === S.myGid;
  const status = ps === 'paid' ? 'Paid · ' + (METHODS[e.method] || 'Paid') : ps === 'claimed' ? claimText(e) : 'Not paid yet';
  let h = `<h3>Entry ${euro(fee)}</h3><p class="sub">${esc(g.name)} · ${esc(c.name)} · <b>${esc(status)}</b></p>`;
  if (ps !== 'paid' && compCredit(g.id) >= fee - 1e-9) h += `<p class="notebox">${me && !S.isAdmin ? "You've" : esc(firstName(g.name)) + ' has'} ${euro(compCredit(g.id))} of monthly credit, so this entry is paid from it automatically${me && !S.isAdmin ? '. No need to pay.' : ' when your app next opens.'}</p>`;
  if (S.isAdmin) {
    if (ps === 'claimed') h += `<p class="notebox">${esc(firstName(g.name))} says they paid${e.claimMethod && METHODS[e.claimMethod] ? ' by ' + esc(METHODS[e.claimMethod]) : ''}. Look for <b>${esc(ref)}</b> or their name in your Revolut, then mark it below.</p>`;
    h += `<span class="label">Mark as</span><div class="paygrid three">${[['revolut','Revolut app'],['card','Card (Revolut)'],['','Not paid']].map(([m,l]) => `<button class="paybtn ${(m ? (e.paid && e.method === m) : !e.paid) ? 'on' : ''}" data-act="setPay" data-m="${m}">${l}</button>`).join('')}</div>`;
    const dr = payDeadlineOn(c) && c.status === 'open' && ps === 'unpaid' ? payDueRound(c) : null;
    if (dr) h += `<span class="label">Payment deadline</span><p class="hint" style="margin-top:0">${roundState(dr) === 'open' ? `Round ${dr.n} is open, so ${esc(firstName(g.name))} can't start it until they pay.` : `Due by ${esc(payByText(dr))} for round ${dr.n}.`}${letPlay(e, dr.n) ? ` You've let them play round ${dr.n} unpaid.` : ''}</p><button class="btn block" data-act="letPlay" data-id="${esc(S.sheet.id)}" data-round="${dr.n}">${letPlay(e, dr.n) ? `Lock round ${dr.n} again` : `Let them play round ${dr.n} unpaid`}</button>`;
    if (c.status !== 'final') h += `<span class="label" style="margin-top:18px">Take them out</span><button class="btn block danger" data-act="removeEntry" data-id="${esc(S.sheet.id)}">Remove ${esc(firstName(g.name))} from ${esc(c.name)}</button>`;
    if (!me) return h;
  }
  if (ps === 'paid') return h + `<p class="hint">Thanks, you're all paid for ${esc(c.name)}.</p>`;
  h += `<div class="revbox"><span class="label">Pay with Revolut</span><a class="btn primary block" href="${esc(revUrl())}" target="_blank" rel="noopener">Pay ${euro(fee)} · revolut.me/${esc(k.revtag)}</a>
    <p class="hint">Opens Revolut. No Revolut account? The same page takes a debit card, Apple Pay or Google Pay.</p>
    <span class="label">Reference</span><div class="refrow"><code id="refcode">${esc(ref)}</code><button class="btn small" data-act="copy" data-text="${esc(ref)}">Copy</button></div><p class="hint">Add this as the note so the organiser can match your payment.</p></div>`;
  if (me && !S.isAdmin) h += ps === 'claimed'
    ? `<div class="claimbox"><b>Thanks. The organiser will confirm it.</b><span class="hint">${esc(claimText(e))}. Your entry shows as paid once they've checked Revolut.</span><button class="textbtn" data-act="claim" data-m="">I haven't paid yet</button></div>`
    : `<span class="label">Once you've paid, tell the organiser</span><div class="paygrid"><button class="paybtn" data-act="claim" data-m="revolut">I paid in the Revolut app</button><button class="paybtn" data-act="claim" data-m="card">I paid by card</button></div>`;
  return h;
}
function sheetPayments(){
  const c = D.comps[S.sheet.id]; if (!c) return null; const fee = compFee(c);
  const es = entriesFor(c.id).map(e => ({e, g:D.golfers[e.golferId]})).sort((a,b) => byName(a.g, b.g));
  const chk = es.filter(x => payState(x.e) === 'claimed'), un = es.filter(x => payState(x.e) === 'unpaid'), paid = es.filter(x => payState(x.e) === 'paid');
  const b = (x, m, label, primary) => `<button class="btn small ${primary ? 'primary' : ''}" data-act="payMark" data-gid="${esc(x.e.golferId)}" data-m="${m}">${label}</button>`;
  const row = (x, sub, btns) => `<li><span class="avatar sm">${esc(initials(x.g.name))}</span><span class="grp-main"><b>${esc(x.g.name)}</b><small>${sub}</small></span><span class="pbtns">${btns}</span></li>`;
  let h = `<h3>Payments</h3><p class="sub">${esc(c.name)} · ${paid.length} of ${es.length} paid · ${euro(paid.length * fee)} in</p>`;
  if (!es.length) return h + '<p class="hint">No entries yet.</p>';
  if (chk.length) h += `<div class="pl-head"><span class="label">Say they've paid · check Revolut (${chk.length})</span></div><ul class="grp paylist">${chk.map(x => row(x, esc(claimText(x.e)) + ' · ref “' + esc(payRef(c, x.g)) + '”', b(x, x.e.claimMethod && METHODS[x.e.claimMethod] ? x.e.claimMethod : 'revolut', 'Got it', true) + b(x, '', 'Not yet'))).join('')}</ul>`;
  if (un.length) h += `<div class="pl-head"><span class="label">Not paid (${un.length})</span><button class="btn small" data-act="remindUnpaid">${ICONS.share}Remind</button></div><ul class="grp paylist">${un.map(x => row(x, 'Not paid', b(x, 'revolut', 'Revolut') + b(x, 'card', 'Card'))).join('')}</ul>`;
  if (paid.length) h += `<div class="pl-head"><span class="label">Paid (${paid.length})</span></div><ul class="grp paylist">${paid.map(x => row(x, esc(METHODS[x.e.method] || 'Paid') + (x.e.paidAt ? ' · ' + esc(shortDay(Date.parse(x.e.paidAt) || x.e.paidAt)) : ''), b(x, '', 'Undo'))).join('')}</ul>`;
  h += `<p class="hint" style="margin-top:12px">“Got it” marks the entry paid. “Not yet” clears their note so they can pay and tell you again. Remind sends the unpaid list to WhatsApp or your phone's share menu.</p>`;
  return h;
}
function sheetGolfer(){
  const p = S.sheet.id ? D.golfers[S.sheet.id] : null; const email = p ? golferEmails()[p.id] || '' : (S.sheet.prefill || '');
  return `<form data-form="golfer"><h3>${p ? 'Edit golfer' : 'Add golfer'}</h3><p class="sub">${p ? esc(p.name) : 'The email is how they sign in.'}</p>
    <label class="field"><span>Name</span><input type="text" id="gl-name" name="name" value="${esc(p ? p.name : '')}" required></label>
    <label class="field"><span>Email they sign in with</span><input type="email" id="gl-email" name="email" value="${esc(email)}" autocapitalize="off" placeholder="name@gmail.com"></label>
    <label class="field"><span>${p ? 'Golf Ireland handicap' : 'Golf Ireland handicap (they start on this)'}</span><input type="text" id="gl-hi" name="hi" inputmode="decimal" value="${p && p.hi != null ? esc(fmtHi(p.hi)) : ''}" placeholder="e.g. 14.2"></label>
    ${p ? `<p class="hint" style="margin:-6px 0 12px">Only used when they come back after missing a month: they're then on whichever is lower. It never raises their Pot of Gold handicap.</p>
    <label class="field"><span>Pot of Gold starting handicap</span><input type="text" id="gl-start" name="start" inputmode="decimal" value="${esc(fmtHi(hcpBase(p)))}"></label>
    <p class="hint" style="margin:-6px 0 12px">Locked when they joined${p.hcpStartAt ? ` (${esc(dParts(p.hcpStartAt).day + ' ' + dParts(p.hcpStartAt).mon + ' ' + dParts(p.hcpStartAt).year)})` : ''}. Only change it to fix a mistake. Current handicap ${fmtHi(curHcp(p.id))}: cuts and rises from finalised months are added to it automatically.</p>` : ''}
    <div class="field"><span>Card</span><div class="radios">${radio('gender','M',"Men's", !p || p.gender !== 'L')}${radio('gender','L',"Ladies' (red)", p && p.gender === 'L')}</div></div>
    <p class="hint" style="margin-bottom:16px">Use + for a plus handicap, e.g. +1.2. Only golfers on this list can sign in, enter, or be read from an uploaded card.</p>
    <button class="btn primary block" type="submit">${p ? 'Save' : 'Add golfer'}</button>
    ${p ? `<button type="button" class="btn danger block" style="margin-top:8px" data-act="delGolfer" data-id="${esc(p.id)}">Delete golfer</button>` : ''}</form>`;
}
function sheetJoinReq(){
  const email = S.sheet.email; const r = (D.requests || {})[email]; if (!r) return null;
  const emails = golferEmails(); const gs = sortedGolfers(); const free = gs.filter(g => !emails[g.id]), taken = gs.filter(g => emails[g.id]);
  const same = gs.find(g => normName(g.name) === normName(r.name));
  const opt = g => `<option value="${esc(g.id)}" ${same && same.id === g.id ? 'selected' : ''}>${esc(g.name)}${emails[g.id] ? ` (replaces ${esc(emails[g.id])})` : ''}</option>`;
  return `<form data-form="approveJoin"><h3>Asking to join</h3><p class="sub">${esc(email)}${r.createdAt ? ' · asked ' + esc(shortDay(r.createdAt)) : ''}</p>
    <label class="field"><span>Add as</span><select id="jq-link" name="link"><option value="">A new golfer</option>${free.length ? `<optgroup label="Already on the list">${free.map(opt).join('')}</optgroup>` : ''}${taken.length ? `<optgroup label="Already on the list with another email">${taken.map(opt).join('')}</optgroup>` : ''}</select></label>
    ${same ? `<p class="notebox">${esc(same.name)} is already on the golfer list, so they're picked above. Their handicap and history stay as they are.</p>` : ''}
    <div id="jq-new" ${same ? 'hidden' : ''}>
      <label class="field"><span>Name</span><input type="text" id="jq-name" name="name" value="${esc(r.name)}"></label>
      <label class="field"><span>Starting handicap</span><input type="text" id="jq-hi" name="hi" inputmode="decimal" value="${r.hi != null ? esc(fmtHi(r.hi)) : ''}" placeholder="e.g. 14.2"></label>
      <div class="field"><span>Card</span><div class="radios">${radio('gender','M',"Men's", r.gender !== 'L')}${radio('gender','L',"Ladies' (red)", r.gender === 'L')}</div></div>
      <p class="hint" style="margin-bottom:14px">Check the handicap against their club handicap before letting them in.</p>
    </div>
    <button class="btn primary block" type="submit">Let them in</button>
    <button type="button" class="btn danger block" style="margin-top:8px" data-act="declineJoin" data-email="${esc(email)}">Decline</button></form>`;
}
function sheetShots(){
  const {cid, round, gid} = S.card || {}; const c = D.comps[cid]; const g = D.golfers[gid]; if (!c || !g) return null;
  const rc = rcfg(c, round); const card = cardOf(cid, round, gid); const calc = defaultShots(g, rc, cardHi(card, g)); const cur = cardShots(card, rc, g); const t = g.gender === 'L' ? RED : (TEES[rc.tee] || TEES.white);
  return `<form data-form="shots"><h3>Shots received</h3><p class="sub">${esc(g.name)} · Round ${round}</p>
    <label class="field"><span>Shots over ${rc.holes.length} holes</span><input type="number" id="sh-val" name="shots" step="1" value="${cur}"></label>
    <p class="hint" style="margin-bottom:16px">Calculated: <b>${calc}</b> from index ${fmtHi(cardHi(card, g))}, ${t.name} tees (${t.cr} / ${t.slope}), ${rc.allowance}% allowance${rc.holes.length !== 18 ? `, ${rc.holes.length}/18 of the round` : ''}.</p>
    <div class="confirm-actions"><button type="button" class="btn" data-act="resetShots">Use ${calc}</button><button class="btn primary" type="submit">Save</button></div></form>`;
}
/* ---------- Scanning (Gemini reads the photo, only recognised golfers are accepted) ---------- */
function normName(s){ return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z\s']/g, ' ').replace(/\s+/g, ' ').trim(); }
function recognise(match, onCard){
  const gs = Object.values(D.golfers);
  const exact = s => { const n = normName(s); return n ? gs.filter(g => normName(g.name) === n) : []; };
  let hit = match ? exact(match) : [];
  if (hit.length !== 1) hit = exact(onCard);
  if (hit.length !== 1 && onCard) {
    const toks = normName(onCard).split(' ').filter(t => t.length >= 3);
    hit = gs.filter(g => toks.includes(normName(g.name).split(' ').slice(-1)[0]));
    if (hit.length !== 1) hit = gs.filter(g => toks.includes(normName(g.name).split(' ')[0]));
  }
  return hit.length === 1 ? hit[0].id : null;
}
function scanPrompt(c, round){
  const holes = rcfg(c, round).holes;
  const k = cfg().course;
  const pars = range(1,18).map(h => `${h}: par ${k.parM[h-1]}${k.parL[h-1] !== k.parM[h-1] ? ` (ladies ${k.parL[h-1]})` : ''}`).join('; ');
  const names = sortedGolfers().map(g => g.name).join(', ');
  return ['Read this photo of a golf scorecard from Rathsallagh Golf Club, Co. Wicklow, and turn the handwritten scores into data.',
    `Holes played: ${holes.join(', ')}. Ignore other holes.`, `Pars: ${pars}.`, `Golfers on the club list: ${names}.`, '',
    'Rules:',
    '- Read the gross strokes written for each golfer on each hole. A card holds up to four golfers.',
    '- Ignore printed hole numbers, yardages, par and stroke index. Never use written totals, nett scores or points to change the strokes you read for a hole.',
    '- Use "P" for a pick-up (struck through, dash, line, X, P or NR). Leave out blank holes.',
    '- "points" is the Stableford points written by hand for that golfer on each hole, only if the card has a points column filled in for them, otherwise {}.',
    '- "points_total" is the total Stableford points written for that golfer, and "gross_total" the total strokes written for them (the overall total, not Out or In). Use null for either if it is not written.',
    '- If a figure is hard to read, give your best reading and list the hole in "unclear".',
    '- "match" is the exact name from the club list when the name on the card clearly refers to that golfer, otherwise null. Never guess a match for an unclear name.',
    '- "marker" is the name in the marker or attesting signature box for that golfer, if one is written, otherwise null.',
    '- "marker_signed" is true if there is a signature or initials in the marker or attesting box for that golfer, otherwise false.', '',
    'Reply with only JSON:',
    '{"golfers":[{"name_on_card":"as written","match":"name from list or null","marker":"name or null","marker_signed":true,"scores":{"1":5,"2":4,"3":"P"},"points":{"1":2,"2":3,"3":0},"points_total":36,"gross_total":88,"unclear":[7]}],"notes":""}',
    'If it is not a scorecard, reply {"golfers":[],"notes":"the reason"}.'].join('\n');
}
async function imageToBase64(file){
  // Shrink to 2000px JPEG. Try the fast decoder, then an <img> (handles more formats and huge phone photos), and only
  // send the file as it is if it's small enough.
  const toJpeg = (src, w, h) => { const k = Math.min(1, 2000 / Math.max(w, h)); const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k)); cv.getContext('2d').drawImage(src, 0, 0, cv.width, cv.height); const url = cv.toDataURL('image/jpeg', 0.88); const data = url.split(',')[1] || ''; if (data.length < 1000) throw new Error('blank'); return {data, mime:'image/jpeg'}; };
  try { const bmp = await createImageBitmap(file); try { return toJpeg(bmp, bmp.width, bmp.height); } finally { try { bmp.close(); } catch (_) {} } } catch (_) {}
  const url = URL.createObjectURL(file);
  try { const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; }); return toJpeg(im, im.naturalWidth, im.naturalHeight); } catch (_) {} finally { URL.revokeObjectURL(url); }
  const mime = /^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type || '') ? file.type.toLowerCase() : null;
  if (!mime || file.size > 7e6) throw new Error(`photo: this phone couldn't open the photo (${file.type || 'unknown type'}, ${Math.round((file.size || 0) / 1e5) / 10} MB)`);
  const buf = await file.arrayBuffer(); let bin = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return {data: btoa(bin), mime};
}
function parseJSON(text){ try { return JSON.parse(text); } catch (_) {} const m = /```(?:json)?\s*([\s\S]*?)```/.exec(text); if (m) { try { return JSON.parse(m[1]); } catch (_) {} } const a = text.indexOf('{'), b = text.lastIndexOf('}'); if (a >= 0 && b > a) { try { return JSON.parse(text.slice(a, b+1)); } catch (_) {} } return null; }
// Card photos: ask whether to take a photo now or choose one from the gallery.
function pickScanPhoto(ctx){ SCAN_PENDING = ctx; openSheet({type:'pickSrc', kind:'scan'}); }
function sheetPickSrc(){
  const k = S.sheet.kind; const scan = k === 'scan'; const up = k === 'upload';
  return `<h3>${scan ? 'Scan a card' : up ? (S.sheet.test ? 'Test a card' : 'Upload card') : 'Upload your card'}</h3><p class="sub">${scan ? 'Lay the card flat in good light, with every score in the picture.' : up ? `${esc(gName(S.sheet.gid))}'s card. Choose the photo they sent you (save it from WhatsApp first), or take one.` : 'Take a photo of your signed card, flat and in good light, with every score in the picture.'}</p>
    <div class="srcpick"><button class="btn primary" data-act="pickSrc" data-src="cam">${ICONS.camera || ''}Take a photo</button><button class="btn" data-act="pickSrc" data-src="lib">${ICONS.image || ''}Choose from gallery</button></div>`;
}
function startScan(files){
  const ctx = SCAN_PENDING; SCAN_PENDING = null; if (!ctx || !files || !files.length) return;
  const file = files[0]; let thumbs = []; try { thumbs = [URL.createObjectURL(file)]; } catch (_) {}
  openSheet({type:'scan', phase:'reading', ctx, file, thumbs}); runScan();
}
async function runScan(){
  const sh = S.sheet; if (!sh || sh.type !== 'scan') return;
  const c = D.comps[sh.ctx.cid]; if (!c) { closeSheet(); return; }
  sh.phase = 'reading'; renderSheet(); const ctl = {aborted:false}; SCAN_CTL = ctl;
  try {
    const img = await imageToBase64(sh.file); if (ctl.aborted) return;
    const okReply = t => { const r = parseJSON(String(t || '')); return !!(r && Array.isArray(r.golfers)); };
    startScanTick(sh);
    const onTry = (i, n) => { sh.attempt = i; sh.attempts = n; if (S.sheet === sh && i > 0) renderSheet(); };
    const text = await be.scan(scanPrompt(c, sh.ctx.round), img.data, img.mime, okReply, onTry); if (ctl.aborted || S.sheet !== sh) return;
    const res = parseJSON(text); if (!res || !Array.isArray(res.golfers)) { const er = new Error('unreadable reply ' + JSON.stringify(String(text || '').slice(0, 80))); er.unreadable = true; throw er; }
    sh.rows = buildScanRows(res, c, sh.ctx); sh.notes = typeof res.notes === 'string' ? res.notes.slice(0, 300) : ''; sh.phase = 'review';
  } catch (e) {
    if (ctl.aborted || S.sheet !== sh) return; console.warn(e);
    const em = String((e && (e.message || e.code)) || e || '');
    sh.phase = 'error'; sh.errDetail = em.replace(/\s+/g, ' ').slice(0, 220);
    sh.err = /quota|429|exhaust|rate.?limit|too many/i.test(em) ? "The scanner has hit its daily free limit. Type the scores in with Enter my scores for now, then add a photo of the card." : /app.?check|recaptcha|attestation|401|403|permission|api.?key|billing|not.?enabled|disabled/i.test(em) ? "The scanner couldn't be reached from this phone. Type the scores in with Enter my scores for now, then add a photo of the card." : /offline|network|failed to fetch|load failed/i.test(em) && !/unreadable/.test(em) ? "You're offline. Connect and try again, or type the scores in." : /^photo:/.test(em) ? "This phone couldn't open that photo. Try again with Take a photo." : /timed out|timeout/i.test(em) && !/unreadable reply/.test(em) ? "The scanner took too long to answer. Try again in a minute, or type the scores in with Enter my scores." : (e && e.unreadable) ? "Couldn't read the card. Try a sharper photo, straight on, in good light." : "The scanner didn't work this time. Try again, or type the scores in with Enter my scores.";
  }
  if (SCAN_CTL === ctl) SCAN_CTL = null; renderSheet();
}
function buildScanRows(res, c, ctx){
  const round = ctx.round; const holes = rcfg(c, round).holes;
  const seen = new Set();
  const rows = res.golfers.slice(0, 6).map(g => {
    const raw = (g && typeof g.scores === 'object' && g.scores) || {}; const scores = {};
    holes.forEach(h => { const v = raw[h] !== undefined ? raw[h] : raw[String(h)]; if (v === undefined || v === null || v === '') return; if (/^\s*p\s*$/i.test(String(v))) { scores[h] = 'P'; return; } const n = Number(v); if (Number.isInteger(n) && n >= 1 && n <= 20) scores[h] = n; });
    const name = String((g && g.name_on_card) || '').slice(0, 60);
    const gid = recognise(g && typeof g.match === 'string' ? g.match : null, name);
    const markerRead = g && typeof g.marker === 'string' ? g.marker.trim().slice(0, 60) : ''; const signedRead = !!(g && g.marker_signed === true);
    const unclear = Array.isArray(g && g.unclear) ? g.unclear.map(Number).filter(h => holes.includes(h)) : [];
    // What's written on the card besides the strokes: points per hole and the totals, for the card check.
    const num = (v, lo, hi) => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : null; };
    const rawP = (g && typeof g.points === 'object' && g.points) || {}; const wp = {};
    holes.forEach(h => { const n = num(rawP[h] !== undefined ? rawP[h] : rawP[String(h)], 0, 9); if (n !== null) wp[String(h)] = n; });
    const written = {pts: num(g && g.points_total, 0, 99), gross: num(g && g.gross_total, 9, 250), holes: wp};
    let status = 'ok', why = '';
    if (!gid) { status = 'reject'; why = "Name not recognised from the golfer list, so this card isn't accepted."; }
    else if (seen.has(gid)) { status = 'reject'; why = 'This golfer appears twice on the card.'; }
    else if (!S.isAdmin && gid !== S.myGid) { status = 'reject'; why = 'Each player submits their own card, so this one is left for them.'; }
    else if (S.isAdmin && !entryOf(c.id, gid)) { why = "Not entered this month. Adding the card enters them (unpaid)."; }
    if (gid) seen.add(gid);
    return {name, gid, markerRead, signedRead, scores, unclear, status, why, written};
  }).filter(r => Object.keys(r.scores).length || r.status === 'reject');
  // Marker: the name read from the card's marker box, else the name already on the card.
  rows.filter(r => r.status === 'ok').forEach(r => { const prev = cardOf(c.id, round, r.gid);
    const known = r.markerRead ? Object.values(D.golfers).find(x => normName(x.name) === normName(r.markerRead)) : null;
    r.marker = known ? known.name : r.markerRead || markerName(prev); r.signed = r.signedRead || isSigned(prev); });
  return rows;
}
// The check for one golfer on the scan review, using the strokes as they stand in the boxes.
function scanCheck(c, round, r, scores){
  if (!r.written) return null; const base = cardBase(c.id, round, r.gid);
  const card = Object.assign(base, {scores: Object.assign(base.scores, scores), scanned: Object.assign({}, r.written)});
  const sc = scoreCard(c, round, r.gid, card); return {k: cardCheck(sc), sc};
}
function scanCheckHtml(res, r){
  if (!res) return ''; if (res.k) return checkBoxHtml(res.k, res.sc, 'scan');
  const w = r.written; const any = Object.keys(w.holes).length || (res.sc.complete && (w.pts != null || w.gross != null));
  return any ? `<p class="hint okline">✓ Matches the points and totals written on the card.</p>` : '';
}
function scanBoxScores(i, holes){
  const out = {}; holes.forEach(hh => { const inp = document.getElementById(`sv-${i}-${hh}`); const t = (inp ? inp.value : '').trim().toUpperCase();
    if (t === 'P') out[hh] = 'P'; else if (/^\d{1,2}$/.test(t) && +t >= 1 && +t <= 20) out[hh] = +t; });
  return out;
}
function refreshScanCheck(i){
  const sh = S.sheet; const c = sh && sh.type === 'scan' && D.comps[sh.ctx.cid]; const r = c && sh.rows && sh.rows[i]; if (!r || r.status !== 'ok') return;
  const holes = rcfg(c, sh.ctx.round).holes; const res = scanCheck(c, sh.ctx.round, r, scanBoxScores(i, holes)); const k = res && res.k;
  const box = document.getElementById('sck-' + i); if (box) box.innerHTML = scanCheckHtml(res, r);
  holes.forEach(hh => { const inp = document.getElementById(`sv-${i}-${hh}`); if (inp) inp.closest('.sg').classList.toggle('differ', !!(k && k.holes.includes(hh))); });
}
function sheetScan(){
  const sh = S.sheet; const c = D.comps[sh.ctx.cid]; if (!c) return null; const round = sh.ctx.round; const holes = rcfg(c, round).holes;
  let h = `<h3>Scan scorecard</h3><p class="sub">${esc(c.name)} · Round ${round}</p>`;
  if (sh.thumbs && sh.thumbs.length) h += `<div class="thumbs">${sh.thumbs.map(u => `<img src="${esc(u)}" alt="Scorecard photo">`).join('')}</div>`;
  if (sh.phase === 'saved') return h + `<p class="notebox"><b>${esc(sh.msg)}</b></p><p class="hint" style="margin:10px 0">${sh.photoSaved ? 'The photo of the card is saved with ' + (S.isAdmin ? 'the cards' : 'your card') + '.' : sh.photoSaving ? 'Saving the photo of the card…' : (photoRule() ? "<b>The photo didn't save.</b> Open your card and tap Add a photo of my card." : '')}</p><button class="btn block" data-act="closeSheet">Done</button>`;
  if (sh.phase === 'reading') return h + readingHtml(sh);
  if (sh.phase === 'error') return h + `<p class="errbox">${esc(sh.err)}</p>${sh.errDetail ? `<p class="hint" style="margin:-4px 0 12px;word-break:break-word">Details for the organiser: ${esc(sh.errDetail)}</p>` : ''}<div class="confirm-actions"><button class="btn" data-act="closeSheet">Close</button><button class="btn primary" data-act="newScan">New photo</button></div>`;
  if (!sh.rows.length) return h + `<p class="errbox">No scores found on this photo.${sh.notes ? ' ' + esc(sh.notes) : ''}</p><div class="confirm-actions"><button class="btn" data-act="closeSheet">Close</button><button class="btn primary" data-act="newScan">New photo</button></div>`;
  h += `<p class="hint" style="margin-bottom:12px">Check each number against the card. Highlighted holes were hard to read. Type P for a pick-up.</p>`;
  if (sh.notes) h += `<p class="notebox">${esc(sh.notes)}</p>`;
  const okRows = sh.rows.filter(r => r.status === 'ok');
  h += sh.rows.map((r, i) => {
    if (r.status === 'reject') return `<div class="scanrow rejected"><div class="oncard"><span class="label">On the card</span><b>${esc(r.name || 'Unnamed golfer')}</b></div><p class="errbox">${esc(r.why)}</p></div>`;
    const chk = scanCheck(c, round, r, r.scores); const k = chk && chk.k;
    return `<div class="scanrow"><div class="scanrow-head"><span class="oncard"><span class="label">On the card</span><b>${esc(r.name)}</b></span><span class="oncard"><span class="label">Golfer</span><b class="okname">${esc(gName(r.gid))}</b></span></div>
      <label class="field" style="margin:0"><span>Marker's name</span><input type="text" id="sm-${i}" maxlength="60" autocomplete="off" list="markerNames" value="${esc(r.marker || '')}" placeholder="Who marked the card?"></label>
      <label class="signchk"><input type="checkbox" id="ss-${i}" ${r.signed ? 'checked' : ''}><span>The marker has signed this card</span></label>
      ${r.signedRead ? '' : `<p class="hint">No marker signature was found on the photo. Only tick this if the card is signed.</p>`}
      ${r.why ? `<p class="hint">${esc(r.why)}</p>` : ''}
      <div class="sgrid">${holes.map(hh => `<label class="sg ${r.unclear.includes(hh) ? 'unclear' : ''} ${k && k.holes.includes(hh) ? 'differ' : ''}"><span>${hh}</span><input type="text" inputmode="numeric" maxlength="2" autocomplete="off" id="sv-${i}-${hh}" value="${r.scores[hh] !== undefined ? esc(String(r.scores[hh])) : ''}" aria-label="Hole ${hh}"></label>`).join('')}</div>
      <p class="hint">${Object.keys(r.scores).length} of ${holes.length} holes read${r.unclear.length ? ` · check hole${r.unclear.length > 1 ? 's' : ''} ${r.unclear.join(', ')}` : ''}</p>
      <div id="sck-${i}">${scanCheckHtml(chk, r)}</div></div>`;
  }).join('');
  h += `<datalist id="markerNames">${sortedGolfers().map(x => `<option value="${esc(x.name)}">`).join('')}</datalist>`;
  h += okRows.length ? `<button class="btn primary block" data-act="applyScan">Add ${okRows.length} card${okRows.length === 1 ? '' : 's'}</button><p class="hint" style="margin-top:10px">Scanned holes replace what's on each card. Blank holes are left as they are.</p>` : `<div class="confirm-actions"><button class="btn" data-act="closeSheet">Close</button><button class="btn primary" data-act="newScan">New photo</button></div>`;
  return h;
}
async function applyScan(){
  const sh = S.sheet; const c = sh && D.comps[sh.ctx.cid]; if (!c || !sh.rows) return; const round = sh.ctx.round; const holes = rcfg(c, round).holes;
  document.querySelectorAll('#sheetIn .sg.bad').forEach(x => x.classList.remove('bad'));
  const ops = []; let bad = null; const ok = sh.rows.map((r,i) => ({r, i})).filter(x => x.r.status === 'ok');
  ok.forEach(({r, i}) => {
    const scores = {};
    holes.forEach(hh => { const inp = document.getElementById(`sv-${i}-${hh}`); const t = (inp ? inp.value : '').trim().toUpperCase(); if (!t) return; if (t === 'P') { scores[hh] = 'P'; return; } const n = parseInt(t, 10); if (/^\d{1,2}$/.test(t) && n >= 1 && n <= 20) scores[hh] = n; else { if (inp) inp.closest('.sg').classList.add('bad'); bad = bad || `Hole ${hh} for ${gName(r.gid)} should be a number or P.`; } });
    const marker = String((document.getElementById('sm-' + i) || {}).value || '').trim().slice(0, 60); const signed = !!(document.getElementById('ss-' + i) || {}).checked;
    if (signed && !marker) { bad = bad || `Add the marker's name for ${gName(r.gid)}.`; return; }
    // Organiser scanning someone not in the month: a 2's-only player keeps a 2's-only card; anyone else is entered (unpaid).
    const only2 = !entryOf(c.id, r.gid) && !!twosOf(c.id, round, r.gid);
    if (S.isAdmin && !entryOf(c.id, r.gid) && !only2) ops.push({path:`comps/${c.id}/entries/${r.gid}`, data:{compId:c.id, golferId:r.gid, paid:false, method:null, paidAt:null, createdAt:Date.now()}});
    const base = cardBase(c.id, round, r.gid); if (S.isAdmin && !only2 && !(cardOf(c.id, round, r.gid) || {}).twosOnly) delete base.twosOnly;
    ops.push({path:`comps/${c.id}/cards/${round}_${r.gid}`, data:Object.assign(base, {marker, signed, scores:Object.assign(base.scores, scores), updatedAt:Date.now(), updatedBy:S.user.uid, scanned:Object.assign({at:Date.now()}, r.written || {pts:null, gross:null, holes:{}})})});
    r.done = {signed, marker};
  });
  if (bad) { toast(bad); return; }
  const unsigned = ok.filter(x => !(x.r.done && x.r.done.signed)).length;
  const before = {}; ok.forEach(({r}) => { before[r.gid] = cardCounts(c.id, round, r.gid); });
  if (await batch(ops)) {
    ops.forEach(o => localSet(o.path, o.data)); ok.forEach(({r}) => notifyIfDone(c.id, round, r.gid, before[r.gid]));
    const msg = `${ok.length} card${ok.length === 1 ? '' : 's'} added.${unsigned ? ` ${unsigned === 1 ? "It doesn't" : `${unsigned} don't`} count until ticked as signed.` : ''}`;
    // The scanned photo is saved with the card: the golfer's own, or every golfer on it when the organiser scans.
    const who = S.isAdmin ? ok.map(({r}) => r.gid) : ok.map(({r}) => r.gid).filter(g => g === S.myGid);
    if (sh.file && who.length) {
      sh.phase = 'saved'; sh.msg = msg; sh.photoSaving = true; renderSheet();
      let all = true; for (const g of who) { if (!(await saveCardPhoto(c.id, round, g, sh.file, true))) all = false; }
      sh.photoSaving = false; sh.photoSaved = all; if (S.sheet === sh) renderSheet();
    } else { closeSheet(); toast(msg); }
  }
}

/* ---------- Actions ---------- */
function top(){ window.scrollTo(0,0); }
function toast(msg){ const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3200); }
function authErr(e){
  const c = e && e.code || '';
  if (c.includes('invalid-credential') || c.includes('wrong-password') || c.includes('user-not-found')) return 'That email and password don\'t match. Try again or reset your password.';
  if (c.includes('email-already-in-use')) return 'There is already an account for that email. Sign in instead.';
  if (c.includes('weak-password')) return 'Use a password of at least 6 characters.';
  if (c.includes('popup-closed') || c.includes('cancelled-popup')) return 'Sign-in was cancelled.';
  if (c.includes('network')) return "You're offline. Connect and try again.";
  if (c.includes('unauthorized-domain')) return "This web address isn't allowed to sign in yet. Add it in Firebase Authentication settings.";
  return 'Sign-in didn\'t work. Try again.';
}
/* ---------- Card photos: a photo of the signed card is saved with the card, and a golfer's card counts once it has one.
   Cards started before the photo rule came in (or entered by the organiser) don't need one. ---------- */
const PHOTO_FROM = Date.parse('2026-11-08T09:00:00Z');
function photoRequired(card){ const k = cfg(); if (k.photoRequired === false || !card || !cardStarted(card)) return false; return msOf(card.startedAt) >= (Number(k.photoFrom) || PHOTO_FROM); }
function photoRule(){ return cfg().photoRequired !== false; }
function signRule(first){ return photoRule() ? `${first}, tick it as signed and upload a photo of the card` : `${first} and tick it as signed`; }
function photoOk(card){ return !photoRequired(card) || !!(card && (card.photoOk || (card.photoAt && !photoPending(card)))); }
function photoPath(cid, round, gid){ return `comps/${cid}/photos/${round}_${gid}`; }
const PHOTO_W = {};
function watchPhoto(cid, round, gid){ const p = photoPath(cid, round, gid); if (PHOTO_W[p]) return; PHOTO_W[p] = be.watch(p, d => { const was = D.photos[p]; D.photos[p] = d ? d.data : null; if (!was !== !D.photos[p] || (was && D.photos[p] && was.at !== D.photos[p].at)) render(); }, () => { D.photos[p] = null; }) || (() => {}); }
function stopPhotos(){ Object.keys(PHOTO_W).forEach(k => { try { PHOTO_W[k](); } catch (_) {} delete PHOTO_W[k]; }); }
// Shrink a photo so it fits in one saved record (under 1 MB): long side up to 1500px, JPEG, quality lowered until it fits.
async function compressImage(file, maxSide, maxChars){
  const url = URL.createObjectURL(file);
  try {
    const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    let side = maxSide, q = 0.72, out = null;
    for (let n = 0; n < 7; n++) {
      const k = Math.min(1, side / Math.max(im.naturalWidth || 1, im.naturalHeight || 1)); const w = Math.max(1, Math.round(im.naturalWidth * k)), h = Math.max(1, Math.round(im.naturalHeight * k));
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').drawImage(im, 0, 0, w, h);
      out = {img: cv.toDataURL('image/jpeg', q), w, h}; if (out.img.length <= maxChars) return out;
      q = Math.max(0.4, q - 0.1); side = Math.round(side * 0.85);
    }
    return out;
  } finally { URL.revokeObjectURL(url); }
}
// A photo picked from the gallery can stop being readable a few minutes later on Android (the phone only lends it
// to the app for a while), so the app keeps its own copy as soon as it's picked: a JPEG up to 2000px, in memory.
// If that fails the original is used as before.
async function memPhoto(file){
  if (!file || file._mem) return file;
  try { const ph = await compressImage(file, 2000, 3000000); const bin = atob(ph.img.split(',')[1]); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const f = new File([u8], (String(file.name || 'card').replace(/\.[^.]+$/, '') || 'card') + '.jpg', {type: 'image/jpeg', lastModified: Date.now()}); f._mem = true; return f; }
  catch (e) { console.warn('Keeping the original photo', e); return file; }
}
async function saveCardPhoto(cid, round, gid, file, quiet){
  const lim = SAMPLE ? [800, 160000] : [1400, 700000]; let ph;
  try { ph = await compressImage(file, lim[0], lim[1]); } catch (e) { toast("Couldn't read that photo. Try taking it again."); return false; }
  if (!ph || ph.img.length > 1000000) { toast('That photo is too big. Try taking it again.'); return false; }
  const p = photoPath(cid, round, gid); const doc = {compId:cid, golferId:gid, round:Number(round), img:ph.img, w:ph.w, h:ph.h, at:Date.now(), by:S.user.uid};
  try { await be.set(p, noId(doc)); } catch (e) { console.warn(e); toast(/permission|insufficient/i.test(String(e && (e.code || e.message))) ? (cardLocked(cardOf(cid, round, gid)) ? 'This card locked at midnight, so the photo can\'t be added now.' : "The photo couldn't be saved. Let the organiser know.") : errText(e)); return false; }
  D.photos[p] = doc;
  const card = cardOf(cid, round, gid);
  if (card) { const before = cardCounts(cid, round, gid); const cp = `comps/${cid}/cards/${round}_${gid}`;
    const data = Object.assign(cardBase(cid, round, gid), {photoAt: Date.now(), updatedAt: Date.now(), updatedBy: S.user.uid});
    if (!(await put(cp, data))) return false; localSet(cp, data); notifyIfDone(cid, round, gid, before); }
  render(); if (!quiet) toast(gid === S.myGid ? 'Photo added to your card' : `Photo added to ${firstName(gName(gid))}'s card`); return true;
}
function photoBlockHtml(sc, cid, round, gid, W){
  const card = sc.card; if (!card) return ''; const fin = D.comps[cid] && D.comps[cid].status === 'final';
  const photo = D.photos[photoPath(cid, round, gid)]; const need = photoRequired(card); const mineW = W && gid === S.myGid && !S.isAdmin; const admin = S.isAdmin && !fin;
  const at = `data-cid="${esc(cid)}" data-round="${round}" data-gid="${esc(gid)}"`;
  const sendBtn = (label, cls) => `<button class="btn ${cls}" data-act="sendCard" ${at}>${ICONS.camera}${label}</button>`;
  const chkBtn = `<button class="btn small primary" data-act="checkStored" ${at}>Check it</button>`;
  const upBtn = (label, cls) => `<button class="btn ${cls || 'small'}" data-act="uploadCard" ${at}>${ICONS.camera}${label}</button>`;
  const chk = checkedBy(card); const pend = mineW ? OBX[obKey(cid, round, gid)] : null;
  if (pend) return `<div class="cardphoto need"><span class="cp-thumb"><img src="${esc(pend.img)}" alt="Your photo of the card, saved on your phone"></span><div class="cp-text"><b>Saved on your phone</b><small>Waiting for signal. It uploads by itself, then your card counts. It needs to be up by ${esc(deadlineText(card) || 'midnight')}.</small><div class="cp-btns"><button class="btn small primary" data-act="uploadNow">Try uploading now</button></div></div></div>`;
  if (photo && photo.img) return `<div class="cardphoto ok"><button class="cp-thumb" data-act="photoView" aria-label="View the photo of the card"><img src="${esc(photo.img)}" alt="Photo of the signed card"></button><div class="cp-text"><b>${chk ? 'Checked against the card' : 'Photo of the card'}</b><small>${esc(chk ? 'By the organiser · ' + whenText(card.scanned.at) : 'Uploaded ' + whenText(photo.at) + (S.isAdmin ? ' · not checked yet' : ''))}</small>${admin ? `<div class="cp-btns">${chk ? '' : chkBtn}${upBtn(chk ? 'Upload again' : 'Upload a different photo')}</div>` : mineW && !chk ? sendBtn('Upload again', 'small') : ''}</div></div>`;
  if (card.photoAt) return `<div class="cardphoto ok"><div class="cp-text"><b>Sent to the organiser</b><small>${esc(whenText(card.photoAt))}${S.isAdmin ? (chk ? ' · checked' : ' · not checked yet') : ''}</small>${mineW ? sendBtn('Upload a photo', 'small') : admin && !chk ? `<div class="cp-btns">${chkBtn}${upBtn('Upload card')}</div>` : admin ? upBtn('Upload again') : ''}</div></div>`;
  if (card.photoOk) return `<div class="cardphoto ok"><div class="cp-text"><b>Counts without being sent</b><small>The organiser okayed this card.</small>${admin ? upBtn('Upload card') : ''}</div></div>`;
  if (!need) return mineW ? `<div class="cardphoto"><div class="cp-text"><b>Upload a photo of your card</b><small>The organiser checks it against your scores.</small>${sendBtn('Upload my card', 'small')}</div></div>` : admin ? `<div class="cardphoto"><div class="cp-text"><b>Photo of the card</b><small>None yet.</small>${upBtn('Upload card')}</div></div>` : '';
  if (mineW) return `<div class="cardphoto need"><div class="cp-text"><b>Upload a photo of your card</b><small>Take a photo of your signed card and upload it here. The organiser checks it against your scores, and your card counts once it's uploaded.</small></div>${sendBtn('Upload a photo of my card', 'primary block')}</div>`;
  return `<div class="cardphoto need"><div class="cp-text"><b>No photo of the card yet</b><small>${cardLocked(card) ? "No photo by midnight, so this card doesn't count unless you upload it or count it anyway." : roundShut(card) ? "The round was closed before a photo was added, so it doesn't count yet." : "The card won't count until a photo is uploaded."}</small>${admin ? `<div class="cp-btns">${upBtn('Upload card')}<button class="btn small" data-act="photoWaive">Count it anyway</button></div>` : ''}</div></div>`;
}

/* ---------- Sending the card, and the organiser's Upload card ----------
   Golfers type their scores in, tick signed, then upload a photo of the card. The photo is kept on their phone first and
   uploads by itself, so no signal is fine (see the photo outbox below). It's saved with the card (photoAt), and the card counts from then.
   The organiser saves the photo from WhatsApp and uploads it: the scanner reads the strokes, the app works out the
   points with the app's handicap (any handicap or points written on the card are ignored), and flags each hole that
   differs from what the golfer entered. Checking saves the photo with the card and notes it as checked. */
function rangeText(hs){ const a = hs.slice().sort((x, y) => x - y); const out = []; let i = 0;
  while (i < a.length) { let j = i; while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++; out.push(j > i ? `${a[i]}–${a[j]}` : `${a[i]}`); i = j + 1; }
  return out.join(', '); }
function checkedBy(card){ const s = card && card.scanned; return !!(s && typeof s === 'object' && s.by === 'organiser' && JSON.stringify(s.scores || {}) === JSON.stringify(card.scores || {})); }
/* ---------- Photo outbox ----------
   A golfer's photo of their card is kept on their phone (IndexedDB) the moment they take it, then uploaded. With no signal
   it simply waits there and uploads by itself later: when the app opens, when the phone comes back online, and every
   45 seconds while anything is waiting. Until it's really uploaded the card shows "saved on your phone" and doesn't
   count yet (photoOk looks at photoPending), so nobody is told it's in when it isn't. */
const OBX = {};
const OB_INFLIGHT = new Set();
let OB_DB = null;
const obKey = (cid, round, gid) => `${cid}/${round}_${gid}`;
function obDb(){ if (!OB_DB) OB_DB = new Promise(res => { try { const rq = indexedDB.open('rgc-outbox', 1); rq.onupgradeneeded = () => rq.result.createObjectStore('photos', {keyPath: 'id'}); rq.onsuccess = () => res(rq.result); rq.onerror = rq.onblocked = () => res(null); } catch (_) { res(null); } }); return OB_DB; }
async function obTx(mode, fn){ const db = await obDb(); if (!db) return null;
  return new Promise(res => { try { const tx = db.transaction('photos', mode); const rq = fn(tx.objectStore('photos')); tx.oncomplete = () => res(rq && rq.result !== undefined ? rq.result : true); tx.onerror = tx.onabort = () => res(null); } catch (_) { res(null); } }); }
const obSave = rec => obTx('readwrite', st => st.put(rec));
const obRemove = id => obTx('readwrite', st => st.delete(id));
async function obLoad(){ if (!S.user) return; const all = await obTx('readonly', st => st.getAll()); (Array.isArray(all) ? all : []).forEach(r => { if (r && r.uid === S.user.uid && r.img) OBX[obKey(r.cid, r.round, r.gid)] = r; }); MEMO = {}; render(); }
function photoPending(card){ return !!(card && OBX[obKey(card.compId, card.round, card.golferId)]); }
async function queuePhoto(cid, round, gid, file, sh){
  const lim = SAMPLE ? [800, 160000] : [1400, 700000]; let ph;
  try { ph = await compressImage(file, lim[0], lim[1]); } catch (e) { toast("Couldn't read that photo. Try taking it again."); return 'bad'; }
  if (!ph || ph.img.length > 1000000) { toast('That photo is too big. Try taking it again.'); return 'bad'; }
  const rec = {id: `${S.user.uid}|${obKey(cid, round, gid)}`, uid: S.user.uid, cid, round: Number(round), gid, img: ph.img, w: ph.w, h: ph.h, at: Date.now()};
  rec.sheet = sh || null; OBX[obKey(cid, round, gid)] = rec; MEMO = {};
  await obSave(Object.assign({}, rec, {sheet: undefined}));   // on the phone first, before anything is sent
  render();
  return sendOutbox(rec, 12000);
}
// Send one waiting photo and its card update together. Resolves 'sent', or 'queued' once `wait` ms pass without an answer
// (offline: the write just waits, and carries on by itself when there's signal), or 'failed' if the rules refuse it.
function sendOutbox(rec, wait){
  const k = obKey(rec.cid, rec.round, rec.gid); if (OB_INFLIGHT.has(k)) return Promise.resolve('queued');
  const card = cardOf(rec.cid, rec.round, rec.gid);
  if (!card) { if (S.loaded.cards) { obRemove(rec.id); delete OBX[k]; MEMO = {}; render(); return Promise.resolve('failed'); } return Promise.resolve('queued'); }
  OB_INFLIGHT.add(k);
  const run = (async () => {
    try {
      const p = photoPath(rec.cid, rec.round, rec.gid); const cp = `comps/${rec.cid}/cards/${rec.round}_${rec.gid}`;
      const photo = {compId: rec.cid, golferId: rec.gid, round: rec.round, img: rec.img, w: rec.w, h: rec.h, at: rec.at, by: rec.uid};
      const cdata = Object.assign(cardBase(rec.cid, rec.round, rec.gid), {photoAt: Date.now(), updatedAt: Date.now(), updatedBy: rec.uid});
      await be.batch([{path: p, data: noId(photo)}, {path: cp, data: noId(cdata)}]);
      await obRemove(rec.id); delete OBX[k]; D.photos[p] = photo; localSet(cp, cdata); MEMO = {};
      notifyIfDone(rec.cid, rec.round, rec.gid, false); render();
      const sh = rec.sheet; if (sh && S.sheet === sh) { sh.phase = 'sent'; renderSheet(); } else toast('Your card photo is uploaded. Thanks!');
      return 'sent';
    } catch (e) {
      console.warn('photo upload', e);
      if (/permission|insufficient/i.test(String(e && (e.code || e.message)))) {
        await obRemove(rec.id); delete OBX[k]; MEMO = {}; render();
        toast(cardLocked(card) ? "This card locked at midnight, so the photo couldn't be added. Tell the organiser." : "The photo couldn't be saved. Let the organiser know."); return 'failed'; }
      return 'queued';
    } finally { OB_INFLIGHT.delete(k); }
  })();
  return Promise.race([run, new Promise(r => setTimeout(() => r('queued'), wait))]);
}
function flushOutbox(){ if (!S.user || S.phase !== 'app') return; Object.values(OBX).forEach(rec => { if (rec.uid === S.user.uid) sendOutbox(rec, 0); }); }
setInterval(() => { if (Object.keys(OBX).length && !document.hidden) flushOutbox(); }, 45000);
window.addEventListener('online', flushOutbox);
document.addEventListener('visibilitychange', () => { if (!document.hidden) flushOutbox(); });
// The golfer's photo goes into the outbox, then up to the app. No signal is fine: it waits on the phone and uploads by itself.
async function uploadOwn(sh){
  const {cid, round, gid} = sh.ctx; const r = await queuePhoto(cid, round, gid, sh.file, sh);
  if (S.sheet !== sh) return;
  if (r === 'sent') { sh.phase = 'sent'; renderSheet(); } else if (r === 'queued') { sh.phase = 'queued'; renderSheet(); } else closeSheet();
}
function finishedHtml(){ return `<div class="finished"><span class="tick" aria-hidden="true">✓</span><h3>Your card is in. Thank you!</h3><p>Your scores are entered, your marker has signed${photoRule() ? ' and the photo of your card is uploaded' : ''}. There's nothing more to do.</p></div>`; }
function sheetFinish(){
  const {cid, round, gid} = S.sheet.ctx; const c = D.comps[cid]; if (!c) return null; const sc = scoreCard(c, round, gid); const card = sc.card;
  if (cardCounts(cid, round, gid)) return finishedHtml() + `<button class="btn primary block big" data-act="finishHome">Back to Home</button>`;
  const at = `data-cid="${esc(cid)}" data-round="${round}" data-gid="${esc(gid)}"`;
  const item = (ok, text) => `<li class="${ok ? 'fin-ok' : 'fin-todo'}"><span aria-hidden="true">${ok ? '✓' : ''}</span>${text}</li>`;
  return `<h3>Nearly there</h3><p class="sub">Round ${round} · your card counts once all of these are done, by ${esc(deadlineText(card) || 'midnight')}.</p>
    <ul class="finlist">${item(sc.complete, sc.complete ? `All ${sc.rc.holes.length} holes entered` : `Enter all ${sc.rc.holes.length} holes (${sc.filled} in so far)`)}${item(sc.marked, sc.marked ? `Signed by ${esc(markerName(card))}` : "Add your marker's name and tick that they've signed")}${photoRequired(card) ? item(photoOk(card), photoOk(card) ? 'Photo of your card uploaded' : photoPending(card) ? 'Photo saved on your phone, waiting for signal to upload' : 'Upload a photo of your signed card') : ''}</ul>
    ${photoRequired(card) && !photoOk(card) && sc.complete && sc.marked ? (photoPending(card) ? `<button class="btn primary block big" data-act="uploadNow">Try uploading now</button>` : `<button class="btn primary block big" data-act="sendCard" ${at}>${ICONS.camera}Upload a photo of my card</button>`) : `<button class="btn primary block big" data-act="closeSheet">OK</button>`}`;
}
function sheetSend(){
  const sh = S.sheet; const c = D.comps[sh.ctx.cid]; if (!c) return null; const {round, gid} = sh.ctx;
  let h = `<h3>Upload your card</h3><p class="sub">${esc(c.name)} · Round ${round}</p>`;
  if (sh.thumbs && sh.thumbs.length) h += `<div class="thumbs">${sh.thumbs.map(u => `<img src="${esc(u)}" alt="Photo of your card">`).join('')}</div>`;
  if (sh.phase === 'sent') { const sc = scoreCard(c, round, gid); const ok = cardCounts(c.id, round, gid);
    if (ok) return finishedHtml() + `<button class="btn primary block big" data-act="finishHome">Back to Home</button>`;
    return h + `<p class="notebox"><b>Uploaded. The organiser will check it against your scores.</b> ${!sc.complete ? 'Finish entering your scores so it counts.' : !sc.marked ? "Add your marker's name and tick that it's signed so it counts." : ''}</p><button class="btn block" data-act="closeSheet">Done</button>`; }
  if (sh.phase === 'queued') return h + `<p class="notebox"><b>Saved on your phone.</b> There's no signal right now, so it hasn't gone up yet. It uploads by itself as soon as you have signal. There's nothing to send and nobody to chase, but it has to be up by ${esc(deadlineText(cardOf(sh.ctx.cid, round, gid)) || 'midnight')}, so keep the app on your phone. Your card counts once it's uploaded.</p><button class="btn primary block" data-act="uploadNow">Try uploading now</button><button class="textbtn" style="display:block;margin:10px auto 0" data-act="closeSheet">Done</button>`;
  return h + `<div class="reading"><span class="pulse"></span><p><b>Saving and uploading the photo…</b></p></div>`;
}
function uploadPrompt(c, round, gid){
  const holes = rcfg(c, round).holes; const k = cfg().course;
  const pars = range(1,18).map(h => `${h}: par ${k.parM[h-1]}${k.parL[h-1] !== k.parM[h-1] ? ` (ladies ${k.parL[h-1]})` : ''}`).join('; ');
  return ['Read this photo of a golf scorecard from Rathsallagh Golf Club, Co. Wicklow, and turn the handwritten gross scores into data.',
    `${gid ? `We are checking the card of ${gName(gid)}.` : 'We are checking every golfer on this card.'} This round is holes ${holes.join(', ')}, but read every hole that has a score written on it (1 to 18).`, `Pars: ${pars}.`, `Golfers on the club list: ${sortedGolfers().map(g => g.name).join(', ')}.`, '',
    'Rules:',
    '- Read the gross strokes written for each golfer on each hole. A card holds up to four golfers.',
    '- Only read strokes. Ignore any handicap, shots received, nett scores, points and totals written on the card, and the printed yardages, par and stroke index.',
    '- Use "P" for a pick-up (struck through, dash, line, X, P or NR). Leave out blank holes.',
    '- If a figure is hard to read, give your best reading and list the hole in "unclear".',
    '- "match" is the exact name from the club list when the name on the card clearly refers to that golfer, otherwise null. Never guess a match for an unclear name.',
    '- "marker" is the name in the marker or attesting signature box for that golfer, if one is written, otherwise null.',
    '- "marker_signed" is true if there is a signature or initials in the marker or attesting box for that golfer, otherwise false.', '',
    'Reply with only JSON:',
    '{"golfers":[{"name_on_card":"as written","match":"name from list or null","marker":"name or null","marker_signed":true,"scores":{"1":5,"2":4,"3":"P"},"unclear":[7]}],"notes":""}',
    'If it is not a scorecard, reply {"golfers":[],"notes":"the reason"}.'].join('\n');
}
function cleanScores(raw, holes){ raw = (raw && typeof raw === 'object') ? raw : {}; const out = {};
  holes.forEach(h => { const v = raw[h] !== undefined ? raw[h] : raw[String(h)]; if (v === undefined || v === null || v === '') return; if (/^\s*p\s*$/i.test(String(v))) { out[h] = 'P'; return; } const n = Number(v); if (Number.isInteger(n) && n >= 1 && n <= 20) out[h] = n; });
  return out; }
function scanErrText(e){
  const em = String((e && (e.message || e.code)) || e || '');
  return /quota|429|exhaust|rate.?limit|too many/i.test(em) ? 'The scanner has hit its free limit for today.' : /app.?check|recaptcha|attestation|401|403|permission|api.?key|billing|not.?enabled|disabled/i.test(em) ? "The scanner couldn't be reached." : /offline|network|failed to fetch|load failed/i.test(em) && !/unreadable/.test(em) ? "You're offline." : /^photo:/.test(em) ? "This phone couldn't open that photo." : /timed out|timeout/i.test(em) && !/unreadable reply/.test(em) ? 'The scanner took too long to answer.' : (e && e.unreadable) ? "The scanner couldn't read the card." : "The scanner didn't work this time.";
}
function startScanTick(sh){ sh.t0 = Date.now(); clearInterval(SCAN_TICK); SCAN_TICK = setInterval(() => { const el = $('#scanSecs'); if (!el || S.sheet !== sh || sh.phase !== 'reading') { clearInterval(SCAN_TICK); return; } el.textContent = Math.round((Date.now() - sh.t0) / 1000) + 's'; }, 1000); }
function readingHtml(sh){ return `<div class="reading"><span class="pulse"></span><p><b>Reading the card…</b> ${sh.attempt ? `Trying the backup scanner (${sh.attempt + 1} of ${sh.attempts}).` : 'This usually takes 10 to 30 seconds.'} <span id="scanSecs" style="opacity:.6">${sh.t0 ? Math.round((Date.now() - sh.t0) / 1000) + 's' : ''}</span></p></div><button class="btn block" data-act="stopScan">Stop</button>`; }
async function runUpload(){
  const sh = S.sheet; if (!sh || sh.type !== 'upload') return; const {cid, round, gid} = sh.ctx; const c = D.comps[cid]; if (!c) { closeSheet(); return; }
  sh.phase = 'reading'; sh.attempt = 0; renderSheet(); const ctl = {aborted:false}; SCAN_CTL = ctl; const holes = range(1, 18);
  try {
    const img = await imageToBase64(sh.file); if (ctl.aborted) return;
    startScanTick(sh);
    const okReply = t => { const r = parseJSON(String(t || '')); return !!(r && Array.isArray(r.golfers)); };
    const onTry = (i, n) => { sh.attempt = i; sh.attempts = n; if (S.sheet === sh && i > 0) renderSheet(); };
    const text = await be.scan(uploadPrompt(c, round, gid), img.data, img.mime, okReply, onTry); if (ctl.aborted || S.sheet !== sh) return;
    const res = parseJSON(text); if (!res || !Array.isArray(res.golfers)) { const er = new Error('unreadable reply ' + JSON.stringify(String(text || '').slice(0, 80))); er.unreadable = true; throw er; }
    sh.found = res.golfers.slice(0, 6).map(g => { const name = String((g && g.name_on_card) || '').slice(0, 60);
      return {name, gid: recognise(g && typeof g.match === 'string' ? g.match : null, name), scores: cleanScores(g && g.scores, holes), marker: g && typeof g.marker === 'string' ? g.marker.trim().slice(0, 60) : '', signed: !!(g && g.marker_signed === true),
        unclear: Array.isArray(g && g.unclear) ? g.unclear.map(Number).filter(h => holes.includes(h)) : []}; }).filter(f => Object.keys(f.scores).length);
    sh.notes = typeof res.notes === 'string' ? res.notes.slice(0, 300) : '';
    const mine = sh.found.filter(f => f.gid === gid);
    sh.pick = mine.length === 1 ? sh.found.indexOf(mine[0]) : sh.found.length === 1 && !sh.found[0].gid ? 0 : null;
    if (!sh.found.length) { sh.phase = 'manual'; sh.err = 'No scores were found on this photo.' + (sh.notes ? ' ' + sh.notes : ''); sh.errDetail = ''; }
    else sh.phase = sh.pick != null ? 'compare' : 'pick';
  } catch (e) {
    if (ctl.aborted || S.sheet !== sh) return; console.warn(e);
    sh.phase = 'manual'; sh.err = scanErrText(e); sh.errDetail = String((e && (e.message || e.code)) || e || '').replace(/\s+/g, ' ').slice(0, 220);
  }
  if (SCAN_CTL === ctl) SCAN_CTL = null; renderSheet();
}
// Upload several cards: read every photo first, then go through each golfer found, one at a time, on the same check screen.
async function runBulk(){
  const sh = S.sheet; if (!sh || !sh.bulk) return; const B = sh.bulk; const c = D.comps[sh.ctx.cid]; if (!c) { closeSheet(); return; }
  const ctl = {aborted: false}; SCAN_CTL = ctl; const holes = range(1, 18); renderSheet();
  const okReply = t => { const r = parseJSON(String(t || '')); return !!(r && Array.isArray(r.golfers)); };
  if (!B.copied) { B.copying = true; renderSheet(); const mem = []; for (const f of B.files) { if (ctl.aborted || S.sheet !== sh) return; mem.push(await memPhoto(f)); } B.files = mem; B.copied = true; B.copying = false; if (S.sheet === sh) renderSheet(); }
  for (const file of B.files) {
    if (ctl.aborted || S.sheet !== sh) return; let thumb = ''; try { thumb = URL.createObjectURL(file); } catch (_) {}
    sh.attempt = 0; startScanTick(sh); if (S.sheet === sh) renderSheet();
    try {
      const img = await imageToBase64(file);
      const text = await be.scan(uploadPrompt(c, sh.ctx.round, null), img.data, img.mime, okReply, (i) => { sh.attempt = i; });
      const res = parseJSON(text); if (!res || !Array.isArray(res.golfers)) throw Object.assign(new Error('unreadable reply'), {unreadable: true});
      const found = res.golfers.slice(0, 6).map(g => { const name = String((g && g.name_on_card) || '').slice(0, 60);
        return {name, gid: recognise(g && typeof g.match === 'string' ? g.match : null, name), scores: cleanScores(g && g.scores, holes), marker: g && typeof g.marker === 'string' ? g.marker.trim().slice(0, 60) : '', signed: !!(g && g.marker_signed === true), unclear: Array.isArray(g && g.unclear) ? g.unclear.map(Number) : []}; }).filter(f => Object.keys(f.scores).length);
      if (!found.length) B.items.push({file, thumb, f: null, gid: null, err: 'No scores were found on this photo.'});
      found.forEach(f => B.items.push({file, thumb, f, gid: f.gid}));
    } catch (e) { if (ctl.aborted) return; console.warn(e); B.items.push({file, thumb, f: null, gid: null, err: scanErrText(e)}); }
    B.read++;
  }
  if (SCAN_CTL === ctl) SCAN_CTL = null; if (S.sheet !== sh) return;
  bulkGo(sh, 0);
}
function bulkGo(sh, i){
  const B = sh.bulk; B.i = i; if (S.sheet !== sh) return;
  if (i >= B.items.length) { sh.phase = 'bulkdone'; renderSheet(); return; }
  const it = B.items[i]; sh.ctx = Object.assign({}, sh.ctx, {gid: it.gid}); sh.file = it.file; sh.thumbs = it.thumb ? [it.thumb] : []; sh.found = it.f ? [it.f] : []; sh.pick = it.f ? 0 : null; sh.diff = []; sh.edits = {}; sh.mRes = null; sh.sigRes = false;
  sh.err = it.err || ''; sh.errDetail = '';
  sh.phase = !it.gid ? 'who' : it.f ? 'compare' : 'manual'; renderSheet(); const el = $('#sheetIn'); if (el && el.parentElement) el.parentElement.scrollTop = 0;
}
// The organiser can correct scores right on the check screen: edits sit in sh.edits until saved.
function editedScores(sh){ const {cid, round, gid} = sh.ctx; const card = cardOf(cid, round, gid); const out = Object.assign({}, (card && card.scores) || {});
  Object.entries(sh.edits || {}).forEach(([h, v]) => { if (v === null) delete out[h]; else out[h] = v; }); return out; }
function editedCard(sh){ const {cid, round, gid} = sh.ctx; const c = D.comps[cid]; const card = cardOf(cid, round, gid);
  return Object.keys(sh.edits || {}).length && card ? scoreCard(c, round, gid, Object.assign({}, card, {scores: editedScores(sh)})) : scoreCard(c, round, gid); }
// Marker on the card against the marker entered: 'differ' (surnames don't match), 'unread' (no name read off the card),
// or ''. Plus whether a signature was found. blocked = something still to sort before Mark checked.
function markerCheck(sh, X){
  const onCard = String((X.f && X.f.marker) || '').trim(), entered = markerName(X.card) || '';
  const last = v => v.toLowerCase().replace(/[^a-z' -]/g, '').replace(/['-]/g, '').trim().split(/\s+/).pop() || '';
  const kind = !entered ? '' : !onCard ? 'unread' : last(onCard) !== last(entered) ? 'differ' : '';
  const sig = !(X.f && X.f.signed);
  return {onCard, entered, kind, sig, blocked: (!!kind && !sh.mRes) || (sig && !sh.sigRes)};
}
function hasEdits(sh){ return !!(sh && sh.edits && Object.keys(sh.edits).length); }
function editCell(sh, r){ const v = r.g === undefined ? '' : String(r.g); const ed = sh.edits && Object.prototype.hasOwnProperty.call(sh.edits, r.h);
  return `<input class="upedit ${ed ? 'edited' : ''}" data-h="${r.h}" value="${esc(v)}" inputmode="numeric" autocomplete="off" maxlength="2" aria-label="Hole ${r.h} score">`; }
function uploadCompare(sh){
  const {cid, round, gid} = sh.ctx; const c = D.comps[cid]; const g = D.golfers[gid]; const f = sh.found[sh.pick]; const card = cardOf(cid, round, gid);
  const entered = editedCard(sh);
  const rh = rcfg(c, round).holes; const inRound = {}; rh.forEach(h => { if (f.scores[h] !== undefined) inRound[h] = f.scores[h]; });
  const extra = Object.keys(f.scores).map(Number).filter(h => !rh.includes(h)).sort((a, b) => a - b);
  const read = scoreCard(c, round, gid, Object.assign({}, card || {hi: snapHcp(g), shots: null}, {scores: inRound}));
  const v = x => x === undefined || x === null ? '' : String(x);
  const diff = entered.filled ? entered.rows.filter((r, i) => v(r.g) !== v(read.rows[i].g)).map(r => r.h) : [];
  return {c, g, f, card, entered, read, diff, extra, inRound, nothing: !entered.filled};
}
function sheetUpload(){
  const sh = S.sheet; const c = D.comps[sh.ctx.cid]; if (!c) return null; const {round, gid} = sh.ctx; const g = D.golfers[gid]; const fn = firstName(gName(gid));
  const test = !!sh.ctx.test; const B = sh.bulk;
  if (B && sh.phase === 'bulkreading' && B.copying) return `<h3>Upload cards</h3><p class="sub">${esc(c.name)} · Round ${round}</p><div class="reading"><span class="pulse"></span><p><b>Getting ${B.files.length} photo${B.files.length === 1 ? '' : 's'} ready…</b></p></div>`;
  if (B && sh.phase === 'bulkreading') return `<h3>Upload cards</h3><p class="sub">${esc(c.name)} · Round ${round}</p><div class="reading"><span class="pulse"></span><p><b>Reading photo ${Math.min(B.read + 1, B.files.length)} of ${B.files.length}…</b> About 10 to 30 seconds each. You can check each card as soon as they're all read.${sh.attempt ? ' Using the backup scanner.' : ''} <span id="scanSecs" style="opacity:.6"></span></p></div><button class="btn block" data-act="stopScan">Stop</button>`;
  if (B && sh.phase === 'bulkdone') { const fix = B.items.filter(x => x.result === 'fix');
    return `<h3>All cards done</h3><p class="sub">${esc(c.name)} · Round ${round}</p><p class="notebox ok"><b>${B.done} card${B.done === 1 ? '' : 's'} checked</b>${B.skipped ? `, ${B.skipped} skipped` : ''} from ${B.files.length} photo${B.files.length === 1 ? '' : 's'}.</p>${fix.length ? `<p class="hint">Photo saved, scores to fix:</p>${fix.map(x => `<button class="btn block" style="margin-top:6px" data-act="openCard" data-cid="${esc(c.id)}" data-round="${round}" data-gid="${esc(x.gid)}">Fix ${esc(gName(x.gid))}'s card</button>`).join('')}` : ''}<button class="btn primary block" style="margin-top:12px" data-act="closeSheet">Done</button>`; }
  let h = `<h3>${test ? 'Test a card' : B ? 'Upload cards' : sh.stored ? 'Check card' : 'Upload card'}</h3><p class="sub">${gid ? esc(gName(gid)) + ' · ' : ''}${esc(c.name)} · Round ${round}</p>`;
  if (B) h += `<div class="bulkbar"><span>Card ${B.i + 1} of ${B.items.length}</span><button class="textbtn" data-act="bulkSkip">Skip this one</button></div>`;
  if (B && sh.phase === 'who') { const it = B.items[B.i]; const gs = sortedGolfers();
    return h + (sh.thumbs && sh.thumbs.length ? `<img class="photo-full" style="margin-bottom:12px" src="${esc(sh.thumbs[0])}" alt="Photo of the card">` : '') + `<p class="${it.err ? 'errbox' : 'hint'}">${it.err ? esc(it.err) + ' ' : ''}${it.f && it.f.name ? `The name on the card reads <b>${esc(it.f.name)}</b>, which isn't on the golfer list. ` : ''}Whose card is this?</p><label class="field"><span>Golfer</span><select id="bulk-g">${gs.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></label><button class="btn primary block" data-act="bulkWho">That's them</button>`; }
  if (test) h += `<p class="notebox"><b>Test only.</b> Nothing is saved and no leaderboards change.${sh.phase === 'compare' || sh.phase === 'manual' ? ' Tap a round to check the same card against it.' : ''}</p>`;
  if (test && (sh.phase === 'compare' || sh.phase === 'manual')) h += `<div class="bsel rtabs" style="margin-bottom:12px">${compRounds(c).map(r => `<button data-act="uploadRound" data-v="${r.n}" aria-pressed="${r.n === round}">R${r.n}<small>${esc(shortRange(r))}</small></button>`).join('')}</div>`;
  const big = sh.phase === 'manual' || sh.phase === 'pick';
  if (sh.thumbs && sh.thumbs.length) h += big ? `<img class="photo-full zoomable" style="margin-bottom:12px" src="${esc(sh.thumbs[0])}" alt="Photo of the card">` : `<button class="photo-mid" data-act="zoomPhoto" aria-label="Zoom in on the photo"><img src="${esc(sh.thumbs[0])}" alt="Photo of the card"><span>Tap to zoom</span></button>`;
  if (sh.phase === 'reading') return h + readingHtml(sh);
  if (sh.phase === 'saving') return h + `<div class="reading"><span class="pulse"></span><p><b>Saving…</b></p></div>`;
  if (sh.phase === 'done') { const sc = scoreCard(c, round, gid); const ok = cardCounts(c.id, round, gid);
    return h + `<p class="notebox"><b>${sh.mode === 'fix' ? 'Photo saved.' : sh.stored ? 'Checked.' : 'Checked, and the photo is saved with the card.'}</b> ${ok ? `${esc(fn)}'s card counts.` : !sc.complete ? "The card isn't complete yet, so it doesn't count." : !sc.marked ? "It isn't ticked as signed, so it doesn't count yet. Open the card to add the marker and tick it." : ''}</p><button class="btn block" data-act="closeSheet">Done</button>`; }
  const enteredTable = sc => `<table class="uptable"><thead><tr><th>Hole</th><th>Par</th><th>Entered</th><th>Pts</th></tr></thead><tbody>${sc.rows.map(r => `<tr><td>${r.h}</td><td>${r.par}</td><td>${test ? (r.g === undefined ? '–' : esc(String(r.g))) : editCell(sh, r)}</td><td>${r.pts == null ? '–' : r.pts}</td></tr>`).join('')}</tbody></table>`;
  if (sh.phase === 'manual') { const sc = editedCard(sh);
    h += `<p class="errbox">${esc(sh.err || '')} Check the photo against what ${esc(fn)} entered.</p>${sh.errDetail ? `<p class="hint" style="margin:-4px 0 12px;word-break:break-word">Details: ${esc(sh.errDetail)}</p>` : ''}`;
    if (sc.filled) h += `<p class="hint">Entered: ${esc(cardValueText(sc))} ${esc(unitFor(sc.rc.format) || '')} · ${sc.gross} strokes. Points use the app's handicap (${fmtHi(cardHi(sc.card, g))}, ${sc.total} shots).</p>` + enteredTable(sc);
    else h += `<p class="hint">${esc(fn)} hasn't entered any scores. Save the photo, then open the card and type them in.</p>`;
    return h + (test ? `<button class="btn block" style="margin-top:12px" data-act="closeSheet">Done</button>` : `<div class="confirm-actions" style="margin-top:12px">${sc.filled ? `<button class="btn primary" data-act="uploadDo" data-m="check">${hasEdits(sh) ? 'Save changes, mark checked' : 'Looks right, mark checked'}</button>` : ''}<button class="btn" data-act="uploadDo" data-m="fix">Save photo, fix scores</button></div>`) + (B ? '' : `<button class="textbtn" style="margin-top:8px" data-act="uploadRetry">Try reading it again</button>`); }
  if (sh.phase === 'pick') return h + `<p class="hint" style="margin-bottom:10px">Which golfer on this card is ${esc(gName(gid))}?</p><div class="srcpick" style="flex-direction:column">${sh.found.map((f, i) => `<button class="btn" data-act="uploadPickRow" data-i="${i}">${esc(f.name || 'Unnamed')}${f.gid && f.gid !== gid ? ` (${esc(gName(f.gid))})` : ''}</button>`).join('')}</div><button class="textbtn" style="margin-top:8px" data-act="uploadManual">None of these</button>`;
  // compare
  const X = uploadCompare(sh); sh.diff = X.diff; const u = unitFor(X.entered.rc.format) || ''; const stab = X.entered.rc.format === 'stableford';
  const mark = (r, i) => { const rr = X.read.rows[i]; const d = X.diff.includes(r.h); const q = X.f.unclear.includes(r.h);
    const cardVal = `${rr.g === undefined ? '–' : esc(String(rr.g))}${q ? '<span class="q" title="Hard to read">?</span>' : ''}`;
    return `<tr class="${d ? 'differ' : q ? 'unclear' : ''}"><td>${r.h}</td><td>${r.par}</td><td>${!test && d && rr.g !== undefined ? `<button class="uptake" data-act="upTake" data-h="${r.h}" data-v="${esc(String(rr.g))}" title="Use the card's score">${cardVal}</button>` : cardVal}</td><td>${test ? (r.g === undefined ? '–' : esc(String(r.g))) : editCell(sh, r)}</td><td>${(d || X.nothing ? rr : r).pts == null ? '–' : (d || X.nothing ? rr : r).pts}</td></tr>`; };
  h += `<div class="upsum"><div><span class="label">On the card</span><b>${X.read.gross} strokes${stab ? ` · ${X.read.pts} pts` : ''}</b></div><div><span class="label">${esc(fn)} entered</span><b>${X.nothing ? 'Nothing yet' : `${X.entered.gross} strokes${stab ? ` · ${X.entered.pts} pts` : ''}`}</b></div></div>`;
  h += `<p class="hint">Points use ${esc(fn)}'s handicap in the app (${fmtHi(cardHi(X.card, X.g))}, ${X.entered.total} shots). Any handicap or points written on the card are ignored.</p>`;
  if (X.extra.length) h += `<p class="errbox"><b>The card has ${holesText(X.extra)}, which ${X.extra.length === 1 ? "isn't" : "aren't"} part of round ${round}.</b> This round is set to holes ${esc(rangeText(X.entered.rc.holes))}. If that's wrong, change the round's holes in the month's settings.</p>`;
  const notIn = !test && X.nothing && !entryOf(c.id, gid) && !twosOf(c.id, round, gid);
  if (notIn) return h + `<p class="errbox">${esc(gName(gid))} isn't entered in ${esc(c.name)}. Add them under the month's entries first, then upload this card again.</p>` + (sh.bulk ? `<button class="btn block" style="margin-top:12px" data-act="bulkSkip">Skip this one</button>` : `<button class="btn block" style="margin-top:12px" data-act="closeSheet">Close</button>`);
  // Everything that doesn't line up, listed for the organiser to look at. Nothing is changed until they choose.
  const val = x => x === undefined || x === null ? 'blank' : String(x);
  const issues = [];
  if (!X.nothing) X.diff.forEach(hh => { const i = X.entered.rows.findIndex(r => r.h === hh); issues.push(`<b>Hole ${hh}:</b> card says ${esc(val(X.read.rows[i].g))}, ${esc(fn)} entered ${esc(val(X.entered.rows[i].g))}`); });
  const unclearIn = X.f.unclear.filter(hh => X.entered.rc.holes.includes(hh) && !X.diff.includes(hh));
  if (unclearIn.length) issues.push(`<b>Hard to read:</b> ${holesText(unclearIn)} on the photo. Have a look to be sure.`);
  // The marker must match: a different name, or none read off the card, has to be sorted before the card can be marked checked.
  const M = markerCheck(sh, X); const yes = (act, v, label, primary) => `<button class="btn small ${primary ? 'primary' : ''}" data-act="${act}" data-v="${v}">${label}</button>`;
  const undo = act => `<button class="textbtn" data-act="${act}" data-v="">Undo</button>`;
  if (M.sig) issues.push(sh.sigRes ? `<span class="res">✓ <b>Signed:</b> you checked the photo.</span> ${undo('upSig')}` : `<b>No marker signature</b> was found on the card. Zoom in on the photo to check.<span class="ibtns">${yes('upSig', '1', "It's signed")}</span>`);
  if (M.kind === 'differ') issues.push(sh.mRes === 'card' ? `<span class="res">✓ <b>Marker:</b> changing it to "${esc(M.onCard)}", as on the card.</span> ${undo('upMarker')}` : sh.mRes === 'same' ? `<span class="res">✓ <b>Marker:</b> you confirmed "${esc(M.onCard)}" is ${esc(M.entered)}.</span> ${undo('upMarker')}`
    : `<b>Marker doesn't match:</b> the card reads "${esc(M.onCard)}", ${esc(fn)} entered "${esc(M.entered)}".<span class="ibtns">${yes('upMarker', 'card', 'Use the name on the card')}${yes('upMarker', 'same', 'Same person')}</span>`);
  if (M.kind === 'unread') issues.push(sh.mRes ? `<span class="res">✓ <b>Marker:</b> you confirmed the card says ${esc(M.entered)}.</span> ${undo('upMarker')}` : `<b>Marker's name not read</b> on the card. Zoom in to check it says "${esc(M.entered)}".<span class="ibtns">${yes('upMarker', 'same', `It says ${esc(firstName(M.entered) || M.entered)}`)}</span>`);
  if (X.nothing) h += `<p class="notebox">${esc(fn)} hasn't entered scores for round ${round}.${test ? " Here's what this card would score." : " Add the card's scores to their card?"}</p>`;
  const open = issues.filter(x => !x.startsWith('<span class="res">')).length;
  if (issues.length) h += `<div class="issues ${open ? '' : 'done'}" role="status"><b class="ih">${open ? `${open} thing${open === 1 ? '' : 's'} to check` : 'All sorted'}</b><ul>${issues.map(x => `<li>${x}</li>`).join('')}</ul><small>Highlighted below. Nothing changes until you choose.</small></div>`;
  else if (!X.nothing) h += `<p class="notebox ok"><b>Nothing to check.</b> Every hole matches what ${esc(fn)} entered, and the card is signed.</p>`;
  if (!test) h += `<p class="hint">Tap any score under <b>Entered</b> to change it${X.diff.length ? ", or tap the card's figure on a hole that differs to use it" : ''}. Tap the photo to zoom in.</p>`;
  h += `<table class="uptable"><thead><tr><th>Hole</th><th>Par</th><th>Card</th><th>Entered</th><th>Pts</th></tr></thead><tbody>${X.entered.rows.map(mark).join('')}</tbody></table>`;
  if (test) return h + `<button class="btn block" style="margin-top:12px" data-act="closeSheet">Done</button>`;
  const blk = M.blocked ? 'disabled' : '';
  if (M.blocked) h += `<p class="errbox" style="margin-top:12px"><b>Sort the marker first.</b> ${M.sig && !sh.sigRes ? 'Check the signature' : 'Check the marker'} above before marking this card checked.</p>`;
  h += hasEdits(sh) ? `<div class="confirm-actions" style="margin-top:12px"><button class="btn" data-act="upUndo">Undo my changes</button><button class="btn primary" data-act="uploadDo" data-m="check" ${blk}>Save changes, mark checked</button></div>`
    : X.nothing ? `<div class="confirm-actions" style="margin-top:12px"><button class="btn" data-act="closeSheet">Cancel</button><button class="btn primary" data-act="uploadDo" data-m="useCard" ${blk}>Add the card's scores</button></div>`
    : !X.diff.length ? `<button class="btn primary block" style="margin-top:12px" data-act="uploadDo" data-m="check" ${blk}>Mark checked</button>`
    : `<div class="confirm-actions" style="margin-top:12px"><button class="btn" data-act="uploadDo" data-m="check" ${blk}>Keep what ${esc(fn)} entered</button><button class="btn" data-act="uploadDo" data-m="useCard" ${blk}>Use the card's scores</button></div><p class="hint" style="margin-top:8px">Pts shows the card's points on holes that differ.</p>`;
  return h + `<button class="textbtn" style="margin-top:8px" data-act="uploadDo" data-m="fix">Save the photo and fix the card myself</button>`;
}
/* Photo zoom: full screen, pinch or + / − to zoom, drag to move, double-tap to jump in, ⟳ to turn a sideways photo. */
function closeZoom(){ const z = document.getElementById('zoomer'); if (z) z.remove(); document.removeEventListener('keydown', zoomKey); }
function zoomKey(e){ if (e.key === 'Escape') closeZoom(); }
function openZoom(src){
  closeZoom(); const z = document.createElement('div'); z.id = 'zoomer'; z.setAttribute('role', 'dialog'); z.setAttribute('aria-label', 'Photo of the card, zoomed');
  z.innerHTML = `<div class="zarea"><img alt="Photo of the card" draggable="false"></div><div class="zbar"><button data-z="out" aria-label="Zoom out">−</button><span class="zlev">100%</span><button data-z="in" aria-label="Zoom in">+</button><button data-z="rot" aria-label="Turn the photo">⟳</button><button data-z="x" class="zx">Close</button></div>`;
  document.body.appendChild(z); document.addEventListener('keydown', zoomKey);
  const area = z.querySelector('.zarea'), img = z.querySelector('img'), lev = z.querySelector('.zlev'); let scale = 1;
  const set = (ns, cx, cy) => { ns = Math.max(1, Math.min(6, ns)); const r = area.getBoundingClientRect(); cx = cx == null ? r.width / 2 : cx - r.left; cy = cy == null ? r.height / 2 : cy - r.top;
    const fx = (area.scrollLeft + cx) / (img.offsetWidth || 1), fy = (area.scrollTop + cy) / (img.offsetHeight || 1); scale = ns; img.style.width = (scale * 100) + '%';
    area.scrollLeft = fx * img.offsetWidth - cx; area.scrollTop = fy * img.offsetHeight - cy; lev.textContent = Math.round(scale * 100) + '%'; };
  img.onload = () => set(scale); img.src = src;
  z.addEventListener('click', e => { const b = e.target.closest('[data-z]'); if (!b) return; const k = b.dataset.z;
    if (k === 'x') closeZoom(); else if (k === 'in') set(scale * 1.5); else if (k === 'out') set(scale / 1.5);
    else if (k === 'rot') { const cv = document.createElement('canvas'); cv.width = img.naturalHeight; cv.height = img.naturalWidth; const x = cv.getContext('2d'); x.translate(cv.width, 0); x.rotate(Math.PI / 2); x.drawImage(img, 0, 0); img.src = cv.toDataURL('image/jpeg', 0.9); } });
  img.addEventListener('dblclick', e => set(scale > 1.2 ? 1 : 2.5, e.clientX, e.clientY));
  let pinch = null;
  area.addEventListener('touchstart', e => { if (e.touches.length === 2) { const [a, b] = e.touches; pinch = {d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), s: scale}; } }, {passive: true});
  area.addEventListener('touchmove', e => { if (!pinch || e.touches.length !== 2) return; e.preventDefault(); const [a, b] = e.touches;
    set(pinch.s * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / (pinch.d || 1), (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2); }, {passive: false});
  area.addEventListener('touchend', e => { if (e.touches.length < 2) pinch = null; });
}
function dataUrlFile(url, name){ const [head, b64] = String(url).split(','); const bin = atob(b64); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const f = new File([u8], name, {type: (head.match(/data:([^;]+)/) || [])[1] || 'image/jpeg', lastModified: Date.now()}); f._mem = true; return f; }
// The saved photo of a card, fetched once (the organiser may not have it loaded yet).
// The saved photo of a card: the photo, null when the server says there isn't one, or false when we couldn't tell
// (slow signal). A "not there" answer from this phone's saved copy isn't believed: the photo may just not have loaded yet.
function loadPhoto(p){ if (D.photos[p] && D.photos[p].img) return Promise.resolve(D.photos[p]);
  return new Promise(res => { let done = false, un = null; const fin = v => { if (done) return; done = true; try { un && un(); } catch (_) {} res(v); };
    try { un = be.watch(p, (d, meta) => { if (!d && meta && meta.fromCache) return; const v = d ? d.data : null; if (v) D.photos[p] = v; fin(v); }, () => fin(false)); } catch (_) { fin(false); } setTimeout(() => fin(D.photos[p] && D.photos[p].img ? D.photos[p] : false), 25000); }); }
async function confirmUpload(mode){
  const sh = S.sheet; if (!sh || sh.type !== 'upload' || !S.isAdmin || sh.ctx.test) return; const {cid, round, gid} = sh.ctx; const back = sh.phase;
  const f = sh.found && sh.pick != null ? sh.found[sh.pick] : null;
  let M = null; if (f && mode !== 'fix') { M = markerCheck(sh, {f, card: cardOf(cid, round, gid)}); if (M.blocked) { toast('Sort the marker first: check the name and signature on the card.'); return; } }
  sh.phase = 'saving'; renderSheet();
  if (!sh.stored && !(await saveCardPhoto(cid, round, gid, sh.file, true))) { sh.phase = back; renderSheet(); return; }
  if (mode !== 'fix') {
    const rh = rcfg(D.comps[cid], round).holes; const fromCard = {}; if (f) rh.forEach(h => { if (f.scores[h] !== undefined) fromCard[h] = f.scores[h]; });
    const base = cardBase(cid, round, gid); const mine = editedScores(sh); const scores = mode === 'useCard' && f ? Object.assign({}, mine, fromCard) : mine;
    const data = Object.assign(base, {scores, updatedAt: Date.now(), updatedBy: S.user.uid, scanned: {at: Date.now(), by: 'organiser', ok: true, scores: JSON.parse(JSON.stringify(scores)), read: f ? f.scores : null, diff: sh.diff || []}});
    if (f && !base.marker && f.marker) data.marker = f.marker; if (f && !base.signed && f.signed && data.marker) data.signed = true;
    if (M && M.kind === 'differ' && sh.mRes === 'card' && M.onCard) data.marker = M.onCard;
    if (M) data.scanned.marker = {onCard: M.onCard || null, entered: M.entered || null, ok: M.kind ? sh.mRes : 'match', signed: M.sig ? 'confirmed' : 'found'};
    const cp = `comps/${cid}/cards/${round}_${gid}`; if (!(await put(cp, data))) { sh.phase = back; renderSheet(); return; } localSet(cp, data);
  }
  if (sh.bulk) { const it = sh.bulk.items[sh.bulk.i]; it.result = mode === 'fix' ? 'fix' : 'done'; sh.bulk.done++; render(); bulkGo(sh, sh.bulk.i + 1); return; }
  sh.mode = mode; sh.phase = 'done'; render(); if (S.sheet === sh) renderSheet();
  if (mode === 'fix') { closeSheetQuiet(); S.card = {cid, round, gid}; S.cardEdit = false; top(); render(); toast(sh.stored ? 'Fix the scores, then tap Check it again to mark it checked.' : 'Photo saved. Fix the scores, then upload it again to mark it checked.'); }
}
// Cards waiting for the organiser to check: complete and signed, in open months, not checked since their last change.
function cardsToCheck(){
  const out = [];
  openComps().forEach(c => Object.values(D.cards).filter(k => k && k.compId === c.id).forEach(card => {
    const r = compRounds(c).find(x => x.n === card.round); if (!r || roundState(r) === 'upcoming') return;
    const sc = scoreCard(c, card.round, card.golferId); if (!sc.complete || !sc.marked || checkedBy(card)) return;
    out.push({c, card, sc, sent: !!card.photoAt});
  }));
  return out.sort((a, b) => (b.sent - a.sent) || (b.card.round - a.card.round) || gName(a.card.golferId).localeCompare(gName(b.card.golferId)));
}
function moneyShortcutsHtml(){
  const c = currentComp(); if (!c) return ''; const chk = entriesFor(c.id).filter(e => payState(e) === 'claimed').length; const un = entriesFor(c.id).filter(e => payState(e) === 'unpaid').length;
  let h = `<section class="setup"><div class="sec-head"><h2>Payments</h2></div><div class="panel"><p class="hint" style="margin-top:0">Tick off payments once you've seen them on Revolut.</p>`;
  h += `<button class="btn block ${chk ? 'primary' : ''}" data-act="payments" data-id="${esc(c.id)}">Entries · ${esc(c.name)}${chk ? ` · ${chk} to confirm` : ''}${un ? ` · ${un} unpaid` : ''}</button>`;
  if (twosOn()) { const L = twosLedger().filter(x => x.c.id === c.id && x.state !== 'upcoming' || (x.c.id === c.id && twosEarly(x.c, x.r.n)));
    L.filter(x => !x.closed || x.toConfirm).slice(-2).forEach(x => { h += `<button class="btn block ${x.toConfirm ? 'primary' : ''}" style="margin-top:8px" data-act="twosOpen" data-cid="${esc(c.id)}" data-round="${x.r.n}">2's club · round ${x.r.n}${x.toConfirm ? ` · ${x.toConfirm} to confirm` : ''} · pot ${euro(x.pot)}</button>`; }); }
  return h + `</div></section>`;
}

/* ---------- Organiser tools: chase list, start a round for someone, prizes to pay, results and season to share ---------- */
const wa = text => 'https://wa.me/?text=' + encodeURIComponent(text);
function chaseData(){
  const c = currentComp(); if (!c) return null; const fee = euro(compFee(c)); const url = appUrl(); const rev = 'revolut.me/' + cfg().revtag;
  const open = compRounds(c).find(r => roundState(r) === 'open'); const groups = [];
  const g = (key, title, why, people, msg, group) => { if (people.length) groups.push({key, title, why, people, msg, group}); };
  if (open) {
    const cards = Object.values(D.cards).filter(k => k && k.compId === c.id && Number(k.round) === open.n && cardStarted(k) && !cardLocked(k) && !roundShut(k) && D.golfers[k.golferId]);
    const scs = cards.map(k => scoreCard(c, open.n, k.golferId));
    g('unfinished', 'Started, not finished', `Round ${open.n} · card not complete or not ticked signed`, scs.filter(x => !x.complete || !x.marked).map(x => x.golfer).sort(byName),
      p => `Hi ${firstName(p.name)}, your round ${open.n} card in the Pot of Gold app isn't finished yet. Enter your scores, add your marker and tick it signed, then send me the card, all by midnight, or it won't count. ${url}`,
      names => `Pot of Gold round ${open.n}: ${names} – your cards aren't finished yet. Enter your scores, add your marker and send me the card by midnight, or it won't count. ${url}`);
    g('unsent', 'Signed, no photo', `Round ${open.n} · photo of the card not uploaded yet`, scs.filter(x => x.complete && x.marked && !x.photoOk).map(x => x.golfer).sort(byName),
      p => `Hi ${firstName(p.name)}, your round ${open.n} card is in, but there's no photo of it yet. Tap Upload a photo of my card in the app before midnight, or it won't count. Thanks!`,
      names => `Pot of Gold round ${open.n}: ${names} – there's no photo of your card yet. Tap Upload a photo of my card in the app before midnight, or it won't count.`);
    if (twosOn()) g('twos', "2's: not paid", `Round ${open.n} · joined the 2's but the ${euro(twosFee())} isn't paid`, twosFor(c.id, open.n).filter(t => twosPayState(t) === 'unpaid').map(t => D.golfers[t.golferId]).filter(Boolean).sort(byName),
      p => `Hi ${firstName(p.name)}, you're down for the 2's this round but the ${euro(twosFee())} isn't paid yet. Pay ${rev} before you tee off (or within 10 minutes of starting), then tap I've paid in the app, or you're not in.`,
      names => `2's club round ${open.n}: ${names} – your ${euro(twosFee())} isn't paid yet. Pay ${rev} before you tee off and tap I've paid in the app, or you're not in.`);
  }
  const L = chaseLists(c); const dr = payDeadlineOn(c) ? payDueRound(c) : null;
  const dueTxt = !dr ? '' : roundState(dr) === 'open' ? ` You can't start round ${dr.n} until it's paid.` : ` It's due by ${payByText(dr)} to play round ${dr.n}.`;
  g('unpaid', 'Entry not paid', `${c.name} · ${fee} entry`, L.unpaid,
    p => `Hi ${firstName(p.name)}, just a reminder your ${fee} entry for ${c.name} isn't paid yet. Pay ${rev}, then tap I've paid in the app.${dueTxt} Thanks!`,
    names => `${c.name}: ${names} – your ${fee} entry isn't paid yet. Pay ${rev}, then tap I've paid in the app.${dueTxt} Thanks!`);
  g('notin', 'Not entered', `${c.name} · still rounds to play`, L.notEntered,
    p => `Hi ${firstName(p.name)}, ${c.name} is on: ${fee} covers all ${compRounds(c).length} rounds and your best ${compBest(c)} count. Enter in the app: ${url}`,
    names => `${c.name} is on: ${fee} covers all ${compRounds(c).length} rounds and your best ${compBest(c)} count. Not in yet: ${names}. Enter in the app: ${url}`);
  return {c, open, groups};
}
function chaseHtml(only){
  const d0 = chaseData(); if (!d0) return ''; const d = only ? Object.assign({}, d0, {groups: d0.groups.filter(g => only.includes(g.key))}) : d0;
  let h = `<section><div class="sec-head"><h2>Chase list</h2></div><div class="panel">`;
  if (!d.groups.length) return h + `<p class="notebox ok" style="margin:0">Nobody to chase. Everyone's entered, paid, finished and sent.</p></div></section>`;
  h += `<p class="hint" style="margin-top:0">Tap <b>Remind</b> to open WhatsApp with a message ready; pick the golfer and send. <b>Remind all</b> writes one message for the group.</p>`;
  d.groups.forEach(gr => {
    h += `<div class="chase"><div class="chase-head"><span><b>${esc(gr.title)} · ${gr.people.length}</b><small>${esc(gr.why)}</small></span><a class="btn small" href="${esc(wa(gr.group(gr.people.map(p => p.name).join(', '))))}" target="_blank" rel="noopener">Remind all</a></div>
      <ul class="grp checklist">${gr.people.map(p => `<li><span class="grp-main"><b>${esc(p.name)}</b></span><a class="btn small" href="${esc(wa(gr.msg(p)))}" target="_blank" rel="noopener">${ICONS.share}Remind</a></li>`).join('')}</ul></div>`;
  });
  return h + `</div></section>`;
}
function startForHtml(){
  const c = currentComp(); const open = c && compRounds(c).find(r => roundState(r) === 'open'); if (!open || c.status !== 'open') return '';
  const gs = sortedGolfers().filter(g => (entryOf(c.id, g.id) || twosOf(c.id, open.n, g.id)) && !cardStarted(cardOf(c.id, open.n, g.id)) && !(cardOf(c.id, open.n, g.id) || {}).scores);
  return `<section><div class="sec-head"><h2>Start a round for someone</h2></div><div class="panel"><p class="hint" style="margin-top:0">For a golfer who texts you "starting now" instead of using the app. It records the time now, exactly as if they'd tapped Start my round. Then upload their card as usual.</p>
    ${gs.length ? `<div class="grid2"><label class="field"><span>Golfer</span><select id="sf-g">${gs.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('')}</select></label><div class="field"><span>Round</span><p style="margin:10px 0 0"><b>Round ${open.n}</b> · ${esc(shortRange(open))}</p></div></div><button class="btn block" data-act="startFor" data-cid="${esc(c.id)}" data-round="${open.n}">Start their round now</button>` : `<p class="notebox" style="margin:0">Everyone entered has already started round ${open.n}.</p>`}</div></section>`;
}
function prizeList(){
  const out = [];
  Object.values(D.comps).filter(c => !c.test).forEach(c => {
    if (c.status === 'final') { const lb = leaderboard(c); lb.ranked.filter(r => (r.prize || 0) > 0).forEach(r => out.push({c, key: 'm_' + r.gid, gid: r.gid, what: `${c.name} · ${ord(r.pos)}`, amt: r.prize, paid: (c.prizesPaid || {})['m_' + r.gid]}));
      if (lb.bestRound) lb.bestRound.winners.filter(w => (w.share || 0) > 0).forEach(w => out.push({c, key: 'm_best_' + w.gid, gid: w.gid, what: `${c.name} · best score (${w.v}, round ${w.round})`, amt: w.share, paid: (c.prizesPaid || {})['m_best_' + w.gid]})); }
  });
  if (twosOn()) twosLedger().filter(x => x.state === 'played').forEach(x => x.winners.filter(w => w.won > 0).forEach(w => out.push({c: x.c, key: `t${x.r.n}_${w.gid}`, gid: w.gid, what: `2's · ${x.c.name} round ${x.r.n} · ${twosDesc(w)}`, amt: w.won, paid: (x.c.prizesPaid || {})[`t${x.r.n}_${w.gid}`]})));
  return out.filter(x => D.golfers[x.gid]).sort((a, b) => (!!a.paid - !!b.paid) || String(b.c.date || '').localeCompare(String(a.c.date || '')));
}
function prizesHtml(){
  const L = prizeList(); const due = L.filter(x => !x.paid), done = L.filter(x => x.paid);
  let h = `<section class="setup"><div class="sec-head"><h2>Prizes to pay</h2></div><div class="panel"><p class="hint" style="margin-top:0">Monthly prizes once a month is finalised, and every 2's win. Tick each one off when you've paid it on Revolut.</p>`;
  if (!L.length) return h + `<p class="notebox" style="margin:0">No prizes yet. They show here once a month is finalised or someone wins the 2's.</p></div></section>`;
  const row = x => `<li><span class="grp-main"><b>${esc(gName(x.gid))} · ${euro(x.amt)}</b><small>${esc(x.what)}${x.paid ? ' · paid ' + esc(whenText(x.paid)) : ''}</small></span><button class="btn small ${x.paid ? '' : 'primary'}" data-act="prizePaid" data-cid="${esc(x.c.id)}" data-k="${esc(x.key)}">${x.paid ? 'Undo' : 'Paid'}</button></li>`;
  h += due.length ? `<ul class="grp checklist">${due.map(row).join('')}</ul>` : `<p class="notebox ok" style="margin:0">All prizes paid.</p>`;
  if (done.length) h += `<details style="margin-top:10px"><summary class="hint">Paid already (${done.length})</summary><ul class="grp checklist" style="margin-top:8px">${done.map(row).join('')}</ul></details>`;
  return h + `</div></section>`;
}
function roundResultsText(c, n){
  const rb = roundBoard(c, n); const rp = roundPoints(c, n); const u = unitFor(rcfg(c, n).format);
  const lines = [`Pot of Gold · ${c.name} · round ${n} results`];
  rb.ranked.slice(0, 10).forEach(sc => lines.push(`${sc.tied ? 'T' : ''}${sc.pos}. ${sc.golfer.name} ${cardValueText(sc)}${u ? ' ' + u : ''} (${rp[sc.gid] || 0} league pts)`));
  if (rb.ranked.length > 10) lines.push(`…and ${rb.ranked.length - 10} more`);
  if (!rb.ranked.length) lines.push('No cards in yet.');
  const x = twosOn() ? twosItem(c.id, n) : null;
  if (x && (x.entrants.length || x.carryIn > 0.004)) lines.push(x.winners.length ? `2's: ${x.winners.map(w => twosWho(w, true)).join(', ')}${x.leftover > 0.004 ? ` · ${euro(x.leftover)} rolls on` : ''}` : `2's: no 2s, ${euro(x.pot)} rolls over to the next round`);
  const lb = leaderboard(c); const lead = lb.ranked && lb.ranked[0];
  if (lead) lines.push(`Month so far: ${lead.golfer ? lead.golfer.name : gName(lead.gid)} leads${rankByLeague(c) && lead.points != null ? ` on ${lead.points} league pts` : ''}`);
  lines.push(appUrl());
  return lines.join('\n');
}
// The round report for WhatsApp: the full round table, the 2's, how the holes played, the month table and what's next.
function roundReportText(c, n){
  const r = compRounds(c).find(x => x.n === n); if (!r) return ''; const rc = rcfg(c, n); const rb = roundBoard(c, n); const rp = roundPoints(c, n);
  const u = unitFor(rc.format); const val = sc => `${cardValueText(sc)}${u ? ' ' + u : ''}`; const winter = rc.holes.join() === WINTER.join();
  const L = [`⛳ *POT OF GOLD · ${c.name}*`, `*Round ${n} results* · ${roundLabel(r)} · ${(FORMATS[rc.format] || {}).short || rc.format} · ${winter ? 'winter holes (1–13 & 18)' : rc.holes.length + ' holes'} · ${rb.ranked.length} card${rb.ranked.length === 1 ? '' : 's'}`, ''];
  if (!rb.ranked.length) L.push('No cards counted this round.');
  else { L.push(`🏆 *Round ${n}*`);
    rb.ranked.forEach((sc, i) => { const nx = rb.ranked[i + 1], pv = rb.ranked[i - 1]; const cb = !sc.tied && ((nx && nx.keys[0] === sc.keys[0]) || (pv && pv.keys[0] === sc.keys[0]));
      L.push(`${sc.tied ? 'T' : ''}${sc.pos}. ${sc.golfer.name} · ${val(sc)}${cb && (!pv || pv.keys[0] !== sc.keys[0]) ? ' (won countback)' : ''}${rp[sc.gid] != null ? ` · ${rp[sc.gid]} league pt${rp[sc.gid] === 1 ? '' : 's'}` : ''}`); }); }
  const x = twosOn() ? twosItem(c.id, n) : null;
  if (x && (x.entrants.length || x.carryIn > 0.004)) { L.push('', `🎯 *2's club* · pot ${euro(x.pot)} · ${x.entrants.length} in`);
    L.push(x.winners.length ? `${x.ace ? 'Hole-in-one! ' : ''}${x.winners.map(w => twosWho(w, true)).join(', ')}${x.leftover > 0.004 ? ` · ${euro(x.leftover)} rolls on` : ''}` : `No 2s, so ${euro(x.pot)} rolls over to ${compRounds(c).some(y => y.n === n + 1) ? `round ${n + 1}` : 'next month'}.`); }
  // How the holes played: average Stableford points on each hole from the counting cards (ladies' and men's alike).
  const cards = rb.ranked.filter(sc => sc.rows.length); if (cards.length >= 3) {
    const hs = rc.holes.map((h, i) => { const pts = cards.map(sc => sc.rows[i] && sc.rows[i].pts).filter(v => v != null); const gross = cards.map(sc => sc.rows[i] && sc.rows[i].g); const men = cards.filter(sc => !sc.golfer || sc.golfer.gender !== 'L');
      return {h, par: men.length ? men[0].rows[i].par : cards[0].rows[i].par, avg: pts.reduce((a, v) => a + v, 0) / (pts.length || 1), blobs: pts.filter(v => v === 0).length, birdies: cards.filter(sc => { const rw = sc.rows[i]; return rw && typeof rw.g === 'number' && rw.g < rw.par; }).length}; });
    const hard = hs.slice().sort((a, b) => a.avg - b.avg || b.blobs - a.blobs)[0], easy = hs.slice().sort((a, b) => b.avg - a.avg || b.birdies - a.birdies)[0];
    const f1 = v => (Math.round(v * 10) / 10).toFixed(1);
    L.push('', `📊 *How the course played*`, `Hardest: the ${ord(hard.h)} (par ${hard.par}) · ${f1(hard.avg)} pts on average${hard.blobs ? ` · ${hard.blobs} blob${hard.blobs === 1 ? '' : 's'}` : ''}`, `Easiest: the ${ord(easy.h)} (par ${easy.par}) · ${f1(easy.avg)} pts on average${easy.birdies ? ` · ${easy.birdies} birdie${easy.birdies === 1 ? '' : 's'}` : ''}`);
    const bird = {}; cards.forEach(sc => sc.rows.forEach(rw => { if (typeof rw.g === 'number' && rw.g < rw.par) bird[sc.gid] = (bird[sc.gid] || 0) + 1; }));
    const nb = Object.values(bird).reduce((a, v) => a + v, 0); const topB = Object.entries(bird).sort((a, b) => b[1] - a[1])[0];
    if (nb) L.push(`Birdies or better: ${nb}${topB && topB[1] > 1 ? ` · most: ${gName(topB[0])} (${topB[1]})` : ''}`);
    const gr = cards.filter(sc => sc.rows.every(rw => typeof rw.g === 'number')).sort((a, b) => a.gross - b.gross)[0]; if (gr) L.push(`Best gross: ${gr.golfer.name} · ${gr.gross} over ${rc.holes.length} holes`); }
  const lb = leaderboard(c); if (lb.ranked.length) { L.push('', `📈 *${c.name} table after round ${n}*`);
    lb.ranked.slice(0, 10).forEach(row => L.push(`${row.tied ? 'T' : ''}${row.pos}. ${row.golfer.name}${rankByLeague(c) && row.points != null ? ` · ${row.points} pt${row.points === 1 ? "" : "s"}` : ` · ${row.total}`}`));
    if (lb.ranked.length > 10) L.push(`…and ${lb.ranked.length - 10} more in the app`); L.push(potLine(c)); }
  const nx = compRounds(c).find(y => y.n === n + 1);
  if (nx) L.push('', `📅 *Next: round ${nx.n}* · ${roundLabel(nx)}${payDeadlineOn(c) ? ` · not paid yet? Pay by ${payByText(nx)}` : ''}${twosOn() ? ` · 2's ${euro(twosFee())} before you tee off` : ''}`);
  else L.push('', `That's the last round of ${c.name}. Final results once the cards are checked.`);
  L.push('', appUrl()); return L.join('\n');
}
function sheetReport(){ const c = D.comps[S.sheet.cid]; if (!c) return null; const t = roundReportText(c, S.sheet.round);
  return `<h3>Round ${S.sheet.round} report</h3><p class="sub">${esc(c.name)} · ready to post on WhatsApp</p><pre class="report">${esc(t)}</pre>
    <div class="confirm-actions"><button class="btn" data-act="reportCopy">Copy</button><a class="btn primary" href="${esc(wa(t))}" target="_blank" rel="noopener">${ICONS.share}WhatsApp</a></div>`; }
function seasonHighlights(season){
  const comps = leagueComps(season); let best = null, wins = {}, twos = {}, played = {};
  comps.forEach(c => compRounds(c).forEach(r => { const rc = rcfg(c, r.n);
    entriesFor(c.id).forEach(e => { const sc = scoreCard(c, r.n, e.golferId); if (!sc.valid) return; played[sc.gid] = (played[sc.gid] || 0) + 1;
      sc.rows.forEach(x => { if (typeof x.g === 'number' && x.g <= 2) twos[sc.gid] = (twos[sc.gid] || 0) + 1; });
      if (rc.format === 'stableford' && rc.holes.length === 18 && (!best || sc.pts > best.pts)) best = {gid: sc.gid, pts: sc.pts, c, n: r.n}; });
    const rb = roundBoard(c, r.n); rb.ranked.filter(sc => sc.pos === 1).forEach(sc => { wins[sc.gid] = (wins[sc.gid] || 0) + 1; }); }));
  const top = m => { const e = Object.entries(m).filter(([g]) => D.golfers[g]).sort((a, b) => b[1] - a[1]); return e.length ? {gid: e[0][0], n: e[0][1], tied: e.filter(x => x[1] === e[0][1]).length} : null; };
  return {best, wins: top(wins), twos: top(twos), played: top(played)};
}
function seasonHtml(season){
  const H = seasonHighlights(season); const items = [];
  if (H.wins) items.push(['Most round wins', `${gName(H.wins.gid)}${H.wins.tied > 1 ? ` and ${H.wins.tied - 1} more` : ''} · ${H.wins.n}`]);
  if (H.best) items.push(['Best 18-hole Stableford', `${gName(H.best.gid)} · ${H.best.pts} pts (${H.best.c.name} R${H.best.n})`]);
  if (H.twos) items.push(['Most 2s', `${gName(H.twos.gid)}${H.twos.tied > 1 ? ` and ${H.twos.tied - 1} more` : ''} · ${H.twos.n}`]);
  if (H.played) items.push(['Most rounds played', `${gName(H.played.gid)}${H.played.tied > 1 ? ` and ${H.played.tied - 1} more` : ''} · ${H.played.n}`]);
  if (!items.length) return '';
  return `<div class="sec-head"><h2>Season highlights</h2></div><dl class="highlights">${items.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl><button class="btn block" style="margin:10px 0 18px" data-act="shareSeason">${ICONS.share}Share the season</button>`;
}
function seasonText(season){
  const rows = league(season); const H = seasonHighlights(season);
  const lines = [`Pot of Gold league · ${season === 'all' ? 'all seasons' : season}`];
  rows.slice(0, 10).forEach(r => lines.push(`${r.pos}. ${gName(r.id)} ${r.pts} pts${r.wins ? ` · ${r.wins} month win${r.wins === 1 ? '' : 's'}` : ''}`));
  if (H.wins) lines.push(`Most round wins: ${gName(H.wins.gid)} (${H.wins.n})`);
  if (H.best) lines.push(`Best round: ${gName(H.best.gid)}, ${H.best.pts} pts`);
  if (H.twos) lines.push(`Most 2s: ${gName(H.twos.gid)} (${H.twos.n})`);
  lines.push(appUrl()); return lines.join('\n');
}
function testCompHtml(){
  const t = testComp();
  let h = `<section><div class="sec-head"><h2>Test a competition</h2></div><div class="panel">`;
  if (!t) return h + `<p class="hint" style="margin-top:0">Try the whole thing yourself before golfers do: a one-round test competition that's open today. Start my round, enter scores, send your card, check it and see the leaderboard. Only organisers see it, and it never counts for the league, handicaps or the 2's.</p><button class="btn primary block" data-act="testStart">Start a test competition</button></div></section>`;
  const r = compRounds(t)[0]; const cards = Object.values(D.cards).filter(k => k.compId === t.id).length;
  return h + `<p class="hint" style="margin-top:0"><b>${esc(t.name)}</b> is running${r ? ` (${esc(roundLabel(r))})` : ''} · ${cards} card${cards === 1 ? '' : 's'}. Only organisers see it, and nothing in it counts.</p>
    <button class="btn primary block" data-act="testPlay">Try it as a golfer</button>
    <div class="entry-tools" style="margin-top:8px"><button class="btn" data-act="openComp" data-id="${esc(t.id)}">Open it</button><button class="btn" data-act="testDelete">Delete it</button></div></div></section>`;
}
function checkCardsHtml(){
  const list = cardsToCheck(); const cur = currentComp(); const u = sc => unitFor(sc.rc.format) || '';
  let h = `<section><div class="sec-head" style="margin-top:0"><h2>Check cards</h2></div><div class="panel">`;
  h += `<p class="hint" style="margin-top:0">Golfers upload a photo of their card with their scores. Tap <b>Check</b> and the app reads the photo and puts it next to what they entered, using the handicap in the app. If someone sends you their card on WhatsApp instead, save the photo and tap <b>Upload card</b>.</p>`;
  const ready = list.filter(x => cardCounts(x.c.id, x.card.round, x.card.golferId)).length;
  h += list.length ? `<ul class="grp checklist">${list.map(x => `<li><span class="grp-main"><b>${esc(gName(x.card.golferId))} · R${x.card.round} · ${esc(cardValueText(x.sc))}${u(x.sc) ? ' ' + esc(u(x.sc)) : ''}</b><small>${x.sent ? 'Photo in ' + esc(whenText(x.card.photoAt)) : photoRequired(x.card) ? 'No photo yet' : 'No photo'}${x.card.scanned && x.card.scanned.by === 'organiser' ? ' · changed since you checked it' : ''}</small></span>${x.sent ? `<button class="btn small primary" data-act="checkStored" data-cid="${esc(x.c.id)}" data-round="${x.card.round}" data-gid="${esc(x.card.golferId)}">Check</button>` : `<button class="btn small" data-act="uploadCard" data-cid="${esc(x.c.id)}" data-round="${x.card.round}" data-gid="${esc(x.card.golferId)}">${ICONS.camera}Upload card</button>`}</li>`).join('')}</ul>${ready ? `<button class="btn block" style="margin-top:10px" data-act="checkAll">✓ Mark ${ready === list.length ? 'all ' : ''}${ready} card${ready === 1 ? '' : 's'} checked</button><p class="hint" style="margin-top:6px">For when you've already checked them against the photos on WhatsApp.${ready < list.length ? " Cards that don't count yet (not sent) stay on the list." : ''}</p>` : ''}` : `<p class="notebox">No cards waiting. Every signed card has been checked.</p>`;
  if (cur) h += uploadToolsHtml(cur);
  return h + `</div></section>`;
}
function uploadToolsHtml(cur){ let h = '';
  { const rs = compRounds(cur); const gs = sortedGolfers(); const now = currentRound(cur);
    if (rs.length && gs.length) h += `<p class="hint" style="margin-top:14px">Upload a card for anyone else, or test one. A test checks the photo against any round, and nothing is saved.</p><div class="grid2"><label class="field"><span>Golfer</span><select id="up-g">${gs.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('')}</select></label><label class="field"><span>Round</span><select id="up-r">${rs.map(r => `<option value="${r.n}" ${r.n === now ? 'selected' : ''}>Round ${r.n} · ${esc(shortRange(r))}</option>`).join('')}</select></label></div><div class="entry-tools"><button class="btn" data-act="uploadFor" data-cid="${esc(cur.id)}">${ICONS.camera}Upload a card</button><button class="btn" data-act="testFor" data-cid="${esc(cur.id)}">Test a card</button></div><button class="btn primary block" style="margin-top:8px" data-act="bulkPick" data-cid="${esc(cur.id)}">${ICONS.camera}Upload several cards</button><p class="hint" style="margin-top:6px">Pick all the round's card photos at once. The app reads them, then takes you through each golfer one at a time.</p>`; }
  return h;
}

function saveCard(cid, round, gid, scores){
  const data = Object.assign(cardBase(cid, round, gid), {scores, updatedAt:Date.now(), updatedBy:S.user.uid});
  const path = `comps/${cid}/cards/${round}_${gid}`; const before = cardCounts(cid, round, gid);
  localSet(path, data); render(); notifyIfDone(cid, round, gid, before);
  // Save the latest version of the card when the timer fires, so a later change (marker, tick) is never overwritten.
  clearTimeout(cardTimers[path]); cardTimers[path] = setTimeout(() => { const cur = D.cards[`${cid}/${round}_${gid}`]; put(path, Object.assign({}, cur || data)); }, 600);
}
async function markPaid(cid, gid, m){
  const e = entryOf(cid, gid); if (!e) return;
  const data = {compId:cid, golferId:gid, paid:!!m, method:m || null, paidAt: m ? new Date().toISOString() : null, createdAt: e.createdAt || Date.now()};
  const path = `comps/${cid}/entries/${gid}`;
  if (await put(path, data)) { localSet(path, data); renderSheet(); render(); toast(m ? `${gName(gid)}: paid (${METHODS[m]})` : `${gName(gid)}: not paid`); }
}
// The app's own address, for messages shared to WhatsApp.
function appUrl(){ return location.origin + location.pathname.replace(/index\.html$/, ''); }
// Opens the phone's share menu (WhatsApp, Messages...). Computers without one go straight to WhatsApp.
/* ---------- Results picture (for WhatsApp) ----------
   A 1080×1350 picture of a round's results: winner, top 5, the 2's, and a QR code to join. Built on a canvas when the
   organiser opens Share round results, so the Share button can hand it to the phone straight away. */
const QR_PATH = 'M4 4h7v1h-7zM13 4h1v1h-1zM15 4h2v1h-2zM19 4h1v1h-1zM21 4h1v1h-1zM25 4h1v1h-1zM28 4h1v1h-1zM30 4h7v1h-7zM4 5h1v1h-1zM10 5h1v1h-1zM12 5h1v1h-1zM16 5h1v1h-1zM19 5h2v1h-2zM22 5h2v1h-2zM25 5h2v1h-2zM30 5h1v1h-1zM36 5h1v1h-1zM4 6h1v1h-1zM6 6h3v1h-3zM10 6h1v1h-1zM13 6h4v1h-4zM19 6h2v1h-2zM23 6h1v1h-1zM25 6h1v1h-1zM27 6h2v1h-2zM30 6h1v1h-1zM32 6h3v1h-3zM36 6h1v1h-1zM4 7h1v1h-1zM6 7h3v1h-3zM10 7h1v1h-1zM12 7h1v1h-1zM14 7h2v1h-2zM18 7h3v1h-3zM22 7h4v1h-4zM27 7h2v1h-2zM30 7h1v1h-1zM32 7h3v1h-3zM36 7h1v1h-1zM4 8h1v1h-1zM6 8h3v1h-3zM10 8h1v1h-1zM12 8h1v1h-1zM16 8h1v1h-1zM18 8h2v1h-2zM21 8h1v1h-1zM27 8h1v1h-1zM30 8h1v1h-1zM32 8h3v1h-3zM36 8h1v1h-1zM4 9h1v1h-1zM10 9h1v1h-1zM14 9h2v1h-2zM17 9h1v1h-1zM20 9h2v1h-2zM23 9h1v1h-1zM26 9h2v1h-2zM30 9h1v1h-1zM36 9h1v1h-1zM4 10h7v1h-7zM12 10h1v1h-1zM14 10h1v1h-1zM16 10h1v1h-1zM18 10h1v1h-1zM20 10h1v1h-1zM22 10h1v1h-1zM24 10h1v1h-1zM26 10h1v1h-1zM28 10h1v1h-1zM30 10h7v1h-7zM12 11h2v1h-2zM15 11h2v1h-2zM22 11h1v1h-1zM5 12h1v1h-1zM7 12h4v1h-4zM12 12h4v1h-4zM20 12h2v1h-2zM26 12h5v1h-5zM32 12h2v1h-2zM35 12h1v1h-1zM5 13h1v1h-1zM7 13h1v1h-1zM9 13h1v1h-1zM12 13h1v1h-1zM15 13h1v1h-1zM18 13h1v1h-1zM21 13h3v1h-3zM25 13h1v1h-1zM27 13h1v1h-1zM32 13h3v1h-3zM6 14h2v1h-2zM10 14h1v1h-1zM13 14h3v1h-3zM19 14h2v1h-2zM26 14h4v1h-4zM32 14h3v1h-3zM36 14h1v1h-1zM6 15h3v1h-3zM12 15h2v1h-2zM15 15h1v1h-1zM17 15h1v1h-1zM22 15h3v1h-3zM27 15h1v1h-1zM29 15h3v1h-3zM34 15h1v1h-1zM36 15h1v1h-1zM8 16h1v1h-1zM10 16h1v1h-1zM12 16h2v1h-2zM15 16h4v1h-4zM21 16h1v1h-1zM23 16h1v1h-1zM28 16h1v1h-1zM30 16h2v1h-2zM35 16h2v1h-2zM4 17h2v1h-2zM7 17h1v1h-1zM9 17h1v1h-1zM12 17h3v1h-3zM16 17h4v1h-4zM21 17h4v1h-4zM27 17h2v1h-2zM31 17h1v1h-1zM33 17h1v1h-1zM4 18h1v1h-1zM7 18h1v1h-1zM9 18h3v1h-3zM14 18h1v1h-1zM16 18h1v1h-1zM18 18h2v1h-2zM23 18h2v1h-2zM26 18h1v1h-1zM28 18h1v1h-1zM30 18h3v1h-3zM5 19h3v1h-3zM12 19h1v1h-1zM14 19h1v1h-1zM17 19h1v1h-1zM21 19h2v1h-2zM24 19h1v1h-1zM26 19h2v1h-2zM29 19h1v1h-1zM32 19h3v1h-3zM36 19h1v1h-1zM4 20h1v1h-1zM6 20h2v1h-2zM10 20h2v1h-2zM16 20h1v1h-1zM18 20h4v1h-4zM24 20h1v1h-1zM27 20h7v1h-7zM4 21h1v1h-1zM7 21h1v1h-1zM11 21h1v1h-1zM13 21h1v1h-1zM19 21h1v1h-1zM21 21h6v1h-6zM29 21h2v1h-2zM32 21h1v1h-1zM34 21h1v1h-1zM36 21h1v1h-1zM4 22h1v1h-1zM6 22h1v1h-1zM8 22h1v1h-1zM10 22h1v1h-1zM13 22h2v1h-2zM21 22h5v1h-5zM27 22h1v1h-1zM30 22h2v1h-2zM33 22h2v1h-2zM36 22h1v1h-1zM4 23h1v1h-1zM6 23h2v1h-2zM12 23h1v1h-1zM14 23h2v1h-2zM17 23h2v1h-2zM22 23h1v1h-1zM29 23h2v1h-2zM32 23h3v1h-3zM36 23h1v1h-1zM5 24h1v1h-1zM7 24h1v1h-1zM10 24h2v1h-2zM13 24h1v1h-1zM15 24h3v1h-3zM19 24h2v1h-2zM22 24h1v1h-1zM28 24h2v1h-2zM32 24h2v1h-2zM4 25h2v1h-2zM8 25h1v1h-1zM11 25h2v1h-2zM15 25h1v1h-1zM17 25h3v1h-3zM21 25h1v1h-1zM25 25h3v1h-3zM31 25h2v1h-2zM4 26h1v1h-1zM6 26h2v1h-2zM10 26h1v1h-1zM16 26h2v1h-2zM19 26h3v1h-3zM23 26h5v1h-5zM30 26h1v1h-1zM32 26h1v1h-1zM34 26h3v1h-3zM4 27h1v1h-1zM7 27h2v1h-2zM12 27h1v1h-1zM14 27h4v1h-4zM20 27h1v1h-1zM23 27h2v1h-2zM31 27h1v1h-1zM34 27h2v1h-2zM4 28h3v1h-3zM8 28h1v1h-1zM10 28h3v1h-3zM14 28h1v1h-1zM16 28h2v1h-2zM20 28h1v1h-1zM24 28h1v1h-1zM28 28h6v1h-6zM35 28h1v1h-1zM12 29h1v1h-1zM17 29h6v1h-6zM24 29h1v1h-1zM27 29h2v1h-2zM32 29h1v1h-1zM34 29h1v1h-1zM4 30h7v1h-7zM13 30h6v1h-6zM22 30h4v1h-4zM27 30h2v1h-2zM30 30h1v1h-1zM32 30h1v1h-1zM34 30h1v1h-1zM4 31h1v1h-1zM10 31h1v1h-1zM12 31h1v1h-1zM15 31h1v1h-1zM20 31h1v1h-1zM22 31h1v1h-1zM24 31h1v1h-1zM26 31h3v1h-3zM32 31h3v1h-3zM36 31h1v1h-1zM4 32h1v1h-1zM6 32h3v1h-3zM10 32h1v1h-1zM12 32h3v1h-3zM16 32h1v1h-1zM18 32h2v1h-2zM22 32h3v1h-3zM27 32h6v1h-6zM4 33h1v1h-1zM6 33h3v1h-3zM10 33h1v1h-1zM12 33h1v1h-1zM15 33h1v1h-1zM18 33h1v1h-1zM21 33h1v1h-1zM26 33h1v1h-1zM28 33h2v1h-2zM31 33h1v1h-1zM36 33h1v1h-1zM4 34h1v1h-1zM6 34h3v1h-3zM10 34h1v1h-1zM13 34h3v1h-3zM17 34h4v1h-4zM23 34h1v1h-1zM25 34h5v1h-5zM31 34h2v1h-2zM35 34h2v1h-2zM4 35h1v1h-1zM10 35h1v1h-1zM12 35h4v1h-4zM17 35h1v1h-1zM21 35h2v1h-2zM26 35h1v1h-1zM31 35h2v1h-2zM34 35h3v1h-3zM4 36h7v1h-7zM13 36h1v1h-1zM17 36h1v1h-1zM20 36h1v1h-1zM27 36h2v1h-2zM31 36h2v1h-2z'; // 41×41 grid, opens https://paulk82-ai.github.io/Pot-of-Gold/
async function resultsPic(c, n){
  try { await Promise.all(['800 60px Archivo', '600 30px Archivo', '400 30px Archivo'].map(f => document.fonts.load(f))); } catch (_) {}
  const W = 1080, H = 1350; const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d');
  const C = {band:'#123A25', deep:'#09220F', ink:'#12231A', paper:'#F1F5F0', gold:'#E8B84A', goldDark:'#8A6206', mute:'#A3BFAD', line:'#2A5340', soft:'#E3ECE4'};
  const font = (w, size, cond) => { x.font = `${w} ${size}px Archivo, "Arial Narrow", Arial, sans-serif`; try { x.fontStretch = cond ? 'condensed' : 'normal'; } catch (_) {} };
  const fit = (t, w, size, max, cond) => { let s2 = size; font(w, s2, cond); while (x.measureText(t).width > max && s2 > 18) { s2 -= 2; font(w, s2, cond); } return s2; };
  const rr = (X, Y, w, h, r, fill) => { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); x.fillStyle = fill; x.fill(); };
  const wrap = (t, X, Y, max, lh) => { const words = t.split(' '); let line = ''; let y = Y; words.forEach(w => { const test = line ? line + ' ' + w : w; if (x.measureText(test).width > max && line) { x.fillText(line, X, y); line = w; y += lh; } else line = test; }); if (line) x.fillText(line, X, y); return y; };
  const rb = roundBoard(c, n); const rc = rcfg(c, n); const u = unitFor(rc.format) || ''; const L = 68;
  x.fillStyle = C.band; x.fillRect(0, 0, W, H); x.textBaseline = 'alphabetic';
  try { const coin = await new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = 'icons/coin.svg'; }); x.drawImage(coin, W - L - 92, 26, 92, 92); } catch (_) {}
  font(700, 26); x.fillStyle = C.gold; x.fillText('POT OF GOLD · RATHSALLAGH', L, 96);
  fit(`ROUND ${n} RESULTS`, 800, 124, W - 2 * L, true); x.fillStyle = '#FFFFFF'; x.fillText(`ROUND ${n} RESULTS`, L, 214);
  font(400, 30); x.fillStyle = C.mute; x.fillText(`${c.name} · ${rc.holes.length} holes · ${rb.ranked.length} card${rb.ranked.length === 1 ? '' : 's'} in`, L, 266);
  const top = rb.ranked[0]; let y = 310;
  if (top) {
    rr(L, y, W - 2 * L, 180, 24, C.paper);
    font(700, 24); x.fillStyle = C.goldDark; x.fillText(top.tied ? 'JOINT WINNERS' : 'WINNER', L + 36, y + 56);
    const names = rb.ranked.filter(r => r.pos === 1).map(r => r.golfer.name.toUpperCase()).join(' & ');
    fit(names, 800, 76, W - 2 * L - 300, true); x.fillStyle = C.ink; x.fillText(names, L + 36, y + 138);
    font(800, 120, true); x.textAlign = 'right'; x.fillText(cardValueText(top), W - L - 36, y + 130);
    font(400, 26); x.fillStyle = '#45574B'; x.fillText(u || 'score', W - L - 36, y + 164); x.textAlign = 'left';
    y += 220;
  }
  const rest = rb.ranked.filter(r => r.pos > 1).slice(0, 4); const colW = (W - 2 * L - 48) / 2;
  rest.forEach((r, i) => { const col = i < 2 ? 0 : 1; const row = i % 2; const X = L + col * (colW + 48); const Y = y + row * 76;
    font(800, 48, true); x.fillStyle = C.gold; x.fillText(`${r.tied ? 'T' : ''}${r.pos}`, X, Y + 50);
    const nm = r.golfer.name; fit(nm, 600, 32, colW - 150); x.fillStyle = '#FFFFFF'; x.fillText(nm, X + 70, Y + 46);
    font(700, 32); x.textAlign = 'right'; x.fillText(cardValueText(r), X + colW, Y + 46); x.textAlign = 'left';
    if (row === 0 && rest.length > (col === 0 ? 1 : 3)) { x.fillStyle = C.line; x.fillRect(X, Y + 72, colW, 2); } });
  if (rest.length) y += (rest.length > 1 ? 2 : 1) * 76 + 24;
  const tw = twosOn() ? twosItem(c.id, n) : null;
  if (tw && (tw.entrants.length || tw.carryIn > 0.004)) {
    const t = tw.winners.length ? `2's Club: ${euro(tw.winners[0].won)} each to ${tw.winners.map(w => gName(w.gid)).join(', ').replace(/, ([^,]*)$/, ' and $1')}` : `2's Club: no 2s, so ${euro(tw.pot)} rolls on to the next round`;
    x.strokeStyle = C.line; x.lineWidth = 2; x.beginPath(); x.roundRect ? x.roundRect(L, y, W - 2 * L, 120, 20) : x.rect(L, y, W - 2 * L, 120); x.stroke();
    x.fillStyle = C.gold; x.beginPath(); x.arc(L + 66, y + 60, 36, 0, Math.PI * 2); x.fill();
    font(800, 52, true); x.fillStyle = C.ink; x.textAlign = 'center'; x.fillText('2', L + 66, y + 78); x.textAlign = 'left';
    font(600, 30); x.fillStyle = C.soft; const end = wrap(t, L + 124, y + 52, W - 2 * L - 160, 40); if (end > y + 100) {}
    y += 150;
  }
  const lbm = leaderboard(c); const lead = lbm.ranked[0]; const nx = compRounds(c).find(r => r.n > n);
  if (lead && compRounds(c).length > 1) {
    const yy = Math.max(y + 20, H - 330); x.fillStyle = C.line; x.fillRect(L, yy - 52, W - 2 * L, 2);
    font(700, 24); x.fillStyle = C.mute; x.fillText('THE MONTH SO FAR', L, yy);
    const leaders = lbm.ranked.filter(r => r.pos === 1).map(r => r.golfer.name).join(' & ');
    font(600, 34); x.fillStyle = '#FFFFFF'; wrap(`${leaders} lead${lbm.ranked.filter(r => r.pos === 1).length > 1 ? '' : 's'} on ${rankByLeague(c) ? lead.points + ' league pts' : monthText(lead, c) + (monthUnit(c) ? ' ' + monthUnit(c) : '')}${nx ? ` · round ${nx.n} is next` : ''}`, L, yy + 48, W - 2 * L, 42);
  }
  x.fillStyle = C.deep; x.fillRect(0, H - 220, W, 220);
  rr(L, H - 190, 160, 160, 14, '#FFFFFF'); x.save(); x.translate(L + 4, H - 186); x.scale(152 / 41, 152 / 41); x.fillStyle = C.ink; x.fill(new Path2D(QR_PATH)); x.restore();
  fit('NOT IN YET? SCAN TO JOIN', 800, 60, W - L - 270, true); x.fillStyle = C.gold; x.fillText('NOT IN YET? SCAN TO JOIN', L + 196, H - 120);
  font(400, 28); x.fillStyle = C.soft; x.fillText(`${euro(compFee(c))} a month · best ${compBest(c)} of ${compRounds(c).length} rounds count`, L + 196, H - 70);
  const blob = await new Promise(res => cv.toBlob(res, 'image/png'));
  return new File([blob], `pot-of-gold-round-${n}-results.png`, {type:'image/png'});
}
function sheetResultsPic(){
  const sh = S.sheet; const c = D.comps[sh.cid]; if (!c) return null;
  let h = `<h3>Share round ${sh.round} results</h3><p class="sub">${esc(c.name)} · a picture for the WhatsApp group, with a QR code to join</p>`;
  if (!sh.url) return h + `<p class="hint">Making the picture…</p>`;
  h += `<img class="respic" src="${esc(sh.url)}" alt="Round ${sh.round} results picture">`;
  h += `<button class="btn primary block big" data-act="sharePic">${ICONS.share}Share the picture</button>`;
  h += `<a class="btn block" style="margin-top:8px" href="${esc(sh.url)}" download="${esc(sh.file.name)}">Save the picture</a>`;
  h += `<button class="textbtn" style="margin-top:10px" data-act="shareRoundText" data-cid="${esc(sh.cid)}" data-round="${sh.round}">Share as text instead</button>`;
  return h;
}
function shareText(text){
  if (navigator.share) { navigator.share({text}).catch(() => {}); return; }
  window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
}
const ACT = {
  chatSend(){
    const ta = $('#chat-text'); if (!ta || !S.user) return; const text = ta.value.replace(/\s+$/, '').replace(/^\s+/, '').slice(0, 1000); if (!text) return;
    const ann = !!(S.isAdmin && S.chatAnn);
    const m = {text, by: S.myGid ? gName(S.myGid) : (S.user.name || 'Organiser'), uid: S.user.uid, at: Date.now(), kind: ann ? 'announce' : 'chat'}; if (S.myGid) m.gid = S.myGid;
    ta.value = ''; S.chatDraft = ''; chatGrow(ta); S.chatSel = null; S.chatArm = null;
    if (ann) { S.chatAnn = false; const c = $('#chatComposer'), cb = $('#chat-ann'); if (c) c.classList.remove('ann'); if (cb) cb.checked = false; toast("Announcement sent. Phones buzz within 15 minutes."); }
    put('messages/' + be.newId(), m).then(ok => { if (!ok) { S.chatDraft = text; const t2 = $('#chat-text'); if (t2 && !t2.value) { t2.value = text; chatGrow(t2); } } });
    ta.focus();
  },
  chatSel(el){ const id = el.dataset.id; S.chatSel = S.chatSel === id ? null : id; S.chatArm = null; refreshChatList(); },
  chatCopy(el){ const m = D.messages.find(x => x.id === el.dataset.id); if (!m) return; const done = () => toast('Copied'); try { navigator.clipboard.writeText(m.text).then(done, () => toast('Could not copy')); } catch (_) { toast('Could not copy'); } S.chatSel = null; refreshChatList(); },
  async chatDel(el){ const id = el.dataset.id; if (S.chatArm !== id) { S.chatArm = id; refreshChatList(); return; } S.chatArm = null; S.chatSel = null; refreshChatList(); await drop('messages/' + id); },
  async chatPin(el){ const id = el.dataset.id; const m = D.messages.find(x => x.id === id); if (!m) return; S.chatSel = null;
    const ops = D.messages.filter(x => x.pinned && x.id !== id).map(x => ({path: 'messages/' + x.id, data: Object.assign({}, x, {pinned: false})}));
    ops.push({path: 'messages/' + id, data: Object.assign({}, m, {pinned: !m.pinned})}); refreshChatList(); await batch(ops); },
  chatPinOpen(){ S.pinOpen = !S.pinOpen; const b = document.querySelector('.chatpin'); if (b) b.classList.toggle('open', S.pinOpen); },
  tab(el){ const v = el.dataset.v; if (S.sheet) closeSheetQuiet(); S.card = null; if (S.view === v) { if (v === 'comps') S.compId = null; if (v === 'golfers') S.playerId = null; } S.view = v; top(); render(); },
  openTable(el){ S.card = null; S.view = 'table'; S.leagueTab = 'month'; if (el.dataset.id) S.leagueMonth = el.dataset.id; S.boardSel = 'month'; top(); render(); },
  account(){ openSheet({type:'account'}); },
  installTab(el){ S.installTab = el.dataset.v; render(); },
  installOpen(){ S.installOpen = true; render(); },
  installShare(){ shareText(INSTALL_STEPS()); },
  install(){ const e = S.installEvt; if (!e) return; e.prompt(); e.userChoice.finally(() => { S.installEvt = null; closeSheet(); }); },
  async google(){ try { S.busy = true; render(); await be.signInGoogle(); } catch (e) { toast(authErr(e)); } finally { S.busy = false; render(); } },
  signinMode(el){ S.signinMode = el.dataset.v; render(); },
  async forgot(){ const em = ($('#si-email') || {}).value; if (!em) { toast('Type your email first, then tap Forgot password.'); return; } try { await be.resetPassword(em.trim()); toast('Password reset email sent.'); } catch (e) { toast(authErr(e)); } },
  async verified(){ const u = await be.reloadUser(); if (u && u.emailVerified) onUser(u); else toast("Not confirmed yet. Tap the link in the email, then try again."); },
  async resendVerify(){ try { await be.sendVerify(); toast('Sent. Check your inbox and spam folder.'); } catch (e) { toast('Could not send just now. Try again shortly.'); } },
  async signout(){ closeSheetQuiet(); await be.signOut(); S.view = 'home'; S.compId = null; S.card = null; S.playerId = null; },
  recheck(){ onUser(S.user); },
  async bootstrap(){ if (await put('config/admins', {emails:[S.user.email], createdAt:Date.now()})) toast("You're the organiser. Set your admin code in Admin."); },
  sampleSignin(el){ be.signInEmail(el.dataset.email); },
  newComp(){ openSheet({type:'comp'}); },
  editComp(){ openSheet({type:'comp', id:S.compId}); },
  openComp(el){ const c = D.comps[el.dataset.id]; if (!c) return; S.card = null;
    if (!S.isAdmin) { S.view = 'table'; S.leagueTab = 'month'; S.leagueMonth = c.id; S.boardSel = 'month'; top(); render(); return; }
    S.view = 'comps'; S.compId = c.id; S.compTab = c.status === 'final' ? 'board' : 'entries'; S.boardSel = 'month'; top(); render(); },
  closeComp(){ S.compId = null; top(); render(); },
  compTab(el){ S.compTab = el.dataset.v; render(); },
  boardSel(el){ S.compTab = 'board'; S.boardSel = el.dataset.v === 'month' ? 'month' : Number(el.dataset.v); render(); },
  openCard(el){ const cid = el.dataset.cid, gid = el.dataset.gid; const c = D.comps[cid]; if (!c || !D.golfers[gid]) return; stopPhotos(); S.card = {cid, round: Number(el.dataset.round) || currentRound(c), gid}; S.activeHole = null; S.cardEdit = false; top(); render(); },
  cardEdit(){ const {cid, round, gid} = S.card || {}; const c = D.comps[cid]; if (!c) return; const card = cardOf(cid, round, gid); const holes = rcfg(c, round).holes;
    S.cardEdit = true; S.activeHole = holes.find(h => !(card && card.scores && card.scores[h] !== undefined)) || holes[0]; render();
    requestAnimationFrame(() => { const a = document.querySelector('.hole.active'); if (a) a.scrollIntoView({block:'center'}); }); },
  cardDone(){ S.cardEdit = false; top(); render(); },
  cardFinish(){ if (!S.card) return; S.cardEdit = false; render(); openSheet({type:'finish', ctx: Object.assign({}, S.card)}); },
  finishHome(){ closeSheetQuiet(); S.card = null; S.cardEdit = false; S.view = 'home'; top(); render(); },
  cardRound(el){ if (!S.card) return; S.card = Object.assign({}, S.card, {round:Number(el.dataset.v)}); S.activeHole = null; S.cardEdit = false; render(); },
  closeCard(){ S.card = null; S.cardEdit = false; stopPhotos(); top(); render(); },
  hole(el){ S.activeHole = +el.dataset.h; S.cardEdit = true; render(); },
  key(el){
    const {cid, round, gid} = S.card || {}; const c = D.comps[cid]; if (!c || c.status === 'final' || !canEnter(cid, round, gid)) return;
    const holes = rcfg(c, round).holes; const h = S.activeHole; if (!holes.includes(h)) return;
    const prev = cardOf(cid, round, gid); const scores = Object.assign({}, (prev && prev.scores) || {});
    const v = el.dataset.v; if (v === 'X') delete scores[h]; else scores[h] = v === 'P' ? 'P' : +v;
    const idx = holes.indexOf(h); if (v !== 'X' && idx < holes.length - 1) S.activeHole = holes[idx+1];
    saveCard(cid, round, gid, scores);
    requestAnimationFrame(() => requestAnimationFrame(() => { const a = document.querySelector('.hole.active'); if (a) a.scrollIntoView({block:'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'}); }));
    if (v !== 'X' && idx === holes.length - 1 && Object.keys(scores).length >= holes.length) { { const cc = cardOf(cid, round, gid); toast(markedOK(cc) ? (photoOk(cc) ? 'Card complete' : 'Card complete. Now upload a photo of it.') : `Card complete. Add the marker's name, tick that it's signed${photoOk(cc) ? '' : ' and upload a photo of it'}.`); } if (gid === S.myGid && !S.isAdmin) { S.cardEdit = false; top(); render(); } }
  },
  editShots(){ openSheet({type:'shots'}); },
  async checkOk(){ const {cid, round, gid} = S.card || {}; const card = cardOf(cid, round, gid); if (!S.isAdmin || !writtenOf(card)) return;
    const base = cardBase(cid, round, gid); const data = Object.assign(base, {updatedAt: card.updatedAt || Date.now(), updatedBy: card.updatedBy || S.user.uid, scanned: Object.assign(base.scanned, {ok:true})});
    const path = `comps/${cid}/cards/${round}_${gid}`; localSet(path, data); render(); if (await put(path, data)) toast('Card check cleared'); },
  nextScores(el){ const c = D.comps[el.dataset.cid]; if (!c) return; stopPhotos(); S.card = {cid: c.id, round: Number(el.dataset.round), gid: S.myGid}; S.cardEdit = true; S.activeHole = null; top(); render(); },
  startedNext(){ if (S.sheet && S.sheet.type === 'started') { S.sheet.phase = 'step3'; renderSheet(); } },
  startedGo(){ const sh = S.sheet; if (!sh || sh.type !== 'started') return; closeSheetQuiet(); S.card = {cid: sh.cid, round: sh.round, gid: S.myGid}; S.cardEdit = true; S.activeHole = null; top(); render(); },
  sendCard(el){ const ctx = {cid: el.dataset.cid, round: Number(el.dataset.round), gid: el.dataset.gid || S.myGid}; const card = cardOf(ctx.cid, ctx.round, ctx.gid);
    if (!card || !cardStarted(card)) { toast('Tap Start my round first.'); return; } if (cardLocked(card)) { toast('This card locked at midnight.'); return; }
    PHOTO_PENDING = Object.assign(ctx, {mode:'send'}); openSheet({type:'pickSrc', kind:'send'}); },
  uploadNow(){ if (!S.user) return; const sh = S.sheet;
    if (sh && sh.type === 'send') { const rec = OBX[obKey(sh.ctx.cid, sh.ctx.round, sh.ctx.gid)]; if (rec) { rec.sheet = sh; sh.phase = 'uploading'; renderSheet(); sendOutbox(rec, 12000).then(r => { if (S.sheet !== sh) return; sh.phase = r === 'sent' ? 'sent' : r === 'queued' ? 'queued' : sh.phase; if (r === 'failed') closeSheet(); else renderSheet(); }); return; } }
    flushOutbox(); toast('Trying to upload now…'); },
  async checkStored(el){ if (!S.isAdmin) return; const ctx = {cid: el.dataset.cid, round: Number(el.dataset.round), gid: el.dataset.gid}; if (!D.comps[ctx.cid] || !D.golfers[ctx.gid]) return;
    const ph = await loadPhoto(photoPath(ctx.cid, ctx.round, ctx.gid));
    if (ph === false) { toast(`Couldn't load ${firstName(gName(ctx.gid))}'s photo. Check your signal and tap Check again.`); return; }
    if (!ph || !ph.img) { toast(`${firstName(gName(ctx.gid))} didn't upload a photo in the app. Choose the one they sent you.`); PHOTO_PENDING = Object.assign(ctx, {mode:'upload'}); openSheet({type:'pickSrc', kind:'upload', gid: ctx.gid}); return; }
    let file; try { file = dataUrlFile(ph.img, `card-${ctx.round}-${ctx.gid}.jpg`); } catch (e) { toast("Couldn't open that photo."); return; }
    openSheet({type:'upload', ctx, file, thumbs:[ph.img], phase:'reading', stored:true}); runUpload(); },
  uploadCard(el){ if (!S.isAdmin) return; const ctx = {cid: el.dataset.cid, round: Number(el.dataset.round), gid: el.dataset.gid}; if (!D.comps[ctx.cid] || !D.golfers[ctx.gid]) return;
    PHOTO_PENDING = Object.assign(ctx, {mode:'upload'}); openSheet({type:'pickSrc', kind:'upload', gid: ctx.gid}); },
  uploadFor(el){ const g = ($('#up-g') || {}).value, r = Number(($('#up-r') || {}).value); if (!g || !r) return; const c = D.comps[el.dataset.cid]; const rr = c && compRounds(c).find(x => x.n === r);
    if (rr && roundState(rr) === 'upcoming') { toast(`Round ${r} hasn't started yet. Use Test a card to try a card against it.`); return; }
    if (c && !entryOf(c.id, g) && !twosOf(c.id, r, g)) { toast(`${gName(g)} isn't entered in ${c.name}. Add them under the month's entries first, or use Test a card.`); return; }
    ACT.uploadCard({dataset:{cid: el.dataset.cid, round: String(r), gid: g}}); },
  testFor(el){ const g = ($('#up-g') || {}).value, r = Number(($('#up-r') || {}).value); if (!g || !r || !S.isAdmin || !D.comps[el.dataset.cid]) return;
    PHOTO_PENDING = {cid: el.dataset.cid, round: r, gid: g, mode: 'upload', test: true}; openSheet({type:'pickSrc', kind:'upload', gid: g, test: true}); },
  uploadRound(el){ const sh = S.sheet; if (!sh || sh.type !== 'upload' || !sh.ctx.test) return; sh.ctx.round = Number(el.dataset.v); const f = sh.found || [];
    if (f.length && sh.pick == null) { const mine = f.filter(x => x.gid === sh.ctx.gid); sh.pick = mine.length === 1 ? f.indexOf(mine[0]) : f.length === 1 ? 0 : null; }
    if (sh.phase === 'compare' && sh.pick == null) sh.phase = 'pick'; renderSheet(); },
  uploadDo(el){ confirmUpload(el.dataset.m); },
  upTake(el){ const sh = S.sheet; if (!sh || sh.type !== 'upload') return; const v = el.dataset.v; (sh.edits = sh.edits || {})[el.dataset.h] = /^p$/i.test(v) ? 'P' : Number(v); renderSheet(); },
  upMarker(el){ const sh = S.sheet; if (!sh || sh.type !== 'upload') return; sh.mRes = el.dataset.v || null; renderSheet(); },
  upSig(el){ const sh = S.sheet; if (!sh || sh.type !== 'upload') return; sh.sigRes = !!el.dataset.v; renderSheet(); },
  upUndo(){ const sh = S.sheet; if (!sh) return; sh.edits = {}; renderSheet(); },
  zoomPhoto(el){ const im = el.querySelector('img'); if (im) openZoom(im.src); },
  async testStart(){ if (!S.isAdmin || testComp()) return; const today = iso(new Date()); const id = newId(); const k = cfg();
    const data = {test: true, name: 'Test competition', date: today, status: 'open', format: 'stableford', holes: range(1, 18), tee: k.tee || 'white', fee: 0, allowance: num(k.allowance, 95), best: 1,
      rounds: [{n: 1, from: today, to: addDays(today, 2), opens: be.stamp(new Date(Date.now() - 60000)), closes: be.stamp(parseDate(addDays(today, 3))), format: null, tee: null, holes: null}]};
    const ops = [{path: `comps/${id}`, data}]; if (S.myGid) ops.push({path: `comps/${id}/entries/${S.myGid}`, data: {compId: id, golferId: S.myGid, paid: true, method: 'card', paidAt: new Date().toISOString(), createdAt: Date.now()}});
    if (await batch(ops)) { ops.forEach(o => localSet(o.path, o.data)); MEMO = {}; render(); toast('Test competition started. Tap Try it as a golfer.'); } },
  testPlay(){ const t = testComp(); if (!t) return; if (!S.myGid) { toast('Add yourself as a golfer first (To do on Home), then try again.'); return; }
    S.testFocus = true; try { sessionStorage.setItem('rgc-test-focus', '1'); } catch (_) {}
    if (!entryOf(t.id, S.myGid)) { const p = `comps/${t.id}/entries/${S.myGid}`; const d = {compId: t.id, golferId: S.myGid, paid: true, method: 'card', paidAt: new Date().toISOString(), createdAt: Date.now()}; put(p, d).then(ok => ok && localSet(p, d)); }
    S.view = 'home'; S.card = null; setMode(true); top(); render(); toast("You're in the test competition as a golfer. Tap Start my round."); },
  testEnd(){ S.testFocus = false; try { sessionStorage.removeItem('rgc-test-focus'); } catch (_) {} setMode(false); S.card = null; top(); render(); toast('Back to the organiser view. Delete the test competition in Admin when you\'re done.'); },
  testDelete(){ const t = testComp(); if (!t || !S.adminRole) return;
    askConfirm('Delete the test competition?', 'Its entries, cards and photos are removed. Nothing else changes.', 'Delete', async () => {
      const cards = Object.values(D.cards).filter(x => x.compId === t.id);
      const ops = [].concat(entriesFor(t.id).map(e => ({path: `comps/${t.id}/entries/${e.golferId}`, del: true})), cards.map(x => ({path: `comps/${t.id}/cards/${x.id}`, del: true})), cards.map(x => ({path: `comps/${t.id}/photos/${x.id}`, del: true})), [{path: `comps/${t.id}`, del: true}]);
      for (let i = 0; i < ops.length; i += 400) { if (!(await batch(ops.slice(i, i + 400)))) return; }
      S.testFocus = false; try { sessionStorage.removeItem('rgc-test-focus'); } catch (_) {} if (S.compId === t.id) S.compId = null; MEMO = {}; render(); toast('Test competition deleted'); }, true); },
  shareRound(el){ const c = D.comps[el.dataset.cid]; if (!c) return; const n = Number(el.dataset.round); openSheet({type:'resultsPic', cid:c.id, round:n});
    resultsPic(c, n).then(file => { if (!S.sheet || S.sheet.type !== 'resultsPic') return; S.sheet.file = file; S.sheet.url = URL.createObjectURL(file); renderSheet(); }).catch(e => { console.warn(e); closeSheetQuiet(); shareText(roundResultsText(c, n)); }); },
  shareRoundText(el){ const c = D.comps[el.dataset.cid]; if (!c) return; if (S.sheet) closeSheetQuiet(); shareText(roundResultsText(c, Number(el.dataset.round))); },
  async sharePic(){ const sh = S.sheet; if (!sh || !sh.file) return; const c = D.comps[sh.cid];
    const d = {files:[sh.file], text:`Pot of Gold round ${sh.round} results · ${appUrl()}`};
    if (navigator.share && (!navigator.canShare || navigator.canShare({files:[sh.file]}))) { try { await navigator.share(d); } catch (_) {} return; }
    const a = document.createElement('a'); a.href = sh.url; a.download = sh.file.name; document.body.appendChild(a); a.click(); a.remove(); toast('Picture saved. Send it in WhatsApp from your photos.'); },
  shareSeason(){ shareText(seasonText(S.season)); },
  async prizePaid(el){ const c = D.comps[el.dataset.cid]; if (!c || !S.isAdmin) return; const k2 = el.dataset.k; const m = Object.assign({}, c.prizesPaid || {});
    if (m[k2]) delete m[k2]; else m[k2] = Date.now(); const data = Object.assign({}, c, {prizesPaid: m}); delete data.id;
    if (await put(`comps/${c.id}`, data)) { localSet(`comps/${c.id}`, data); MEMO = {}; render(); toast(m[k2] ? 'Marked paid' : 'Marked not paid'); } },
  startFor(el){ const c = D.comps[el.dataset.cid]; const n = Number(el.dataset.round); const gid = ($('#sf-g') || {}).value; if (!c || !gid || !S.isAdmin) return;
    askConfirm(`Start round ${n} for ${gName(gid)}?`, `Their start time is recorded as now, ${whenText(Date.now())}. Use this when they've told you they're about to tee off.`, 'Start their round', async () => {
      const now = Date.now(); const path = `comps/${c.id}/cards/${n}_${gid}`;
      const data = Object.assign(cardBase(c.id, n, gid), {startedAt: now, deadline: Math.min(endOfDay(now), roundCloses(c, n)), updatedAt: now, updatedBy: S.user.uid});
      if (!entryOf(c.id, gid)) data.twosOnly = true; else delete data.twosOnly;
      if (await put(path, data)) { localSet(path, data); MEMO = {}; render(); toast(`Round ${n} started for ${gName(gid)} at ${whenText(now)}`); } }); },
  cardsRound(el){ S.cardsRound = Number(el.dataset.v); S.cardsFilter = null; render(); },
  cardsFilter(el){ S.cardsFilter = el.dataset.v; render(); },
  async appMark(el){ const g = D.golfers[el.dataset.id]; if (!g || !S.isAdmin) return; const data = Object.assign({}, g); delete data.id;
    if (el.dataset.v) data.appMark = {at: Date.now(), by: S.user.uid}; else delete data.appMark;
    if (await put(`golfers/${g.id}`, data)) { localSet(`golfers/${g.id}`, data); MEMO = {}; render(); toast(el.dataset.v ? `${firstName(g.name)} marked as having the app` : 'Mark taken off'); } },
  removeEntry(el){ const e = D.entries[el.dataset.id]; if (!e || !S.isAdmin) return; const c = D.comps[e.compId]; const g = D.golfers[e.golferId]; if (!c || !g) return;
    const fn = firstName(g.name); const cards = Object.values(D.cards).filter(k => k && k.compId === c.id && k.golferId === g.id && (cardStarted(k) || (k.scores && Object.keys(k.scores).length))).length;
    const paid = payState(e) === 'paid';
    const text = `${g.name} comes off ${c.name}: the entry list, the table and every round's board.` + (cards ? ` Their ${cards} card${cards === 1 ? '' : 's'} stay saved but stop counting, and the places and league points of everyone else are worked out again. Add them back any time and the card${cards === 1 ? '' : 's'} count again.` : '')
      + (paid ? ` They've paid ${euro(compFee(c))}: the app doesn't refund it, so pay them back on Revolut or add it as monthly credit on their page.` : '') + ` Their 2's club and handicap aren't touched.`;
    askConfirm(`Remove ${fn} from the month?`, text, 'Remove', async () => {
      if (await drop(`comps/${c.id}/entries/${g.id}`)) { delete D.entries[el.dataset.id]; MEMO = {}; closeSheet(); render(); toast(`${fn} is off ${c.name}.${paid ? ' Remember to refund or credit their entry.' : ''}`); } }); },
  toMore(){ S.view = 'more'; S.compId = null; S.playerId = null; top(); render(); },
  settingsTab(el){ S.view = 'admin'; S.adminTab = el.dataset.v || 'money'; top(); render(); },
  adminTab(el){ S.adminTab = el.dataset.v; top(); render(); },
  checkAll(){ if (!S.isAdmin) return; const list = cardsToCheck().filter(x => cardCounts(x.c.id, x.card.round, x.card.golferId)); if (!list.length) return; const n = list.length; const left = cardsToCheck().length - n;
    askConfirm(`Mark ${n} card${n === 1 ? '' : 's'} as checked?`, `Use this once you've checked ${n === 1 ? 'it' : 'them'} against the photos you were sent. ${n === 1 ? 'It comes' : 'They come'} off the list, and nothing on the cards changes.${left ? ` ${left} card${left === 1 ? " that doesn't" : "s that don't"} count yet stay${left === 1 ? 's' : ''} on the list.` : ''} If a golfer changes a card afterwards, it comes back on the list.`, 'Mark checked', async () => {
      const ops = list.map(x => { const {c, card} = x; const base = cardBase(c.id, card.round, card.golferId);
        return {path: `comps/${c.id}/cards/${card.round}_${card.golferId}`, data: Object.assign(base, {updatedAt: card.updatedAt || Date.now(), updatedBy: card.updatedBy || S.user.uid, scanned: {at: Date.now(), by: 'organiser', ok: true, scores: JSON.parse(JSON.stringify(base.scores)), read: null, diff: [], manual: true}})}; });
      if (await batch(ops)) { ops.forEach(o => localSet(o.path, o.data)); render(); toast(`${n} card${n === 1 ? '' : 's'} marked checked`); } }); },
  uploadPickRow(el){ const sh = S.sheet; if (!sh || sh.type !== 'upload') return; sh.pick = Number(el.dataset.i); sh.phase = 'compare'; renderSheet(); },
  uploadManual(){ const sh = S.sheet; if (!sh || sh.type !== 'upload') return; sh.phase = 'manual'; sh.err = 'Check the card by eye.'; sh.errDetail = ''; renderSheet(); },
  bulkPick(el){ const r = Number(($('#up-r') || {}).value); if (!S.isAdmin || !r || !D.comps[el.dataset.cid]) return; const c = D.comps[el.dataset.cid]; const rr = compRounds(c).find(x => x.n === r);
    if (rr && roundState(rr) === 'upcoming') { toast(`Round ${r} hasn't started yet.`); return; }
    BULK_CTX = {cid: c.id, round: r}; const inp = $('#bulkFile'); if (inp) { inp.value = ''; inp.click(); } },
  bulkSkip(){ const sh = S.sheet; if (!sh || !sh.bulk || sh.phase === 'saving') return; sh.bulk.items[sh.bulk.i].result = 'skip'; sh.bulk.skipped++; bulkGo(sh, sh.bulk.i + 1); },
  bulkWho(){ const sh = S.sheet; if (!sh || !sh.bulk) return; const g = ($('#bulk-g') || {}).value; if (!g) return; const it = sh.bulk.items[sh.bulk.i]; it.gid = g; if (it.f) it.f.gid = g; bulkGo(sh, sh.bulk.i); },
  uploadRetry(){ const sh = S.sheet; if (!sh || sh.type !== 'upload') return; runUpload(); },
  photoView(){ const {cid, round, gid} = S.card || {}; const ph = D.photos[photoPath(cid, round, gid)]; if (ph && ph.img) openSheet({type:'photoView', cid, round, gid}); },
  async photoWaive(){ const {cid, round, gid} = S.card || {}; if (!S.isAdmin || !cardOf(cid, round, gid)) return; const before = cardCounts(cid, round, gid);
    const data = Object.assign(cardBase(cid, round, gid), {photoOk: true, updatedAt: Date.now(), updatedBy: S.user.uid}); const cp = `comps/${cid}/cards/${round}_${gid}`;
    if (await put(cp, data)) { localSet(cp, data); render(); toast('Okayed: it counts without being sent'); notifyIfDone(cid, round, gid, before); } },
  pickSrc(el){ const kind = S.sheet && S.sheet.kind; if (!kind) return; const id = (kind === 'scan' ? 'scan' : 'photo') + (el.dataset.src === 'cam' ? 'Cam' : 'File');
    const f = $('#' + id); closeSheetQuiet(); render(); if (!f) return; f.value = ''; f.click(); },
  startRound(el){ const cid = el.dataset.cid, round = Number(el.dataset.round); const c = D.comps[cid]; if (!c || !canStart(cid, round)) return;
    if (twosOn() && !c.test) { openSheet({type:'start', cid, round}); return; }
    askConfirm('Start your round?', `This is your round ${round} card for ${c.name}. You only get one for this round. ${signRule('Enter your scores')} by midnight tonight, or the round won't count.`, 'Start my round', () => doStartRound(cid, round, false)); },
  startGo(el){ const sh = S.sheet; if (!sh || sh.type !== 'start') return; const twos = el.dataset.twos === '1' && !twosOf(sh.cid, sh.round, S.myGid); closeSheetQuiet(); doStartRound(sh.cid, sh.round, twos, el.dataset.pay === '1'); },
  twosJoin(el){ const cid = el.dataset.cid, round = Number(el.dataset.round); if (canJoinTwos(cid, round)) joinTwos(cid, round); },
  twosPay(el){ openSheet({type:'twosPay', id: el.dataset.id}); },
  creditLog(el){ openSheet({type:'credit', id: el.dataset.id}); },
  creditEditOpen(el){ if (S.sheet) { S.sheet.edit = Number(el.dataset.i); renderSheet(); } },
  creditEditCancel(){ if (S.sheet) { S.sheet.edit = null; renderSheet(); } },
  creditDel(el){ const g = D.golfers[S.sheet && S.sheet.id]; const i = Number(el.dataset.i); const x = g && (g.credits || [])[i]; if (!x || !S.isAdmin) return; const back = {type:'credit', id:g.id};
    askConfirm('Remove this payment?', `${x.type === 'twos' ? "2's" : 'Monthly'} credit of ${euro(Number(x.amount))} recorded ${shortDay(x.at)} comes off ${g.name}'s credit. Rounds and months it already paid for stay paid.`, 'Remove', async () => {
      const data = Object.assign({}, g, {credits: (g.credits || []).filter((_, k) => k !== i)}); delete data.id;
      if (await put(`golfers/${g.id}`, data)) { localSet(`golfers/${g.id}`, data); MEMO = {}; openSheet(back); render(); toast(`Removed. ${firstName(g.name)}: ${creditText(g.id) || 'no credit left'}`); } else openSheet(back); }); },
  twosTable(){ S.view = 'table'; S.leagueTab = 'twos'; S.card = null; S.compId = null; S.playerId = null; top(); render(); },
  twosOpen(el){ openSheet({type:'twos', cid: el.dataset.cid, round: Number(el.dataset.round)}); },
  roundClose(el){ const c = D.comps[el.dataset.cid || S.compId]; const n = Number(el.dataset.round); const r = c && compRounds(c).find(x => x.n === n);
    if (!S.isAdmin || !r || r.closedAt || roundState(r) !== 'open') return;
    const going = Object.values(D.cards).filter(k => k && k.compId === c.id && Number(k.round) === n && cardStarted(k) && !cardLocked(k) && !cardCounts(c.id, n, k.golferId));
    const unsent = going.filter(k => { const sc = scoreCard(c, n, k.golferId); return sc.complete && sc.marked && !sc.photoOk; }).length; const unfinished = going.length - unsent;
    const nxt = compRounds(c).find(x => x.n === n + 1);
    const bits = [`Golfers can't start, enter or send cards for round ${n} after this, and Home moves on to ${nxt ? `round ${n + 1}` : 'the end of the month'}.`];
    if (unfinished) bits.push(`${unfinished} golfer${unfinished === 1 ? " has started but hasn't" : "s have started but haven't"} finished their card, so ${unfinished === 1 ? 'it' : 'those'} won't count.`);
    if (unsent) bits.push(`${unsent} signed card${unsent === 1 ? " hasn't" : "s haven't"} been sent to you yet. ${unsent === 1 ? 'It' : 'They'} won't count unless you upload ${unsent === 1 ? 'it' : 'them'} or tap Count it anyway.`);
    const x = twosOn() ? twosItem(c.id, n) : null; const tw = !!(x && !x.closed && (x.entrants.length || x.carryIn > 0.004));
    if (tw) bits.push(`The 2's closes too: ${x.winners.length ? `${x.ace ? 'hole-in-one! ' : ''}${x.winners.map(w => twosWho(w, true)).join(', ')}` : `no 2s, so the ${euro(x.pot)} rolls over`}.${x.toConfirm ? ` ${x.toConfirm === 1 ? "One 2's payment is" : `${x.toConfirm} 2's payments are`} still to confirm, so ${x.toConfirm === 1 ? 'that golfer is' : 'those golfers are'} left out.` : ''}${nxt ? ` Golfers can join round ${n + 1}'s 2's straight away.` : ''}`);
    bits.push('You can reopen it.');
    askConfirm(`Close round ${n}?`, bits.join(' '), `Close round ${n}`, async () => {
      const cur = D.comps[c.id]; const L = tw ? twosItem(c.id, n) : null;
      const rounds = compRounds(cur).map(y => y.n === n ? Object.assign({}, y, {closedAt: Date.now(), closesWas: y.closes != null ? y.closes : null, closes: be.stamp(new Date())}) : y);
      const data = Object.assign({}, cur, {rounds}); if (!cur.test) data.resultsPush = Object.assign({}, cur.resultsPush || {}, {[String(n)]: resultsPushFor(cur, n)}); if (L && !L.closed) data.twosClosed = Object.assign({}, cur.twosClosed || {}, {[String(n)]: twosRecord(L)}); delete data.id;
      if (await put(`comps/${c.id}`, data)) { localSet(`comps/${c.id}`, data); MEMO = {}; render(); toast(`Round ${n} closed.${L ? " The 2's is closed too." : ''}`); openSheet({type:'report', cid: c.id, round: n}); } }); },
  roundReport(el){ if (!S.isAdmin) return; openSheet({type:'report', cid: el.dataset.cid, round: Number(el.dataset.round)}); },
  async reportCopy(){ const c = D.comps[S.sheet.cid]; if (!c) return; try { await navigator.clipboard.writeText(roundReportText(c, S.sheet.round)); toast('Copied. Paste it into WhatsApp.'); } catch (_) { toast("Couldn't copy: press and hold the text to copy it."); } },
  roundReopen(el){ const c = D.comps[el.dataset.cid || S.compId]; const n = Number(el.dataset.round); const r = c && compRounds(c).find(x => x.n === n); if (!S.isAdmin || !r || !r.closedAt) return;
    askConfirm(`Reopen round ${n}?`, `Golfers can start, enter and send cards for round ${n} again until the round ends. The 2's stays closed: reopen it from the 2's club button if you need to.`, 'Reopen', async () => {
      const cur = D.comps[c.id];
      const rounds = compRounds(cur).map(y => { if (y.n !== n) return y; const o = Object.assign({}, y, {closes: y.closesWas != null ? y.closesWas : be.stamp(parseDate(addDays(y.from, 3)))}); delete o.closedAt; delete o.closesWas; return o; });
      const data = Object.assign({}, cur, {rounds}); delete data.id; if (data.resultsPush && data.resultsPush[String(n)]) { data.resultsPush = Object.assign({}, data.resultsPush); delete data.resultsPush[String(n)]; }
      if (await put(`comps/${c.id}`, data)) { localSet(`comps/${c.id}`, data); MEMO = {}; render(); toast(`Round ${n} reopened`); } }); },
  twosClose(el){ const c = D.comps[el.dataset.cid]; const n = Number(el.dataset.round); const x = c && twosItem(c.id, n); if (!x || x.closed || !S.isAdmin) return;
    const out = x.entrants.filter(t => twosIn(t)).filter(t => { const card = cardOf(c.id, n, t.golferId); return !cardCounts(c.id, n, t.golferId) && !(cardStarted(card) && cardLocked(card)); }).length;
    const bits = [x.winners.length ? `${x.ace ? 'Hole-in-one! ' : ''}${x.winners.map(w => twosWho(w, true)).join(', ')}.${x.leftover > 0.004 ? ` ${euro(x.leftover)} left over rolls on.` : ''}` : `No 2s, so the ${euro(x.pot)} rolls over to the next round.`];
    if (x.toConfirm) bits.push(`${x.toConfirm} payment${x.toConfirm === 1 ? ' is' : 's are'} still to confirm. ${x.toConfirm === 1 ? 'That golfer is' : 'Those golfers are'} left out unless you confirm first.`);
    if (out) bits.push(`${out} golfer${out === 1 ? " in the 2's hasn't" : "s in the 2's haven't"} finished their card yet.`);
    bits.push("Nobody can join or pay for this round after it's closed, and the result is fixed. You can reopen it.");
    askConfirm(`Close the 2's for round ${n}?`, bits.join(' '), "Close the 2's", async () => {
      const L = twosItem(c.id, n); if (!L) return; const cur = D.comps[c.id];
      const data = Object.assign({}, cur, {twosClosed: Object.assign({}, cur.twosClosed || {}, {[String(n)]: twosRecord(L)})}); delete data.id;
      if (await put(`comps/${c.id}`, data)) { localSet(`comps/${c.id}`, data); MEMO = {}; openSheet({type:'twos', cid: c.id, round: n}); toast(`2's closed for round ${n}. Share the result with the group.`); } }); },
  twosReopen(el){ const c = D.comps[el.dataset.cid]; const n = Number(el.dataset.round); if (!c || !twosClosedRec(c, n) || !S.isAdmin) return;
    askConfirm(`Reopen round ${n} of the 2's?`, "The result goes back to being worked out from the cards and payments, and golfers can join again while the round is still open.", 'Reopen', async () => {
      const cur = D.comps[c.id]; const m = Object.assign({}, cur.twosClosed || {}); delete m[String(n)];
      const data = Object.assign({}, cur, {twosClosed: m}); delete data.id;
      if (await put(`comps/${c.id}`, data)) { localSet(`comps/${c.id}`, data); MEMO = {}; openSheet({type:'twos', cid: c.id, round: n}); toast(`Round ${n} reopened`); } }); },
  twosRound(el){ if (S.sheet && S.sheet.type === 'twos') { S.sheet.round = Number(el.dataset.v); renderSheet(); } },
  twosMark(el){ if (S.isAdmin) markTwos(el.dataset.id, el.dataset.m); },
  twosRemove(el){ const t = D.twos[el.dataset.id]; if (!t || !S.isAdmin) return; const sh = S.sheet;
    askConfirm('Take them out of the 2\'s?', `${gName(t.golferId)} comes out of the 2's club for round ${t.round}${t.paid ? '. They had paid, so refund them on Revolut' : ''}.`, 'Take out', async () => {
      const path = `comps/${t.compId}/twos/${t.round}_${t.golferId}`; if (await drop(path)) { localSet(path, null); toast('Taken out of the 2\'s'); openSheet(sh); render(); } }, true); },
  async twosClaim(el){ const id = S.sheet && S.sheet.id; const t = D.twos[id]; if (!t || t.golferId !== S.myGid) return; const m = el.dataset.m;
    if (!twosWindowOpen(t.compId, t.round, t.golferId)) { toast("Too late for this round: the 2's has to be paid before you tee off."); renderSheet(); return; }
    const data = Object.assign({}, t, {claimed: !!m, claimMethod: m || null, claimedAt: m ? Date.now() : null}); delete data.id;
    const path = `comps/${t.compId}/twos/${t.round}_${t.golferId}`;
    if (await put(path, data)) { localSet(path, data); renderSheet(); render(); toast(m ? 'Thanks. The organiser will check Revolut and confirm it.' : 'No problem. Pay when you can.');
      if (m) sendNotify(`${gName(t.golferId)} is in the 2's`, `Says they paid ${euro(twosFee())} by ${METHODS[m]} · round ${t.round}. Check Revolut and confirm in the app.`, 'two'); } },
  twosShare(){ const sh = S.sheet; const c = sh && D.comps[sh.cid]; if (!c) return; const x = twosItem(c.id, sh.round); if (!x) return;
    const lines = [`Pot of Gold 2's club · ${c.name} round ${x.r.n}`];
    if (x.winners.length) { lines.push(`${x.state === 'played' ? 'Pot' : 'Pot so far'}: ${euro(x.pot)}${x.carryIn > 0.004 ? ` (incl. ${euro(x.carryIn)} rolled over)` : ''}`); if (x.ace) lines.push('Hole-in-one! It takes the whole pot.'); x.winners.forEach(w => lines.push(`🎯 ${twosWho(w, true)}`)); if (x.leftover > 0.004) lines.push(`${euro(x.leftover)} left over rolls on to the next round.`); }
    else if (x.state === 'played') lines.push(`No 2s this round, so the ${euro(x.pot)} rolls over. The next round's pot starts at ${euro(x.pot)}!`);
    else lines.push(`Pot so far: ${euro(x.pot)}${x.carryIn > 0.004 ? ` (incl. ${euro(x.carryIn)} rolled over)` : ''}. No 2s yet.`);
    lines.push(`${euro(twosFee())} to join, paid before you tee off: tap Join & pay on Home, or say yes when you tap Start my round. ${appUrl()}`);
    shareText(lines.join('\n')); },
  // (start a round, and join the 2's if ticked)
  delCard(){ const {cid, round, gid} = S.card || {}; if (!S.isAdmin || !cardOf(cid, round, gid)) return;
    askConfirm('Delete this card?', `${gName(gid)}'s round ${round} card and its scores are removed, and they can start the round again while it's open.`, 'Delete', async () => {
      if (await drop(`comps/${cid}/cards/${round}_${gid}`)) { delete D.cards[`${cid}/${round}_${gid}`]; MEMO = {}; S.card = null; render(); toast('Card deleted'); } }, true); },
  async resetShots(){ const {cid, round, gid} = S.card; const prev = cardOf(cid, round, gid); if (prev) await put(`comps/${cid}/cards/${round}_${gid}`, Object.assign({}, prev, {shots:null, id:undefined})); closeSheet(); toast('Using calculated shots'); },
  addEntry(){ openSheet({type:'addEntry'}); },
  async selfEnter(el){ const c = D.comps[(el && el.dataset.cid) || S.compId]; if (!c) return; const path = `comps/${c.id}/entries/${S.myGid}`; const data = {compId:c.id, golferId:S.myGid, paid:false, method:null, paidAt:null, createdAt:Date.now()};
    if (await put(path, data)) { localSet(path, data); openSheet({type:'pay', id:c.id + '/' + S.myGid}); render(); toast("You're entered. Now pay your entry."); sendNotify(`${gName(S.myGid)} entered`, `${c.name} · not paid yet`, 'ticket'); } },
  pay(el){ openSheet({type:'pay', id:el.dataset.id}); },
  watchCut(el){ const g = D.golfers[el.dataset.id]; const v = Number(el.dataset.v); if (!g || !S.isAdmin || !(v > 0)) return;
    askConfirm(`Cut ${firstName(g.name)} by ${v.toFixed(1)}?`, `${g.name} goes from ${fmtHi(curHcp(g.id))} to ${fmtHi(r1(curHcp(g.id) - v))}. It shows on their handicap history as "Organiser review", dated today.`, `Cut ${v.toFixed(1)}`, async () => {
      const data = Object.assign({}, g, {hcpAdj: (Array.isArray(g.hcpAdj) ? g.hcpAdj : []).concat({at: todayIso(), change: -v, note: `Organiser review: cut ${v.toFixed(1)}`, by: S.user.uid}), watchOk: (watchList().find(w => w.g.id === g.id) || {}).key || null}); delete data.id;
      if (await put(`golfers/${g.id}`, data)) { localSet(`golfers/${g.id}`, data); await syncHandicaps(); render(); toast(`${firstName(g.name)} is now ${fmtHi(curHcp(g.id))}.`); } }); },
  async watchOk(el){ const g = D.golfers[el.dataset.id]; if (!g || !S.isAdmin) return; const data = Object.assign({}, g, {watchOk: el.dataset.key}); delete data.id;
    if (await put(`golfers/${g.id}`, data)) { localSet(`golfers/${g.id}`, data); render(); toast(`${firstName(g.name)} left as they are. They'll show again if their next cards are as good.`); } },
  async pushOn(){
    if (!pushSupported()) { toast("This phone can't show notifications."); return; }
    let perm = Notification.permission; if (perm !== 'granted') { try { perm = await Notification.requestPermission(); } catch (_) {} }
    if (perm !== 'granted') { toast('Notifications were not allowed.'); render(); return; }
    let token; try { token = await be.pushToken(vapidKey()); } catch (e) { toast(e && e.code === 'unsupported' ? "This phone can't get reminders from the app." : "Couldn't turn reminders on: " + errText(e)); return; }
    if (!token) { toast("Couldn't turn reminders on. Try again."); return; }
    const cur = S.push || {}; const tokens = [token].concat((cur.tokens || []).filter(t => t !== token)).slice(0, 5);
    const data = {uid: S.user.uid, golferId: S.myGid, email: S.user.email, tokens, prefs: pushPrefs(), updatedAt: Date.now()};
    if (await put('push/' + S.user.uid, data)) { S.push = data; try { localStorage.setItem('rgc-push-token', token); } catch (_) {} render(); toast('Notifications are on.');
      try { const reg = await navigator.serviceWorker.ready; reg.showNotification('Notifications are on', {body: "You'll get a reminder the evening before each round, a nudge at 9pm if your card isn't sent, and your result when the round closes.", icon: './icons/icon-192.png'}); } catch (_) {} } },
  allowSet(el){ const i = $('#f-allow'); if (i) { i.value = el.dataset.v; refreshAllowTable(); } },
  async letPlay(el){ if (!S.isAdmin) return; const id = el.dataset.id; const n = String(Number(el.dataset.round)); const e = D.entries[id]; if (!e) return;
    const lp = Object.assign({}, e.letPlay || {}); if (lp[n]) delete lp[n]; else lp[n] = true;
    const data = Object.assign({}, e, {letPlay: lp}); delete data.id; const path = `comps/${e.compId}/entries/${e.golferId}`;
    if (await put(path, data)) { localSet(path, data); render(); toast(lp[n] ? `${firstName(gName(e.golferId))} can play round ${n} unpaid.` : `Round ${n} is locked for ${firstName(gName(e.golferId))} until they pay.`); } },
  setPay(el){ const e = D.entries[S.sheet && S.sheet.id]; if (e) markPaid(e.compId, e.golferId, el.dataset.m); },
  payments(el){ openSheet({type:'payments', id: el.dataset.id || S.compId}); },
  payMark(el){ const cid = S.sheet && S.sheet.id; if (cid) markPaid(cid, el.dataset.gid, el.dataset.m); },
  async claim(el){ const id = S.sheet && S.sheet.id; const e = D.entries[id]; if (!e || e.golferId !== S.myGid) return; const m = el.dataset.m;
    const data = Object.assign({}, e, {claimed: !!m, claimMethod: m || null, claimedAt: m ? Date.now() : null}); delete data.id;
    const path = `comps/${e.compId}/entries/${e.golferId}`;
    if (await put(path, data)) { localSet(path, data); renderSheet(); render(); toast(m ? 'Thanks. The organiser will check Revolut and confirm it.' : 'No problem. Pay when you can.');
      if (m) { const c = D.comps[e.compId]; sendNotify(`${gName(e.golferId)} says they've paid`, `${euro(compFee(c))} by ${METHODS[m]} · ${c ? c.name : ''}. Check Revolut and confirm in the app.`, 'euro'); } } },
  remindUnpaid(){ const c = D.comps[S.sheet && S.sheet.id]; if (!c) return; const un = entriesFor(c.id).filter(e => payState(e) === 'unpaid').map(e => gName(e.golferId)).sort();
    if (!un.length) { toast('Everyone has paid or says they have.'); return; }
    shareText([`Pot of Gold · ${c.name}`, `Entry is ${euro(compFee(c))} for the month. Still to pay: ${un.join(', ')}.`, `Pay with Revolut: ${revUrl()} (Revolut app, or debit card, Apple Pay or Google Pay).`, `Then tap "I've paid" in the app: ${appUrl()}`].join('\n')); },
  remindAll(el){ const c = D.comps[el.dataset.id]; if (!c) return; const L = chaseLists(c); const names = list => list.map(g => g.name).join(', ');
    const tw = twosOn() ? compRounds(c).map(r => twosItem(c.id, r.n)).find(x => x && x.state === 'open') : null;
    const twUnpaid = tw ? tw.entrants.filter(t => twosPayState(t) === 'unpaid').map(t => D.golfers[t.golferId]).filter(Boolean).sort(byName) : [];
    if (!L.notEntered.length && !L.unpaid.length && !twUnpaid.length && !tw) { toast("Everyone's entered and paid."); return; }
    const lines = [`⛳ Pot of Gold · ${c.name}`]; const rl = roundLine(c); if (rl) lines.push(rl); lines.push('');
    if (L.notEntered.length) lines.push(`Not entered yet: ${names(L.notEntered)}. Open the app and tap Enter ${c.name}, then pay ${euro(compFee(c))}.`);
    if (L.unpaid.length) lines.push(`Entered but not paid: ${names(L.unpaid)}. Tap Pay now on Home, pay through Revolut, then tap I've paid.`);
    if (tw) { if (L.notEntered.length || L.unpaid.length) lines.push('');
      lines.push(`🎯 2's club this round: ${euro(tw.pot)} in the pot${tw.carryIn > 0.004 ? ` (${euro(tw.carryIn)} rolled over)` : ''}. ${euro(twosFee())} to join, paid before you tee off: tap Join & pay on Home, or say yes when you tap Start my round.`);
      if (twUnpaid.length) lines.push(`Joined the 2's but not paid: ${names(twUnpaid)}. Pay before you tee off, or you're not in.`); }
    lines.push('', appUrl()); shareText(lines.join('\n')); },
  shareTable(el){ const c = D.comps[el.dataset.id || S.compId]; if (!c) return; const lb = leaderboard(c); const fin = c.status === 'final'; const lg = rankByLeague(c); const u = lg ? 'pts' : monthUnit(c); const best = compBest(c);
    const lines = [`Pot of Gold · ${c.name}`, fin ? 'Final results' : `Table so far · ${lg ? 'weekly points, ' : ''}best ${best} of ${compRounds(c).length} rounds count`, ''];
    lb.ranked.slice(0, 12).forEach(r => lines.push(`${r.tied ? 'T' : ''}${r.pos}. ${r.golfer.name} ${lg ? r.points : monthText(r, c)}${u ? ' ' + u : ''}${r.count < best ? ` (${r.count} card${r.count === 1 ? '' : 's'})` : ''}`));
    if (lb.ranked.length > 12) lines.push(`…and ${lb.ranked.length - 12} more`);
    if (!lb.ranked.length) lines.push('No signed cards yet.');
    const st = lb.stats; if (lb.bestRound && lb.bestRound.board.length) { const w = lb.bestRound.winners[0] || lb.bestRound.board[0]; lines.push('', `Best score of the month${fin ? '' : ' so far'}: ${w.golfer.name} · ${w.v}${monthUnit(c) ? ' ' + (lg && monthUnit(c) === 'pts' ? 'score pts' : monthUnit(c)) : ''} (round ${w.round})${lb.bestRound.winners.length > 1 ? ' and ' + (lb.bestRound.winners.length - 1) + ' more level' : ''} · ${euro(lb.bestRound.amount)}`); }
    lines.push('', `Pot ${euro(st.pot)} · winner ${euro(st.prizes[0] || 0)} · runner-up ${euro(st.prizes[1] || 0)}${st.hasBest ? ` · best score ${euro(st.bestAmt)}` : ''}`, appUrl());
    shareText(lines.join('\n')); },
  invite(){ const k = cfg(); shareText(`Join the Pot of Gold, our monthly golf competition: ${euro(k.fee)} a month, ${k.rounds} rounds, your best ${k.best} count. Open ${appUrl()} on your phone, sign in with Google or your email, and tap "Ask to join". Then add it to your home screen.`); },
  joinList(){ S.view = 'golfers'; S.playerId = null; S.golferTab = 'list'; top(); render(); },
  reviewJoin(el){ openSheet({type:'joinReq', email: el.dataset.email}); },
  declineJoin(el){ const email = el.dataset.email; const r = (D.requests || {})[email];
    askConfirm('Decline this request?', `${r ? r.name : email} won't be added. They can ask again later.`, 'Decline', async () => { if (await drop('requests/' + email)) { delete D.requests[email]; render(); toast('Request declined'); } }, true); },
  async cancelReq(){ if (await drop('requests/' + S.user.email)) { D.myReq = null; render(); toast('Request cancelled'); } },
  reload(){ location.reload(); },
  actSeen(){ try { localStorage.setItem('rgc-activity-seen', String(Date.now())); } catch (_) {} render(); },
  actMore(){ S.actMore = true; render(); },
  async notifyOn(){ const topic = 'potofgold-' + randHex(10); if (await put('config/admins', Object.assign({}, D.admins, {notify: topic}))) { D.admins = Object.assign({}, D.admins, {notify: topic}); render(); toast('Notifications turned on. Now set up the ntfy app.'); } },
  async notifyOff(){ askConfirm('Turn off notifications?', "You won't get notifications on your phone any more. You can turn them on again, with a new channel name.", 'Turn off', async () => {
    const data = Object.assign({}, D.admins, {notify: null}); if (await put('config/admins', data)) { D.admins = data; render(); toast('Notifications off'); } }, true); },
  notifyTest(){ if (!notifyTopic()) return; sendNotify('Pot of Gold test', 'Notifications are working.', 'white_check_mark', true); toast('Test sent. It should pop up on your phone in a few seconds.'); },
  saveSettings(){ const a = document.activeElement; if (a && a.blur) a.blur(); saveSettings(); },
  copy(el){ const text = el.dataset.text; const fb = () => { const code = $('#refcode'); if (code) { const r = document.createRange(); r.selectNodeContents(code); const s = getSelection(); s.removeAllRanges(); s.addRange(r); } toast('Reference selected. Copy it from here.'); }; try { navigator.clipboard.writeText(text).then(() => toast('Reference copied'), fb); } catch (_) { fb(); } },
  finalise(){
    const c = D.comps[S.compId]; if (!c) return; const lb = leaderboard(c); const unpaid = entriesFor(c.id).filter(e => !e.paid).length;
    const unmarked = lb.all.reduce((a,r) => a + r.cards.filter(sc => sc.complete && !sc.marked).length, 0);
    const nophoto = lb.all.reduce((a,r) => a + r.cards.filter(sc => sc.complete && sc.marked && !sc.photoOk).length, 0);
    const changes = previewHcp(c.id, 'final');
    const bits = ['Scores lock and the league points become final.']; if (changes.length) bits.push('Handicaps: ' + changes.map(x => `${gName(x.gid)} ${fmtHi(x.from)} → ${fmtHi(x.to)}`).join(', ') + '.'); if (unmarked) bits.push(`${unmarked} complete card${unmarked === 1 ? " isn't" : "s aren't"} ticked as signed by a marker and won't count.`); if (nophoto) bits.push(`${nophoto} signed card${nophoto === 1 ? " wasn't" : "s weren't"} sent to you and won't count.`); if (unpaid) bits.push(`${unpaid} entr${unpaid === 1 ? 'y is' : 'ies are'} unpaid.`); bits.push('You can reopen it later.');
    askConfirm('Finalise the month?', bits.join(' '), 'Finalise', async () => { const data = Object.assign({}, c, {status:'final', finalisedAt:Date.now()}); delete data.id;
      if (await put(`comps/${c.id}`, data)) { localSet(`comps/${c.id}`, data); await syncHandicaps(); S.compTab = 'board'; S.boardSel = 'month'; toast(changes.length ? `Results finalised. ${changes.length} handicap${changes.length === 1 ? '' : 's'} updated.` : 'Results finalised'); } });
  },
  reopen(){ const c = D.comps[S.compId]; if (!c) return; const changes = previewHcp(c.id, 'open');
    askConfirm('Reopen scoring?', `${c.name}'s league points go back to provisional and its prize money is taken off until it's finalised again.${changes.length ? ' Handicaps go back: ' + changes.map(x => `${gName(x.gid)} ${fmtHi(x.from)} → ${fmtHi(x.to)}`).join(', ') + '.' : ''}`, 'Reopen', async () => {
      const data = Object.assign({}, c, {status:'open'}); delete data.id; if (await put(`comps/${c.id}`, data)) { localSet(`comps/${c.id}`, data); await syncHandicaps(); toast('Scoring reopened'); } }); },
  delComp(){
    const c = D.comps[S.compId]; if (!c) return;
    askConfirm('Delete competition?', `${c.name}, its entries and cards will be removed, along with their league points. This can't be undone.`, 'Delete', async () => {
      const ops = [].concat(entriesFor(c.id).map(e => ({path:`comps/${c.id}/entries/${e.golferId}`, del:true})), Object.values(D.cards).filter(x => x.compId === c.id).map(x => ({path:`comps/${c.id}/cards/${x.id}`, del:true})), [{path:`comps/${c.id}`, del:true}]);
      for (let i = 0; i < ops.length; i += 400) { if (!(await batch(ops.slice(i, i + 400)))) return; }
      S.compId = null; MEMO = {}; await syncHandicaps(); render(); toast('Competition deleted');
    }, true);
  },
  newGolfer(){ openSheet({type:'golfer'}); },
  editGolfer(el){ openSheet({type:'golfer', id:el.dataset.id}); },
  delGolfer(el){ const p = D.golfers[el.dataset.id]; if (!p) return; const email = golferEmails()[p.id];
    askConfirm('Delete golfer?', `${p.name} will be removed from the golfer list${email ? ' and can no longer sign in' : ''}. Their past cards stay in the results.`, 'Delete', async () => { const ops = [{path:`golfers/${p.id}`, del:true}]; if (email) ops.push({path:`members/${email}`, del:true}); if (await batch(ops)) { S.playerId = null; toast('Golfer deleted'); } }, true); },
  openPlayer(el){ closeSheetQuiet(); if (!D.golfers[el.dataset.id]) return; S.view = 'golfers'; S.playerId = el.dataset.id; top(); render(); },
  closePlayer(){ S.playerId = null; top(); render(); },
  golferTab(el){ S.golferTab = el.dataset.v; render(); },
  leagueTab(el){ S.leagueTab = el.dataset.v; render(); },
  closeSheet(){ closeSheet(); },
  confirmOk(){ const f = CONFIRM_FN; closeSheet(); if (f) f(); },
  scan(el){ const c = D.comps[el.dataset.cid || S.compId]; if (!c) return; const round = Number(el.dataset.round) || currentRound(c);
    if (!S.isAdmin && !entryOf(c.id, S.myGid) && !twosOf(c.id, round, S.myGid)) { toast('Enter this month first.'); return; }
    if (!S.isAdmin) { const card = cardOf(c.id, round, S.myGid); if (!cardStarted(card)) { toast('Tap Start my round first. Do it before you tee off.'); return; } if (cardLocked(card)) { toast('This card locked at midnight.'); return; } }
    pickScanPhoto({cid:c.id, round}); },
  newScan(){ const ctx = S.sheet && S.sheet.ctx; if (!ctx) return; closeSheetQuiet(); pickScanPhoto(ctx); render(); },
  stopScan(){ if (SCAN_CTL) SCAN_CTL.aborted = true; closeSheet(); },
  applyScan(){ applyScan(); },
  pin(el){
    const P = S.pin; if (!P || P.busy) return; const v = el.dataset.v; const a = D.adminCode;
    if (Date.now() < (P.until || 0)) { P.err = `Too many tries. Wait ${Math.ceil((P.until - Date.now())/1000)} seconds.`; render(); return; }
    if (v === 'OK') { submitPin(); return; }
    if (v === 'C') P.val = ''; else if (v === 'B') P.val = P.val.slice(0, -1); else if (P.val.length < 8) P.val += v;
    P.err = '';
    if (P.mode === 'unlock' && a && a.len && P.val.length === a.len) { render(); submitPin(); return; }
    if (P.mode === 'confirm' && P.val.length === P.first.length) { render(); submitPin(); return; }
    render();
  },
  changePin(){ S.changing = true; S.pin = {mode:'create', val:'', first:'', err:''}; top(); render(); },
  cancelPin(){ S.changing = false; S.pin = null; render(); },
  lockAdmin(){ S.adminHash = null; S.pin = null; S.changing = false; try { localStorage.removeItem('rgc-admin'); } catch (_) {}
    if (S.myGid) { setMode(true); toast("Admin locked. You're seeing the app as a golfer."); }
    else { top(); render(); toast('Admin locked. Add yourself as a golfer on Home to see the golfer view.'); } },
  golferView(){ if (!S.myGid) { ACT.addMe(); return; } setMode(true); toast("You're seeing the app as a golfer. Tap your initials to switch back."); },
  organiserView(){ setMode(false); toast('Back to organiser view'); },
  addMe(){ closeSheetQuiet(); openSheet({type:'golfer', prefill: S.user.email}); },
  resetPin(){ askConfirm('Reset admin code?', 'Organisers can reset it. The current code stops working and you choose a new one.', 'Reset', async () => { if (await drop('config/admin')) { D.adminCode = null; S.adminHash = null; S.pin = null; try { localStorage.removeItem('rgc-admin'); } catch (_) {} render(); toast('Code cleared. Set a new one.'); } }, true); },
  async removeAdmin(el){ const e = el.dataset.email; const list = ((D.admins && D.admins.emails) || []).filter(x => x !== e); if (!list.length) return; if (await put('config/admins', Object.assign({}, D.admins, {emails:list}))) toast('Organiser removed'); }
};
const FORMS = {
  async credit(f){ if (!S.isAdmin) return; const fd = new FormData(f); const gid = String(fd.get('gid') || ''); const type = fd.get('type') === 'comp' ? 'comp' : 'twos'; const amount = creditAmount(fd);
    const g = D.golfers[gid]; if (!g) { toast('Choose a golfer'); return; } if (!isFinite(amount) || !amount || Math.abs(amount) > 500) { toast('Enter the amount they paid'); return; }
    const data = Object.assign({}, g, {credits: (g.credits || []).concat([{type, amount, at: Date.now()}])}); delete data.id;
    if (await put(`golfers/${gid}`, data)) { localSet(`golfers/${gid}`, data); render(); toast(`${firstName(g.name)}: ${type === 'twos' ? "2's" : 'monthly'} credit now ${euro(type === 'twos' ? twosCredit(gid) : compCredit(gid))}`); if (type === 'comp') syncCredit(); } },
  async creditEdit(f){ const sh = S.sheet; if (!sh || sh.type !== 'credit' || !S.isAdmin) return; const g = D.golfers[sh.id]; if (!g) return;
    const fd = new FormData(f); const i = fd.get('i'); const type = fd.get('type') === 'comp' ? 'comp' : 'twos'; const amount = creditAmount(fd);
    if (!isFinite(amount) || !amount || Math.abs(amount) > 500) { toast('Enter an amount, e.g. 8'); return; }
    const list = (g.credits || []).slice();
    if (i === 'new') list.push({type, amount, at: Date.now()});
    else { const k = Number(i); if (!list[k]) return; list[k] = Object.assign({}, list[k], {type, amount, edited: Date.now()}); }
    const data = Object.assign({}, g, {credits: list}); delete data.id;
    if (await put(`golfers/${g.id}`, data)) { localSet(`golfers/${g.id}`, data); MEMO = {}; sh.edit = null; renderSheet(); render(); toast(`${firstName(g.name)}: ${creditText(g.id) || 'no credit left'}`); if (type === 'comp' || list.some(x => x.type === 'comp')) syncCredit(); } },
  async twosAdd(f){ const sh = S.sheet; if (!sh || sh.type !== 'twos' || !S.isAdmin) return; const gids = [...f.querySelectorAll('input[name=gid]:checked')].map(i => i.value);
    if (!gids.length) { toast('Tick at least one golfer.'); return; }
    const ops = gids.map(g => ({path:`comps/${sh.cid}/twos/${sh.round}_${g}`, data: twosDoc(sh.cid, sh.round, g)}));
    if (await batch(ops)) { ops.forEach(o => localSet(o.path, o.data)); renderSheet(); render(); toast(`Added ${gids.length} to the 2's`); } },
  async signin(f){ const fd = new FormData(f); S.busy = true; render(); try { await be.signInEmail(String(fd.get('email')).trim(), String(fd.get('pw'))); } catch (e) { toast(authErr(e)); } finally { S.busy = false; render(); } },
  async signup(f){ const fd = new FormData(f); S.busy = true; render(); try { await be.signUpEmail(String(fd.get('email')).trim(), String(fd.get('pw'))); toast('Account created. Check your email to confirm it.'); } catch (e) { toast(authErr(e)); } finally { S.busy = false; render(); } },
  async comp(f){
    const fd = new FormData(f); const k = cfg(); const preset = fd.get('holes');
    const holes = holeSet(preset === 'winter' || preset === '18' ? preset : 'custom', fd.getAll('h'));
    if (!holes.length) { toast('Pick at least one hole'); return; }
    const count = Math.max(1, Math.min(5, Number(fd.get('rcount')) || 4)); const per = !!fd.get('perround');
    const rows = range(1, count).map(i => ({from: fd.get('r' + i), to: fd.get('re' + i) || fd.get('r' + i), format: per ? fd.get('rf' + i) || null : null, tee: per ? fd.get('rt' + i) || null : null, holes: per ? holeSet(fd.get('rh' + i), fd.getAll('rhh' + i)) : null}));
    if (rows.some(r => Array.isArray(r.holes) && !r.holes.length)) { toast('Tick the holes for each round set to Custom holes'); return; }
    if (rows.some(r => !r.from)) { toast('Set a date for every round'); return; }
    const test = !!fd.get('test');
    if (rows.some(r => r.to < r.from)) { toast("A round's last day can't be before its first day"); return; }
    if (rows.some(r => (parseDate(r.to) - parseDate(r.from)) / 864e5 > 13)) { toast('A round can be open for 14 days at most'); return; }
    rows.sort((a, b) => a.from.localeCompare(b.from)); const sorted = rows.map(r => r.from);
    const rounds = rows.map((r, i) => ({n:i+1, from:r.from, to:r.to, opens: be.stamp(parseDate(r.from)), closes: be.stamp(parseDate(addDays(r.to, 1))), format:r.format, tee:r.tee, holes:r.holes}));
    const ec = S.sheet.id ? D.comps[S.sheet.id] : null; const done = startedRounds(ec);
    if (done.length > count) { toast(`${done.length} rounds have already started, so the month needs at least ${done.length}.`); return; }
    // A started round keeps its days (and allowance), but its format, tees and holes can change: the cards already in are re-scored.
    done.forEach(n => { const pr = compRounds(ec).find(x => x.n === n); const eff = rcfg(ec, n); const sub = rounds.find(x => x.from === pr.from) || rounds[n - 1] || {};
      rounds[n - 1] = Object.assign({}, pr, {n, format: sub.format || null, tee: sub.tee || null, holes: sub.holes || null, allowance: eff.allowance}); });
    rounds.sort((a, b) => a.from.localeCompare(b.from)); rounds.forEach((r, i) => { if (i && r.from <= rounds[i - 1].from) r.bad = true; });
    rounds.forEach((r, i) => { if (i && r.from <= rounds[i - 1].to) r.bad = true; });
    if (rounds.some(r => r.bad)) { toast("Rounds can't overlap: each one has to start after the one before ends."); return; }
    const best = Math.min(count, Math.max(1, Number(fd.get('best')) || count));
    const id = S.sheet.id || newId(); const prev = D.comps[id] || {}; const format = fd.get('format') || 'stableford';
    const pointsSystem = fd.get('pointsSystem') === 'field' ? 'field' : 'fixed';
    const bpOn = !!fd.get('bpOn'); const bpv = {on: true, w: num(fd.get('bpW'), 50), r: num(fd.get('bpR'), 30), b: num(fd.get('bpB'), 20), onePer: !!fd.get('bpOne')};
    if (bpOn && bpv.w + bpv.r + bpv.b > 100) { toast('The prize percentages add up to more than 100.'); return; }
    const data = Object.assign({}, prev, {bestPrize: bpOn ? bpv : {on: false}, test, pointsSystem, rankBy: fd.get('rankBy') === 'score' ? 'score' : 'league', payDeadline: !!fd.get('payDeadline'), name: String(fd.get('name') || '').trim() || (test ? 'Test month' : `${dParts(sorted[0]).month} ${FORMATS[format].short}`), date: sorted[0], rounds, best, format, holes, tee: fd.get('tee') || k.tee, fee: num(fd.get('fee'), k.fee), allowance: num(fd.get('allowance'), k.allowance), status: prev.status || 'open', createdAt: prev.createdAt || Date.now()});
    delete data.id;
    const save = async () => { if (await put(`comps/${id}`, data)) { localSet(`comps/${id}`, data); MEMO = {}; closeSheetQuiet(); S.view = 'comps'; S.compId = id; S.card = null; S.compTab = 'entries'; top(); render(); toast(prev.name ? 'Competition updated' : 'Month created'); } };
    const moved = ec ? rescoreText(ec, Object.assign({}, data, {id}), done) : '';
    if (moved) askConfirm('Re-score cards already in?', moved, 'Save and re-score', save); else await save();
  },
  async addEntries(f){
    const fd = new FormData(f); const ids = fd.getAll('gid'); const pay = fd.get('pay') || ''; const c = D.comps[S.compId];
    if (!c) return; if (!ids.length) { toast('Tick at least one golfer'); return; }
    if (await batch(ids.map(gid => ({path:`comps/${c.id}/entries/${gid}`, data:{compId:c.id, golferId:gid, paid:!!pay, method:pay || null, paidAt: pay ? new Date().toISOString() : null, createdAt:Date.now()}})))) { closeSheet(); toast(`${ids.length} ${ids.length === 1 ? 'entry' : 'entries'} added`); }
  },
  async golfer(f){
    const fd = new FormData(f); const name = String(fd.get('name') || '').trim(); if (!name) { toast('Add a name'); return; }
    const email = normEmail(fd.get('email')); if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast('That email doesn\'t look right'); return; }
    const id = S.sheet.id || newId(); const prev = D.golfers[id] || {}; const oldEmail = golferEmails()[id];
    if (email && D.members[email] && D.members[email].golferId !== id) { toast(`${email} is already used by ${gName(D.members[email].golferId)}`); return; }
    const gdata = Object.assign({}, prev, {name, hi: parseHi(fd.get('hi')), gender: fd.get('gender') === 'L' ? 'L' : 'M', createdAt: prev.createdAt || Date.now()}); delete gdata.id; delete gdata.hcp;
    const start = S.sheet.id ? parseHi(fd.get('start')) : gdata.hi; gdata.hcpStart = start !== null ? start : (isNum(prev.hcpStart) ? prev.hcpStart : gdata.hi); gdata.hcpStartAt = prev.hcpStartAt || todayIso();
    const savedG = D.golfers[id]; D.golfers[id] = Object.assign({}, gdata, {id}); MEMO = {}; const l = hcpLedger()[id]; if (savedG) D.golfers[id] = savedG; else delete D.golfers[id]; MEMO = {};
    gdata.hcp = l ? l.current : gdata.hi;
    const ops = [{path:`golfers/${id}`, data:gdata}];
    if (oldEmail && oldEmail !== email) ops.push({path:`members/${oldEmail}`, del:true});
    if (email) ops.push({path:`members/${email}`, data:{golferId:id, name}});
    if (await batch(ops)) { closeSheet(); toast(prev.name ? 'Golfer updated' : `${name} added`); }
  },
  async shots(f){ const {cid, round, gid} = S.card; const prev = cardOf(cid, round, gid); const v = parseInt(new FormData(f).get('shots'), 10); const g = D.golfers[gid];
    const data = Object.assign(cardBase(cid, round, gid), {shots: isFinite(v) ? v : null, updatedAt:Date.now(), updatedBy:S.user.uid});
    if (await put(`comps/${cid}/cards/${round}_${gid}`, data)) { closeSheet(); toast('Shots updated'); } },
  async joinReq(f){ const fd = new FormData(f); const name = String(fd.get('name') || '').trim().replace(/\s+/g, ' ').slice(0, 60); if (!name) { toast('Add your name'); return; }
    const raw = String(fd.get('hi') || '').trim(); const hi = parseHi(raw); if (raw && (hi === null || hi < -10 || hi > 54)) { toast('That handicap doesn\'t look right'); return; }
    const data = {name, hi, gender: fd.get('jgender') === 'L' ? 'L' : 'M', email: S.user.email, createdAt: Date.now()};
    if (await put('requests/' + S.user.email, data)) { D.myReq = data; render(); toast('Request sent to the organiser'); sendNotify('New join request', `${name} wants to join. Open the app to let them in.`, 'wave'); } },
  async approveJoin(f){ const fd = new FormData(f); const email = S.sheet && S.sheet.email; if (!email) return;
    const link = String(fd.get('link') || ''); const ops = [{path:'requests/' + email, del:true}];
    if (D.members[email]) { if (await batch(ops)) { closeSheet(); toast('That email is already on the list'); } return; }
    if (link && D.golfers[link]) {
      const old = golferEmails()[link]; if (old) ops.push({path:'members/' + old, del:true});
      ops.push({path:'members/' + email, data:{golferId:link, name:gName(link)}});
      if (await batch(ops)) { delete D.requests[email]; closeSheet(); toast(`${gName(link)} can now sign in with ${email}`); } return;
    }
    const name = String(fd.get('name') || '').trim(); if (!name) { toast('Add a name'); return; }
    const hi = parseHi(fd.get('hi')); const id = newId();
    ops.push({path:'golfers/' + id, data:{name, hi, hcp:hi, hcpStart:hi, hcpStartAt:todayIso(), gender: fd.get('gender') === 'L' ? 'L' : 'M', createdAt:Date.now()}}, {path:'members/' + email, data:{golferId:id, name}});
    if (await batch(ops)) { delete D.requests[email]; closeSheet(); toast(`${name} added. They're in now.`); } },
  async addAdmin(f){ const e = normEmail(new FormData(f).get('email')); if (!e) return; const list = [...new Set(((D.admins && D.admins.emails) || []).concat(e))]; if (await put('config/admins', Object.assign({}, D.admins, {emails:list}))) toast(`${e} is now an organiser`); }
};
let settingsTimer = null;
function saveSettings(){
  const g = id => document.getElementById(id); const k = cfg();
  const n = (id, d) => { const el = g(id); const v = el ? parseFloat(el.value) : NaN; return isFinite(v) ? v : d; };
  const course = {parM:[], siM:[], parL:[], siL:[]};
  range(1,18).forEach(h => { course.parM.push(n('c-pm-'+h, k.course.parM[h-1])); course.siM.push(n('c-sm-'+h, k.course.siM[h-1])); course.parL.push(n('c-pl-'+h, k.course.parL[h-1])); course.siL.push(n('c-sl-'+h, k.course.siL[h-1])); });
  const rev = String((g('s-rev') || {}).value || '').trim().replace(/^https?:\/\/(www\.)?revolut\.me\//i, '').replace(/^@/, '').replace(/\/.*$/, '');
  const data = { fee:n('s-fee', k.fee), revtag:rev, prize:[n('s-p1', k.prize[0]), n('s-p2', k.prize[1] != null ? k.prize[1] : 0)], points:[n('s-pt1', k.points[0]), n('s-pt2', k.points[1]), n('s-pt3', k.points[2]), n('s-pt4', k.points[3])], entryPoint:n('s-pte', k.entryPoint), rounds: Math.max(1, Math.min(5, n('s-rounds', k.rounds))), best: Math.max(1, Math.min(5, n('s-best', k.best))), roundDay: Math.max(0, Math.min(6, Math.round(n('s-rday', roundDays().dow)))), roundDays: Math.max(1, Math.min(7, Math.round(n('s-rdays', roundDays().len)))), allowance:n('s-allow', k.allowance), tee:(g('s-tee') || {}).value || k.tee, course, bands: (() => { const a = n('s-b1', k.bands[0]), b = n('s-b2', k.bands[1]); return a < b ? [a, b] : k.bands; })(), cutWin:[n('s-w1', k.cutWin[0]), n('s-w2', k.cutWin[1]), n('s-w3', k.cutWin[2])], cutRun:[n('s-r1', k.cutRun[0]), n('s-r2', k.cutRun[1]), n('s-r3', k.cutRun[2])], riseBy:n('s-rb', k.riseBy), riseAfter:Math.max(1, Math.round(n('s-ra', k.riseAfter))), holdMonths:Math.max(1, Math.round(n('s-hold', k.holdMonths))), hcpV:3, hcpMax:n('s-hm', k.hcpMax), twosOn: g('s-twosOn') ? g('s-twosOn').checked : !!k.twosOn, twosFee: Math.max(1, n('s-twosFee', k.twosFee)),
    photoRequired: g('s-photoReq') ? g('s-photoReq').checked : k.photoRequired !== false, photoFrom: (g('s-photoReq') && g('s-photoReq').checked && k.photoRequired === false) ? Date.now() : (k.photoFrom || null) };
  D.settings = data; MEMO = {};
  clearTimeout(settingsTimer); settingsTimer = setTimeout(async () => { if (await put('config/settings', data)) { syncHandicaps(); toast('Settings saved'); } }, 400);
}

/* ---------- Prepaid credit: money paid in advance, recorded by the organiser on the golfer ----------
   2's credit: the golfer is put in (and paid) each round they start, one round's fee at a time, oldest first.
   Monthly credit: the organiser's app enters the golfer in each open month and marks it paid. */
function creditIn(gid, type){ const g = D.golfers[gid]; return ((g && g.credits) || []).filter(x => x.type === type).reduce((a, x) => a + (Number(x.amount) || 0), 0); }
function twosCreditUse(){
  if (MEMO.twosCredit) return MEMO.twosCredit; const fee = twosFee(); const covered = new Set(); const left = {};
  const claims = Object.values(D.twos).filter(t => t.claimed && t.claimMethod === 'credit' && !t.paid && D.comps[t.compId] && !D.comps[t.compId].test).sort((a, b) => (Number(a.claimedAt) || 0) - (Number(b.claimedAt) || 0));
  claims.forEach(t => { const g = t.golferId; if (left[g] === undefined) left[g] = creditIn(g, 'twos'); if (left[g] >= fee - 1e-9) { covered.add(`${t.compId}/${t.round}_${g}`); left[g] -= fee; } });
  return (MEMO.twosCredit = {covered, left});
}
function twosCredit(gid){ const L = twosCreditUse().left; return L[gid] !== undefined ? L[gid] : creditIn(gid, 'twos'); }
function compCredit(gid){ return creditIn(gid, 'comp') - Object.values(D.entries).filter(e => e.golferId === gid && e.paid && e.method === 'credit' && D.comps[e.compId] && !D.comps[e.compId].test).reduce((a, e) => a + compFee(D.comps[e.compId]), 0); }
function creditText(gid){
  const t = twosCredit(gid), m = compCredit(gid), out = [];
  if (Math.abs(creditIn(gid, 'twos')) > 0.004) out.push(`2's ${euro(t)} left${twosFee() ? ` (${Math.floor(t / twosFee() + 1e-9)} round${Math.floor(t / twosFee() + 1e-9) === 1 ? '' : 's'})` : ''}`);
  if (Math.abs(creditIn(gid, 'comp')) > 0.004) { const f = cfg().fee; out.push(`Monthly ${euro(m)} left${f ? ` (${Math.floor(m / f + 1e-9)} month${Math.floor(m / f + 1e-9) === 1 ? '' : 's'})` : ''}`); }
  return out.join(' · ');
}
// Organiser's app: enter golfers with monthly credit in each open month that still has rounds to play, and mark them paid.
let creditBusy = false, creditTimer = null;
function scheduleCreditSync(){ if (!S.adminRole) return; clearTimeout(creditTimer); creditTimer = setTimeout(syncCredit, 1500); }
async function syncCredit(){
  if (!S.adminRole || creditBusy || !S.loaded.golfers || !S.loaded.comps || !S.loaded.entries) return; creditBusy = true;
  try {
    const ops = []; const names = []; const left = {};
    const comps = Object.values(D.comps).filter(c => c.status === 'open' && !c.test && compRounds(c).some(r => roundState(r) !== 'played')).sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    Object.values(D.golfers).filter(g => Math.abs(creditIn(g.id, 'comp')) > 0.004).forEach(g => { left[g.id] = compCredit(g.id); });
    comps.forEach(c => Object.keys(left).forEach(gid => {
      const fee = compFee(c); const e = entryOf(c.id, gid); if (e && e.paid) return; if (left[gid] < fee - 1e-9) return;
      const data = Object.assign({compId:c.id, golferId:gid, createdAt:Date.now(), claimed:false, claimMethod:null, claimedAt:null}, e || {}, {paid:true, method:'credit', paidAt:new Date().toISOString()}); delete data.id;
      ops.push({path:`comps/${c.id}/entries/${gid}`, data}); left[gid] -= fee; names.push(`${firstName(gName(gid))} (${c.name})`);
    }));
    if (ops.length && await batch(ops)) { ops.forEach(o => localSet(o.path, o.data)); render(); toast(`Entered from credit: ${names.join(', ')}`); }
  } finally { creditBusy = false; }
}

/* ---------- 2's club: €2 a round, opt in when you start; gross 2s share the pot; no 2s and it rolls over ---------- */
function twosOn(){ return !!cfg().twosOn; }
function twosFee(){ const f = Number(cfg().twosFee); return isFinite(f) && f > 0 ? f : 2; }
function twosOf(cid, round, gid){ return D.twos[`${cid}/${round}_${gid}`] || null; }
function twosFor(cid, round){ return Object.values(D.twos).filter(t => t.compId === cid && Number(t.round) === Number(round) && D.golfers[t.golferId]); }
// A 2 counts on a complete card ticked as signed. A hole-in-one takes the whole pot, whatever 2s there are.
function twosHits(sc){ const ok = sc && sc.complete && sc.marked && sc.photoOk; const rows = ok ? sc.rows.filter(r => typeof r.g === 'number' && r.g <= 2) : [];
  return {aces: rows.filter(r => r.g === 1).map(r => r.h), twos: rows.filter(r => r.g === 2).map(r => r.h)}; }
function twosRef(c, n, g){ return `2s R${n} ${dParts(c.date).mon} - ${g ? g.name : ''}`; }
// Every round in date order: the pot is this round's paid €2s plus anything rolled over from rounds with no 2s.
// Only golfers who have paid their €2 can win. Each 2 is a share (each ace, if anyone has one); shares are
// rounded down to whole euros and what's left over stays in the pot for the next round.
function twosLedger(){
  if (MEMO.twos) return MEMO.twos;
  const fee = twosFee(); const out = []; let carry = 0; const rounds = [];
  Object.values(D.comps).filter(c => !c.test).forEach(c => compRounds(c).forEach(r => rounds.push({c, r})));
  rounds.sort((a, b) => String(a.r.from).localeCompare(String(b.r.from)) || String(a.c.date || '').localeCompare(String(b.c.date || '')));
  rounds.forEach(({c, r}) => {
    const state = c.status === 'final' ? 'played' : roundState(r); const ts = twosFor(c.id, r.n);
    const paid = ts.filter(t => twosPayState(t) === 'paid').length; const pot = carry + paid * fee;
    const hits = ts.map(t => Object.assign({gid: t.golferId, t}, twosHits(scoreCard(c, r.n, t.golferId)))).filter(w => w.aces.length || w.twos.length);
    const paidHits = hits.filter(w => twosPayState(w.t) === 'paid'); const ace = paidHits.some(w => w.aces.length);
    const winners = paidHits.map(w => Object.assign({}, w, {ace, holes: ace ? w.aces : w.twos})).filter(w => w.holes.length);
    const shares = winners.reduce((a, w) => a + w.holes.length, 0);
    winners.forEach(w => { w.won = shares ? Math.floor(pot * w.holes.length / shares + 1e-9) : 0; });
    winners.sort((a, b) => b.holes.length - a.holes.length || byName(D.golfers[a.gid], D.golfers[b.gid]));
    const leftover = shares ? Math.round((pot - winners.reduce((a, w) => a + w.won, 0)) * 100) / 100 : 0;
    const unpaidHits = hits.filter(w => twosPayState(w.t) !== 'paid').map(w => Object.assign({}, w, {ace: w.aces.length > 0, holes: w.aces.length ? w.aces : w.twos, ps: twosPayState(w.t)}));
    const inCount = ts.filter(twosIn).length, toConfirm = ts.filter(t => twosPayState(t) === 'claimed').length, pending = ts.filter(t => twosPayState(t) === 'unpaid').length;
    const item = {c, r, state, entrants: ts, paid, inCount, toConfirm, pending, carryIn: carry, pot, winners, shares, ace, leftover, unpaidHits, rolled: state === 'played' ? (shares ? leftover : pot) : 0};
    // Closed by the organiser: the result is frozen as it was when closed, whatever changes later.
    const rec = twosClosedRec(c, r.n);
    if (rec) {
      const fw = (rec.winners || []).map(w => ({gid: w.gid, holes: w.holes || [], ace: !!w.ace, won: Number(w.won) || 0, aces: w.ace ? (w.holes || []) : [], twos: w.ace ? [] : (w.holes || [])}));
      const sig = ws => ws.map(w => `${w.gid}:${w.holes.length}:${w.won}`).sort().join('|');
      Object.assign(item, {state: 'played', closed: rec, paid: Number(rec.paid) || 0, inCount: Number(rec.paid) || 0, toConfirm: 0, pending: 0, carryIn: Number(rec.carryIn) || 0, pot: Number(rec.pot) || 0, winners: fw, shares: fw.reduce((a, w) => a + w.holes.length, 0), ace: !!rec.ace, leftover: Number(rec.leftover) || 0, unpaidHits: [], rolled: Number(rec.rolled) || 0, changed: sig(fw) !== sig(winners) || Math.abs((Number(rec.pot) || 0) - pot) > 0.004});
    }
    out.push(item);
    if (item.state === 'played') carry = item.rolled;
  });
  return (MEMO.twos = out);
}
function twosRecord(L){ return {closedAt: Date.now(), by: S.user.uid, pot: L.pot, carryIn: L.carryIn, paid: L.paid, ace: !!L.ace, leftover: L.shares ? L.leftover : 0, rolled: L.shares ? L.leftover : L.pot, winners: L.winners.map(w => ({gid: w.gid, holes: w.holes, ace: !!w.ace, won: w.won}))}; }
function twosClosedRec(c, n){ const m = c && c.twosClosed; return m && typeof m === 'object' ? (m[String(n)] || null) : null; }
// Once the organiser closes a round's 2's, golfers can join (and pay for) the next round of the month straight away.
function twosEarly(c, n){ if (!c || c.status !== 'open' || n <= 1) return false; const r = compRounds(c).find(x => x.n === Number(n));
  return !!(r && roundState(r) === 'upcoming' && twosClosedRec(c, n - 1)); }
// The organiser can close a round's 2's once it's over (or Sunday evening): it then stops taking golfers, and the
// result is fixed. Rounds that aren't closed are settled automatically when the weekend ends, as before.
function twosCloseDue(x){ if (!x || x.closed || x.c.status === 'final' || x.state === 'upcoming') return false;
  return x.state === 'played' || (iso(new Date()) === x.r.to && new Date().getHours() >= 18); }
function twosItem(cid, n){ return twosLedger().find(x => x.c.id === cid && x.r.n === Number(n)) || null; }
function twosNow(){ const L = twosLedger(); return L.find(x => x.state === 'open') || L.find(x => x.state === 'upcoming') || L.slice().reverse().find(x => x.state === 'played') || null; }
function twosDesc(w){ const what = w.ace ? (w.holes.length > 1 ? `${w.holes.length} holes-in-one` : 'hole-in-one') : (w.holes.length > 1 ? `${w.holes.length} twos` : '2'); return w.holes.length > 1 ? `${what}: ${w.holes.map(ord).join(', ')}` : `${what} on the ${ord(w.holes[0])}`; }
function twosWho(w, money){ return `${gName(w.gid)} (${twosDesc(w)})${money ? ' ' + euro(w.won) : ''}`; }
function twosResult(x){
  if (x.winners.length) return x.winners.map(w => twosWho(w, x.state === 'played')).join(' · ') + (x.state === 'played' && x.leftover > 0.004 ? ` · ${euro(x.leftover)} left over rolls on` : '');
  return x.state === 'played' ? `No 2s · ${euro(x.pot)} rolled over` : 'No 2s yet';
}
// Nobody is in the 2's without paying, and it's paid before teeing off: while the round is open, before the
// golfer starts their round or within 10 minutes of starting it. After that they can't join or say they've paid.
function twosWindowOpen(cid, round, gid){
  const c = D.comps[cid]; const r = c && compRounds(c).find(x => x.n === Number(round));
  if (!c || c.test || c.status !== 'open' || !r || twosClosedRec(c, r.n)) return false;
  if (roundState(r) !== 'open') return twosEarly(c, r.n);
  const card = cardOf(cid, round, gid); if (!cardStarted(card)) return true;
  return !cardLocked(card) && Date.now() - msOf(card.startedAt) < 600000;
}
// paid: confirmed by the organiser · claimed: says they've paid (in, waiting to be confirmed)
// unpaid: joined, can still pay before teeing off · lapsed: didn't pay in time, so not in
function twosByCredit(t){ return !!(t && !t.paid && t.claimed && t.claimMethod === 'credit' && twosCreditUse().covered.has(`${t.compId}/${t.round}_${t.golferId}`)); }
function twosPayState(t){ if (!t) return 'none'; if (t.paid || twosByCredit(t)) return 'paid'; if (t.claimed && t.claimMethod !== 'credit') return 'claimed'; return twosWindowOpen(t.compId, t.round, t.golferId) ? 'unpaid' : 'lapsed'; }
function twosMethod(t){ return t.paid ? (METHODS[t.method] || 'Paid') : twosByCredit(t) ? METHODS.credit : ''; }
function twosIn(t){ const ps = twosPayState(t); return ps === 'paid' || ps === 'claimed'; }
function canJoinTwos(cid, round){ const me = S.myGid; return !!(twosOn() && me && !twosOf(cid, round, me) && twosWindowOpen(cid, round, me)); }
// Home note when a golfer's monthly entry was paid from the last of their credit.
function creditHomeNote(c){
  const me = S.myGid; if (!me || S.isAdmin || !c || Math.abs(creditIn(me, 'comp')) < 0.004) return '';
  const e = entryOf(c.id, me); if (!e || !e.paid || e.method !== 'credit' || compCredit(me) >= compFee(c) - 1e-9) return '';
  return `<p class="credit-note home"><b>This is your last month's credit.</b> ${esc(c.name)} was paid from the last of it. Pay the organiser again to have next month paid automatically.</p>`;
}
function twosPanelHtml(x, big){
  const me = S.myGid; const open = x.state === 'open'; const early = twosEarly(x.c, x.r.n); const mine = me ? twosOf(x.c.id, x.r.n, me) : null; const fee = twosFee();
  const lbl = x.state === 'upcoming' ? `Round ${x.r.n} opens ${dParts(x.r.from).dow} ${dParts(x.r.from).day} ${dParts(x.r.from).mon}` : `Round ${x.r.n}${open ? ' · open now' : ' · ' + esc(x.c.name)}`;
  let h = `<section class="twos ${big ? 'big' : ''}"><div class="twos-top"><span class="twos-badge" aria-hidden="true">2</span><div class="twos-main"><span class="label">2's club · ${lbl}</span><b class="twos-pot">${euro(x.pot)}</b>
    <small>${x.state === 'upcoming' ? `${euro(fee)} a round to join · ` : ''}${x.carryIn > 0.004 ? `${euro(x.carryIn)} rolled over` : 'Nothing rolled over'}${x.state !== 'upcoming' ? ` · ${x.state === 'played' ? x.paid : x.inCount} in` : ''}${S.isAdmin && x.toConfirm ? ` · ${x.toConfirm} to confirm` : ''}</small></div></div>`;
  if (x.closed && !big && x.r.to >= iso(new Date())) h += `<p class="hint" style="margin:0 0 6px"><b>Closed.</b> The organiser has closed the 2's for this round.</p>`;
  const blind2 = blindRound(x.c, x.r.n);
  if (blind2 && x.state === 'open') h += `<p class="blindline" style="margin:0 0 6px">This round's 2's show once your own card is in.</p>`;
  else if (x.winners.length) h += `<p class="twos-win">${x.ace ? (x.state === 'played' ? 'Hole-in-one! Won by ' : 'Hole-in-one! It takes the pot: ') : x.state === 'played' ? 'Won by ' : 'In the 2s so far: '}${esc(twosResult(x))}</p>`;
  if (x.state === 'upcoming') { const L = twosLedger(); const i = L.indexOf(x); const prev = i > 0 ? L.slice(0, i).reverse().find(y => y.state === 'played' && (y.entrants.length || y.closed)) : null;
    if (prev) h += `<p class="hint" style="margin:0 0 6px">Round ${prev.r.n}${prev.c.id !== x.c.id ? ' · ' + esc(prev.c.name) : ''}: ${esc(twosResult(prev))}.</p>`; }
  const myHit = me && x.unpaidHits.find(w => w.gid === me);
  if (blind2 && x.state === 'open') {}
  else if (myHit && !S.isAdmin) h += `<p class="twos-warn">${myHit.ps === 'claimed' ? `Your ${esc(twosDesc(myHit))} counts once the organiser confirms your ${euro(fee)}.` : `Your ${esc(twosDesc(myHit))} doesn't count: your ${euro(fee)} wasn't paid before you teed off.`}</p>`;
  else if (open && !x.winners.length) h += `<p class="hint">No 2s yet. A gross 2 on any hole wins the pot. If nobody gets one, it all rolls over to the next round.</p>`;
  else if (early) h += `<p class="hint">You can join the next round's 2's now. A gross 2 on any hole wins the pot.</p>`;
  else if (x.state === 'played') h += `<p class="hint">No 2s, so the ${euro(x.pot)} rolled over.</p>`;
  if (me && (open || early) && !S.isAdmin) {
    const ps = twosPayState(mine); const id = `${x.c.id}/${x.r.n}_${me}`;
    const cr = twosCredit(me), lastNow = mine && twosByCredit(mine) && cr < fee - 1e-9, lastNext = !mine && canJoinTwos(x.c.id, x.r.n) && cr >= fee - 1e-9 && cr < 2 * fee - 1e-9;
    if (lastNow || lastNext) h += `<p class="credit-note"><b>This is your last round's credit for the 2's.</b> ${lastNow ? 'After this round' : 'After you use it'}, pay the organiser again to keep being put in automatically.</p>`;
    if (mine && ps === 'lapsed') h += `<p class="hint">You're not in the 2's this round: it wasn't paid before you teed off.</p>`;
    else if (mine) h += `<div class="twos-me ${ps}"><span>${ps === 'paid' ? (twosByCredit(mine) ? `You're in · paid from credit (${euro(twosCredit(me))} left)` : "You're in · paid") : ps === 'claimed' ? "You're in · the organiser is confirming your payment" : `Not in yet · pay ${euro(fee)} before you tee off`}</span>${ps === 'unpaid' ? `<button class="btn small primary" data-act="twosPay" data-id="${esc(id)}">Pay ${euro(fee)}</button>` : ''}</div>`;
    else if (canJoinTwos(x.c.id, x.r.n) && twosCredit(me) >= fee - 1e-9) h += `<div class="twos-me"><span>You've ${euro(twosCredit(me))} of 2's credit. You're put in automatically when you start your round${early ? ', or join now' : ''}.</span><button class="btn small primary" data-act="twosJoin" data-cid="${esc(x.c.id)}" data-round="${x.r.n}">Join now</button></div>`;
    else if (canJoinTwos(x.c.id, x.r.n)) h += `<div class="twos-me"><span>${cardStarted(cardOf(x.c.id, x.r.n, me)) ? "Not in the 2's? You can still join for 10 minutes after starting." : !entryOf(x.c.id, me) ? `Not in ${esc(x.c.name)}? You can play the 2's on its own ${early ? 'next' : 'this'} round.` : early ? "Playing next round? Join the 2's now." : "Playing this round? Join the 2's before you tee off."}</span><button class="btn small primary" data-act="twosJoin" data-cid="${esc(x.c.id)}" data-round="${x.r.n}">Join &amp; pay ${euro(fee)}</button></div>`;
    else if (cardStarted(cardOf(x.c.id, x.r.n, me))) h += `<p class="hint">You're not in the 2's this round.</p>`;
  }
  if (!big) h += `<button class="textbtn" data-act="twosTable">2's club results and rules</button>`;
  return h + '</section>';
}
function twosTableHtml(){
  if (!twosOn()) return `<section class="empty"><p class="hint">The 2's club isn't running. The organiser can turn it on in Admin.</p></section>`;
  const L = twosLedger(); const x = twosNow(); const fee = twosFee();
  let h = x ? twosPanelHtml(x, true) : '';
  h += `<div class="panel twos-rules"><b>How it works</b><ul><li>Open to everyone on the golfer list, round by round. You don't have to be in the monthly competition.</li><li>${euro(fee)} a round, <b>paid before you tee off</b>. Tap <b>Join &amp; pay</b> on Home, or say yes when you tap <b>Start my round</b>, then pay on Revolut and tap <b>I've paid</b>. Nobody is in without paying.</li><li>Not paid within 10 minutes of starting your round? You're not in that round.</li><li>The organiser checks each payment in Revolut. A 2 counts once it's confirmed.</li><li>A gross 2 on any hole wins the pot, on a signed card entered by midnight.</li><li>Two or more 2s? Each 2 is a share, so two 2s get a double share.</li><li><b>A hole-in-one takes the whole pot</b>, however many 2s there are. Two aces share it.</li><li>Shares are rounded down to the euro. Anything left over stays in the pot for the next round.</li><li>No 2s that round? The whole pot rolls over to the next one.</li><li>The organiser pays winners on Revolut.</li></ul></div>`;
  const done = L.filter(i => i.state === 'played' && (i.entrants.length || i.carryIn > 0.004)).reverse();
  if (done.length) h += `<div class="sec-head"><h2>Results</h2></div><ul class="list">${done.map(i => `<li><div class="row twos-row"><span class="row-date"><b>R${i.r.n}</b>${esc(dParts(i.r.from).mon)}</span><span class="row-main"><span class="row-title">${i.ace ? 'Hole-in-one! ' : ''}${i.winners.length ? esc(i.winners.map(w => gName(w.gid)).join(', ')) : 'No 2s'}</span><span class="row-sub">${i.winners.length ? i.winners.map(w => `${esc(firstName(gName(w.gid)))}: ${esc(twosDesc(w))} · <b>${euro(w.won)}</b>`).join('<br>') : `${euro(i.pot)} rolled over`}${i.winners.length && i.leftover > 0.004 ? `<br>${euro(i.leftover)} left over, rolled on` : ''}<br>${i.entrants.length} in${i.carryIn > 0.004 ? ` · ${euro(i.carryIn)} rolled in` : ''}</span></span><span class="twos-amt ${i.winners.length ? 'won' : ''}">${euro(i.pot)}</span></div></li>`).join('')}</ul>`;
  const paidOut = L.filter(i => i.state === 'played').reduce((a, i) => a + i.winners.reduce((b, w) => b + w.won, 0), 0);
  if (paidOut > 0.004) h += `<p class="hint" style="margin-top:10px">${euro(paidOut)} won in the 2's club so far.</p>`;
  return h;
}
function sheetTwosPay(){
  const t = D.twos[S.sheet.id]; if (!t) return null; const c = D.comps[t.compId]; const g = D.golfers[t.golferId]; const k = cfg(); if (!c || !g) return null;
  const fee = twosFee(); const ref = twosRef(c, t.round, g); const ps = twosPayState(t); const me = t.golferId === S.myGid;
  const status = ps === 'paid' ? 'Paid · ' + twosMethod(t) : ps === 'claimed' ? claimText(t) : ps === 'lapsed' ? 'Not paid before teeing off' : 'Not paid yet';
  let h = `<h3>2's club ${euro(fee)}</h3><p class="sub">${esc(g.name)} · round ${t.round} · ${esc(c.name)} · <b>${esc(status)}</b></p>`;
  if (S.isAdmin) {
    if (ps === 'claimed') h += `<p class="notebox">${esc(firstName(g.name))} says they paid. Look for <b>${esc(ref)}</b> or their name in your Revolut, then mark it below.</p>`;
    h += `<span class="label">Mark as</span><div class="paygrid three">${[['revolut','Revolut app'],['card','Card (Revolut)'],['','Not paid']].map(([m,l]) => `<button class="paybtn ${(m ? (t.paid && t.method === m) : !t.paid) ? 'on' : ''}" data-act="twosMark" data-id="${esc(S.sheet.id)}" data-m="${m}">${l}</button>`).join('')}</div>`;
    if (!me) return h;
  }
  if (ps === 'paid') return h + `<p class="hint">Thanks, you're paid for the 2's this round.</p>`;
  if (ps === 'lapsed') return h + `<p class="notebox">The 2's has to be paid before you tee off, so you're not in this round. You can join again next round.</p>`;
  if (ps === 'unpaid') h += `<p class="notebox">You're only in the 2's once you've paid. Pay now, before you tee off, then tap I've paid.</p>`;
  h += `<div class="revbox"><span class="label">Pay with Revolut</span><a class="btn primary block" href="${esc(revUrl())}" target="_blank" rel="noopener">Pay ${euro(fee)} · revolut.me/${esc(k.revtag)}</a>
    <p class="hint">Opens Revolut. No Revolut account? The same page takes a debit card, Apple Pay or Google Pay.</p>
    <span class="label">Reference</span><div class="refrow"><code id="refcode">${esc(ref)}</code><button class="btn small" data-act="copy" data-text="${esc(ref)}">Copy</button></div><p class="hint">Add this as the note so the organiser can match your payment.</p></div>`;
  if (me && !S.isAdmin) h += ps === 'claimed'
    ? `<div class="claimbox"><b>Thanks, you're in. The organiser will confirm it.</b><span class="hint">${esc(claimText(t))}.</span>${twosWindowOpen(t.compId, t.round, t.golferId) ? `<button class="textbtn" data-act="twosClaim" data-m="">I haven't paid yet</button>` : ''}</div>`
    : `<span class="label">Once you've paid, tell the organiser</span><div class="paygrid"><button class="paybtn" data-act="twosClaim" data-m="revolut">I paid in the Revolut app</button><button class="paybtn" data-act="twosClaim" data-m="card">I paid by card</button></div>`;
  return h;
}
// Organiser: one round of the 2's club, with payments, adding golfers and sharing the result.
function sheetTwos(){
  const c = D.comps[S.sheet.cid]; if (!c) return null; const n = S.sheet.round; const x = twosItem(c.id, n); if (!x) return null; const fee = twosFee();
  const rs = compRounds(c);
  let h = `<h3>2's club</h3><p class="sub">${esc(c.name)} · ${euro(fee)} a round</p>`;
  h += `<div class="bsel" role="group" aria-label="Round">${rs.map(r => `<button data-act="twosRound" data-v="${r.n}" aria-pressed="${r.n === n}">R${r.n}</button>`).join('')}</div>`;
  h += `<dl class="figs four money"><div><dt>In</dt><dd>${x.state === 'played' ? x.paid : x.inCount}</dd></div><div><dt>Confirmed</dt><dd>${x.paid}</dd></div><div><dt>Rolled over</dt><dd>${euro(x.carryIn)}</dd></div><div><dt>Pot</dt><dd>${euro(x.pot)}</dd></div></dl>`;
  h += `<p class="twos-win">${esc(x.state === 'upcoming' ? 'Not started yet' : twosResult(x))}</p>`;
  if (x.closed) h += `<p class="notebox ok"><b>Closed ${esc(whenText(x.closed.closedAt))}.</b> The result is fixed, and nobody can join or pay for this round.${x.changed ? ' <b>Cards or payments have changed since you closed it.</b> Reopen and close it again to update the result.' : ''}</p>`;
  const rows = x.entrants.map(t => ({t, g: D.golfers[t.golferId], ps: twosPayState(t)})).sort((a, b) => byName(a.g, b.g));
  const id = t => `${c.id}/${n}_${t.golferId}`;
  const b = (t, m, label, primary) => `<button class="btn small ${primary ? 'primary' : ''}" data-act="twosMark" data-id="${esc(id(t))}" data-m="${m}">${label}</button>`;
  if (rows.length) h += `<ul class="grp paylist" style="margin-top:10px">${rows.map(r => `<li><span class="avatar sm">${esc(initials(r.g.name))}</span><span class="grp-main"><b>${esc(r.g.name)}${entryOf(c.id, r.t.golferId) ? '' : ` <span class="tbadge">2's only</span>`}</b><small>${r.ps === 'paid' ? esc(twosMethod(r.t)) : r.ps === 'claimed' ? esc(claimText(r.t)) + (r.t.claimedAt ? ' ' + esc(whenText(r.t.claimedAt)) : '') + ' · ref “' + esc(twosRef(c, n, r.g)) + '”' : r.ps === 'lapsed' ? 'Not paid before teeing off · not in' : 'Joined · not paid yet'}${cardStarted(cardOf(c.id, n, r.t.golferId)) ? ' · started ' + esc(whenText(cardOf(c.id, n, r.t.golferId).startedAt)) : ''}${(x.winners.find(w => w.gid === r.t.golferId) || {}).holes ? ' · <span class="twos-hit">' + esc(twosDesc(x.winners.find(w => w.gid === r.t.golferId))) + (x.state === 'played' ? ' · ' + euro(x.winners.find(w => w.gid === r.t.golferId).won) : '') + '</span>' : ''}${x.unpaidHits.find(w => w.gid === r.t.golferId) ? ' · <span class="twos-warn">' + esc(twosDesc(x.unpaidHits.find(w => w.gid === r.t.golferId))) + (r.ps === 'claimed' ? ', counts once you confirm' : ", doesn't count (not paid)") + '</span>' : ''}</small></span><span class="pbtns">${r.ps === 'claimed' ? b(r.t, r.t.claimMethod || 'revolut', 'Got it', true) + b(r.t, '', 'Not yet') : r.ps === 'unpaid' || r.ps === 'lapsed' ? b(r.t, 'revolut', 'Revolut') + b(r.t, 'card', 'Card') : twosByCredit(r.t) ? '' : b(r.t, '', 'Undo')}${!entryOf(c.id, r.t.golferId) ? `<button class="btn small" data-act="openCard" data-cid="${esc(c.id)}" data-round="${n}" data-gid="${esc(r.t.golferId)}">Card</button>` : ''}<button class="btn small" data-act="twosRemove" data-id="${esc(id(r.t))}" aria-label="Take ${esc(r.g.name)} out">✕</button></span></li>`).join('')}</ul>`;
  else h += `<p class="hint">Nobody in the 2's for this round yet.</p>`;
  const avail = Object.values(D.golfers).filter(g => !twosOf(c.id, n, g.id)).sort((a, b) => (entryOf(c.id, a.id) ? 0 : 1) - (entryOf(c.id, b.id) ? 0 : 1) || byName(a, b));
  if (avail.length && c.status !== 'final' && !x.closed) h += `<form data-form="twosAdd"><span class="label" style="margin-top:14px;display:block">Add golfers to round ${n}</span><div class="checklist">${avail.map(g => `<label class="check"><input type="checkbox" name="gid" value="${esc(g.id)}"><span>${esc(g.name)}${entryOf(c.id, g.id) ? '' : " <small>(2's only)</small>"}</span></label>`).join('')}</div><button class="btn block" type="submit">Add ticked golfers</button><p class="hint">Then mark them paid once they've paid. Only paid golfers are in.</p></form>`;
  if (x.state !== 'upcoming') h += `<button class="btn block" style="margin-top:10px" data-act="twosShare">${ICONS.share}Share the 2's result</button>`;
  if (!x.closed && x.state !== 'upcoming' && c.status !== 'final') h += `<button class="btn primary block" style="margin-top:8px" data-act="twosClose" data-cid="${esc(c.id)}" data-round="${n}">Close the 2's for round ${n}</button>`;
  if (x.closed && c.status !== 'final') h += `<button class="textbtn" style="margin-top:8px" data-act="twosReopen" data-cid="${esc(c.id)}" data-round="${n}">Reopen round ${n}</button>`;
  return h;
}
function twosSummaryBtn(c){
  if (!twosOn() || !S.isAdmin) return '';
  // Once this weekend's 2's is closed, the button moves on to the next round.
  let n = currentRound(c); if (twosClosedRec(c, n) && compRounds(c).some(r => r.n === n + 1)) n = n + 1; const x = twosItem(c.id, n); if (!x) return '';
  const all = compRounds(c).flatMap(r => twosFor(c.id, r.n)); const chk = all.filter(t => twosPayState(t) === 'claimed').length, un = all.filter(t => twosPayState(t) === 'unpaid').length;  // un: joined, can still pay
  return `<button class="btn block paysum ${chk || twosCloseDue(x) ? 'alert' : ''}" data-act="twosOpen" data-cid="${esc(c.id)}" data-round="${n}">2's club · R${n} pot ${euro(x.pot)}${x.closed ? ' · closed' : twosCloseDue(x) ? ' · ready to close' : ''}${chk ? ` · ${chk} to confirm` : ''}${un ? ` · ${un} paying` : ''}</button>`;
}
function twosDoc(cid, round, gid){ return {compId:cid, golferId:gid, round, paid:false, method:null, paidAt:null, createdAt:Date.now(), claimed:false, claimMethod:null, claimedAt:null}; }
async function joinTwos(cid, round, quiet){
  const path = `comps/${cid}/twos/${round}_${S.myGid}`; const fee = twosFee(); const useCredit = twosCredit(S.myGid) >= fee - 1e-9;
  const data = Object.assign(twosDoc(cid, round, S.myGid), useCredit ? {claimed:true, claimMethod:'credit', claimedAt:Date.now()} : {});
  if (!(await put(path, data))) return false; localSet(path, data);
  if (useCredit) { sendNotify(`${gName(S.myGid)} is in the 2's`, `Round ${round} · paid from credit (${euro(twosCredit(S.myGid))} left)`, 'two'); if (!quiet) { render(); toast(`You're in the 2's, paid from your credit. ${euro(twosCredit(S.myGid))} left.`); } return true; }
  if (!quiet) { render(); openSheet({type:'twosPay', id:`${cid}/${round}_${S.myGid}`}); toast(`Pay your ${euro(fee)} now, before you tee off, to be in the 2's.`); }
  return true;
}
async function markTwos(id, m){
  const t = D.twos[id]; if (!t) return; const [cid] = id.split('/');
  const data = Object.assign({}, t, {paid: !!m, method: m || null, paidAt: m ? new Date().toISOString() : null, claimed: m ? t.claimed : false, claimMethod: m ? t.claimMethod : null, claimedAt: m ? t.claimedAt : null}); delete data.id; delete data.compId; data.compId = cid;
  const path = `comps/${cid}/twos/${t.round}_${t.golferId}`;
  if (await put(path, data)) { localSet(path, data); renderSheet(); render(); toast(m ? `${gName(t.golferId)}: 2's paid` : `${gName(t.golferId)}: 2's not paid`); }
}

/* ---------- Sample data ---------- */
function sampleGolfers(){ return [['Mick Doyle',14.2,'M','mick@example.com'],['Ger Byrne',9.8,'M','ger@example.com'],['Aoife Kinsella',18.4,'L','aoife@example.com'],['Paddy Nolan',22.1,'M','paddy@example.com'],['Tom Kavanagh',6.3,'M','tom@example.com'],['Mary Hayden',24.6,'L','mary@example.com'],['Declan Fitzgerald',12.0,'M','declan@example.com'],['Niamh Dunne',11.7,'L','niamh@example.com']]; }
function sampleData(){
  let a = 20261024; const rnd = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2*Math.log(u)) * Math.cos(2*Math.PI*v); };
  const st = {}; const now = new Date();
  st['config/admins'] = {emails:['organiser@example.com']};
  st['config/settings'] = {revtag:'yourname', fee:10};
  const gs = sampleGolfers().map((g, i) => { const id = 'g' + i; st['golfers/' + id] = {name:g[0], hi:g[1], gender:g[2]}; st['members/' + g[3]] = {golferId:id, name:g[0]}; return {id, name:g[0], hi:g[1], gender:g[2]}; });
  const mk = (cid, name, y, m, status, fmt) => {
    const first = iso(firstFriday(y, m)); const rounds = weekendRounds(first, 4).map(r => Object.assign(r, {opens: parseDate(r.from).getTime(), closes: parseDate(addDays(r.from, 3)).getTime()}));
    st['comps/' + cid] = {name, date:first, rounds, best:3, format:fmt, holes:range(1,18), tee:'white', fee:10, allowance:95, status};
    gs.forEach((g, i) => { const unpaid = status === 'open' && (i === 5 || i === 3); const claimed = status === 'open' && i === 3;
      st[`comps/${cid}/entries/${g.id}`] = {compId:cid, golferId:g.id, paid: !unpaid, method: unpaid ? null : ['revolut','card'][i % 2], paidAt: unpaid ? null : new Date().toISOString(), createdAt: Date.now(), claimed, claimMethod: claimed ? 'revolut' : null, claimedAt: claimed ? Date.now() - 3600e3 : null}; });
    rounds.forEach(r => {
      const state = roundState(r); if (state === 'upcoming') return;
      const playing = gs.filter(() => rnd() > 0.15);
      for (let i = 0; i + 1 < playing.length; i += 2) {
        const pair = playing.slice(i, i + (playing.length - i === 3 ? 3 : 2)); if (pair.length === 3) i++;
        pair.forEach((p, j) => {
          const par = p.gender === 'L' ? COURSE.parL : COURSE.parM; const scores = {};
          const upto = state === 'open' && j === 0 && i === 0 ? 11 : 18;
          range(1, upto).forEach(h => { let d = Math.round(gauss() * 0.95 + p.hi / 18 - 0.2); if (d <= -2 && rnd() > 0.25) d = -1; d = Math.min(d, 4); scores[h] = (fmt === 'stableford' && d >= 4 && rnd() < 0.4) ? 'P' : Math.max(1, par[h-1] + d); });
          const signed = !(state === 'open' && i === 2 && j === 1);
          // Never in the future (on a round's first morning the later groups haven't teed off yet: start them earlier today).
          const startedAt = Math.min(parseDate(r.from).getTime() + (9 + i) * 3600e3, Date.now() - (i + 1) * 600e3);
          st[`comps/${cid}/cards/${r.n}_${p.id}`] = {compId:cid, golferId:p.id, round:r.n, marker: pair[(j + 1) % pair.length].name, signed, scores, hi:p.hi, shots:null, startedAt, deadline: endOfDay(startedAt)};
        });
      }
    });
  };
  const pm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  mk('sample-prev', `${MONTHS[pm.getMonth()]} Stableford`, pm.getFullYear(), pm.getMonth(), 'final', 'stableford');
  mk('sample-now', `${MONTHS[now.getMonth()]} Stableford`, now.getFullYear(), now.getMonth(), 'open', 'stableford');
  // Winner, runner-up and best score of the month (as the January 2027 prizes will be).
  ['sample-prev', 'sample-now'].forEach(id => { st['comps/' + id].bestPrize = {on: true, w: 50, r: 30, b: 20, onePer: true}; });
  // 2's club: about two thirds of each round's players are in. Last month: round 1 has an ace (which beats a 2), round 2
  // no 2s (rolls over), round 3 two winners (one with two 2s, rounded down), round 4 none, which rolls into this month.
  st['config/settings'].twosOn = true; st['config/settings'].twosFee = 2;
  const par3 = range(1, 18).filter(h => COURSE.parM[h-1] === 3);
  const plan = {'sample-prev': {1: [[0, 'ace'], [1, 1]], 2: [], 3: [[0, 2], [1, 1]], 4: []}, 'sample-now': {1: [], 2: [], 3: [], 4: []}};
  Object.entries(plan).forEach(([cid, rounds]) => Object.entries(rounds).forEach(([n, wins]) => {
    const cards = Object.keys(st).filter(k => k.startsWith(`comps/${cid}/cards/${n}_`)).map(k => st[k]);
    const ins = cards.filter((c, i) => i % 3 !== 2);
    ins.forEach((card, i) => {
      const paid = cid === 'sample-prev' || i % 4 !== 3; const claimed = !paid && i % 8 === 3;
      st[`comps/${cid}/twos/${n}_${card.golferId}`] = {compId:cid, golferId:card.golferId, round:Number(n), paid, method: paid ? 'revolut' : null, paidAt: paid ? new Date().toISOString() : null, createdAt: card.startedAt, claimed, claimMethod: claimed ? 'revolut' : null, claimedAt: claimed ? Date.now() - 1800e3 : null};
      Object.keys(card.scores).forEach(h => { if (typeof card.scores[h] === 'number' && card.scores[h] <= 2) card.scores[h] = 3; });
    });
    wins.forEach(([i, count]) => { const card = ins[i]; if (!card) return; if (count === 'ace') card.scores[par3[1]] = 1; else par3.slice(0, count).forEach(h => { card.scores[h] = 2; }); card.signed = true; });
  }));
  // The sample cards were "played" before the photo rule; cards you start in the sample need a photo, like the real thing.
  st['config/settings'].photoFrom = Math.max(Date.now(), ...Object.keys(st).filter(k => /^comps\/[^/]+\/cards\//.test(k)).map(k => st[k].startedAt || 0)) + 1;
  // A few messages for the Chat tab.
  const sg = sampleGolfers(); const hr = h => Math.round(Date.now() - h * 3600e3); let mi = 0;
  const say = (h, who, text) => { const g = sg[who]; st['messages/s' + (++mi)] = {text, by:g[0], gid:'g' + who, uid:'u-' + g[3], at:hr(h), kind:'chat'}; };
  st['messages/s0'] = {text:"Welcome to the Pot of Gold chat. Results and organiser news land here, and so does the banter.", by:'Paul Kirby', uid:'u-organiser@example.com', at:hr(80), kind:'announce'};
  say(52, 0, 'Anyone playing Friday morning?'); say(51.9, 1, "I'm in. Half nine off the 1st?"); say(51.8, 0, "Grand, I'll book it for four"); say(50, 2, 'Count me in if there is room');
  st['messages/sr'] = {text:`${MONTHS[pm.getMonth()]} Stableford: round 3 results\nGer Byrne won with 38 points. 2's: Tom Kavanagh €18. Round 4 is Fri to Mon. Everyone's welcome.`, by:'Pot of Gold', uid:'system', at:hr(30), kind:'result'};
  say(5, 3, 'Greens were lightning yesterday, careful out there'); say(4.5, 4, 'Cheers for the warning. Is the 7th pin back left?');
  return st;
}

/* ---------- Wiring ---------- */
document.addEventListener('click', ev => { if (ev.target && ev.target.matches && ev.target.matches('img.zoomable')) { openZoom(ev.target.src); return; } if (ev.target && ev.target.closest && ev.target.closest('a.msglink')) return; const el = ev.target.closest('[data-act]'); if (!el) return; const fn = ACT[el.dataset.act]; if (!fn) return; if (el.tagName === 'A') return; ev.preventDefault(); fn(el); });
document.addEventListener('submit', ev => { const f = ev.target; const k = f.dataset && f.dataset.form; if (!k) return; ev.preventDefault(); if (FORMS[k]) FORMS[k](f); });
document.addEventListener('change', async ev => {
  const t = ev.target;
  if (t.classList && t.classList.contains('upedit')) { const sh = S.sheet; if (!sh || sh.type !== 'upload') return; const h = t.dataset.h; const raw = String(t.value || '').trim();
    const card = cardOf(sh.ctx.cid, sh.ctx.round, sh.ctx.gid); const was = card && card.scores ? card.scores[h] : undefined;
    let v; if (!raw) v = null; else if (/^p$/i.test(raw)) v = 'P'; else { const n = Number(raw); if (!Number.isInteger(n) || n < 1 || n > 20) { toast('Enter a score from 1 to 20, or P for a pick-up.'); renderSheet(); return; } v = n; }
    sh.edits = sh.edits || {}; if ((v === null && was === undefined) || v === was) delete sh.edits[h]; else sh.edits[h] = v; renderSheet(); return; }
  if (t.id === 'season') { S.season = t.value; render(); return; }
  if (t.id === 'bkDate') { BK.sel = t.value; t.blur(); render(); return; }
  if (t.id === 'bkComp') { BK.cid = t.value; BK.round = 0; t.blur(); render(); return; }
  if (t.id === 'bkRound') { BK.round = Number(t.value); t.blur(); render(); return; }
  if (t.id === 'leagueMonth') { S.leagueMonth = t.value; S.boardSel = 'month'; t.blur(); render(); return; }
  if (t.id === 'scanFile' || t.id === 'scanCam') { startScan(t.files); return; }
  if (t.id === 'bulkFile') { const ctx = BULK_CTX; BULK_CTX = null; const files = [...(t.files || [])].slice(0, 30); if (!ctx || !files.length) return;
    openSheet({type:'upload', ctx: {cid: ctx.cid, round: ctx.round, gid: null}, bulk: {files, items: [], i: 0, read: 0, done: 0, skipped: 0}, phase: 'bulkreading'}); runBulk(); return; }
  if (t.id === 'photoFile' || t.id === 'photoCam') { const ctx = PHOTO_PENDING; PHOTO_PENDING = null; const picked = t.files && t.files[0]; if (!ctx || !picked) return;
    toast('Getting the photo…'); const file = await memPhoto(picked);
    let thumbs = []; try { thumbs = [URL.createObjectURL(file)]; } catch (_) {}
    if (ctx.mode === 'send') { openSheet({type:'send', ctx, file, thumbs, phase:'uploading'}); uploadOwn(S.sheet); return; }
    if (ctx.mode === 'upload') { openSheet({type:'upload', ctx, file, thumbs, phase:'reading'}); runUpload(); return; }
    toast('Adding the photo…'); saveCardPhoto(ctx.cid, ctx.round, ctx.gid || S.myGid, file); return; }
  if (t.id === 'pinRemember') { S.pinRemember = t.checked; if (!t.checked) { try { localStorage.removeItem('rgc-admin'); } catch (_) {} } return; }
  if ((t.id === 'markerName' || t.id === 'signedChk') && S.card) { const {cid, round, gid} = S.card;
    const name = String(($('#markerName') || {}).value || '').trim().slice(0, 60); const chk = $('#signedChk'); let signed = !!(chk && chk.checked);
    if (signed && !name) { if (chk) chk.checked = false; signed = false; toast("Add your marker's name first."); }
    const base = cardBase(cid, round, gid); if (base.marker === name && base.signed === signed) return;
    const data = Object.assign(base, {marker:name, signed, updatedAt:Date.now(), updatedBy:S.user.uid}); const path = `comps/${cid}/cards/${round}_${gid}`; const before = cardCounts(cid, round, gid);
    // Typing the name then tapping the tick: wait a moment before redrawing so the tap isn't lost.
    localSet(path, data); notifyIfDone(cid, round, gid, before); if (t.id === 'signedChk') render(); else setTimeout(render, 350); put(path, data).then(ok => ok && t.id === 'signedChk' && toast(signed ? (markedOK(data) && scoreCard(D.comps[cid], round, gid).complete ? 'Signed. Your card counts now.' : 'Ticked as signed.') : 'Unticked. The card won\'t count until it\'s ticked as signed.')); return; }
  if (t.closest('#setupForm')) { saveSettings(); return; }
  if (t.name === 'holes' && t.closest('form[data-form=comp]')) { $('#holepick').hidden = t.value !== 'custom'; refreshAllowTable(); return; }
  if (['f-allow', 'f-tee'].includes(t.id) || (t.name === 'h' && t.closest('form[data-form=comp]'))) refreshAllowTable();
  if (t.id === 'f-rcount') { const n = Number(t.value); const box = $('#f-rounds'); const show = !!($('#f-perround') || {}).checked;
    const have = [...box.querySelectorAll('.rrow')].map((row, i) => { const v = id => (document.getElementById(id + (i + 1)) || {}).value || ''; const hv = v('f-rh-'); return {from:v('f-r-'), to:v('f-re-'), format:v('f-rf-') || null, tee:v('f-rt-') || null, holes: holeSet(hv, [...row.querySelectorAll(`input[name=rhh${i + 1}]:checked`)].map(x => x.value))}; });
    const first = (have[0] && have[0].from) || defaultFirstFri();
    const len = have[0] && have[0].from && have[0].to >= have[0].from ? Math.round((parseDate(have[0].to) - parseDate(have[0].from)) / 864e5) : roundDays().len - 1;
    box.innerHTML = range(1, n).map(i => roundRow(i, have[i-1] && have[i-1].from ? have[i-1] : {from: addDays(first, 7*(i-1)), to: addDays(first, 7*(i-1) + len)}, show)).join(''); const b = $('#f-best'); if (b && Number(b.value) > n) b.value = String(n); return; }
  if (t.id === 'jq-link') { const box = $('#jq-new'); if (box) box.hidden = !!t.value; return; }
  if (t.id === 'chat-ann') { S.chatAnn = t.checked; const c = $('#chatComposer'); if (c) c.classList.toggle('ann', t.checked); return; }
  if (t.id === 'f-test' && t.checked) { const r1 = $('#f-r-1'); if (r1) { r1.value = iso(new Date()); r1.dispatchEvent(new Event('change', {bubbles:true})); } const nm = $('#f-name'); if (nm && !nm.value) nm.value = 'Test month'; return; }
  if (/^f-rh-\d+$/.test(t.id)) { const b = document.getElementById('f-rhp-' + t.id.slice(5)); if (b) b.hidden = t.value !== 'custom'; return; }
  if (t.id === 'f-bp') { const bx = $('#bpbox'); if (bx) bx.hidden = !t.checked; bpSum(); return; }
  if (t.id === 'f-perround') { document.querySelectorAll('#f-rounds .rrow-opts').forEach(x => { x.hidden = !t.checked; }); return; }
  // A round's first day moves: its last day moves with it, keeping the same number of days. Moving round 1 moves the
  // later rounds too, a week apart. Changing a last day sets that round's length.
  const rm = /^f-r(e?)-(\d+)$/.exec(t.id || '');
  if (rm && t.value) { const n = Number(rm[2]); const from = $('#f-r-' + n), to = $('#f-re-' + n); if (!from || !to) return;
    if (rm[1]) { if (from.value && to.value >= from.value) from.dataset.len = String(Math.round((parseDate(to.value) - parseDate(from.value)) / 864e5)); return; }
    to.value = addDays(t.value, Number(t.dataset.len || 0));
    if (n === 1) [...document.querySelectorAll('#f-rounds input[id^="f-r-"]')].forEach(inp => { const i = Number(inp.id.slice(4)); if (i <= 1 || inp.readOnly) return; inp.value = addDays(t.value, 7*(i-1)); const e = $('#f-re-' + i); if (e) e.value = addDays(inp.value, Number(inp.dataset.len || 0)); });
    return; }
});
document.addEventListener('input', ev => { if (/^f-bp[wrb]$/.test(ev.target.id || '')) { bpSum(); return; } if (ev.target.id === 'chat-text') { S.chatDraft = ev.target.value; chatGrow(ev.target); return; } const m = /^sv-(\d+)-\d+$/.exec(ev.target.id || ''); if (m) refreshScanCheck(Number(m[1])); if (ev.target.id === 'f-allow') refreshAllowTable(); });
document.addEventListener('toggle', ev => { if (ev.target.id === 'courseDetails') S.courseOpen = ev.target.open; }, true);
document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && S.sheet) closeSheet();
  // On a computer, Enter sends and Shift+Enter makes a new line. On a phone, Enter is always a new line.
  if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing && ev.target && ev.target.id === 'chat-text' && window.matchMedia && matchMedia('(pointer:fine)').matches) { ev.preventDefault(); ACT.chatSend(); } });
document.addEventListener('focusin', ev => { if (ev.target.id === 'chat-text') { document.body.classList.add('typing'); setTimeout(chatToBottom, 320); } });
document.addEventListener('focusout', ev => { if (ev.target.id === 'chat-text' && !(ev.relatedTarget && ev.relatedTarget.closest && ev.relatedTarget.closest('.composer'))) document.body.classList.remove('typing'); });
// Tapping Send or the Announcement tick must not close the keyboard (the tab bar would come back and the screen would shift under the tap).
document.addEventListener('mousedown', ev => { const c = ev.target.closest && ev.target.closest('.composer'); if (c && ev.target.id !== 'chat-text') ev.preventDefault(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.view === 'chat' && S.phase === 'app') { chatMarkSeen(); render(); } });
document.addEventListener('focusout', () => { if (deferred) { deferred = false; setTimeout(render, 350); } });
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); S.installEvt = e; try { render(); } catch (_) {} });
window.addEventListener('appinstalled', () => { S.installEvt = null; try { render(); toast('Installed. Open Pot of Gold from your home screen.'); } catch (_) {} });
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', ev => { const d = ev.data; if (d && d.type === 'go' && ['chat', 'home', 'table'].includes(d.hash) && S.phase === 'app') { S.card = null; S.view = d.hash; top(); render(); } });
// Spot a newer version on GitHub (the version name lives in sw.js) and offer to load it,
// so phones that keep the app open in the background still pick up changes.
let APP_VER = null, verAt = 0;
async function checkVersion(){
  verAt = Date.now();
  try { const r = await fetch('./sw.js', {cache:'no-store'}); if (!r.ok) return; const v = (/VERSION = '([^']+)'/.exec(await r.text()) || [])[1]; if (!v) return;
    if (!APP_VER) APP_VER = v; else if (v !== APP_VER && !S.updateReady) { S.updateReady = true; render(); } } catch (_) {}
}
// An installed app is often just brought back from the background rather than reopened, so it can run an old version for
// days. When it comes back and a new version is out, reload it straight away, unless something is half done (a sheet open,
// a card being typed into, a form field in use); then the "Update now" banner shows instead.
function safeToReload(){ const a = document.activeElement; return !S.sheet && !S.cardEdit && !(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) && !document.getElementById('zoomer'); }
document.addEventListener('visibilitychange', async () => { if (document.visibilityState !== 'visible') return;
  if (Date.now() - verAt > 5 * 60e3) await checkVersion();
  if (S.updateReady && safeToReload()) { location.reload(); return; }
  if (S.appRecorded && S.appRecordedAt && Date.now() - S.appRecordedAt > 20 * 3600e3) { S.appRecorded = false; } recordApp(); });
setInterval(() => { if (document.visibilityState === 'visible') checkVersion(); }, 30 * 60e3);
checkVersion();
/* ---------- Results to phone ----------
   When the organiser closes a round, the app writes each golfer's result into the month (comp.resultsPush[n]):
   their place, points and where they stand for the month, or the winner and next round for anyone who didn't play.
   scripts/results.mjs (GitHub Actions, every 15 minutes) sends them to phones with notifications on, once. */
function resultsPushFor(c, n){
  const rb = roundBoard(c, n); const rp = roundPoints(c, n); const u = unitFor(rcfg(c, n).format); const val = sc => `${cardValueText(sc)}${u ? ' ' + u : ''}`;
  const lb = leaderboard(c); const mrow = {}; (lb.ranked || []).forEach(r => { mrow[r.gid] = r; });
  const win = rb.ranked.filter(sc => sc.pos === 1);
  const winTxt = win.length ? `${win.map(sc => sc.golfer.name).join(' and ')} won with ${val(win[0])}` : 'No cards counted';
  const x = twosOn() ? twosItem(c.id, n) : null;
  const tw = x && (x.entrants.length || x.carryIn > 0.004) ? (x.winners.length ? `2's: ${x.winners.map(w => `${gName(w.gid)} ${euro(w.won)}`).join(', ')}` : `No 2s, so ${euro(x.pot)} rolls over`) : '';
  const nx = compRounds(c).find(y => y.n === n + 1); const nxt = nx ? `Round ${nx.n} is ${roundLabel(nx)}` : `That was the last round of ${c.name}`;
  const pl = (o, word) => `${o.tied ? 'joint ' : ''}${ord(o.pos)}${word || ''}`;
  const lp = v => v != null ? `, ${v} league point${v === 1 ? '' : 's'}` : '';
  const msgs = {};
  rb.ranked.forEach(sc => { const m = mrow[sc.gid];
    msgs[sc.gid] = {title: sc.pos === 1 && !sc.tied ? `Round ${n}: you won!` : `Round ${n}: you finished ${pl(sc)} of ${rb.ranked.length}`,
      body: [`${val(sc)}${lp(rp[sc.gid])}.`, m ? `You're ${pl(m)} in ${c.name}.` : '', sc.pos === 1 ? '' : winTxt + '.', tw ? tw + '.' : ''].filter(Boolean).join(' ')}; });
  entriesFor(c.id).forEach(e => { if (msgs[e.golferId]) return; const m = mrow[e.golferId];
    msgs[e.golferId] = {title: `Round ${n} results are in`, body: [winTxt + '.', m ? `You're ${pl(m)} in ${c.name}.` : '', tw ? tw + '.' : '', nxt + '.'].filter(Boolean).join(' ')}; });
  const all = {title: `${c.name}: round ${n} results`, body: [winTxt + '.', tw ? tw + '.' : '', nx ? `${nxt}. Everyone's welcome.` : ''].filter(Boolean).join(' ')};
  return {at: Date.now(), msgs, all};
}

/* ---------- Message board (the Chat tab) ----------
   messages/{id} = {text, by, gid, uid, at, kind: 'chat' | 'announce' | 'result', pinned}. Golfers post 'chat'; organisers can also post
   'announce' (the 15-minute job in scripts/results.mjs sends those to every phone). 'result' messages are posted by that job
   when a round's results go out. We only watch the latest 150. "New" is counted per phone from a saved time. */
const CHAT_MAX = 150;
function chatSeen(){ try { let v = localStorage.getItem('rgc-chat-seen'); if (v == null) { v = String(Date.now() - 3 * 864e5); localStorage.setItem('rgc-chat-seen', v); } return Number(v) || 0; } catch (_) { return Date.now() - 864e5; } }
function chatMarkSeen(){ if (document.hidden) return; const last = D.messages.length ? D.messages[D.messages.length - 1].at : 0; const t = Math.max(Date.now(), last); try { localStorage.setItem('rgc-chat-seen', String(t)); } catch (_) {} }
function chatUnread(){ if (!S.loaded.messages || !S.user) return 0; const seen = chatSeen(); return D.messages.filter(m => m.at > seen && m.uid !== S.user.uid).length; }
function chatDay(ms){ const d = new Date(ms), n = new Date(); const day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(); const diff = Math.round((day(n) - day(d)) / 864e5);
  if (diff === 0) return 'Today'; if (diff === 1) return 'Yesterday'; return `${DOW3[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`; }
function chatClock(ms){ const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
function chatText(t){ return esc(t).replace(/https?:\/\/[^\s<]*[^\s<.,;:!?)\]]/g, u => `<a class="msglink" href="${u}" target="_blank" rel="noopener">${u}</a>`); }
function chatWho(m){ return m.gid && D.golfers[m.gid] ? D.golfers[m.gid].name : m.by || 'Someone'; }
function chatActionsHtml(m){
  const mine = S.user && m.uid === S.user.uid; const armed = S.chatArm === m.id;
  return `<div class="msg-actions"><button class="btn small" data-act="chatCopy" data-id="${esc(m.id)}">Copy</button>`
    + (S.isAdmin ? `<button class="btn small" data-act="chatPin" data-id="${esc(m.id)}">${m.pinned ? 'Unpin' : 'Pin to top'}</button>` : '')
    + (mine || S.isAdmin ? `<button class="btn small danger" data-act="chatDel" data-id="${esc(m.id)}">${armed ? 'Tap again to delete' : 'Delete'}</button>` : '') + '</div>';
}
function chatListHtml(){
  if (S.chatErr) return `<p class="hint chat-empty">${S.isAdmin ? 'The message board needs its security rules published first. In GitHub, open Actions, then Publish rules, then Run workflow.' : 'The message board is not switched on yet. Check back soon.'}</p>`;
  if (!S.loaded.messages) return '<p class="loading">Loading messages…</p>';
  const ms = D.messages; if (!ms.length) return '<p class="hint chat-empty">No messages yet. Say hello to the group.</p>';
  let h = '', lastDay = '', prev = null;
  ms.forEach(m => {
    const day = chatDay(m.at); if (day !== lastDay) { h += `<div class="chat-day"><span>${esc(day)}</span></div>`; lastDay = day; prev = null; }
    const sel = S.chatSel === m.id; const sid = esc(m.id);
    if (m.kind === 'announce' || m.kind === 'result') {
      const lines = String(m.text || '').split('\n'); const head = m.kind === 'result' ? lines.shift() : ''; const body = lines.join('\n');
      h += `<div class="msg card-msg ${m.kind} ${sel ? 'sel' : ''}" data-act="chatSel" data-id="${sid}" id="m-${sid}"><div class="cm-top"><span class="eyebrow">${m.kind === 'result' ? 'Results' : 'Announcement'}</span><time>${esc(chatClock(m.at))}</time></div>`
        + (head ? `<b class="cm-head">${esc(head)}</b>` : '') + `<div class="cm-body">${chatText(body)}</div>`
        + (m.kind === 'announce' ? `<small class="cm-by">${esc(chatWho(m))}</small>` : '') + (m.pinned ? '<small class="pinned-tag">Pinned</small>' : '') + (sel ? chatActionsHtml(m) : '') + '</div>';
      prev = null; return;
    }
    const mine = S.user && m.uid === S.user.uid; const same = prev && prev.uid === m.uid && prev.kind === 'chat' && m.at - prev.at < 5 * 60e3;
    h += `<div class="msg ${mine ? 'mine' : 'theirs'} ${same ? 'same' : ''} ${sel ? 'sel' : ''}" id="m-${sid}"><div class="bubble" data-act="chatSel" data-id="${sid}">`
      + (!mine && !same ? `<b class="who">${esc(chatWho(m))}</b>` : '') + `<span class="txt">${chatText(m.text)}</span><time>${esc(chatClock(m.at))}</time>${m.pinned ? '<small class="pinned-tag">Pinned</small>' : ''}</div>${sel ? chatActionsHtml(m) : ''}</div>`;
    prev = m;
  });
  return h;
}
function chatPinHtml(){
  const p = D.messages.filter(m => m.pinned).slice(-1)[0]; if (!p) return '';
  return `<button class="chatpin ${S.pinOpen ? 'open' : ''}" data-act="chatPinOpen"><span class="eyebrow">Pinned</span><span class="pin-text">${esc(String(p.text).replace(/\n+/g, ' '))}</span></button>`;
}
function viewChat(){
  const canPost = !S.chatErr && S.loaded.messages && (S.myGid || S.isAdmin);
  let h = `<div class="pagehead"><div><span class="eyebrow">Pot of Gold</span><h1>Chat</h1></div></div><div id="chatPin">${chatPinHtml()}</div><div class="chat" id="chatList">${chatListHtml()}</div>`;
  if (canPost) h += `<div class="composer ${S.isAdmin && S.chatAnn ? 'ann' : ''}" id="chatComposer">`
    + (S.isAdmin ? `<label class="annsw"><input type="checkbox" id="chat-ann" ${S.chatAnn ? 'checked' : ''}><span>Announcement <small>buzzes everyone's phone</small></span></label>` : '')
    + `<div class="crow"><textarea id="chat-text" rows="1" maxlength="1000" placeholder="Message the group" aria-label="Message" enterkeyhint="send">${esc(S.chatDraft || '')}</textarea><button type="button" class="send" data-act="chatSend" aria-label="Send">${ICONS.share}</button></div></div>`;
  return h;
}
function chatGrow(ta){ ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 120) + 'px'; }
function chatToBottom(){ window.scrollTo(0, document.documentElement.scrollHeight); }
function chatAfterRender(){
  const tb = $('#tabs'); if (tb && tb.offsetHeight) document.documentElement.style.setProperty('--tabh', tb.offsetHeight + 'px');
  const ta = $('#chat-text'); if (ta) chatGrow(ta);
  if (!S.loaded.messages && !S.chatErr) return;
  chatMarkSeen();
  if (!S.chatShown) { S.chatShown = true; requestAnimationFrame(chatToBottom); }
}
// Patch just the list (not the whole screen), so typing, the keyboard and the scroll position are left alone.
function refreshChatList(stick){
  const list = $('#chatList'); if (!list) return;
  const near = document.documentElement.scrollHeight - window.scrollY - window.innerHeight < 170;
  list.innerHTML = chatListHtml(); const pin = $('#chatPin'); if (pin) pin.innerHTML = chatPinHtml();
  chatMarkSeen(); if (near || stick) requestAnimationFrame(chatToBottom);
}
function chatUpdated(){
  if (S.view === 'chat' && $('#chatList') && S.chatShown) { const last = D.messages[D.messages.length - 1]; refreshChatList(!!(last && S.user && last.uid === S.user.uid && Date.now() - last.at < 5000)); return; }
  render();
}

/* ---------- My season (golfer's own page, and the organiser's view of a golfer) ---------- */
function mySeasonHtml(gid){
  const season = S.season; const mine = gid === S.myGid;
  const comps = leagueComps(season).filter(c => entryOf(c.id, gid)); if (!comps.length) return '';
  const lg = league(season).find(r => r.id === gid);
  const rounds = []; let birdies = 0, best = null, bestFin = null;
  comps.forEach(c => {
    compRounds(c).forEach(r => { if (!cardCounts(c.id, r.n, gid)) return; const sc = scoreCard(c, r.n, gid); const rc = rcfg(c, r.n);
      rounds.push({c, n: r.n, pts: sc.pts, holes: rc.holes.length, stab: rc.format === 'stableford', lp: roundPoints(c, r.n)[gid]});
      sc.rows.forEach(x => { if (typeof x.g === 'number' && x.g < x.par) birdies++; });
      if (rc.format === 'stableford' && (!best || sc.pts / rc.holes.length > best.pts / best.holes)) best = {pts: sc.pts, holes: rc.holes.length, c, n: r.n}; });
    if (c.status === 'final') { const row = leaderboard(c).ranked.find(x => x.gid === gid); if (row && (!bestFin || row.pos < bestFin.pos)) bestFin = {pos: row.pos, tied: row.tied, c}; } });
  const tile = (label, v, sub) => `<div><b>${v}</b><span>${label}${sub ? `<small>${sub}</small>` : ''}</span></div>`;
  let h = `<div class="sec-head"><h2>${mine ? 'My season' : 'Their season'}</h2><span class="hint" style="margin:0">${season === 'all' ? 'All time' : season}</span></div><div class="panel stack season">`;
  h += `<div class="stiles">${tile('League points', lg ? lg.pts : 0, lg ? ord(lg.pos) + ' overall' : '')}${tile('Best round', best ? best.pts + ' pts' : '–', best ? `${best.holes} holes · ${esc(best.c.name.split(' ')[0])} R${best.n}` : '')}${tile('Birdies or better', birdies, `in ${rounds.length} round${rounds.length === 1 ? '' : 's'}`)}${tile('Best finish', bestFin ? (bestFin.tied ? 'T' : '') + ord(bestFin.pos) : '–', bestFin ? esc(bestFin.c.name) : 'No finished month yet')}</div>`;
  const R = rounds.filter(x => x.stab).slice(-10);
  if (R.length >= 2) { const max = Math.max(...R.map(x => x.pts), 1);
    h += `<div><span class="label">Points each round</span><div class="sbars" role="img" aria-label="Stableford points in each of the last ${R.length} rounds">${R.map(x => `<div class="sbar"><i>${x.pts}</i><span style="height:${Math.max(6, Math.round(x.pts / max * 100))}%"></span><em>${esc(MON3[(parseDate(x.c.date) || new Date()).getMonth()].slice(0, 1))}${x.n}</em></div>`).join('')}</div></div>`; }
  const recent = comps.slice().reverse().slice(0, 3);
  h += `<ul class="srows">${recent.map(c => { const row = leaderboard(c).ranked.find(x => x.gid === gid); const mp = (monthPoints(c)[gid] || {}).pts || 0; const fin = c.status === 'final';
    return `<li><span>${esc(c.name)}${fin ? '' : ' so far'}</span><b>${row ? (row.tied ? 'T' : '') + ord(row.pos) : 'No cards yet'}${mp ? ` · ${mp} league pt${mp === 1 ? '' : 's'}` : ''}${fin && row && row.prize ? ` · won ${euro(row.prize)}` : ''}</b></li>`; }).join('')}</ul>`;
  return h + `</div>`;
}

/* ---------- My money: everything a golfer has paid, owes and won ---------- */
function moneyLines(gid){
  const L = []; const g = D.golfers[gid]; const tf = twosFee();
  const cDate = c => { const d = parseDate(c.date); return d ? d.getTime() : 0; };
  const rDate = (c, n) => { const r = compRounds(c).find(x => x.n === Number(n)); const d = r && parseDate(r.from); return d ? d.getTime() : cDate(c); };
  Object.values(D.entries).filter(e => e.golferId === gid).forEach(e => { const c = D.comps[e.compId]; if (!c || c.test) return; const ps = payState(e); const fee = compFee(c);
    L.push({t: cDate(c), what: `${c.name} entry`, amt: fee, kind: ps === 'paid' ? 'paid' : ps === 'claimed' ? 'checking' : 'owe', credit: ps === 'paid' && e.method === 'credit',
      note: ps === 'paid' ? (METHODS[e.method] || '') : ps === 'claimed' ? 'Says paid, being checked' : '', pay: ps === 'unpaid' && c.status === 'open' ? ['pay', c.id + '/' + gid] : null}); });
  Object.values(D.twos).filter(t => t.golferId === gid).forEach(t => { const c = D.comps[t.compId]; if (!c || c.test) return; const ps = twosPayState(t); if (ps === 'lapsed' || ps === 'none') return;
    L.push({t: rDate(c, t.round) + 1, what: `2's · ${c.name} round ${t.round}`, amt: tf, kind: ps === 'paid' ? 'paid' : ps === 'claimed' ? 'checking' : 'owe', credit: ps === 'paid' && (t.paid ? t.method === 'credit' : true),
      note: ps === 'paid' ? twosMethod(t) : ps === 'claimed' ? 'Says paid, being checked' : '', pay: ps === 'unpaid' ? ['twosPay', `${t.compId}/${t.round}_${gid}`] : null}); });
  ((g && g.credits) || []).forEach(x => { const a = Number(x.amount) || 0; if (!a) return; L.push({t: Number(x.at) || 0, what: x.type === 'twos' ? "2's credit paid in advance" : 'Monthly credit paid in advance', amt: a, kind: 'paid', note: 'Prepaid credit'}); });
  prizeList().filter(x => x.gid === gid).forEach(x => { const m = /round (\d+)/.exec(x.what); L.push({t: (m ? rDate(x.c, m[1]) : cDate(x.c)) + 2, what: x.what, amt: x.amt, kind: x.paid ? 'received' : 'due', note: x.paid ? 'Paid to you ' + shortDay(x.paid) : 'On its way'}); });
  return L.sort((a, b) => b.t - a.t);
}
function myMoneyHtml(gid){
  const L = moneyLines(gid); if (!L.length) return ''; const mine = gid === S.myGid;
  const sum = f => L.filter(f).reduce((a, x) => a + x.amt, 0);
  const paidIn = sum(x => x.kind === 'paid' && !x.credit), won = sum(x => x.kind === 'received' || x.kind === 'due'), owe = sum(x => x.kind === 'owe'), chk = sum(x => x.kind === 'checking');
  const pill = x => x.kind === 'paid' ? `<span class="mpill ok">Paid ${euro(x.amt)}</span>` : x.kind === 'received' ? `<span class="mpill won">Won ${euro(x.amt)}</span>` : x.kind === 'due' ? `<span class="mpill won">Won ${euro(x.amt)}</span>`
    : x.kind === 'checking' ? `<span class="mpill chk">${euro(x.amt)} · checking</span>` : mine && x.pay ? `<button class="btn small primary" data-act="${x.pay[0]}" data-id="${esc(x.pay[1])}">Pay ${euro(x.amt)}</button>` : `<span class="mpill due">Owes ${euro(x.amt)}</span>`;
  let h = `<div class="sec-head"><h2>${mine ? 'My money' : 'Their money'}</h2></div><div class="panel stack mymoney">`;
  if (owe > 0.004) h += `<p class="notebox warn" style="margin:0"><b>${mine ? 'You owe' : 'Owes'} ${euro(owe)}</b>${mine ? ' · pay on Revolut, then tap I\'ve paid.' : ''}</p>`;
  h += `<div class="stiles two"><div><b>${euro(paidIn)}</b><span>Paid in${chk > 0.004 ? `<small>plus ${euro(chk)} being checked</small>` : ''}</span></div><div><b>${euro(won)}</b><span>Won${sum(x => x.kind === 'due') > 0.004 ? `<small>${euro(sum(x => x.kind === 'due'))} on its way</small>` : ''}</span></div></div>`;
  const show = S.moneyAll === gid ? L : L.slice(0, 6);
  h += `<ul class="mlines">${show.map(x => `<li><span><b>${esc(x.what)}</b>${x.note ? `<small>${esc(x.note)}</small>` : ''}</span>${pill(x)}</li>`).join('')}</ul>`;
  if (L.length > 6 && S.moneyAll !== gid) h += `<button class="textbtn" data-act="moneyAll" data-id="${esc(gid)}">Show all ${L.length}</button>`;
  const ct = creditText(gid); if (ct) h += `<p class="hint" style="margin:0">Prepaid credit left: ${esc(ct)}</p>`;
  return h + `</div>`;
}

/* ---------- Money ledger (organiser) ----------
   Works out from what's ticked in the app what should be in the organiser's Revolut, and what it's made of. */
function ledgerData(){
  const tf = twosFee(); const prizes = prizeList(); const months = [];
  Object.values(D.comps).filter(c => c && !c.test).sort((a, b) => String(a.date || '').localeCompare(String(b.date || ''))).forEach(c => {
    const fee = compFee(c); const es = entriesFor(c.id); const paidE = es.filter(e => payState(e) === 'paid');
    const rounds = compRounds(c).map(r => { const ts = twosFor(c.id, r.n); const p = ts.filter(t => twosPayState(t) === 'paid'); const x = twosItem(c.id, r.n);
      return {n: r.n, paid: p.length, credit: p.filter(t => t.paid ? t.method === 'credit' : twosByCredit(t)).length, checking: ts.filter(t => twosPayState(t) === 'claimed').length, x}; });
    const mp = prizes.filter(x => x.c.id === c.id && x.key.startsWith('m_')), tp = prizes.filter(x => x.c.id === c.id && !x.key.startsWith('m_'));
    const pot = paidE.length * fee; const fin = c.status === 'final'; const prizeTot = mp.reduce((a, x) => a + x.amt, 0);
    months.push({c, fee, entries: es.length, paidN: paidE.length, byCredit: paidE.filter(e => e.method === 'credit').length, checking: es.filter(e => payState(e) === 'claimed').length, unpaid: es.filter(e => payState(e) === 'unpaid').length,
      pot, fin, rounds, twosIn: rounds.reduce((a, r) => a + r.paid * tf, 0), twosCash: rounds.reduce((a, r) => a + (r.paid - r.credit) * tf, 0), mp, tp, kitty: fin ? Math.max(0, pot - prizeTot) : 0}); });
  const gs = Object.values(D.golfers).filter(g => (g.credits || []).length);
  const creditIn = gs.reduce((a, g) => a + creditIn0(g), 0), creditLeft = gs.reduce((a, g) => a + twosCredit(g.id) + compCredit(g.id), 0);
  const cashEntries = months.reduce((a, m) => a + (m.paidN - m.byCredit) * m.fee, 0), cashTwos = months.reduce((a, m) => a + m.twosCash, 0);
  const paidOut = prizes.filter(x => x.paid).reduce((a, x) => a + x.amt, 0), due = prizes.filter(x => !x.paid).reduce((a, x) => a + x.amt, 0);
  const hold = cashEntries + cashTwos + creditIn - paidOut;
  const heldOpen = months.filter(m => !m.fin).reduce((a, m) => a + m.pot, 0);
  const twosHeld = months.reduce((a, m) => a + m.twosIn, 0) - prizes.filter(x => !x.key.startsWith('m_')).reduce((a, x) => a + x.amt, 0);
  const kitty = months.reduce((a, m) => a + m.kitty, 0);
  const diff = Math.round((hold - (heldOpen + due + twosHeld + kitty + creditLeft)) * 100) / 100;
  return {months, creditIn, creditLeft, cashEntries, cashTwos, paidOut, due, hold, heldOpen, twosHeld, kitty, diff, checking: months.reduce((a, m) => a + m.checking * m.fee + m.rounds.reduce((b, r) => b + r.checking * tf, 0), 0)};
}
function creditIn0(g){ return (g.credits || []).reduce((a, x) => a + (Number(x.amount) || 0), 0); }
function ledgerSummaryHtml(){
  const Lg = ledgerData();
  return `<button class="ledgerbtn" data-act="openLedger"><span><small>Should be in your Revolut</small><b>${euro(Lg.hold)}</b></span><span><small>Still to pay out</small><b class="${Lg.due > 0.004 ? 'warntext' : ''}">${euro(Lg.due)}</b></span><em>Money ledger ›</em></button>`;
}
function statementLines(m){
  const tf = twosFee(); const L = [];
  L.push(['Entries in', `${m.paidN} × ${euro(m.fee)}${m.byCredit ? ` (${m.byCredit} from credit)` : ''}`, m.pot]);
  if (m.checking) L.push([`${m.checking} more say they've paid`, 'not counted until you confirm', null]);
  if (m.unpaid) L.push([`${m.unpaid} not paid`, '', null]);
  const last = m.rounds.length - 1;
  m.rounds.forEach((r, i) => { const x = r.x;
    if (i === 0 && x && x.carryIn > 0.004) L.push(["2's pot carried in", 'rolled over from last month', x.carryIn]);
    if (r.paid) L.push([`2's round ${r.n} in`, `${r.paid} × ${euro(tf)}${r.credit ? ` (${r.credit} from credit)` : ''}`, r.paid * tf]);
    if (x && x.state === 'played') { if (x.winners.length) x.winners.forEach(w => L.push([`2's round ${r.n} · ${gName(w.gid)}`, twosDesc(w), -w.won]));
      if (x.rolled > 0.004) L.push(i === last ? ["2's pot rolls over", 'to next month', -x.rolled] : [`2's round ${r.n} rolls over`, `${euro(x.rolled)} to round ${r.n + 1}`, null]); } });
  m.mp.forEach(x => L.push([`${x.what.split(' · ').pop()} · ${gName(x.gid)}`, x.paid ? 'paid ' + shortDay(x.paid) : 'not paid yet', -x.amt]));
  if (m.kitty > 0.004) L.push(['Kept back (prize split under 100%)', '', null]);
  if (!m.fin && m.pot) L.push([`Held for ${m.c.name} prizes`, 'paid out when the month is finalised', null]);
  return L;
}
function viewLedger(){
  if (!S.loaded.adminCode) return '<p class="loading">Loading…</p>';
  if (!adminUnlocked() || S.changing) return viewLock();
  const Lg = ledgerData();
  let h = backBtn('Money', 'toMoney') + `<div class="pagehead"><div><span class="eyebrow">Organiser</span><h1>Money ledger</h1></div></div>`;
  h += `<div class="mtot two"><div><b>${euro(Lg.hold)}</b><span>should be in your Revolut</span></div><div class="${Lg.due > 0.004 ? 'due' : ''}"><b>${euro(Lg.due)}</b><span>still to pay out</span></div></div>`;
  h += `<p class="hint">Worked out from every payment you've confirmed and every prize you've ticked as paid. If your Revolut balance for the league is different, a payment or prize hasn't been ticked somewhere.</p>`;
  const row = (a, b, v, cls) => `<li class="${cls || ''}"><span><b>${a}</b>${b ? `<small>${b}</small>` : ''}</span><em>${v}</em></li>`;
  h += `<div class="sec-head"><h2>What it's made of</h2></div><ul class="ledger">`;
  Lg.months.filter(m => !m.fin && m.pot).forEach(m => { h += row(`Held for ${esc(m.c.name)} prizes`, `${m.paidN} paid entries`, euro(m.pot)); });
  if (Lg.due > 0.004) h += row('Prizes won, not paid yet', 'see Prizes to pay on the Money tab', euro(Lg.due));
  if (Math.abs(Lg.twosHeld) > 0.004) h += row("2's pot", 'rolling over or this round\'s pot', euro(Lg.twosHeld));
  if (Lg.creditLeft > 0.004) h += row('Prepaid credit not used yet', "golfers' future entries and 2's", euro(Lg.creditLeft));
  if (Lg.kitty > 0.004) h += row('Kept back', 'prize split under 100%', euro(Lg.kitty));
  if (Math.abs(Lg.diff) > 0.004) h += row("Doesn't add up", "usually a payment marked as from credit that the golfer's credit doesn't cover", euro(Lg.diff), 'warnrow');
  h += row('Total', '', euro(Lg.hold), 'total') + `</ul>`;
  if (Lg.checking > 0.004) h += `<p class="notebox" style="margin-top:8px">${euro(Lg.checking)} more from golfers who say they've paid isn't counted until you confirm it.</p>`;
  h += `<div class="sec-head"><h2>All time</h2></div><ul class="ledger">${row('Entries in', 'paid by Revolut or card', euro(Lg.cashEntries))}${row("2's in", 'paid by Revolut or card', euro(Lg.cashTwos))}${Lg.creditIn ? row('Prepaid credit in', '', euro(Lg.creditIn)) : ''}${row('Prizes paid out', 'monthly and 2\'s', '−' + euro(Lg.paidOut))}${row('Balance', '', euro(Lg.hold), 'total')}</ul>`;
  h += `<div class="sec-head"><h2>Month by month</h2></div>`;
  Lg.months.slice().reverse().forEach((m, i) => { const L = statementLines(m); const net = L.reduce((a, x) => a + (x[2] || 0), 0);
    h += `<details class="stmt" ${i === 0 ? 'open' : ''}><summary><span><b>${esc(m.c.name)}</b><small>${m.fin ? 'Finalised' : 'Running'} · ${m.paidN} paid · pot ${euro(m.pot)}</small></span></summary><ul class="ledger">${L.map(x => row(esc(x[0]), esc(x[1]), x[2] == null ? '' : (x[2] < 0 ? '−' : '+') + euro(Math.abs(x[2])))).join('')}${row('Net for the month', m.fin ? 'kept by you after prizes' : 'held until the month is finalised', euro(net), 'total')}</ul>
      <button class="btn small" data-act="ledgerShare" data-id="${esc(m.c.id)}">${ICONS.share}Share statement</button></details>`; });
  return h;
}
function statementText(c){ const m = ledgerData().months.find(x => x.c.id === c.id); if (!m) return '';
  const L = statementLines(m); const net = L.reduce((a, x) => a + (x[2] || 0), 0);
  return [`💶 *Pot of Gold · ${c.name} money*`, ''].concat(L.map(x => `${x[0]}${x[1] ? ` (${x[1]})` : ''}${x[2] == null ? '' : `: ${x[2] < 0 ? '−' : '+'}${euro(Math.abs(x[2]))}`}`), ['', `Net: ${euro(net)}${m.fin ? '' : ' (held for prizes)'}`]).join('\n'); }

/* ---------- Backups (organiser) ----------
   scripts/backup.mjs (GitHub Actions, every night at 3am) saves everything except card photos into backups/{date}
   (the data as JSON, split into parts under backups/{date}/parts), keeps 30 nights, and keeps a locked copy with photos
   outside Firebase. Here the organiser sees the last backup, compares a round with any night's copy, and puts back
   one card, or a whole round, after seeing the differences. */
const BK = {listen: null, list: [], loaded: false, err: '', snaps: {}, loading: {}, sel: null, cid: '', round: 0};
function bkDecode(v, live){
  if (Array.isArray(v)) return v.map(x => bkDecode(x, live));
  if (v && typeof v === 'object') { const k = Object.keys(v); if (k.length === 1 && k[0] === '__ts') return live ? be.stamp(new Date(v.__ts)) : v.__ts;
    const o = {}; k.forEach(x => { o[x] = bkDecode(v[x], live); }); return o; }
  return v;
}
function bkEncode(v){
  if (Array.isArray(v)) return v.map(bkEncode);
  if (v && typeof v === 'object') { if (typeof v.toMillis === 'function') return {__ts: v.toMillis()}; const o = {}; Object.keys(v).forEach(x => { o[x] = bkEncode(v[x]); }); return o; }
  return v;
}
function bkWatch(){ if (BK.listen) return; BK.listen = be.watch('backups', docs => { BK.list = docs.map(d => Object.assign({}, d.data, {id: d.id})).sort((a, b) => String(b.id).localeCompare(String(a.id))); BK.loaded = true; BK.err = '';
  if (!BK.sel && BK.list[0]) BK.sel = BK.list[0].id; render(); }, e => { BK.loaded = true; BK.err = String((e && e.message) || e); render(); }); }
function bkLoad(id){ if (!id || BK.snaps[id] || BK.loading[id]) return; BK.loading[id] = true;
  let un = null; un = be.watch(`backups/${id}/parts`, docs => { if (!BK.loading[id]) return; BK.loading[id] = false;
    try { const json = docs.slice().sort((a, b) => (a.data.i || 0) - (b.data.i || 0)).map(d => d.data.json || '').join(''); BK.snaps[id] = JSON.parse(json); }
    catch (e) { BK.snaps[id] = {error: "This backup couldn't be read."}; }
    setTimeout(() => { try { un && un(); } catch (_) {} }, 0); render(); }, () => { BK.loading[id] = false; BK.snaps[id] = {error: "This backup couldn't be opened."}; render(); }); }
const BK_SKIP = ['id', 'updatedAt', 'updatedBy'];
function bkSig(o){ if (!o) return ''; const s = v => Array.isArray(v) ? '[' + v.map(s).join(',') + ']' : v && typeof v === 'object' ? '{' + Object.keys(v).filter(k => !BK_SKIP.includes(k)).sort().map(k => k + ':' + s(v[k])).join(',') + '}' : JSON.stringify(v === undefined ? null : v);
  return s(bkDecode(bkEncode(o), false)); }
const ROUND_KEEP = ['n', 'from', 'to', 'opens', 'closes', 'closedAt', 'closesWas'];
function bkRoundSet(r){ const o = {}; Object.keys(r || {}).filter(k => !ROUND_KEEP.includes(k)).sort().forEach(k => { o[k] = r[k]; }); return o; }
function bkHolesText(r, c){ const hs = r && Array.isArray(r.holes) && r.holes.length ? r.holes : (c && c.holes) || []; return hs.length ? (hs.join() === WINTER.join() ? 'winter holes (1–13 & 18)' : 'holes ' + holeRuns(hs)) : 'the month\'s holes'; }
function bkCompare(snap, cid, n){
  const docs = snap.docs || {}; const out = {rows: [], round: null};
  const pre = `comps/${cid}/cards/${n}_`; const bcards = {};
  Object.keys(docs).filter(p => p.startsWith(pre) && p.split('/').length === 4).forEach(p => { bcards[p.slice(pre.length)] = docs[p]; });
  const live = {}; Object.values(D.cards).filter(k => k && k.compId === cid && Number(k.round) === Number(n)).forEach(k => { live[k.golferId] = k; });
  const c = D.comps[cid]; const bc = docs[`comps/${cid}`];
  [...new Set(Object.keys(bcards).concat(Object.keys(live)))].forEach(gid => { const b = bcards[gid] ? bkDecode(bcards[gid], false) : null; const l = live[gid] || null;
    const status = !b ? 'new' : !l ? 'missing' : bkSig(b) === bkSig(l) ? 'same' : 'changed';
    const sc = k => { if (!k || !c) return ''; const x = scoreCard(c, n, gid, k); return x.filled ? `${x.filled} holes · ${cardValueText(x)}${unitFor(rcfg(c, n).format) ? ' ' + unitFor(rcfg(c, n).format) : ''}` : 'no scores'; };
    const holes = []; if (b && l) { const bs = b.scores || {}, ls = l.scores || {}; [...new Set(Object.keys(bs).concat(Object.keys(ls)))].sort((x, y) => x - y).forEach(h => { if (String(bs[h] ?? '') !== String(ls[h] ?? '')) holes.push(`${h}: ${ls[h] ?? '–'} now, ${bs[h] ?? '–'} then`); });
      ['marker', 'signed', 'photoOk', 'hi', 'shots'].forEach(f => { if (JSON.stringify(b[f] ?? null) !== JSON.stringify(l[f] ?? null)) holes.push(`${f === 'photoOk' ? 'checked' : f === 'hi' ? 'handicap' : f}: ${JSON.stringify(l[f] ?? null)} now, ${JSON.stringify(b[f] ?? null)} then`); }); }
    out.rows.push({gid, status, b, l, now: sc(l), then: sc(b), holes, path: `comps/${cid}/cards/${n}_${gid}`, braw: bcards[gid]}); });
  out.rows.sort((a, b) => ({changed: 0, missing: 1, new: 2, same: 3}[a.status] - {changed: 0, missing: 1, new: 2, same: 3}[b.status]) || byName(D.golfers[a.gid] || {}, D.golfers[b.gid] || {}));
  if (bc && c) { const br = (bkDecode(bc, false).rounds || []).find(x => Number(x.n) === Number(n)); const lr = (c.rounds || []).find(x => Number(x.n) === Number(n));
    if (br && lr) { const same = bkSig(bkRoundSet(br)) === bkSig(bkRoundSet(lr)); out.round = {same, br, lr, dates: br.from !== lr.from || br.to !== lr.to, raw: (bc.rounds || []).find(x => Number(x.n) === Number(n))}; } }
  return out;
}
function viewBackups(){
  if (!S.loaded.adminCode) return '<p class="loading">Loading…</p>';
  if (!adminUnlocked() || S.changing) return viewLock();
  bkWatch();
  let h = backBtn('More', 'toMore') + `<div class="pagehead"><div><span class="eyebrow">Organiser</span><h1>Backups</h1></div></div>`;
  h += `<section><div class="sec-head"><h2>Every night</h2></div><div class="panel stack">`;
  if (!BK.loaded) h += `<p class="hint" style="margin:0">Looking for backups…</p>`;
  else if (BK.err) h += `<p class="notebox warn" style="margin:0">Backups can't be read yet. The latest firestore.rules need publishing in Firebase.</p>`;
  else if (!BK.list.length) h += `<p class="hint" style="margin:0">The first backup is taken tonight at 3am. Everything except card photos is saved, and the last 30 nights are kept.</p>${SAMPLE ? '<button class="btn block" data-act="bkSample">Make a sample backup now</button>' : ''}`;
  else { const last = BK.list[0]; const age = Date.now() - (Number(last.at) || 0); const late = age > 36 * 3600e3;
    h += `<p class="bkstatus ${late ? 'late' : ''}"><b>${late ? 'Last backup is old' : 'Backed up'}</b><span>${esc(shortDay(Number(last.at)))} at ${esc(whenText(Number(last.at)).split(' ')[1])} · ${Number(last.docs) || 0} records</span></p>
      <p class="hint" style="margin:0">${BK.list.length} night${BK.list.length === 1 ? '' : 's'} kept (up to 30). Card photos are kept in a separate locked copy outside Firebase.${late ? ' Tonight\'s should run at 3am; if it doesn\'t, tell Claude.' : ''}</p>`; }
  h += `</div></section>`;
  if (BK.list.length) {
    const comps = Object.values(D.comps).filter(c => c && !c.test).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    if (!BK.cid || !D.comps[BK.cid]) BK.cid = (currentComp() || comps[0] || {}).id || '';
    const c = D.comps[BK.cid]; const rs = c ? compRounds(c) : []; if (!rs.some(r => r.n === BK.round)) { const o = rs.slice().reverse().find(r => roundState(r) !== 'upcoming'); BK.round = (o || rs[0] || {}).n || 0; }
    h += `<section><div class="sec-head"><h2>Put something back</h2></div><div class="panel stack">
      <p class="hint" style="margin:0">Pick a night, then a round. You'll see every card that's different from that night's copy, and can put back one golfer's card or the whole round. Nothing changes until you tap Restore.</p>
      <label class="field"><span>Backup from</span><select id="bkDate">${BK.list.map(b => `<option value="${esc(b.id)}" ${BK.sel === b.id ? 'selected' : ''}>${esc(shortDay(Number(b.at)))} ${esc(whenText(Number(b.at)).split(' ')[1])}</option>`).join('')}</select></label>
      <div class="grid2"><label class="field"><span>Month</span><select id="bkComp">${comps.map(x => `<option value="${esc(x.id)}" ${x.id === BK.cid ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Round</span><select id="bkRound">${rs.map(r => `<option value="${r.n}" ${r.n === BK.round ? 'selected' : ''}>Round ${r.n}</option>`).join('')}</select></label></div>`;
    const snap = BK.snaps[BK.sel]; bkLoad(BK.sel);
    if (!snap) h += `<p class="hint" style="margin:0">Opening the backup…</p>`;
    else if (snap.error) h += `<p class="notebox warn" style="margin:0">${esc(snap.error)}</p>`;
    else if (c && BK.round) { const cmp = bkCompare(snap, c.id, BK.round); const diff = cmp.rows.filter(r => r.status === 'changed' || r.status === 'missing');
      if (cmp.round && !cmp.round.same) h += `<div class="bkrow changed"><span><b>Round ${BK.round} settings</b><small>Now: ${esc(bkHolesText(cmp.round.lr, c))}, ${esc(cmp.round.lr.format || c.format || '')}. Then: ${esc(bkHolesText(cmp.round.br, c))}, ${esc(cmp.round.br.format || c.format || '')}.${cmp.round.dates ? ' The dates differ too: change those in the month itself.' : ''}</small></span><button class="btn small" data-act="bkRestoreRound">Restore</button></div>`;
      if (!cmp.rows.length) h += `<p class="hint" style="margin:0">No cards for round ${BK.round} now or in that backup.</p>`;
      else if (!diff.length && (!cmp.round || cmp.round.same)) h += `<p class="notebox ok" style="margin:0">Round ${BK.round} is the same as that night's backup${cmp.rows.some(r => r.status === 'new') ? ', apart from cards added since' : ''}.</p>`;
      h += cmp.rows.filter(r => r.status !== 'same').map(r => `<div class="bkrow ${r.status}"><span><b>${esc(gName(r.gid))}</b><small>${r.status === 'missing' ? `Gone now. Then: ${esc(r.then)}` : r.status === 'new' ? `Added since. Now: ${esc(r.now)}` : `Now: ${esc(r.now)}. Then: ${esc(r.then)}`}</small>${r.holes.length ? `<small class="bkholes">${esc(r.holes.slice(0, 6).join(' · '))}${r.holes.length > 6 ? ' …' : ''}</small>` : ''}</span>${r.status === 'new' ? '' : `<button class="btn small" data-act="bkRestoreCard" data-id="${esc(r.gid)}">Restore</button>`}</div>`).join('');
      const same = cmp.rows.filter(r => r.status === 'same').length; if (same) h += `<p class="hint" style="margin:0">${same} card${same === 1 ? ' is' : 's are'} the same as the backup.</p>`;
      if (diff.length > 1 || (diff.length && cmp.round && !cmp.round.same)) h += `<button class="btn primary block" data-act="bkRestoreAll">Restore round ${BK.round} as it was</button>`; }
    h += `</div></section>`;
  }
  h += `<section><div class="sec-head"><h2>Download</h2></div><div class="panel stack"><p class="hint" style="margin:0">A copy of everything as it is now, to keep on your phone or computer.</p>
    <button class="btn block" data-act="dlSheet">Download as a spreadsheet</button><button class="btn block" data-act="dlJson">Download the full copy (for restoring)</button></div></section>`;
  return h;
}
async function bkWriteCards(rows, roundFix){
  const c = D.comps[BK.cid]; const ops = rows.map(r => ({path: r.path, data: Object.assign(bkDecode(r.braw, true), {updatedAt: Date.now(), updatedBy: S.user.uid})}));
  if (roundFix && c) { const data = Object.assign({}, c); delete data.id; const keepLive = ROUND_KEEP;
    data.rounds = (c.rounds || []).map(x => { if (Number(x.n) !== Number(BK.round)) return x; const b = bkDecode(roundFix, true); const o = {}; keepLive.forEach(k => { if (x[k] !== undefined) o[k] = x[k]; }); Object.keys(b).filter(k => !keepLive.includes(k)).forEach(k => { o[k] = b[k]; }); return o; });
    ops.push({path: `comps/${c.id}`, data}); }
  try { await be.batch(ops); MEMO = {}; render(); return true; } catch (e) { toast(errText(e)); return false; }
}

/* ---------- Downloads: a spreadsheet of everything, and a full copy ---------- */
function loadXLSX(){ if (window.XLSX) return Promise.resolve(window.XLSX);
  return new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'; s.onload = () => ok(window.XLSX); s.onerror = () => no(new Error('load')); document.head.appendChild(s); }); }
function dlBlob(blob, name){ const u = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); }
function sheetRows(){
  const comps = Object.values(D.comps).filter(c => c && !c.test).sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  const golfers = Object.values(D.golfers).sort(byName).map(g => ({Golfer: g.name, Handicap: curHcp(g.id), Card: g.gender === 'L' ? "Ladies'" : "Men's"}));
  const months = comps.map(c => { const st = compStats(c); return {Month: c.name, Starts: c.date, Status: c.status, Fee: st.fee, Entries: st.entries, Paid: st.paid, Pot: st.pot}; });
  const entries = []; comps.forEach(c => entriesFor(c.id).sort((a, b) => byName(D.golfers[a.golferId], D.golfers[b.golferId])).forEach(e => { const ps = payState(e); entries.push({Month: c.name, Golfer: gName(e.golferId), Payment: ps === 'paid' ? 'Paid' : ps === 'claimed' ? 'Says paid' : 'Not paid', How: ps === 'paid' ? (METHODS[e.method] || '') : ''}); }));
  const cards = []; comps.forEach(c => compRounds(c).forEach(r => { const rc = rcfg(c, r.n); Object.values(D.cards).filter(k => k && k.compId === c.id && Number(k.round) === r.n && D.golfers[k.golferId]).sort((a, b) => byName(D.golfers[a.golferId], D.golfers[b.golferId])).forEach(k => {
    const sc = scoreCard(c, r.n, k.golferId); const o = {Month: c.name, Round: r.n, Golfer: gName(k.golferId), Format: rc.format, Holes: rc.holes.length, Handicap: k.hi ?? '', Shots: sc.total ?? '', Marker: k.marker || '', Signed: k.signed ? 'Yes' : 'No', Counts: cardCounts(c.id, r.n, k.golferId) ? 'Yes' : 'No', Score: sc.filled ? cardValueText(sc) : '', Points: rc.format === 'stableford' ? sc.pts : '', Gross: sc.complete ? sc.gross : ''};
    for (let h = 1; h <= 18; h++) o['H' + h] = (k.scores || {})[h] ?? ''; cards.push(o); }); }));
  const twos = []; Object.values(D.twos).filter(t => D.comps[t.compId] && !D.comps[t.compId].test && D.golfers[t.golferId]).sort((a, b) => String(D.comps[a.compId].date).localeCompare(String(D.comps[b.compId].date)) || a.round - b.round).forEach(t => twos.push({Month: D.comps[t.compId].name, Round: t.round, Golfer: gName(t.golferId), Payment: ({paid: 'Paid', claimed: 'Says paid', unpaid: 'Not paid', lapsed: 'Not paid (not in)'})[twosPayState(t)] || ''}));
  const prizes = prizeList().map(x => ({Prize: x.what, Golfer: gName(x.gid), Amount: x.amt, Paid: x.paid ? shortDay(x.paid) : 'Not yet'}));
  const ledger = []; ledgerData().months.forEach(m => statementLines(m).forEach(x => ledger.push({Month: m.c.name, Line: x[0], Detail: x[1], Amount: x[2] == null ? '' : x[2]})));
  return {Golfers: golfers, Months: months, Entries: entries, Cards: cards, "2's": twos, Prizes: prizes, Ledger: ledger};
}
function fullCopy(){
  const docs = {}; const put1 = (p, o) => { const d = Object.assign({}, o); delete d.id; docs[p] = bkEncode(d); };
  Object.values(D.golfers).forEach(g => put1('golfers/' + g.id, g)); Object.values(D.comps).forEach(c => put1('comps/' + c.id, c));
  Object.entries(D.entries).forEach(([k, e]) => put1(`comps/${k.split('/')[0]}/entries/${k.split('/')[1]}`, e));
  Object.entries(D.cards).forEach(([k, e]) => put1(`comps/${k.split('/')[0]}/cards/${k.split('/')[1]}`, e));
  Object.entries(D.twos).forEach(([k, e]) => put1(`comps/${k.split('/')[0]}/twos/${k.split('/')[1]}`, e));
  if (D.settings) put1('config/settings', D.settings); if (D.admins) put1('config/admins', D.admins);
  Object.entries(D.members || {}).forEach(([k, m]) => put1('members/' + k, m)); Object.entries(D.requests || {}).forEach(([k, m]) => put1('requests/' + k, m));
  return {v: 1, at: Date.now(), from: 'app', docs};
}

function sheetStmt(){ const c = D.comps[S.sheet.cid]; if (!c) return null; const t = statementText(c);
  return `<h3>${esc(c.name)} statement</h3><p class="sub">Money in and out for the month</p><pre class="report">${esc(t)}</pre>
    <div class="confirm-actions"><button class="btn" data-act="stmtCopy">Copy</button><a class="btn primary" href="${esc(wa(t))}" target="_blank" rel="noopener">${ICONS.share}WhatsApp</a></div>`; }
Object.assign(ACT, {
  moneyAll(el){ S.moneyAll = el.dataset.id; render(); },
  openLedger(){ S.view = 'ledger'; top(); render(); },
  toMoney(){ S.view = 'money'; top(); render(); },
  openBackups(){ S.view = 'backups'; top(); render(); },
  ledgerShare(el){ openSheet({type: 'stmt', cid: el.dataset.id}); },
  async stmtCopy(){ const c = D.comps[S.sheet && S.sheet.cid]; if (!c) return; try { await navigator.clipboard.writeText(statementText(c)); toast('Copied.'); } catch (_) { toast("Couldn't copy: press and hold the text to copy it."); } },
  bkSample(){ if (SAMPLE && be._backupNow) { be._backupNow(); toast('Sample backup made.'); } },
  bkRestoreCard(el){ const snap = BK.snaps[BK.sel]; if (!snap || snap.error) return; const r = bkCompare(snap, BK.cid, BK.round).rows.find(x => x.gid === el.dataset.id); if (!r || !r.braw) return;
    const b = BK.list.find(x => x.id === BK.sel) || {};
    askConfirm(`Restore ${gName(r.gid)}'s card?`, `Round ${BK.round} goes back to how it was in the backup from ${shortDay(Number(b.at))}: ${r.then}.${r.status === 'changed' ? ` Now it's ${r.now}.` : ''}`, 'Restore', async () => {
      if (await bkWriteCards([r])) toast(`${firstName(gName(r.gid))}'s card restored.`); }); },
  bkRestoreRound(){ const snap = BK.snaps[BK.sel]; if (!snap || snap.error) return; const cmp = bkCompare(snap, BK.cid, BK.round); if (!cmp.round || cmp.round.same) return;
    askConfirm(`Restore round ${BK.round}'s settings?`, `The holes, format and tee for round ${BK.round} go back to how they were in the backup. Cards aren't changed.`, 'Restore', async () => {
      if (await bkWriteCards([], cmp.round.raw)) toast(`Round ${BK.round} settings restored.`); }); },
  bkRestoreAll(){ const snap = BK.snaps[BK.sel]; if (!snap || snap.error) return; const cmp = bkCompare(snap, BK.cid, BK.round);
    const rows = cmp.rows.filter(r => (r.status === 'changed' || r.status === 'missing') && r.braw); const fixR = cmp.round && !cmp.round.same ? cmp.round.raw : null;
    const added = cmp.rows.filter(r => r.status === 'new').length;
    askConfirm(`Restore round ${BK.round} as it was?`, `${rows.length} card${rows.length === 1 ? '' : 's'}${fixR ? ' and the round settings' : ''} go back to how they were in the backup.${added ? ` ${added} card${added === 1 ? '' : 's'} added since ${added === 1 ? 'is' : 'are'} left as ${added === 1 ? 'it is' : 'they are'}.` : ''}`, 'Restore', async () => {
      if (await bkWriteCards(rows, fixR)) toast(`Round ${BK.round} restored.`); }); },
  async dlSheet(){ toast('Making the spreadsheet…'); try { const X = await loadXLSX(); const R = sheetRows(); const wb = X.utils.book_new();
      Object.entries(R).forEach(([name, rows]) => X.utils.book_append_sheet(wb, X.utils.json_to_sheet(rows.length ? rows : [{'': 'Nothing yet'}]), name));
      X.writeFile(wb, `Pot-of-Gold-${iso(new Date())}.xlsx`); } catch (e) { toast("Couldn't make the spreadsheet. Check you're online and try again."); } },
  dlJson(){ dlBlob(new Blob([JSON.stringify(fullCopy())], {type: 'application/json'}), `Pot-of-Gold-copy-${iso(new Date())}.json`); toast('Full copy downloaded.'); }
});

const hv = (location.hash || '').slice(1); if (['home','table','chat','me','comps','golfers','admin'].includes(hv)) S.view = hv; else if (hv === 'league') S.view = 'table';
window.__rgc = {S, D, get be(){ return be; }, resetMemo(){ MEMO = {}; }, watchList, myStats, curHcp, hcpLedger, hcpRules, scoreCard, leaderboard, roundBoard, roundPoints, league, allocShots, checkVersion, twosLedger, cardCounts, startedRounds, rcfg};
boot();
