'use strict';

const express = require('express');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { readCast, saveVoice } = require('../utils/cast');
const { FEELINGS, copyVoice, designVoice, feelingVoiceReady, speakWithFeeling } = require('../utils/feeling-voice');

const LINE = 'अरे वाह, देखो तो, यहाँ क्या है! चलो, साथ मिलकर देखते हैं।';

/** The voices of the saved characters of the current channel. */
function createCastRouter(agent, protect) {
  const router = express.Router();
  const root = () => agent._currentContext()?.paths?.dataDir || agent.dataRoot;
  const answer = async () => ({
    success: true, ready: feelingVoiceReady(), feelings: Object.keys(FEELINGS),
    cast: (await readCast(root())).map(({ name, voice }) => ({ name, voice: voice ? { description: voice.description, copied: voice.copied === true, permission: voice.permission || null } : null }))
  });
  const handle = work => async (req, res) => {
    try {
      if (req.method !== 'GET' && agent.demoMode) return res.status(403).json({ success: false, error: 'Voices cannot be changed in the demo. Start the studio with npm start.' });
      return await work(req, res);
    } catch (error) { return res.status(error.status || 400).json({ success: false, error: error.message }); }
  };
  const inFolder = async work => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cast-voice-'));
    try { return await work(dir); } finally { await fs.rm(dir, { recursive: true, force: true }); } // a recording of a person is not left behind
  };

  router.get('/', handle(async (req, res) => res.json(await answer())));

  router.put('/:name/voice', protect, handle(async (req, res) => {
    const description = String(req.body?.description || '').slice(0, 300);
    await saveVoice(root(), req.params.name, { description }, file => designVoice(description, file));
    return res.json(await answer());
  }));

  router.put('/:name/voice/recording', protect, express.raw({ type: 'application/octet-stream', limit: '50mb' }), handle(async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new Error('Choose a recording first.');
    const channel = root();
    await inFolder(async dir => {
      const recording = path.join(dir, 'recording');
      await fs.writeFile(recording, req.body);
      await saveVoice(channel, req.params.name, { copied: true, permission: req.get('x-permission') === 'true' }, file => copyVoice(recording, file));
    });
    return res.json(await answer());
  }));

  router.post('/:name/voice/sample', protect, handle(async (req, res) => {
    const voice = (await readCast(root())).find(item => item.name === req.params.name)?.voice;
    if (!voice) throw new Error('This character has no voice yet.');
    const feeling = Object.hasOwn(FEELINGS, req.body?.feeling) ? req.body.feeling : 'neutral';
    return inFolder(async dir => {
      const { file } = await speakWithFeeling(LINE, voice, feeling, path.join(dir, 'sample.wav'));
      return res.type('audio/wav').send(await fs.readFile(file));
    });
  }));

  return router;
}

module.exports = { createCastRouter };
