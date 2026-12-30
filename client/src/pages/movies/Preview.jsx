import { useEffect, useRef, useState } from 'react';
import { Pause, Play, Rotate3d } from 'lucide-react';
import { mmss, useGet } from '../../api.js';
import { Banner, Btn, Empty, Field, Select } from '../../ui.jsx';
import { is3d, latest, modeName, namer, nice } from './shared.jsx';
import { Glb } from './Assets.jsx';

// The same engine that renders the film, so the preview matches the video. Loaded only when this tab opens.
const load = Object.values(import.meta.glob('../../../../movie/engine/index.{js,ts}'))[0];

function Stage({ movie, base }) {
  const canvas = useRef(null);
  const engine = useRef(null);
  // Films fade in from black, so the first picture shown is a little later. Play still starts at the beginning.
  const first = movie.scenes[0].duration / 2;
  const at = useRef(first);
  const fresh = useRef(true);
  const [t, setT] = useState(first);
  const [state, setState] = useState('loading');
  const [playing, setPlaying] = useState(false);
  const [orbit, setOrbit] = useState(false);
  const total = movie.scenes.reduce((a, s) => a + s.duration, 0);
  const seek = (v) => { fresh.current = false; at.current = Math.max(0, Math.min(total - 1e-3, v)); setT(at.current); engine.current?.seek(at.current); };

  useEffect(() => {
    let gone = false; let mine;
    (async () => {
      try {
        if (!load) throw new Error('The scene engine is missing');
        const { createEngine } = await load();
        if (gone) return;
        const width = canvas.current.parentElement.clientWidth * Math.min(1.5, devicePixelRatio);
        mine = createEngine({ canvas: canvas.current, movie, baseUrl: base, pixelRatio: Math.min(1, width / movie.width) });
        await mine.ready;
        if (gone) return;
        engine.current = mine;
        mine.seek(at.current);
        setState('ready');
      } catch (e) { console.error(e); if (!gone) setState(e.message || 'The scene could not be loaded'); }
    })();
    return () => { gone = true; engine.current = null; mine?.dispose(); };
  }, [movie, base]);

  const ready = state === 'ready';
  useEffect(() => { engine.current?.orbit?.(orbit); }, [orbit, ready]);
  useEffect(() => {
    if (!ready || (!playing && !orbit)) return undefined;
    let raf; let last = performance.now();
    const step = (now) => {
      if (playing) { const n = at.current + (now - last) / 1000; seek(n >= total ? 0 : n); if (n >= total) setPlaying(false); } else engine.current?.seek(at.current); // orbiting still needs redrawing
      last = now; raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [ready, playing, orbit, total]); // eslint-disable-line react-hooks/exhaustive-deps

  let from = 0;
  const shots = movie.scenes.flatMap((s, i) => { const a = from; from += s.duration; return s.shots.map((x) => ({ ...x, i, scene: s.title, key: `${s.sceneId}/${x.shotId}`, a: a + x.start, b: a + x.end })); });
  const now = shots.find((s) => t >= s.a && t < s.b) ?? shots.at(-1);
  const sub = movie.subtitles?.find((c) => t >= c.start && t < c.end);
  return (
    <section className="card stack">
      <div className="stage" style={{ aspectRatio: `${movie.width} / ${movie.height}`, width: `min(100%, ${(62 * movie.width) / movie.height}dvh)` }}>
        <canvas ref={canvas} className="stage-canvas" aria-label={`Scene preview: ${now.scene}`} />
        {!ready && <p><span>{state === 'loading' ? 'Loading the scene…' : state}</span></p>}
        {ready && sub && <p><span>{sub.text}</span></p>}
      </div>
      <div className="row wrap">
        <Btn kind="primary" disabled={!ready} aria-label={playing ? 'Pause preview' : 'Play preview'} onClick={() => { if (fresh.current) seek(0); setPlaying(!playing); }}>{playing ? <Pause size={15} /> : <Play size={15} />}{playing ? 'Pause' : 'Play'}</Btn>
        <Btn className={orbit ? 'on' : ''} aria-pressed={orbit} disabled={!ready} onClick={() => setOrbit(!orbit)}><Rotate3d size={15} />Free camera</Btn>
        <span className="mono sm muted">{mmss(t)} / {mmss(total)}</span>
      </div>
      <div>
        <input type="range" min={0} max={total} step={1 / movie.fps} value={t} disabled={!ready} aria-label="Time" onChange={(e) => { setPlaying(false); seek(+e.target.value); }} />
        <div className="shots">{shots.map((s) => <button type="button" key={s.key} className={`${s.key === now.key ? 'on' : ''} ${s.i % 2 ? 'alt' : ''}`} style={{ flexGrow: s.b - s.a }} title={`${s.scene}: ${nice(s.type)}, ${nice(s.movement)}`} disabled={!ready} aria-label={`${s.scene}: ${nice(s.type)}`} onClick={() => { setPlaying(false); seek(s.a + 1e-3); }} />)}</div>
      </div>
      <Field label="Scene"><Select options={movie.scenes.map((s, i) => [i, `${i + 1}. ${s.title}`])} value={now.i} disabled={!ready} onChange={(i) => { setPlaying(false); seek(shots.find((s) => s.i === +i).a + 1e-3); }} /></Field>
      <dl className="facts sm"><dt>Shot</dt><dd>{nice(now.type)}, {nice(now.movement).toLowerCase()} · {now.camera.focalLength} mm</dd><dt>Purpose</dt><dd>{now.purpose}</dd></dl>
      <p className="muted sm">Silent and at lower quality. The rendered video has sound.</p>
    </section>
  );
}

export default function Preview(props) {
  const { p } = props;
  return is3d(p) ? <Preview3d {...props} /> : (
    <Empty title="Scene preview is for 3D films only" sub={`${p.mode ? `This is a different kind of film (${modeName(p.mode)}), so it has no 3D scenes to walk through.` : 'The studio has not chosen the kind of film yet.'} Watch the finished video, or look at single frames in the editor.`}>
      <Btn to={`/movies/${p._id}/video`}>Open the video</Btn><Btn to={`/movies/${p._id}/edit`}>Open the editor</Btn>
    </Empty>
  );
}
function Preview3d({ d, p }) {
  const made = latest(d.artifacts).find((a) => a.kind === 'movie');
  const q = useGet(made && `/movies/${p._id}/movie?v=${made.version}`, { staleTime: Infinity });
  const actors = latest(d.artifacts).filter((a) => ['animation', 'model'].includes(a.kind) && /\.glb$/i.test(a.file)).sort((a, b) => a.kind.localeCompare(b.kind));
  const [pick, setPick] = useState('');
  const name = namer(d);
  const actor = actors.find((a) => a._id === pick) ?? actors[0];
  if (!made && !actor) return <Empty title="Nothing to preview yet" sub="The preview opens when the first 3D model is ready." />;
  return (
    <div className="stack">
      {q.data ? <Stage key={made.version} movie={q.data} base={`/movie-files/${p.slug}/`} /> : made && q.isError ? <Banner tone="bad" title="The timeline could not load" sub={q.error.message} /> : <Banner tone="work" title={made ? 'Loading the timeline' : 'The scenes are not built yet'} sub={made ? undefined : 'You can already look at single models below.'} />}
      {actor && <section className="card stack tight"><div className="row between wrap"><h2>Single model</h2><Select className="btn" aria-label="Model" options={actors.map((a) => [a._id, `${name(a)} (${a.kind === 'animation' ? 'animated' : 'model'})`])} value={actor._id} onChange={setPick} /></div><Glb key={actor._id} url={actor.url} label={name(actor)} /></section>}
    </div>
  );
}
