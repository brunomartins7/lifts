/* Runnable check for the home screen's job: start the session.
     node test-home.mjs

   Two classes are pinned here.

   One: the primary action reachable only by scrolling. On a phone the banners,
   the score and the radar pushed "Start Day A" off the bottom of the screen, so
   opening the app to train began with a scroll. The button is now fixed above
   the tabs, and nothing may quietly put it back in the flow of the page.

   Two: a constant standing in for a measured quantity. The bar sits on top of
   the tab bar, whose height depends on the safe area and the text size, so the
   offset is read from the nav element itself and the CSS value is a fallback
   only. The same class bit once already: .start-bar lost to .finish-bar's
   bottom:0 because it was declared earlier, so the specificity is pinned too. */
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const src = readFileSync(new URL('./app.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('./index.html', import.meta.url), 'utf8');

/* ---------------- the start bar ---------------- */
assert.ok(/function renderStartBar\(\)/.test(src), 'the start bar exists');
assert.ok(/<\/div>\$\{renderStartBar\(\)\}<\/div>`;/.test(src),
  'home mounts it outside the scrolling content');
assert.ok(/return `<div class="shell has-start">/.test(src),
  'and reserves room for it, or the last card hides behind it');
assert.ok(css.includes('.shell.has-start{padding-bottom:calc(250px'),
  'the phone reserve is declared');

// one big start control, not two: the old in-hero button was removed, not duplicated
assert.ok(!/class="primary" data-action="start"/.test(src),
  'the hero no longer carries its own start button');
assert.equal((src.match(/class="finish" data-action="start"/g)||[]).length, 1,
  'and the bar is the only one of its kind');

/* ---------------- the offset is measured ---------------- */
assert.ok(/setProperty\('--navh',nv\.offsetHeight\+'px'\)/.test(src),
  'the nav states its own height');
assert.ok(/const nv=app\.querySelector\('\.nav'\);/.test(src) && /!nv\.classList\.contains\('nav--session'\)/.test(src),
  'and only while it is on screen — during a workout the phone hides it');
assert.ok(css.includes('.finish-bar.start-bar{bottom:var(--navh,106px)}'),
  'the bar reads that variable, and out-specifies .finish-bar{bottom:0} rather than relying on source order');
assert.ok(css.indexOf('.finish-bar{position:fixed') < css.indexOf('.finish-bar.start-bar{bottom:0}'),
  'the desktop override is also two classes, for the same reason');

/* ---------------- what the session costs ---------------- */
const ctx = {};
new Function('ctx', [
  'let SESSIONS=[],PLAN={groups:[{exercises:[{sets:3},{sets:3},{sets:4}]},{exercises:[{sets:3},{sets:"3"}]}]};',
  'function planDay(){return PLAN}',
  'function sortedSessions(){return SESSIONS}',
  src.slice(src.indexOf('function sessionCost(dayIndex){'), src.indexOf('function renderChainNote(){')),
  'Object.assign(ctx,{sessionCost,set:s=>{SESSIONS=s}});'
].join('\n'))(ctx);
const { sessionCost, set } = ctx;

set([]);
assert.equal(sessionCost(0).sets, 16, 'every set of the day is counted, including a string one');
assert.equal(sessionCost(0).measured, false, 'with no history it says so');
assert.equal(sessionCost(0).mins, 26, 'and falls back to about a minute and a half a set');

set([{dayIndex:0,durationMin:50},{dayIndex:0,durationMin:62},{dayIndex:0,durationMin:54},{dayIndex:1,durationMin:120}]);
assert.equal(sessionCost(0).mins, 54, 'his own median, not the mean, so one 3-hour session cannot move it');
assert.equal(sessionCost(0).measured, true);
assert.equal(sessionCost('0').mins, 54, 'the day index may arrive as a string from a dataset');
set([{dayIndex:0,durationMin:0},{dayIndex:0}]);
assert.equal(sessionCost(0).measured, false, 'a session with no duration is not a measurement');

/* ---------------- the rep ceiling is written once ---------------- */
assert.ok(/function aimLabel\(ex\)\{ return `aim \$\{ex\.min\}-\$\{ex\.max\}` \}/.test(src),
  'one phrase for the rep range');
assert.equal((src.match(/aim \$\{ex\.min\}-\$\{ex\.max\}/g)||[]).length, 1,
  'and only one place writes it, so the gym screen and the home preview cannot quote different ceilings');
assert.ok(/esc\(aimLabel\(ex\)\)/.test(src) && /esc\(jumpLabel\(ex\)\)/.test(src),
  'the home preview shows the range and what ends it');

console.log('test-home: all assertions passed');

/* Three cards stacked above the fold, and the last one read "Today · Day C — Shoulders and
   top-ups" immediately above a button reading "Start Day C · Shoulders and top-ups". A card
   that repeats the control beneath it is noise that costs a screen of ledger. The class is a
   second surface restating what the start bar already says, so the test bans the phrasing. */
assert(!/Today · Day \$\{/.test(src), 'the home banner must not repeat the start bar\'s day line');
assert(!/Session in progress · Day/.test(src), 'resuming is named on the start bar, not in a card too');
assert(/if\(_m\)todayBanner=/.test(src), 'the today card appears only when it has a move to name');
console.log('ok  the banner stack does not repeat the start bar');
