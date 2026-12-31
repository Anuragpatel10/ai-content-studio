'use strict';

const express = require('express');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { readAiSettings, saveAiSettings, MODEL_NAME } = require('../utils/ai-settings');
const { ENGINES, askEngine, engineState, forgetEngineStates } = require('../utils/signed-in-ai');
const { AITextService } = require('../utils/ai-text-service');
const { VOICES, hindiVoiceReady, recordHindiVoice } = require('../utils/hindi-voice');

const SAMPLE = 'नमस्ते! मैं आपकी कहानी सुनाने के लिए तैयार हूँ।';

/** Settings > AI & voice: which AI writes, and a try-out of each AI and voice. */
function createAiSettingsRouter(agent, protect) {
  const router = express.Router();
  const fail = (res, error) => res.status(error.status || 500).json({ success: false, error: error.message });
  const keyService = () => new AITextService(agent.credentials?.credentials || {}, {
    useSignedInApp: false,
    allowEnvFallback: agent.credentials?.allowEnvFallback !== false
  });

  router.get('/', async (req, res) => {
    try {
      if (req.query.fresh === '1') forgetEngineStates();
      const engines = await Promise.all(Object.values(ENGINES).map(async engine => ({
        id: engine.id, name: engine.name, tool: engine.tool, login: engine.login, usage: engine.usage, env: engine.env,
        model: engine.model, models: engine.models(), state: await engineState(engine.id)
      })));
      const key = keyService();
      return res.json({
        success: true,
        settings: readAiSettings(),
        engines,
        key: { available: key.isAvailable(), name: key.providerName, model: key.model },
        hindiVoice: { ready: hindiVoiceReady(), voices: VOICES }
      });
    } catch (error) { return fail(res, error); }
  });

  router.put('/', protect, async (req, res) => {
    try {
      if (agent.demoMode) return res.status(403).json({ success: false, error: 'Settings cannot be saved in the demo. Start the studio with npm start.' });
      const { engine, model, effort, fallback, language, checkPictures } = req.body || {};
      const settings = saveAiSettings({ engine, model, effort, fallback, language, checkPictures });
      await agent.startWaitingChannels();
      agent.emitEvent('refresh', { reason: 'settings_updated' });
      return res.json({ success: true, settings });
    } catch (error) { return fail(res, error); }
  });

  let testing = false;
  /** One very small question to one AI. */
  router.post('/test', protect, async (req, res) => {
    if (testing) return res.status(429).json({ success: false, error: 'A test is already running.' });
    testing = true;
    try {
      const { engine, model = '' } = req.body || {};
      if (engine !== 'api' && !Object.hasOwn(ENGINES, engine)) return res.status(400).json({ success: false, error: 'Unknown AI' });
      if (typeof model !== 'string' || !MODEL_NAME.test(model)) return res.status(400).json({ success: false, error: 'Unknown model name' });
      const began = Date.now();
      const question = 'Reply with exactly READY.';
      if (engine === 'api') await keyService().generateText(question, { maxTokens: 256, temperature: 0, keepLanguage: true });
      else await askEngine(engine, question, { model, effort: 'low' });
      return res.json({ success: true, seconds: Math.round((Date.now() - began) / 100) / 10 });
    } catch (error) { return fail(res, error); } finally { testing = false; }
  });

  router.post('/voice-sample', protect, async (req, res) => {
    const voice = req.body?.voice;
    if (!VOICES.includes(voice)) return res.status(400).json({ success: false, error: 'Unknown voice' });
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'voice-sample-'));
    try {
      const file = await recordHindiVoice(SAMPLE, path.join(dir, 'sample.mp3'), voice);
      return res.type('audio/mpeg').send(await fs.readFile(file));
    } catch (error) { return fail(res, error); } finally { await fs.rm(dir, { recursive: true, force: true }); }
  });

  return router;
}

module.exports = { createAiSettingsRouter };
