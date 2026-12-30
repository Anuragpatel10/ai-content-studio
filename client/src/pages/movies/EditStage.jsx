import { useEffect, useRef, useState } from 'react';
import { Pause, Play, SkipBack, StepBack, StepForward } from 'lucide-react';
import { mmss } from '../../api.js';
import { Btn } from '../../ui.jsx';
import Grade from '../../Grade.jsx';
import { clamp, clipAt, fadeAt, frameAt, toFilm } from './timeline.js';

const RATIO = { '16:9': 16 / 9, '9:16': 9 / 16, '1:1': 1 };
const AHEAD = 10; const KEEP = 40; const PENDING = 6;

/** Rendered frames as decoded pictures. Keeps a few, because one 1080p frame takes 8 MB of memory. */
function frameStore(url, onReady, onMissing) {
  const all = new Map(); let pending = 0; let closed = false;
  const get = (n) => {
    const old = all.get(n);
    if (old) return old;
    const f = { n, img: new Image(), ok: false };
    all.set(n, f); pending++;
    for (const k of all.keys()) { if (all.size <= KEEP) break; if (all.get(k).ok || k < n - KEEP) all.delete(k); }
    f.img.src = url(n);
    f.img.decode().then(() => { f.ok = true; pending--; if (!closed) onReady(f); }, () => { pending--; all.delete(n); if (!closed) onMissing(n); });
    return f;
  };
  return { get, want: (n) => pending < PENDING && get(n), close: () => { closed = true; all.clear(); } };
}

/**
 * Shows the cut: rendered frames for the picture, and the film's own sound. If the frames are gone, the finished MP4 gives both.
 * `t` is cut time. The clock is ours; the sound is moved whenever it drifts or the cut jumps.
 */
