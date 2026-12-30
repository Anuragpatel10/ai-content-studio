import { useRef, useState } from 'react';
import { Minus, Plus, Redo2, Undo2 } from 'lucide-react';
import { mmss, src, two } from '../../api.js';
import { Art, Btn, Text } from '../../ui.jsx';
import Player from '../../Player.jsx';

const LANES = '20px repeat(3, 36px)';
const STEPS = [5, 10, 15, 30, 60, 120, 300, 600];
const strip = ({ _id, ...s }) => s; // eslint-disable-line no-unused-vars

export default function EditTab({ scene, d, edit, undo, redo, canUndo, canRedo, locked, id }) {
  const total = d.scenes.reduce((a, s) => a + s.durationSec, 0) || 1;
  const starts = d.scenes.map((_, i) => d.scenes.slice(0, i).reduce((a, s) => a + s.durationSec, 0));
  const [at, setAt] = useState(d.scenes[scene] ? starts[scene] + Math.floor(d.scenes[scene].durationSec / 2) : 0); // inside the scene that is open in the Script tab
  const [zoom, setZoom] = useState(1);
  const [player, setPlayer] = useState(false);
  const lane = useRef(null);
  const pos = Math.min(at, total);
  const i = Math.max(0, starts.findLastIndex((s) => s <= pos && pos <= total));
  const s = d.scenes[i];
  if (!s) return <section className="card"><Text title="Nothing to edit yet" sub="Write a script first." /></section>;
  const inside = Math.round(pos - starts[i]);
  const canCut = !locked && inside >= 1 && inside < s.durationSec;
  const pc = (x) => `${(x / total) * 100}%`;
  const step = STEPS.find((x) => total / x <= 8 * zoom) ?? 600;

  const split = () => edit((x) => {
    const w = s.narration.split(/\s+/);
    const cut = Math.round((w.length * inside) / s.durationSec);
    return { scenes: x.scenes.flatMap((y, k) => (k !== i ? [y] : [{ ...y, narration: w.slice(0, cut).join(' '), durationSec: inside }, { ...strip(y), narration: w.slice(cut).join(' '), durationSec: y.durationSec - inside }])) };
  });
  const trim = () => edit((x) => ({ scenes: x.scenes.map((y, k) => (k === i ? { ...y, durationSec: inside } : y)) }));
  const seek = (e) => { const b = lane.current.getBoundingClientRect(); setAt(Math.round(Math.min(total, Math.max(0, ((e.clientX - b.left) / b.width) * total)))); };
  const clips = (label, c, skip, pic) => d.scenes.map((x, k) => { const t = label(x, k); return skip?.(x) || !t ? null : <span key={k} className="clip" title={t} style={{ left: pc(starts[k]), width: `max(3px, calc(${pc(x.durationSec)} - 4px))`, '--c': `var(--${c})` }}>{pic && src(x.art) && <img src={src(x.art)} alt="" loading="lazy" draggable={false} />}{t}</span>; });

  return (
    <>
      <div className="split collapse" style={{ '--cols': 'minmax(0, 710fr) minmax(0, 416fr)' }}>
        <section className="card">
          <h2>Timeline</h2>
          <div className="row wrap" style={{ gap: 6, marginTop: 10 }}>
            <Btn disabled={!canUndo} onClick={undo}><Undo2 size={15} />Undo</Btn><Btn disabled={!canRedo} onClick={redo}><Redo2 size={15} />Redo</Btn>
            <Btn disabled={!canCut} title="Cut the scene in two at the playhead" onClick={split}>Split</Btn><Btn disabled={!canCut} title="End the scene at the playhead" onClick={trim}>Trim</Btn>
            {zoom > 1 && <Btn aria-label="Zoom out" onClick={() => setZoom(zoom / 2)}>Zoom <Minus size={13} /></Btn>}<Btn disabled={zoom >= 8} aria-label="Zoom in" onClick={() => setZoom(zoom * 2)}>Zoom <Plus size={13} /></Btn>
          </div>
          <div className="lanes">
            <div className="lane-names" style={{ gridTemplateRows: LANES }}><span />{['Scenes', 'Voice', 'Captions'].map((x) => <span key={x}>{x}</span>)}</div>
            <div className="lane-view">
              <div className="lane-in" ref={lane} style={{ gridTemplateRows: LANES, width: `${zoom * 100}%`, cursor: 'pointer', touchAction: 'pan-y' }} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); seek(e); }} onPointerMove={(e) => e.buttons && seek(e)}>
                <div className="lane ruler mono">{Array.from({ length: Math.ceil(total / step) }, (_, k) => <span key={k} style={{ left: pc(k * step) }}>{mmss(k * step)}</span>)}</div>
                <div className="lane">{clips((x, k) => `${two(k + 1)} ${x.title}`, 'red', null, true)}</div>
                <div className="lane">{clips((x) => (x.speaker === 'Narrator' ? 'Narrator' : x.voice), 'blue', (x) => !x.narration)}</div>
                <div className="lane">{d.setup.captions !== 'Off' && clips((x) => x.narration, 'amber')}</div>
                <span className="head-line" style={{ left: pc(pos) }} />
              </div>
            </div>
          </div>
          <hr className="rule" style={{ margin: '10px 0' }} />
          <label className="field"><span>Voice volume · {d.mix.voice}%</span><input type="range" min="0" max="100" value={d.mix.voice} disabled={locked} onChange={(e) => edit((x) => ({ mix: { ...x.mix, voice: Number(e.target.value) } }), 'mix-voice')} /></label>
        </section>
        <section className="card stack tight">
          <h2>Storyboard</h2>
          <Art art={s.art} ratio={d.format === 'short' ? '9/16' : '382/245'} style={d.format === 'short' ? { width: 180, margin: '0 auto' } : undefined} onPlay={() => setPlayer(true)} />
          <div className="row"><Text title={`${mmss(pos)} / ${mmss(total)}`} sub={`Scene ${two(i + 1)} · ${s.title}`} /><Btn kind="link" to={`/videos/${id}/youtube`}>Video & upload</Btn></div>
        </section>
      </div>
      <section className="card">
        <h3>Playhead at {mmss(pos)}</h3><p className="muted sm">Scene {two(i + 1)} starts at {mmss(starts[i])}.{!locked && !canCut && ' Move the playhead inside a scene to split or trim it.'}</p>
        <input type="range" aria-label="Playhead" min="0" max={total} value={pos} onChange={(e) => setAt(Number(e.target.value))} />
      </section>
      {player && <Player volume={d.mix.voice / 100} title={d.title} scenes={d.scenes} format={d.format} captions={d.setup.captions !== 'Off'} grade={d.setup.grade} start={i} onClose={() => setPlayer(false)} />}
    </>
  );
}
