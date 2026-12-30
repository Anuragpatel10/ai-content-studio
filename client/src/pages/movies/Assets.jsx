import { Suspense, lazy, useState } from 'react';
import { BookmarkPlus, Box, ChevronDown, Download } from 'lucide-react';
import { useAct, when } from '../../api.js';
import { Btn, Empty, Modal } from '../../ui.jsx';
import { BriefView } from './Brief.jsx';
import { Json, Origin, Pill, State, is3d, namer, nice, useFile } from './shared.jsx';

const GlbViewer = lazy(() => import('./GlbViewer.jsx'));
export const Glb = (props) => <Suspense fallback={<p className="loading">Loading the 3D viewer…</p>}><GlbViewer {...props} /></Suspense>;

const KEEP = ['character', 'environment'];
const isVoice = (a) => a.kind === 'audio' && (a.meta?.role === 'voice' || /-line-\d+$/.test(a.name));
// The first group that fits takes a file. What fits none is a working file. `ids` are the characters and places.
const GROUPS = [
  ['Story', (a) => ['brief', 'script', 'storyboard'].includes(a.kind)], ['Characters and places', (a) => KEEP.includes(a.kind)],
  ['Things in the scenes', (a, ids) => a.kind === 'model' && a.name.endsWith('-optimized') && !ids.has(a.name.replace(/-optimized$/, ''))],
  ['Pictures', (a) => a.kind === 'image'], ['Voices', isVoice], ['Music, sound and subtitles', (a) => ['audio', 'subtitles'].includes(a.kind)], ['Videos', (a) => a.kind === 'video'],
];
const OLDEST_FIRST = ['Story', 'Characters and places', 'Things in the scenes'];
const isGlb = (a) => /\.(glb|gltf)$/i.test(a.file ?? '');