export default function EditStage({ film, lay, edit, t, setT, playing, setPlaying, frames, sound, video, cue }) {
  const canvas = useRef(null); const media = useRef(null); const audio = useRef(null); const store = useRef(null); const now = useRef({});
  const [lost, setLost] = useState(false);
  const [mute, setMute] = useState(false);
  now.current = { ...now.current, film, lay, t, playing, lost };
  const src = lost ? video ?? sound : sound ?? video;
  const tall = RATIO[edit.shape] ?? 16 / 9;

  const paint = (pic, at = now.current.at ?? now.current.t) => {
    const el = canvas.current; const w = pic?.naturalWidth || pic?.videoWidth; const h = pic?.naturalHeight || pic?.videoHeight;
    if (!el || !w) return;
    const g = el.getContext('2d'); const k = Math.max(el.width / w, el.height / h);
    const draw = (x) => g.drawImage(x, (el.width - w * k) / 2, (el.height - h * k) / 2, w * k, h * k);
    const { clips } = now.current.lay; const c = clipAt(now.current.lay, at); const part = fadeAt(c, at);
    g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(0, 0, el.width, el.height);
    const under = part < 1 && !now.current.lost && clips[clips.indexOf(c) - 1];
    if (under) { const f = store.current?.get(frameAt(film, { clips: [under] }, under.end)); if (f?.ok) draw(f.img); }
    g.globalAlpha = part;
    draw(pic);
    now.current.pic = pic;
  };
  const show = (at) => {
    now.current.at = at;
    if (now.current.lost) { paint(media.current, at); return; }
    const n = frameAt(film, now.current.lay, at); now.current.want = n;
    const f = store.current?.get(n);
    if (f?.ok) paint(f.img, at); else if (now.current.pic && now.current.playing) paint(now.current.pic, at);
    if (now.current.playing) for (let i = 1; i <= AHEAD; i++) { const x = at + i / film.fps; if (x < now.current.lay.total) store.current?.want(frameAt(film, now.current.lay, x)); }
  };

  useEffect(() => {
    const s = frameStore(frames, (f) => { if (now.current.want === f.n) paint(f.img); else if (!now.current.playing && fadeAt(clipAt(now.current.lay, now.current.at), now.current.at) < 1) show(now.current.at); else if ((now.current.playing && f.n < now.current.want && now.current.want - f.n < 8)) paint(f.img); }, (n) => { if (n === now.current.want) setLost(true); });
    store.current = s;
    show(now.current.t);
    return () => { s.close(); store.current = null; };
  }, [frames]); // eslint-disable-line react-hooks/exhaustive-deps

  // Not playing: draw the moment that was asked for.
  useEffect(() => {
    if (playing) return;
    if (lost && media.current?.readyState) media.current.currentTime = toFilm(lay, t);
    show(t);
  }, [t, lay, playing, lost, tall]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!playing) return undefined;
    const el = media.current; let at = now.current.t; let last = performance.now(); let raf; let clip = null; let shown = -1;
    if (el && !audio.current && window.AudioContext) {
      // Louder than the original needs a gain node: an element's own volume stops at 100%.
      const ctx = new AudioContext(); const gain = ctx.createGain();
      ctx.createMediaElementSource(el).connect(gain).connect(ctx.destination); audio.current = { ctx, gain };
    }
    audio.current?.ctx.resume();
    if (el) { el.currentTime = toFilm(lay, at); el.play().catch(() => {}); }
    const step = (time) => {
      const l = now.current.lay;
      at = Math.min(at + Math.min(0.25, (time - last) / 1000), l.total); last = time;
      const c = clipAt(l, at); const wish = toFilm(l, at, c);
      if (el && !el.seeking && Math.abs(el.currentTime - wish) > (c.k === clip ? 0.3 : 0.06)) el.currentTime = wish;
      clip = c.k;
      if (audio.current) audio.current.gain.gain.value = c.gain * (c.transition.type === 'fade' ? clamp((at - c.at) / Math.max(0.01, Math.min(0.25, c.transition.duration / 2)), 0, 1) : 1); // as in the export
      show(at);
      const n = Math.floor(at * film.fps);
      if (n !== shown) { shown = n; setT(at); }
      if (at >= l.total) { setT(l.total); setPlaying(false); return; }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); el?.pause(); };
  }, [playing, src]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { audio.current?.ctx.close(); }, []);

  const go = (v) => { setPlaying(false); setT(clamp(v, 0, lay.total)); };
  const toggle = () => { if (!playing && t >= lay.total - 0.05) setT(0), now.current.t = 0; setPlaying(!playing); };
  const w = tall >= 1 ? 960 : 540;
  return (
    <section className="card stack">
      <div className="stage edit-stage" style={{ aspectRatio: tall, width: `min(100%, ${52 * tall}dvh)` }}>
        <Grade id="grade-stage" mood={edit.grade.mood} amount={edit.grade.amount}>{(look) => <canvas ref={canvas} style={look} className="stage-canvas" width={w} height={Math.round(w / tall)} role="img" aria-label={`Picture at ${t.toFixed(1)} seconds, ${clipAt(lay, t).scene.title}`} />}</Grade>
        {cue && (!lost || edit.subtitles.cues) && <p><span>{cue}</span></p>}
      </div>
      {src && <video ref={media} src={src} muted={mute} preload="auto" playsInline hidden onSeeked={() => { if (now.current.lost && !now.current.playing) paint(media.current); }} onLoadedData={() => { if (now.current.lost) { media.current.currentTime = toFilm(now.current.lay, now.current.t); } }} />}
      <input type="range" min={0} max={lay.total} step={1 / film.fps} value={Math.min(t, lay.total)} aria-label="Time" aria-valuetext={`${t.toFixed(1)} of ${lay.total.toFixed(1)} seconds`} onChange={(e) => go(+e.target.value)} />
      <div className="row wrap">
        <Btn kind="primary" onClick={toggle}>{playing ? <Pause size={15} /> : <Play size={15} />}{playing ? 'Pause' : 'Play'}</Btn>
        <Btn aria-label="Go to the start" onClick={() => go(0)}><SkipBack size={15} /></Btn>
        <Btn aria-label="One frame back" onClick={() => go(t - 1 / film.fps)}><StepBack size={15} /></Btn>
        <Btn aria-label="One frame forward" onClick={() => go(t + 1 / film.fps)}><StepForward size={15} /></Btn>
        <span className="mono sm muted">{mmss(t)}.{Math.floor((t % 1) * 10)} / {mmss(lay.total)}.{Math.floor((lay.total % 1) * 10)}</span>
        {src && <label className="row tick"><input type="checkbox" checked={mute} onChange={(e) => setMute(e.target.checked)} /><span>Mute</span></label>}
      </div>
      {lost && <p className="note">{video ? 'The rendered frames are not on this computer any more, so this shows the finished video. Its own subtitles are part of the picture. An export needs the frames, so render the film again first.' : 'The rendered frames could not be loaded, so there is no picture here.'}</p>}
      {!src && <p className="muted sm">This film has no sound yet.</p>}
    </section>
  );
}
