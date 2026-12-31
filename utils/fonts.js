'use strict';

// The studio brings its own Hindi (Devanagari) font, because many computers have none and would draw empty boxes.
// Sharp and FFmpeg both read this setting, so it has to be set before either of them draws text.
const fs = require('node:fs');
const path = require('node:path');

if (process.platform !== 'win32' && !process.env.FONTCONFIG_FILE) {
  const root = path.join(__dirname, '..');
  // The full path: FFmpeg reads a relative one from the current folder, and would search the whole project for fonts.
  const fonts = path.join(root, 'assets', 'fonts').replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const text = `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <include ignore_missing="yes">/etc/fonts/fonts.conf</include>
  <dir>${fonts}</dir>
  <cachedir prefix="xdg">fontconfig</cachedir>
</fontconfig>
`;
  const file = path.join(root, 'data', 'fonts.conf');
  try {
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.${process.pid}`, text);
      fs.renameSync(`${file}.${process.pid}`, file); // never half-written
    }
    process.env.FONTCONFIG_FILE = file;
  } catch (error) {
    console.warn(`Hindi text may not be drawn correctly: ${error.message}`);
  }
}
