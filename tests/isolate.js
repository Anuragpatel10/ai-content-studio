'use strict';

// Tests must not use the Claude or Codex sign-in, or the voice, of the computer they run on.
const path = require('node:path');

process.env.AI_SETTINGS_FILE ||= path.join(require('node:os').tmpdir(), `yaa-no-ai-settings-${process.pid}.json`);
process.env.COMFYUI_DIR ||= path.join(__dirname, 'no-pictures-here');
process.env.FEELING_VOICE_DIR ||= path.join(__dirname, 'no-voice-here');
process.env.HEARING_DIR ||= path.join(__dirname, 'no-hearing-here');
process.env.HINDI_VOICE_DIR ||= path.join(__dirname, 'no-voice-here');
