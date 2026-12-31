/* Settings > AI & voice. Uses the helpers of app.js. */
/* global $, ui, api, apiKey, escapeHTML, mutate, showToast */
const aiPage = { data: null, busy: false };
const AI_STATES = { ready: ['good', 'Ready'], signin: ['warn', 'Sign in needed'], missing: ['off', 'Not installed'], unknown: ['warn', 'Not checked'], none: ['off', 'No key'] };

const aiForm = () => $('#ai-form');
const aiState = state => `<b class="ai-state ${AI_STATES[state][0]}">${AI_STATES[state][1]}</b>`;
const aiHelp = engine => ({
  ready: engine.usage,
  signin: `${engine.login}, then press Check again.`,
  missing: `Install ${engine.tool}, or set ${engine.env} in the .env file.`,
  unknown: 'It did not answer. Check again in a moment.',
  none: engine.usage
}[engine.state]);

/** Claude, Codex, and whatever key or local server the studio already has. */
function aiChoices() {
  const { engines, key } = aiPage.data;
  return [...engines, {
    id: 'api', name: 'API key or local server', tool: key.available ? key.name : 'API key or local server', models: [], state: key.available ? 'ready' : 'none',
    usage: key.available ? `${key.name}, ${key.model}.` : 'Gemini, OpenAI, Ollama and others. Set one up with npm run walkthrough.'
  }];
}

function drawAiModels(engineId, value) {
  const engine = aiPage.data.engines.find(item => item.id === engineId);
  const select = aiForm().elements.model;
  $('#ai-model-field').hidden = !engine;
  $('#ai-key-model-field').hidden = Boolean(engine);
  if (!engine) { select.innerHTML = '<option value=""></option>'; return; }
  const own = engine.models.find(([id]) => id === engine.model)?.[1] || engine.model;
  const list = [['', own ? `Default (${own})` : `Let ${engine.name} choose`], ...engine.models];
  if (!list.some(([id]) => id === value)) list.push([value, value]); // no longer offered, but still the current one
  select.innerHTML = list.map(([id, name]) => `<option value="${escapeHTML(id)}">${escapeHTML(name)}</option>`).join('');
  select.value = value;
}

function drawVoiceFields() {
  const provider = aiForm().elements.ttsProvider.value;
  const local = aiPage.data.hindiVoice.ready && ['auto', 'local', 'hindi_local'].includes(provider);
  $('#hindi-voices').hidden = !local;
  $('#other-voice-field').hidden = provider === 'hindi_local';
  const found = (ui.state?.system?.ttsProviders || []).find(item => item.id === provider);
  const ready = (ui.state?.system?.ttsProviders || []).filter(item => item.available).map(item => item.label);
  $('#tts-provider-status').textContent = found
    ? (found.available ? `${found.label} is ready.` : `${found.label} is not set up. Another voice that works is used instead.`)
    : ready.length ? `Ready: ${ready.join(', ')}.` : 'No voice is ready yet.';
}

function drawAiPage() {
  const { settings, hindiVoice } = aiPage.data;
  const channel = ui.state?.settings || {};
  const form = aiForm();
  const choices = aiChoices();
  $('#ai-engines').innerHTML = choices.map(engine => `
    <label class="ai-choice">
      <input type="radio" name="engine" value="${engine.id}" ${settings.engine === engine.id ? 'checked' : ''}>
      <span><strong>${escapeHTML(engine.name)} ${aiState(engine.state)}</strong><small>${escapeHTML(aiHelp(engine))}</small></span>
    </label>`).join('');
  drawAiModels(settings.engine, settings.model);
  form.elements.effort.value = settings.effort;
  form.elements.language.value = settings.language;
  form.elements.fallback.checked = settings.fallback;
  form.elements.checkPictures.checked = settings.checkPictures;
  form.elements.aiTextModel.value = channel.ai_text_model || '';
  form.elements.ttsProvider.value = channel.tts_provider || 'auto';
  const voice = channel.tts_voice || '';
  const own = hindiVoice.voices.includes(voice);
  form.elements.ttsVoice.value = own ? '' : voice;
  $('#hindi-voice-list').innerHTML = hindiVoice.voices.map((name, index) => `
    <div class="ai-voice">
      <label><input type="radio" name="hindiVoice" value="${escapeHTML(name)}" ${(own ? voice === name : index === 0) ? 'checked' : ''}> <span>${escapeHTML(name)}</span></label>
      <button type="button" class="button secondary small" data-hear-voice="${escapeHTML(name)}" aria-label="Listen to ${escapeHTML(name)}">Listen</button>
    </div>`).join('');
  drawVoiceFields();
  $('#ai-tests').innerHTML = choices.map(engine => `
    <div class="ai-test">
      <div><strong>${escapeHTML(engine.tool)}</strong><p role="status" data-ai-result="${engine.id}">${escapeHTML(aiHelp(engine))}</p></div>
      ${aiState(engine.state)}
      <button type="button" class="button secondary small" data-test-ai="${engine.id}" ${['missing', 'none'].includes(engine.state) ? 'disabled' : ''}>Test</button>
    </div>`).join('');
  delete form.dataset.dirty;
  $('#ai-save').disabled = true;
  $('#ai-discard').hidden = true;
}

