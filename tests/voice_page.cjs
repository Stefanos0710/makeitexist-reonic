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
      classList: {add() {}, toggle() {}, remove() {}}});
    return elements.get(id);
  };
  const context = vm.createContext({document: {getElementById: get, querySelectorAll: () => [],
      querySelector: () => ({textContent: ''})}, location: {search}, setInterval: () => 1, clearInterval() {}, Date,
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
  options.onMessage({source: 'ai', message: 'When would you like to get started?'});
  options.onMessage({source: 'user', message: 'In four to six months.'});
  options.onMessage({source: 'ai', message: "What's the meter number?"});
  options.onMessage({source: 'user', message: "No idea, I don't know."});
  resolve({getId: () => 'conversation-test', endSession: async () => options.onDisconnect()});
  await first;
  assert.equal(p.get('status').textContent, 'Live');
  await p.get('end').onclick();
  assert.equal(p.get('done').style.display, 'flex');
  assert.match(p.get('notes').innerHTML, /four to six months/, '"What Mia noted" lists the answer');
  assert.doesNotMatch(p.get('notes').innerHTML, /No idea/, '"don\'t know" is not listed as noted');
  assert.match(p.get('cant').innerHTML, /meter number/, '"Couldn\'t answer" lists it');
  assert.match(p.get('add').href, /jump=call&pull=conversation-test/, 'Add to checklist pulls this conversation');
  assert.equal((p.get('doneText').textContent.match(/\(conversation /g) || []).length, 1);
  await p.get('orb').onclick();
  assert.equal(calls, 1, 'ended page must not start another session');

  const denied = page(async () => { const e = Error(); e.name = 'NotAllowedError'; throw e; });
  await denied.get('orb').onclick();
  assert.equal(denied.get('status').textContent, 'Microphone needed');
  const offline = page(async () => {throw Error('Network failed');});
  await offline.get('orb').onclick();
  assert.equal(offline.get('status').textContent, 'Could not connect');
  let deOpts;
  const de = page(o => { deOpts = o; return Promise.resolve({getId: () => 'c-de', endSession: async () => {}}); },
                  '?agent=test-agent&lang=de');
  await de.get('orb').onclick();
  assert.equal(deOpts.overrides.agent.language, 'de', 'German start must be passed to ElevenLabs');
  let enOpts;
  const en = page(o => { enOpts = o; return Promise.resolve({getId: () => 'c-en', endSession: async () => {}}); },
                  '?agent=test-agent&lang=en');
  await en.get('orb').onclick();
  assert.equal(enOpts.overrides, undefined, 'English uses the agent default');
  const missing = page(() => {throw Error('Must not connect');}, '');
  await missing.get('orb').onclick();
  assert.equal(missing.get('status').textContent, 'Not configured');
  console.log('Voice page lifecycle checks passed');
})().catch(e => {console.error(e); process.exitCode = 1;});