const PROOF = { sourced: ['ok', 'Source found'], disputed: ['bad', 'A source says otherwise'], unproven: ['warn', 'Unproven'] };
/** The claims of a script. What was looked up shows its sources, and what needs a person comes first. */
function Facts({ list }) {
  if (!list.length) return null;
  const order = ['disputed', 'unproven', 'sourced'];
  const sorted = list.toSorted((a, b) => order.indexOf(a.check?.state) - order.indexOf(b.check?.state));
  return (
    <div><h3>{list.every((f) => f.check?.state === 'sourced') ? 'Claims and their sources' : 'Check these claims before you publish'}</h3>
      <ul className="list last">{sorted.map((f, i) => (
        <li key={i}><p className="row wrap">{f.check && <Pill tone={PROOF[f.check.state][0]}>{PROOF[f.check.state][1]}</Pill>}<span className="grow">{f.claim}</span></p>
          {f.check ? <><p className="muted sm">{f.check.note}</p>{f.check.sources.map((x) => /^https?:\/\//i.test(x.url) && <p className="sm" key={x.url} style={{ overflowWrap: 'anywhere' }}><a className="lnk" href={x.url} target="_blank" rel="noreferrer">{x.title || x.url}</a> <span className="muted">{new URL(x.url).hostname}</span></p>)}</> : <p className="muted sm">Source: {f.source}</p>}</li>
      ))}</ul>
    </div>
  );
}

function ScriptView({ s }) {
  const names = Object.fromEntries((s.cast ?? []).map((c) => [c.id, c.name]));
  return (
    <div className="stack script">
      <div><h3>{s.title}</h3><p className="muted">{s.logline}</p></div>
      {s.cast?.length > 0 && <p className="sm"><b>Cast</b> <span className="muted">{s.cast.map((c) => `${c.name} (${c.species})`).join(', ')}</span></p>}
      <ol className="list last">{s.scenes.map((x, i) => (
        <li key={x.id}><div className="row between"><h3>{i + 1}. {x.title}</h3><span className="mono sm muted">{x.duration} s</span></div><p className="muted sm">{x.action}</p>
          {x.narration && <p className="line"><b>Narrator</b> {x.narration}</p>}{x.slide && <p className="muted sm">{[nice(x.slide.template), x.slide.heading, x.slide.text].filter(Boolean).join(' · ')}</p>}
          {(x.lines ?? []).map((l, j) => <p key={j} className="line"><b>{l.speaker === 'narrator' ? 'Narrator' : names[l.speaker] ?? l.speaker}</b> {l.text}</p>)}</li>
      ))}</ol>
      {s.continuity?.left.length > 0 && <div><h3>Scenes that contradict each other</h3><ul className="dots sm">{s.continuity.left.map((x) => <li key={x.problem}><b>Scenes {x.scenes.map((id) => s.scenes.findIndex((y) => y.id === id) + 1).filter(Boolean).join(', ')}:</b> {x.problem}</li>)}</ul></div>}
      {s.continuity && !s.continuity.left.length && <p className="muted sm">{s.continuity.checked ? `Story check: no contradictions${s.continuity.corrected ? `. ${s.continuity.corrected} corrected` : ''}.` : 'The story was not checked, because the AI did not answer.'}</p>}
      <Facts list={s.facts ?? []} />
    </div>
  );
}
export function DesignView({ v }) {
  const rows = [['Clothing', v.clothing], ['Materials', v.materials], ['Atmosphere', v.atmosphere], ['Lighting', v.lighting], ['Height', v.height && `${v.height} m`]].filter(([, x]) => x);
  return (
    <div className="stack tight"><p>{v.description}</p>
      {v.colors && <ul className="row wrap swatches">{Object.entries(v.colors).map(([k, c]) => <li key={k} className="sm muted"><i style={{ background: c }} />{k}</li>)}</ul>}
      <dl className="facts sm">{rows.map(([k, x]) => [<dt key={k}>{k}</dt>, <dd key={`${k}v`}>{x}</dd>])}</dl>
    </div>
  );
}
function Data({ a, feeling }) {
  const { data, error } = useFile(/\.json$/i.test(a.file) ? a.url : null);
  if (!/\.json$/i.test(a.file)) return <a className="lnk" href={a.url} target="_blank" rel="noreferrer">Open the file</a>;
  if (error) return <p className="err sm">{error}</p>;
  if (!data) return <p className="muted sm">Loading…</p>;
  if (a.kind === 'brief' && Array.isArray(data.scenes)) return <BriefView b={data} feeling={feeling} />;
  if (a.kind === 'script' && Array.isArray(data.scenes)) return <ScriptView s={data} />;
  if (['character', 'environment'].includes(a.kind) && data.description) return <DesignView v={data} />;
  return <Json value={data} />;
}

/** One artifact, shown as what it is. `open` shows models and documents in place, not behind a button. `model` is the 3D model of a character or place. */
export function ArtifactView({ a, name = a.name, versions = [], open, onKeep, model, poster, feeling }) {
  const [show, setShow] = useState(false);
  const [zoom, setZoom] = useState(null);
  const image = /\.(png|jpe?g|webp|svg)$/i.test(a.file);
  const wide = open && !image && a.kind !== 'audio';
  let body;
  if (image) body = <button type="button" className="shot" onClick={() => setZoom(a)} aria-label={`Enlarge ${name}`}><img src={a.url} alt={name} loading="lazy" /></button>;
  else if (isGlb(a)) body = open ? <Glb url={a.url} label={name} /> : <button type="button" className="shot blank" onClick={() => setShow(true)}><Box size={26} /><span>View in 3D</span></button>;
  else if (model && !open) body = <><button type="button" className="shot blank" onClick={() => setZoom(model)}><Box size={26} /><span>View in 3D</span></button><Btn onClick={() => setShow(true)}>Read the design</Btn></>;
  else if (/\.(wav|mp3|m4a|ogg)$/i.test(a.file)) body = <audio controls preload="none" src={a.url} aria-label={name} />;
  else if (/\.(mp4|webm)$/i.test(a.file)) body = <video controls preload="metadata" poster={poster ?? undefined} src={a.url} aria-label={name} />;
  else body = open ? <Data a={a} feeling={feeling} /> : <Btn onClick={() => setShow(true)}>Open</Btn>;
  return (
    <article className={`asset ${wide ? 'wide' : ''}`}>
      {body}
      <div className="row between"><h3 className="trunc" title={a.name}>{name}</h3>{a.version > 1 && <span className="mono sm muted">v{a.version}</span>}</div>
      <Origin a={a} />
      <div className="row between"><span className="muted sm">{when(a.createdAt, true)}</span><span className="row">{a.approved && <State s="approved" />}<a className="lnk" href={a.url} download aria-label={`Download ${name}`}><Download size={15} /></a></span></div>
      {onKeep}
      {versions.length > 0 && <details><summary>{versions.length} earlier {versions.length === 1 ? 'version' : 'versions'}</summary><ul className="sm">{versions.map((v) => <li key={v._id} className="row between"><button type="button" className="lnk" onClick={() => (/\.(png|jpe?g|webp|svg)$/i.test(v.file) ? setZoom(v) : isGlb(v) ? setZoom(v) : window.open(v.url, '_blank', 'noopener'))}>v{v.version}</button><span className="muted">{when(v.createdAt, true)}{v.approved && ' · approved'}</span></li>)}</ul></details>}
      {show && <Modal wide title={name} onClose={() => setShow(false)}>{isGlb(a) ? <Glb url={a.url} label={name} /> : <Data a={a} feeling={feeling} />}</Modal>}
      {zoom && <Modal wide title={zoom.version > 1 || versions.length > 0 ? `${name}, version ${zoom.version}` : name} onClose={() => setZoom(null)}>{isGlb(zoom) ? <Glb url={zoom.url} label={name} /> : <img className="zoom" src={zoom.url} alt={name} />}</Modal>}
    </article>
  );
}

function Keep({ a, p, name }) {
  const [act, busy] = useAct();
  return <Btn disabled={busy} onClick={() => act('/movies/library', { body: { projectId: p._id, id: a.name } }, `${name} is in the library`)}><BookmarkPlus size={15} />Save to library</Btn>;
}

/** The spoken lines, in the order of the film. */
const Voices = ({ list, name }) => (
  <ul className="list last">{list.map(([a]) => <li key={a._id} className="fm-voice"><div><h3>{a.meta?.text || name(a)}</h3><p className="muted sm">{[a.meta?.text && name(a), a.meta?.voice, a.meta?.sec > 0 && `${a.meta.sec.toFixed(1)} s`].filter(Boolean).join(' · ')}</p></div><audio controls preload="none" src={a.url} aria-label={name(a)} /><a className="lnk" href={a.url} download aria-label={`Download ${name(a)}`}><Download size={15} /></a></li>)}</ul>
);

export default function Assets({ d, p }) {
  const by = new Map();
  for (const a of [...d.artifacts].sort((x, y) => y.version - x.version)) { const k = `${a.kind}/${a.name}`; by.set(k, [...(by.get(k) ?? []), a]); }
  const items = [...by.values()];
  if (!items.length) return <Empty icon={Box} title="No assets yet" sub="The script, pictures, models and sound appear here as the agents finish them." />;
  const name = namer(d);
  const ids = new Set(items.filter(([a]) => KEEP.includes(a.kind)).map(([a]) => a.name));
  const modelOf = (a) => (KEEP.includes(a.kind) ? items.map(([x]) => x).find((x) => isGlb(x) && ((x.kind === 'animation' && x.name === a.name) || x.name === `${a.name}-optimized`)) : undefined);
  const order = d.tasks.map((t) => t.taskId.match(/\.scene\.(.+)$/)?.[1]).filter(Boolean);
  const place = ([a]) => { const [, scene, line] = a.name.match(/^(.*)-line-(\d+)$/) ?? []; return order.indexOf(scene) * 1000 + Number(line ?? 0); };
  const rest = new Set(items);
  const groups = GROUPS.map(([title, match]) => { const list = items.filter((x) => rest.has(x) && match(x[0], ids)); list.forEach((x) => rest.delete(x)); return [title, title === 'Voices' ? list.sort((x, y) => place(x) - place(y)) : OLDEST_FIRST.includes(title) ? list.toReversed() : list]; }).filter(([, l]) => l.length > 0);
  const cards = (list, plain) => <div className="art-grid">{list.map(([a, ...old]) => <ArtifactView key={a._id} a={a} name={name(plain ? { ...a, name: a.name.replace(/-optimized$/, '') } : a)} versions={old} model={modelOf(a)} poster={a.kind === 'video' ? p.art : null} feeling={p.voice === 'ai-voice'} onKeep={is3d(p) && KEEP.includes(a.kind) && /\.json$/i.test(a.file) ? <Keep a={a} p={p} name={name(a)} /> : null} />)}</div>;
  return (
    <div className="stack">
      {items.some(([a]) => a.procedural) && <p className="note">“Procedural” means built by code, not made by an AI generator. Each file says where it came from.</p>}
      {groups.map(([title, list]) => <section key={title} className="card stack tight"><h2>{title} <span className="muted sm">{list.length}</span></h2>{title === 'Voices' ? <Voices list={list} name={name} /> : cards(list, true)}</section>)}
      {rest.size > 0 && <details className="fm-fold"><summary className="card"><span className="grow"><b>Working files <span className="muted sm">{rest.size}</span></b><small>Scenes, cameras, reports and models before clean-up. You rarely need them.</small></span><ChevronDown size={18} /></summary><section className="card">{cards([...rest])}</section></details>}
    </div>
  );
}