async function playSound(url, options) {
  const key = apiKey();
  const response = await fetch(url, { ...options, headers: { 'Content-Type': 'application/json', ...(key ? { 'x-api-key': key } : {}), ...(ui.workspaceId ? { 'x-workspace-id': ui.workspaceId } : {}) } });
  if (!response.ok) throw new Error((await response.json()).error);
  const source = URL.createObjectURL(await response.blob());
  const sound = $('#voice-player');
  sound.onended = () => URL.revokeObjectURL(source);
  sound.src = source;
  await sound.play();
}

async function loadAiSettings(fresh = false) {
  if (aiPage.busy || (aiForm().dataset.dirty && !fresh)) return;
  aiPage.busy = true;
  $('#ai-check').disabled = true;
  try {
    const kept = aiForm().dataset.dirty;
    // Its own copy of the channel's settings: refreshDashboard does nothing while another refresh is running.
    [aiPage.data, ui.state] = await Promise.all([api(`/api/ai${fresh ? '?fresh=1' : ''}`), api('/api/dashboard')]);
    if (kept) showToast('Checked. Save or discard your changes to see the result here.');
    else drawAiPage();
    aiForm().hidden = false;
    $('#ai-loading').hidden = true;
  } catch (error) {
    $('#ai-loading').textContent = error.message;
  } finally {
    aiPage.busy = false;
    $('#ai-check').disabled = false;
  }
}

aiForm().addEventListener('input', event => {
  const form = aiForm();
  form.dataset.dirty = '1';
  $('#ai-save').disabled = false;
  $('#ai-discard').hidden = false;
  if (event.target.name === 'engine') drawAiModels(event.target.value, '');
  if (event.target.name === 'ttsProvider') drawVoiceFields();
});

aiForm().addEventListener('submit', async event => {
  event.preventDefault();
  const form = aiForm();
  const values = Object.fromEntries(new FormData(form));
  const typed = String(values.ttsVoice || '').trim();
  const hindi = !$('#hindi-voices').hidden && (values.ttsProvider === 'hindi_local' || !typed);
  $('#ai-save').disabled = true;
  try {
    await api('/api/ai', { method: 'PUT', body: JSON.stringify({
      engine: values.engine, model: values.model || '', effort: values.effort, language: values.language, fallback: form.elements.fallback.checked, checkPictures: form.elements.checkPictures.checked
    }) });
    await mutate('/api/settings', 'PUT', {
      ai_text_model: values.aiTextModel || '', tts_provider: values.ttsProvider, tts_voice: hindi ? values.hindiVoice : typed
    }, 'AI and voice settings saved.');
    delete form.dataset.dirty;
    await loadAiSettings();
  } catch (error) {
    showToast(error.message, 'error');
    $('#ai-save').disabled = false;
  }
});

$('#ai-discard').addEventListener('click', drawAiPage);
$('#ai-check').addEventListener('click', () => loadAiSettings(true));

aiForm().addEventListener('click', async event => {
  const test = event.target.closest('[data-test-ai]');
  const hear = event.target.closest('[data-hear-voice]');
  if (test) {
    const id = test.dataset.testAi;
    const result = $(`[data-ai-result="${id}"]`);
    const chosen = aiForm().elements.engine.value === id ? aiForm().elements.model.value : '';
    test.disabled = true;
    result.className = '';
    result.textContent = 'Waiting for an answer…';
    try {
      const { seconds } = await api('/api/ai/test', { method: 'POST', body: JSON.stringify({ engine: id, model: chosen }) });
      result.textContent = `Works. It answered in ${seconds} seconds.`;
    } catch (error) {
      result.className = 'ai-error';
      result.textContent = error.message;
    } finally { test.disabled = false; }
  }
  if (hear) {
    hear.disabled = true;
    hear.textContent = 'Preparing…';
    try {
      await playSound('/api/ai/voice-sample', { method: 'POST', body: JSON.stringify({ voice: hear.dataset.hearVoice }) });
    } catch (error) { showToast(error.message, 'error'); } finally { hear.disabled = false; hear.textContent = 'Listen'; }
  }
});

if (ui.currentView === 'ai') loadAiSettings();
