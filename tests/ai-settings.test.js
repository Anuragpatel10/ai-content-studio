'use strict';

require('./isolate');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yaa-ai-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

/** Stand-ins for the two programs: they keep what they were given, and answer or fail as told. */
function program(name, body) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, `#!/usr/bin/env node\nconst fs=require('fs');const args=process.argv.slice(2);let input='';process.stdin.on('data',d=>input+=d).on('end',()=>{fs.writeFileSync(${JSON.stringify(`${file}.seen`)},JSON.stringify({args,input}));${body}});`, { mode: 0o755 });
  return file;
}
const seen = name => JSON.parse(fs.readFileSync(path.join(dir, `${name}.seen`), 'utf8'));
const CODEX = "fs.writeFileSync(args[args.indexOf('--output-last-message')+1],'from codex')";

process.env.AI_SETTINGS_FILE = path.join(dir, 'ai.json');
process.env.CLAUDE_BIN = program('claude', "console.log(JSON.stringify({is_error:false,result:'from claude'}))");
process.env.CODEX_BIN = program('codex', CODEX);
const { readAiSettings, saveAiSettings } = require('../utils/ai-settings');
const { AITextService } = require('../utils/ai-text-service');
const { CredentialManager } = require('../utils/credential-manager');
const { AIVideoGenerator } = require('../utils/ai-video-generator');
const { pieces } = require('../utils/hindi-voice');

test('Settings are checked, and nothing is chosen until the user does', () => {
  assert.equal(readAiSettings().engine, 'api');
  assert.throws(() => saveAiSettings({ engine: 'other' }), { status: 400 });
  assert.throws(() => saveAiSettings({ model: 'a b; c' }), { status: 400 });
  saveAiSettings({ engine: 'claude', model: 'claude-sonnet-5-6' });
  assert.equal(saveAiSettings({ engine: 'codex' }).model, '', 'a model of Claude is not kept for Codex');
});

test('Claude and Codex write without a key and without tools, and a change applies at once', async () => {
  saveAiSettings({ engine: 'claude', model: 'claude-sonnet-5-6', effort: 'high', language: 'hindi' });
  const service = new AITextService({}, { allowEnvFallback: false });
  assert.ok(service.isAvailable());
  assert.equal(service.providerName, 'Claude Code');
  assert.equal(service.model, 'claude-sonnet-5-6');
  assert.equal(await service.generateText('A story'), 'from claude');
  const { args, input } = seen('claude');
  assert.equal(args[args.indexOf('--tools') + 1], '');
  assert.equal(args[args.indexOf('--effort') + 1], 'high');
  assert.match(input, /^A story[\s\S]*Devanagari/);
  await service.generateText('Translate into Spanish', { keepLanguage: true });
  assert.equal(seen('claude').input, 'Translate into Spanish');
  saveAiSettings({ engine: 'codex' });
  assert.equal(await service.generateText('A story'), 'from codex');
  assert.ok(seen('codex').args.includes('read-only'));
  const credentials = new CredentialManager({ credentialsPath: path.join(dir, 'none.json'), tokensPath: path.join(dir, 'none2.json'), allowEnvFallback: false, quiet: true });
  assert.ok(credentials.hasAITextProvider());
});

test('The other one helps out only when that was allowed', async () => {
  program('claude', "console.log(JSON.stringify({is_error:true,api_error_status:429,result:'Usage limit reached'}))");
  saveAiSettings({ engine: 'claude', fallback: false });
  const service = new AITextService({});
  await assert.rejects(service.generateText('A story'), /Usage limit reached/);
  saveAiSettings({ fallback: true });
  assert.equal(await service.generateText('A story'), 'from codex');
});

test('A Hindi voice is not passed to other voice services, and long text is split at sentences', () => {
  const generator = new AIVideoGenerator({ credentials: { edgeTts: { voice: 'hi-IN-SwaraNeural' } } });
  assert.equal(generator.buildTTSCandidates('auto', 'Asha').find(item => item.id === 'edge_tts').model, 'hi-IN-SwaraNeural');
  assert.deepEqual(pieces('बाघ आया। गाय हँसी! फिर?'), ['बाघ आया।', 'गाय हँसी!', 'फिर?']);
  assert.ok(pieces('शब्द '.repeat(200)).every(part => part.length <= 220));
});
