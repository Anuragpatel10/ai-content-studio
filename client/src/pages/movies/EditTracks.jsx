import { useEffect, useRef } from 'react';
import { clamp, cueSpan } from './timeline.js';

const STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120];

/**
 * The three tracks. `span` seconds fill the width, and it stays the same while clips are trimmed, so nothing jumps under the pointer.
 * Everything a mouse can do here works with the keyboard too: arrows on a handle trim, Alt and arrows on a clip move it.
 */
export default function EditTracks({ film, lay, edit, cues, t, seek, playing, pick, setPick, cue, setCue, trim, move, done, zoom, thumb }) {
  const view = useRef(null); const inner = useRef(null); const drag = useRef(null); const back = useRef(null);
  const span = Math.max(lay.film, lay.total);
  const pct = (s) => `${(s / span) * 100}%`;
  const step = STEPS.find((s) => span / s / zoom <= 9) ?? 300;
  const secAt = (x) => { const b = inner.current.getBoundingClientRect(); return ((x - b.left) / b.width) * span; };
  const last = useRef(null);
  last.current = { lay, trim, move, seek, secAt, done };

  useEffect(() => {
    const over = (e) => {
      const d = drag.current; if (!d) return;
      const now = last.current; const s = now.secAt(e.clientX);
      if (d.type === 'seek') { now.seek(clamp(s, 0, now.lay.total)); return; }
      if (!d.moved && Math.abs(e.clientX - d.x) < 5) return;
      d.moved = true;
      if (d.type === 'move') {
        const others = now.lay.clips.filter((c) => c.k !== d.k); let at = 0; let to = others.length;
        for (const [i, c] of others.entries()) { if (s < at + c.len / 2) { to = i; break; } at += c.len; }
        if (now.lay.clips.findIndex((c) => c.k === d.k) !== to) now.move(d.k, to, `drag${d.id}`);
      } else now.trim(d.k, d.type, d.value + s - d.sec, `drag${d.id}`);
    };
    const up = () => { if (drag.current) { drag.current = null; last.current.done(); } };
    addEventListener('pointermove', over); addEventListener('pointerup', up); addEventListener('pointercancel', up);
    return () => { removeEventListener('pointermove', over); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
  }, []);
  // Follow the playhead when the tracks are wider than the page.
  useEffect(() => {
    const el = view.current; if (!playing || zoom === 1 || !el) return;
    const x = (t / span) * inner.current.clientWidth;
    if (x < el.scrollLeft || x > el.scrollLeft + el.clientWidth - 30) el.scrollLeft = x - 40;
  }, [t, playing, zoom, span]);
  // A moved clip is taken out of the page and put back, which drops the focus.
  useEffect(() => { if (back.current) { inner.current.querySelector(`[data-k="${back.current}"]`)?.focus(); back.current = null; } }, [lay]);

  const grab = (type, c) => (e) => {
    if (e.button) return;
    e.stopPropagation();
    drag.current = { type, k: c?.k, x: e.clientX, sec: secAt(e.clientX), value: c?.[type], id: Date.now() };
    if (type === 'seek') seek(clamp(secAt(e.clientX), 0, lay.total)); else setPick(c.k);
  };
  const clipKey = (e, c, i) => {
    if (!e.altKey || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const to = clamp(i + (e.key === 'ArrowLeft' ? -1 : 1), 0, lay.clips.length - 1);
    if (to !== i) { back.current = c.k; move(c.k, to); }
  };
  const handleKey = (e, c, side) => {
    const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -film.fps, PageUp: film.fps }[e.key];
    const v = by ? c[side] + (by * (e.shiftKey ? film.fps : 1)) / film.fps : e.key === 'Home' ? 0 : e.key === 'End' ? c.scene.duration : null;
    if (v === null) return;
    e.preventDefault(); e.stopPropagation();
    trim(c.k, side, v, `key${side}${c.k}`);
  };
  const handle = (c, side) => (
    <span className={`grip ${side}`} role="slider" tabIndex={0} aria-label={`${side === 'from' ? 'Start' : 'End'} of ${c.scene.title}`} aria-valuemin={0} aria-valuemax={c.scene.duration} aria-valuenow={c[side]} aria-valuetext={`${c[side].toFixed(2)} seconds into the scene`}
      onPointerDown={grab(side, c)} onKeyDown={(e) => handleKey(e, c, side)} onBlur={done} />
  );

  return (
    <div className="tl">
      <div className="tl-names sm muted" aria-hidden="true"><span /><span>Video</span><span>Subtitles</span><span>Sound</span></div>
      <div className="tl-view" ref={view} tabIndex={-1}>
        <div className="tl-in" ref={inner} style={{ width: `${zoom * 100}%` }}>
          <div className="tl-ruler mono" onPointerDown={grab('seek')}>{Array.from({ length: Math.floor(span / step) + 1 }, (_, i) => <span key={i} style={{ left: pct(i * step) }}>{i * step}s</span>)}</div>
          <div className="tl-row" role="group" aria-label="Video track">{lay.clips.map((c, i) => (
            <div key={c.k} className={`tl-clip ${pick === c.k ? 'on' : ''}`} style={{ left: pct(c.at), width: pct(c.len) }}>
              <button type="button" data-k={c.k} aria-pressed={pick === c.k} aria-label={`Clip ${i + 1} of ${lay.clips.length}: ${c.scene.title}, ${c.len.toFixed(1)} seconds`} title={c.scene.title} onPointerDown={grab('move', c)} onClick={() => setPick(c.k)} onKeyDown={(e) => clipKey(e, c, i)}>
                {thumb && <img src={thumb(c)} alt="" draggable={false} onError={(e) => { e.target.hidden = true; }} />}<span className="trunc"><b>{c.scene.title}</b><small className="mono">{c.len.toFixed(1)} s{c.transition.type === 'fade' && c.transition.duration > 0 ? ', fades in' : ''}</small></span></button>
              {handle(c, 'from')}{handle(c, 'to')}
            </div>
          ))}</div>
          <div className={`tl-row low ${edit.subtitles.show ? '' : 'dim'}`} role="group" aria-label="Subtitle track">{cues.map((x, i) => { const s = cueSpan(lay, x); return s && (
            <button type="button" key={i} className={`tl-cue ${cue === i ? 'on' : ''}`} style={{ left: pct(s.start), width: pct(s.end - s.start) }} title={x.text} aria-pressed={cue === i} aria-label={`Subtitle at ${s.start.toFixed(1)} seconds: ${x.text}`} onClick={() => { setCue(i); seek(s.start + 0.01); }}>{x.text}</button>
          ); })}</div>
          <div className="tl-row low" role="group" aria-label="Sound track">{lay.clips.map((c) => (
            <button type="button" key={c.k} className={`tl-sound ${pick === c.k ? 'on' : ''}`} style={{ left: pct(c.at), width: pct(c.len), '--v': c.gain / 2 }} aria-pressed={pick === c.k} aria-label={`Sound of ${c.scene.title}, volume ${Math.round(c.gain * 100)}%`} onClick={() => setPick(c.k)}><span className="mono">{Math.round(c.gain * 100)}%</span></button>
          ))}</div>
          <i className="tl-head" style={{ left: pct(Math.min(t, lay.total)) }} />
        </div>
      </div>
    </div>
  );
}
