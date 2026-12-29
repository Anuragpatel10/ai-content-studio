import { Suspense, lazy, useState } from 'react';
import { BookmarkPlus, Box, Download } from 'lucide-react';
import { useAct, when } from '../../api.js';
import { Btn, Empty, Modal } from '../../ui.jsx';
import { Json, Origin, State, is3d, nice, useFile } from './shared.jsx';

const GlbViewer = lazy(() => import('./GlbViewer.jsx'));
export const Glb = (props) => <Suspense fallback={<p className="loading">Loading the 3D viewer…</p>}><GlbViewer {...props} /></Suspense>;

const GROUPS = [
  ['Characters', (a) => a.kind === 'character'], ['Environments', (a) => a.kind === 'environment'], ['Images', (a) => a.kind === 'image'], ['3D models', (a) => a.kind === 'model'],
  ['Animations', (a) => a.kind === 'animation'], ['Audio', (a) => a.kind === 'audio'], ['Script, scenes and other files', (a) => ['script', 'storyboard', 'scene', 'shot', 'movie', 'edit', 'subtitles', 'report'].includes(a.kind)], ['Video', (a) => a.kind === 'video'],
];
const isGlb = (a) => /\.(glb|gltf)$/i.test(a.file ?? '');
const KEEP = ['character', 'environment'];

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
      {s.facts?.length > 0 && <div><h3>Check these claims before you publish</h3><ul className="dots sm">{s.facts.map((f) => <li key={f.claim}>{f.claim} <b>Source: {f.source}</b></li>)}</ul></div>}
    </div>
  );
}
function DesignView({ v }) {
  const rows = [['Clothing', v.clothing], ['Materials', v.materials], ['Atmosphere', v.atmosphere], ['Lighting', v.lighting], ['Height', v.height && `${v.height} m`]].filter(([, x]) => x);
  return (
    <div className="stack tight"><p>{v.description}</p>
      {v.colors && <ul className="row wrap swatches">{Object.entries(v.colors).map(([k, c]) => <li key={k} className="sm muted"><i style={{ background: c }} />{k}</li>)}</ul>}
      <dl className="facts sm">{rows.map(([k, x]) => [<dt key={k}>{k}</dt>, <dd key={`${k}v`}>{x}</dd>])}</dl>
    </div>
  );
}
function Data({ a }) {
  const { data, error } = useFile(/\.json$/i.test(a.file) ? a.url : null);
  if (!/\.json$/i.test(a.file)) return <a className="lnk" href={a.url} target="_blank" rel="noreferrer">Open the file</a>;
  if (error) return <p className="err sm">{error}</p>;
  if (!data) return <p className="muted sm">Loading…</p>;
  if (a.kind === 'script' && Array.isArray(data.scenes)) return <ScriptView s={data} />;
  if (['character', 'environment'].includes(a.kind) && data.description) return <DesignView v={data} />;
  return <Json value={data} />;
}

/** One artifact, shown as what it is. `open` shows models and documents in place, not behind a button. */
export function ArtifactView({ a, versions = [], open, onKeep }) {
  const [show, setShow] = useState(false);
  const [zoom, setZoom] = useState(null);
  const image = /\.(png|jpe?g|webp|svg)$/i.test(a.file);
  const wide = open && !image && a.kind !== 'audio';
  let body;
  if (image) body = <button type="button" className="shot" onClick={() => setZoom(a)} aria-label={`Enlarge ${a.name}`}><img src={a.url} alt={a.name} loading="lazy" /></button>;
  else if (isGlb(a)) body = open ? <Glb url={a.url} label={a.name} /> : <button type="button" className="shot blank" onClick={() => setShow(true)}><Box size={26} /><span>View in 3D</span></button>;
  else if (/\.(wav|mp3|m4a|ogg)$/i.test(a.file)) body = <audio controls preload="none" src={a.url} aria-label={a.name} />;
  else if (/\.(mp4|webm)$/i.test(a.file)) body = <video controls preload="metadata" src={a.url} aria-label={a.name} />;
  else body = open ? <Data a={a} /> : <Btn onClick={() => setShow(true)}>Open</Btn>;
  return (
    <article className={`asset ${wide ? 'wide' : ''}`}>
      {body}
      <div className="row between"><h3 className="trunc" title={a.name}>{a.name}</h3><span className="mono sm muted">v{a.version}</span></div>
      <Origin a={a} />
      <div className="row between"><span className="muted sm">{when(a.createdAt, true)}</span><span className="row">{a.approved && <State s="approved" />}<a className="lnk" href={a.url} download aria-label={`Download ${a.name}`}><Download size={15} /></a></span></div>
      {onKeep}
      {versions.length > 0 && <details><summary>{versions.length} earlier {versions.length === 1 ? 'version' : 'versions'}</summary><ul className="sm">{versions.map((v) => <li key={v._id} className="row between"><button type="button" className="lnk" onClick={() => (/\.(png|jpe?g|webp|svg)$/i.test(v.file) ? setZoom(v) : isGlb(v) ? setZoom(v) : window.open(v.url, '_blank', 'noopener'))}>v{v.version}</button><span className="muted">{when(v.createdAt, true)}{v.approved && ' · approved'}</span></li>)}</ul></details>}
      {show && <Modal wide title={a.name} onClose={() => setShow(false)}>{isGlb(a) ? <Glb url={a.url} label={a.name} /> : <Data a={a} />}</Modal>}
      {zoom && <Modal wide title={`${zoom.name}, version ${zoom.version}`} onClose={() => setZoom(null)}>{isGlb(zoom) ? <Glb url={zoom.url} label={zoom.name} /> : <img className="zoom" src={zoom.url} alt={zoom.name} />}</Modal>}
    </article>
  );
}

function Keep({ a, p }) {
  const [act, busy] = useAct();
  return <Btn disabled={busy} onClick={() => act('/movies/library', { body: { projectId: p._id, id: a.name } }, `${a.name} is in the library`)}><BookmarkPlus size={15} />Save to library</Btn>;
}

export default function Assets({ d, p }) {
  const by = new Map();
  for (const a of [...d.artifacts].sort((x, y) => y.version - x.version)) { const k = `${a.kind}/${a.name}`; by.set(k, [...(by.get(k) ?? []), a]); }
  const items = [...by.values()];
  if (!items.length) return <Empty icon={Box} title="No assets yet" sub="Pictures, models, animations and sound appear here as the agents finish them." />;
  return (
    <div className="stack">
      {items.some(([a]) => a.procedural) && <p className="note">“Procedural” assets were built by code, not made by an AI generator. Each one says where it came from.</p>}
      {GROUPS.map(([title, match]) => {
        const list = items.filter(([a]) => match(a));
        return list.length > 0 && <section key={title} className="card stack tight"><h2>{title} <span className="muted sm">{list.length}</span></h2><div className="art-grid">{list.map(([a, ...old]) => <ArtifactView key={a._id} a={a} versions={old} onKeep={is3d(p) && KEEP.includes(a.kind) && /\.json$/i.test(a.file) ? <Keep a={a} p={p} /> : null} />)}</div></section>;
      })}
    </div>
  );
}
