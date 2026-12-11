// Offline lifecycle checks: no microphone, network or ElevenLabs credits.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('app/static/voice.html', 'utf8');
const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1]
  .replace(/^import .*;$/m, '');

function page(startSession, search = '?agent=test-agent') {
  const elements = new Map();
  const get = id => {
    if (!elements.has(id)) elements.set(id, {textContent: '', hidden: true, style: {},
      classList: {add() {}, toggle() {}}});
    return elements.get(id);
  };
  const context = vm.createContext({document: {getElementById: get}, location: {search},
    URLSearchParams, Conversation: {startSession},
    navigator: {mediaDevices: {getUserMedia() {throw Error('Extra microphone stream opened');}}},
    requestAnimationFrame: () => 1, cancelAnimationFrame() {}});
  vm.runInContext(script, context);
  return {get, run: text => vm.runInContext(text, context)};
}

(async () => {
  let resolve, calls = 0, options;
  const p = page(o => { calls++; options = o; return new Promise(r => {resolve = r;}); });
  const first = p.get('orb').onclick();
  await p.get('orb').onclick();
  assert.equal(calls, 1, 'double taps must not open parallel voice sessions');
  options.onConnect({conversationId: 'conversation-test'});
  resolve({getId: () => 'conversation-test', endSession: async () => options.onDisconnect()});
  await first;
  assert.equal(p.get('status').textContent, 'Live');
  await p.get('end').onclick();
  assert.equal(p.get('done').style.display, 'flex');
  assert.equal((p.get('doneText').textContent.match(/\(conversation /g) || []).length, 1);
  await p.get('orb').onclick();
  assert.equal(calls, 1, 'ended page must not start another session');

  const denied = page(async () => { const e = Error(); e.name = 'NotAllowedError'; throw e; });
  await denied.get('orb').onclick();
  assert.equal(denied.get('status').textContent, 'Microphone needed');
  const offline = page(async () => {throw Error('Network failed');});
  await offline.get('orb').onclick();
  assert.equal(offline.get('status').textContent, 'Could not connect');
  const missing = page(() => {throw Error('Must not connect');}, '');
  await missing.get('orb').onclick();
  assert.equal(missing.get('status').textContent, 'Not configured');
  console.log('Voice page lifecycle checks passed');
})().catch(e => {console.error(e); process.exitCode = 1;});
