/* Runnable check for the consistency chain and the rest-length fix:
     node test-chain.mjs
   Two classes are pinned here. One: a counter that treats a programmed rest
   day as a failure (the old "Missed 13" and the red dots) — nothing may count
   untrained days again. Two: two sources for one value — the rest length lives
   in the template AND in the program already saved on the phone, so a change
   to one without the other silently does nothing. */
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const src = readFileSync(new URL('./app.js', import.meta.url), 'utf8');
const slice = (a, b) => {
  const i = src.indexOf(a); assert.ok(i > -1, `missing "${a}"`);
  const j = src.indexOf(b, i); assert.ok(j > -1, `missing "${b}" after "${a}"`);
  return src.slice(i, j);
};

/* ---------------- the chain ---------------- */
const ctx = {};
new Function('ctx', [
  "let TODAY='2026-12-15';",
  "function today(){return TODAY}",
  'function localDateKey(d){const y=d.getFullYear(),m=String(d.getMonth()+1).padStart(2,"0"),dd=String(d.getDate()).padStart(2,"0");return `${y}-${m}-${dd}`}',
  slice('function addDays(key,n){', '\nfunction dayName'),
  'let SESSIONS=[];',
  'function sortedSessions(){return SESSIONS.slice().sort((a,b)=>(a.timestamp||0)-(b.timestamp||0))}',
  'function weeklyWindow(){return SESSIONS.filter(s=>Date.parse(s.date)>=Date.parse(TODAY)-7*86400000)}',
  slice('const CHAIN_GAP = 4;', '/* NEW: week streak'),
  'Object.assign(ctx,{chainInfo,CHAIN_GAP,WEEK_TARGET,set:(d,ds)=>{TODAY=d;SESSIONS=ds.map(x=>({date:x,timestamp:Date.parse(x)}))}});'
].join('\n'))(ctx);
const { chainInfo, CHAIN_GAP, WEEK_TARGET, set } = ctx;

// nothing logged: no chain, no shame
set('2026-12-15', []);
assert.deepEqual(chainInfo().count, 0);
assert.equal(chainInfo().best, 0);

// rest days inside the tolerance never break it — Mon, Wed, Fri, Mon is a chain of 4
set('2026-12-15', ['2026-12-07','2026-12-09','2026-12-11','2026-12-14']);
assert.equal(chainInfo().count, 4, 'rest days do not break the chain');
assert.equal(chainInfo().alive, true);

// the deadline is the last session plus the gap, and it is the same number the line shows
let c = chainInfo();
assert.equal(c.deadline, '2026-12-21');   // 4 days, plus the 3 a banked rest day buys
assert.equal(c.daysLeft, 6);   // 1 day since, out of the 7 a 4-session chain has earned

// trained today: the full grace period is back
set('2026-12-15', ['2026-12-14','2026-12-15']);
assert.equal(chainInfo().daysLeft, CHAIN_GAP);

// one day past the gap and it is gone, but the record survives
set('2026-12-15', ['2026-12-01','2026-12-03','2026-12-05','2026-12-10']);
c = chainInfo();
assert.equal(c.count, 0, 'the banked day was spent on the 5-day gap, so the next one kills it');
assert.equal(c.alive, false);
assert.equal(c.best, 4, 'the best run is kept to beat');
assert.equal(c.saved, 0, 'a broken chain reports no rescues: the bank died with it');
assert.equal(c.daysLeft, null);

// a break mid-history restarts the count rather than ending it forever
set('2026-12-15', ['2026-11-01','2026-11-20','2026-11-22','2026-11-24','2026-12-12','2026-12-14']);
c = chainInfo();
assert.equal(c.count, 2, 'the live run is counted, not the whole history');
assert.equal(c.best, 3, "Nov 20, 22 and 24 is the longest run: three links");
assert.equal(c.breaks.length, 2, 'both breaks are known, so the tracker can mark them');

