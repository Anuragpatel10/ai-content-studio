require('./isolate');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { typeset } = require('../utils/slide-renderer');
const { buildBurnFilter } = require('../utils/kinetic-captions-service');

test('Hindi is drawn with the font of the project and joined letters', async () => {
  assert.ok(fs.existsSync(process.env.FONTCONFIG_FILE || ''), 'font settings are found');
  // Joined, the three letters are one glyph and narrower than drawn one by one. Empty boxes would not get narrower.
  const joined = await typeset('क्षक्षक्षक्ष', '#ffffff', 80, 1600, 400);
  const apart = await typeset('कषकषकषकष', '#ffffff', 80, 1600, 400);
  assert.ok(joined.width < apart.width * 0.85, `${joined.width} and ${apart.width}`);
  assert.match(buildBurnFilter('/tmp/a.ass'), /shaping=complex/);
});
