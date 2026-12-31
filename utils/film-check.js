'use strict';

/** Checks a finished film as a viewer gets it: length, black picture, silence and loudness. Mends the loudness by itself. */
const fs = require('node:fs/promises');
const { getMediaDuration, runFFmpeg } = require('./ffmpeg');

const LOUD = [-20, -9]; // LUFS; YouTube plays at -14
const numbers = (text, pattern) => [...text.matchAll(pattern)].map(match => Number(match[1]));

async function look(file) {
  const { stderr } = await runFFmpeg(['-hide_banner', '-nostats', '-i', file, '-map', '0:v:0', '-map', '0:a:0?', '-vf', 'fps=5,scale=320:-2,blackdetect=d=0.8:pix_th=0.08',
    '-af', 'silencedetect=noise=-45dB:d=2.5,ebur128=framelog=quiet', '-f', 'null', '-']);
  return {
    seconds: await getMediaDuration(file),
    sound: /Stream #0.*Audio:/.test(stderr),
    black: numbers(stderr, /black_start:([\d.]+)/g),
    silent: numbers(stderr, /silence_start: (-?[\d.]+)/g),
    loudness: numbers(stderr, /I:\s+(-?[\d.]+) LUFS/g).at(-1) ?? null
  };
}

const time = seconds => `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.floor(Math.max(0, seconds) % 60)).padStart(2, '0')}`;

/** `seconds`: how long the narration is. `silent`: the film is meant to have no sound. */
async function checkFilm(file, { seconds = null, silent = false } = {}) {
  const check = (id, passed, message, blocking = false) => ({ id: `film_${id}`, passed, blocking, message });
  let film;
  try { film = await look(file); } catch { return [check('plays', false, 'The finished film cannot be played', true)]; }
  let mended = false;
  if (film.sound && !silent && film.loudness !== null && film.loudness > -69 && (film.loudness < LOUD[0] || film.loudness > LOUD[1])) {
    const next = file.replace(/\.mp4$/i, '_level.mp4');
    try {
      await runFFmpeg(['-y', '-i', file, '-c:v', 'copy', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', next]);
      await fs.rename(next, file);
      film = await look(file);
      mended = true;
    } catch { await fs.rm(next, { force: true }); }
  }
  const off = seconds ? Math.abs(film.seconds - seconds) : 0;
  const checks = [
    check('length', off <= 1.5, off <= 1.5 ? `The film is ${time(film.seconds)} long` : `The film is ${time(film.seconds)} long, but its narration ${time(seconds)}`),
    check('black', !film.black.length, film.black.length ? `The picture is black at ${film.black.slice(0, 5).map(time).join(', ')}` : 'The picture is never black')
  ];
  if (silent) return checks;
  if (!film.sound || film.loudness === null || film.loudness <= -69) return [...checks, check('sound', false, 'The film has no sound', true)];
  const gaps = film.silent.filter(start => start < film.seconds - 3);
  const right = film.loudness >= LOUD[0] && film.loudness <= LOUD[1];
  return [...checks,
    check('silence', !gaps.length, gaps.length ? `Nothing is heard at ${gaps.slice(0, 5).map(time).join(', ')}` : 'There is no long silence'),
    check('loudness', right, right ? `The sound is loud enough${mended ? ', after it was corrected' : ''}` : `The sound is too ${film.loudness < LOUD[0] ? 'quiet' : 'loud'}`)
  ];
}

module.exports = { checkFilm };