// two sessions on one day are one link, not two
set('2026-12-15', ['2026-12-14','2026-12-14','2026-12-15']);
assert.equal(chainInfo().count, 2, 'a day is a link; logging twice is not a longer chain');

// the weekly target is read from one place
assert.equal(WEEK_TARGET, 3);
assert.ok(/\$\{c\.week\}\/\$\{WEEK_TARGET\}/.test(src), 'the screen must read WEEK_TARGET, not its own 3');

/* ------- no counter may call a rest day a failure ------- */
assert.ok(!/Missed \$\{s\.missed\}/.test(src), 'the "Missed N" counter is gone');
assert.ok(!/Missed days/.test(src), 'the "Missed days" metric is gone');
assert.ok(!/const cls=done\?'done':\(i>0\?'missed':'today'\)/.test(src),
  'untrained days must not be painted as misses');

/* ---------------- rest lengths ---------------- */
assert.equal((src.match(/"rest": 90/g) || []).length, 0, 'no 90s rest is left in the template');
assert.ok((src.match(/"rest": 60/g) || []).length >= 6, 'the six isolation slots rest 60s');
assert.ok(/"rest": 150/.test(src) && /"rest": 120/.test(src), 'presses and rows keep their longer rests');

// the saved program is reached too, not only the template
const restFix = slice('function applyRestFix(st){', '\nfunction applyClipFix');
for (const target of ['st.program', 'st.exerciseIndex', 'exerciseSwaps', 'extras'])
  assert.ok(restFix.includes(target), `applyRestFix must reach ${target}`);
assert.ok(src.indexOf('applyRestFix(n);') > src.indexOf('relinkLegacyIds(n);'),
  'applyRestFix must run inside migrate(), after ids are relinked');

// and it is idempotent: run it twice, nothing moves
const fixCtx = {};
new Function('ctx', [slice('const OLD_REST = 90', '\nfunction applyClipFix'), 'ctx.applyRestFix=applyRestFix;'].join('\n'))(fixCtx);
const st = { program:[{groups:[{exercises:[{rest:90},{rest:150},{rest:60}]}]}], exerciseIndex:{a:{rest:90}} };
fixCtx.applyRestFix(st); fixCtx.applyRestFix(st);
assert.deepEqual(st.program[0].groups[0].exercises.map(e => e.rest), [60, 150, 60]);
assert.equal(st.exerciseIndex.a.rest, 60);

console.log('test-chain: all assertions passed');

/* ---------------- the rotation ---------------- */
/* The class here is a pointer kept beside the thing it describes: the old
   "next day" was an increment, so deleting a session, restoring a backup or
   logging out of order left it naming a day he had just finished. */
const rot = {};
new Function('ctx', [
  slice('function rotationState(st){', '\nconst CHAIN_GAP'),
  'ctx.rotationState=rotationState;'
].join('\n'))(rot);
const R = (days) => rot.rotationState({ program:[0,0,0], sessions: days.map((d,i)=>({dayIndex:d,timestamp:i})) });

assert.equal(R([]).next, 0, 'a fresh ledger starts at Day A');
assert.equal(R([0]).next, 1, 'after A comes B');
assert.equal(R([0,1]).next, 2);
assert.deepEqual([R([0,1,2]).next, R([0,1,2]).passes], [0, 1], 'a full pass closes and the next starts at A');
assert.equal(R([0,2]).next, 1, 'logged out of order, the missing letter is what is next');
assert.equal(R([0,0,0]).next, 1, 'repeating a day does not advance the rotation');
assert.equal(R([0,1,2,0,1]).passes, 1);
assert.equal(R([0,1,2,0,1]).next, 2, 'mid-pass, the undone day is next');
assert.equal(R([0,1,2,0,1,2]).passes, 2);
assert.equal(R([0,1,2,2]).left, 2, 'two days still owed after one logged in the new pass');

// the stored pointer is rebuilt from history, never incremented
assert.ok(/n\.currentDayIndex = rotationState\(n\)\.next/.test(src),
  'migrate() must rebuild the pointer, so a restore or a delete cannot leave it stale');
