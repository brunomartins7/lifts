/* Runnable check for the reminders:  node test-notify.mjs
   The class being pinned is a reminder that cannot arrive. It has two shapes:
   scheduling on a timer the OS suspends (setInterval, beep, vibrate — all dead
   behind a lock screen), and cancelling a good pending reminder while being
   unable to replace it. Both are asserted against here. */
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const src = readFileSync(new URL('./app.js', import.meta.url), 'utf8');
const swift = readFileSync(new URL('./ios/BrunianLifts/AppDelegate.swift', import.meta.url), 'utf8');
const slice = (a, b) => {
  const i = src.indexOf(a); assert.ok(i > -1, `missing "${a}"`);
  const j = src.indexOf(b, i); assert.ok(j > -1, `missing "${b}" after "${a}"`);
  return src.slice(i, j);
};

/* ---- the client, with a fake bridge standing in for the app ---- */
const calls = [];
const ctx = {};
new Function('ctx', 'calls', [
  'function flash(m){calls.push(["flash",m])}',
  'function debounce(fn){return (...a)=>fn(...a)}',
  'function chainInfo(){return{alive:false,daysLeft:null}}',
  'function planDay(){return{id:"A",name:"Chest"}}',
  'const state={currentDayIndex:0};',
  'let granted=true, determined=true;',
  'globalThis.window={webkit:{messageHandlers:{notify:{postMessage:async b=>{calls.push(b);',
  '  if(b.op==="permission")return{granted,asked:!determined,determined};',
  '  return{ok:true}}}}}};',
  slice("const REST_NOTE='lifts-rest'", 'function startRest('),
  'Object.assign(ctx,{Notify,scheduleRestNotes,REST_NOTE,SLOW_NOTE,CHAIN_NOTE,',
  '  setPerm:(g,d)=>{granted=g;determined=d;Notify.asked=false;Notify.granted=false;Notify.pending=null},',
  '  noBridge:()=>{globalThis.window={}}});'
].join('\n'))(ctx, calls);
const { Notify, scheduleRestNotes, REST_NOTE, SLOW_NOTE } = ctx;

// both reminders he asked for, from one rest
calls.length = 0;
scheduleRestNotes(60, 'Rope Pushdown');
await new Promise(r => setTimeout(r, 10));
const sched = calls.filter(c => c.op === 'schedule');
assert.equal(sched.length, 2, 'a rest schedules the rest-done and the still-training nudge');
assert.deepEqual(sched.map(c => c.id).sort(), [REST_NOTE, SLOW_NOTE].sort());
assert.equal(sched.find(c => c.id === REST_NOTE).seconds, 60, 'rest fires when the rest ends');
assert.equal(sched.find(c => c.id === SLOW_NOTE).seconds, 120, 'the nudge is two minutes from the set');
assert.ok(sched.some(c => /Rope Pushdown/.test(c.body)), 'the reminder names the lift');
assert.equal(calls.filter(c => c.op === 'permission').length, 1, 'permission is asked once, not per reminder');

// a long rest must not be overtaken by its own follow-up
calls.length = 0;
scheduleRestNotes(150, 'Bench Press');
await new Promise(r => setTimeout(r, 10));
const slow = calls.find(c => c.id === SLOW_NOTE);
assert.equal(slow.seconds, 210, 'the nudge always lands after the rest it follows');

// refused permission is said out loud, once, and nothing is scheduled
ctx.setPerm(false, false);
calls.length = 0;
scheduleRestNotes(60, 'Curl');
await new Promise(r => setTimeout(r, 10));
assert.equal(calls.filter(c => c.op === 'schedule').length, 0, 'nothing is scheduled without permission');
assert.ok(calls.some(c => c[0] === 'flash'), 'a refusal is reported rather than swallowed');

// off the phone there is no bridge and no reminder machinery at all
ctx.noBridge();
assert.equal(Notify.bridge, null);
assert.equal(await Notify.call('schedule', {}), null, 'the website schedules nothing');

/* ---- the wiring in app.js ---- */
const startRest = slice('function startRest(sec,label){', '\n');
assert.ok(startRest.includes('scheduleRestNotes(sec,label)'),
  'every rest, however it begins, schedules the reminders');
assert.equal((src.match(/scheduleRestNotes\(/g) || []).length, 2,
  'reminders are scheduled from startRest and nowhere else');
assert.ok(/function clearRest\(\)\{Notify\.cancel\(REST_NOTE,SLOW_NOTE\)/.test(src),
  'skipping or ending a rest takes its reminders with it');
assert.ok(/startRest\(Number\(exById\(exId\)\.rest\)[^)]*\|\|60, exById\(exId\)\.name\)/.test(src),
  'the logged lift names its own reminder');

// the chain reminder must read permission before it cancels anything
const chainFn = slice('async function scheduleChainNote(){', '\nfunction ');
assert.ok(chainFn.indexOf('Notify.refresh()') < chainFn.indexOf('Notify.cancel(CHAIN_NOTE)'),
  'a pending reminder is never cancelled by a pass that cannot replace it');
assert.ok(/chainNoteSoon\(\);/.test(slice('function save(){', '\n/*')),
  'every ledger change rebuilds the chain reminder, through save()');

/* ---- the native side ---- */
assert.ok(/addScriptMessageHandler\(NotifyBridge\.shared, contentWorld: \.page, name: "notify"\)/.test(swift),
  'a replying handler must be registered with addScriptMessageHandler');
assert.ok(/NotifyBridge\.shared\.activate\(\)/.test(swift) &&
  swift.indexOf('NotifyBridge.shared.activate()') < swift.indexOf('window.makeKeyAndVisible()'),
  'the delegate is set before the window, or an in-app notification is swallowed');
assert.ok(/willPresent[\s\S]{0,400}\.banner, \.sound/.test(swift),
  'reminders show while the app is open too');
assert.ok(/notDetermined && !mayAsk/.test(swift),
  'a silent read of permission must never raise the system prompt');
assert.ok(!/UIApplication\.shared\.registerForRemoteNotifications/.test(swift),
  'push would need an entitlement the free programme does not grant');

/* The one the simulator caught: an unauthorised add returns no error and
   schedules nothing, so "did not throw" is not evidence a reminder exists. */
assert.ok(/not authorised, nothing scheduled/.test(swift),
  'scheduling without authorisation must be refused, not reported as success');
assert.ok(/getPendingNotificationRequests \{ pending in[\s\S]{0,200}pending\.contains/.test(swift),
  'the reply must be built from what the system actually holds pending');
assert.ok(/did not arm/.test(swift), 'a request the system dropped must come back as an error');

// provisional authorisation is a probe affordance and must never ship
const prov = swift.indexOf('options.insert(.provisional)');
assert.ok(prov > -1);
const dbg = swift.lastIndexOf('#if DEBUG', prov), end = swift.indexOf('#endif', prov);
assert.ok(dbg > -1 && end > prov && end > dbg,
  'provisional authorisation must stay inside #if DEBUG — quiet delivery is useless for a rest timer');
const startPage = swift.indexOf('-startPage');
assert.ok(swift.lastIndexOf('#if DEBUG', startPage) > -1 && swift.indexOf('#endif', startPage) > startPage,
  'the probe start-page override must stay inside #if DEBUG');

console.log('test-notify: all assertions passed');