assert.ok(/state\.currentDayIndex=rotationState\(\)\.next;/.test(src),
  'finishing a session reads the same rule');
assert.ok(!/currentDayIndex=\(state\.session\.dayIndex\+1\)/.test(src),
  'no increment may survive anywhere');
assert.ok(/const next=planDay\(rotationState\(\)\.next\)/.test(src),
  'the reminder names the day the rotation says, not a stored pointer');

// starting the wrong day is a decision, not an accident
const start = slice('function startSession(dayIndex,force){', '\n  if(state.session&&state.session.dayIndex!==dayIndex){');
assert.ok(/rot\.next!==dayIndex/.test(start) && /confirmBox=/.test(start),
  'starting out of rotation must be confirmed');
assert.ok(/!force/.test(start) && /startSession\(dayIndex,true\)/.test(start),
  'and must be possible once confirmed');
assert.ok(/\(state\.sessions\|\|\[\]\)\.length/.test(start),
  'the very first session is never second-guessed');

console.log('test-chain: rotation assertions passed');

// one streak concept only: a second rule over the same history read "5 chain · 0 week streak"
assert.ok(!/weekStreak/.test(src), 'the week-streak counter must not come back');
assert.ok(/WEEK_TARGET/.test(src), 'the weekly target survives as the one place 3 is written');
console.log('test-chain: one streak concept');

/* ---------------- banked rest days ---------------- */
/* The fragility class: a streak that one busy week ends for good is one he
   stops protecting. Consistency now buys insurance, and spends it itself. */

// nothing banked until three sessions are in the chain
set('2026-12-15', ['2026-12-13','2026-12-15']);
assert.equal(chainInfo().credits, 0, 'two sessions bank nothing');
assert.equal(chainInfo().allowed, CHAIN_GAP);

set('2026-12-15', ['2026-12-11','2026-12-13','2026-12-15']);
assert.equal(chainInfo().credits, 1, 'three sessions bank one rest day');
assert.equal(chainInfo().allowed, 7);

set('2026-12-15', ['2026-12-05','2026-12-07','2026-12-09','2026-12-11','2026-12-13','2026-12-15']);
assert.equal(chainInfo().credits, 2, 'six sessions bank two');
assert.equal(chainInfo().allowed, 10, 'ten days away is survivable once the chain is real');

set('2026-12-15', Array.from({length:14},(_,i)=>`2026-12-${String(2+i).padStart(2,'0')}`));
assert.equal(chainInfo().credits, 2, 'the bank is capped, so the chain still means something');

// a gap the bank covers is survived, and the bank pays for it
set('2026-12-15', ['2026-12-01','2026-12-03','2026-12-05','2026-12-12','2026-12-14']);
c = chainInfo();
assert.equal(c.count, 5, 'a 7-day gap is covered by the rest day the first three sessions earned');
assert.equal(c.saved, 1, 'and it is reported as a rescue, not hidden');
assert.equal(c.credits, 0, 'spent, so the next long gap is not free');

// a gap past the bank still breaks it: the insurance is bounded
set('2026-12-15', ['2026-12-01','2026-12-03','2026-12-05','2026-12-12']);
assert.equal(chainInfo().count, 4, 'exactly 7 days is the most one banked rest day can cover...');
set('2026-12-15', ['2026-12-01','2026-12-03','2026-12-05','2026-12-13']);
assert.equal(chainInfo().count, 1, '...and the 8th day breaks it, restarting at the last session');

// the deadline the screen and the reminder read is the banked one
set('2026-12-15', ['2026-12-11','2026-12-13','2026-12-15']);
assert.equal(chainInfo().deadline, '2026-12-22');
assert.ok(/const allowed=CHAIN_GAP\+CREDIT_DAYS\*credits\(\)/.test(src),
  'one expression decides the deadline, the banner and the reminder');
assert.ok(!/CHAIN_GAP-since/.test(src), 'no screen may still compute the old fixed deadline');

console.log('test-chain: banked rest days');
