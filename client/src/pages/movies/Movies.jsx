import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Box, Plus } from 'lucide-react';
import { mmss, num, useAct, useGet, when } from '../../api.js';
import { Area, Bar, Btn, Empty, Field, Input, Load, Modal, Page, Select } from '../../ui.jsx';
import { StageStrip, State, cost, span } from './shared.jsx';

const LENGTHS = [[10, '10 seconds'], [20, '20 seconds'], [30, '30 seconds'], [60, '1 minute'], [120, '2 minutes'], [180, '3 minutes']];
const SIZES = [[480, '480p, quick draft'], [720, '720p'], [1080, '1080p'], [2160, '4K, very slow']];

function Create({ onClose }) {
  const go = useNavigate();
  const [act, busy] = useAct();
  const [f, setF] = useState({ prompt: '', title: '', language: 'Hindi', durationSec: 20, height: 1080, fps: 24, auto: false });
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const send = async (start) => {
    const p = await act('/movies', { body: { ...f, prompt: f.prompt.trim(), title: f.title.trim(), durationSec: +f.durationSec, height: +f.height, fps: +f.fps } });
    const id = p?._id ?? p?.project?._id;
    if (!id) return;
    if (start) await act(`/movies/${id}/start`);
    go(`/movies/${id}/overview`);
  };
  return (
    <Modal title="New 3D movie" onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); send(true); }}>
        <Field label="Story" hint="One sentence is enough. A full script works too."><Area rows={4} required autoFocus maxLength={8000} value={f.prompt} onChange={set('prompt')} placeholder="A rabbit who discovers a magical forest" /></Field>
        <Field label="Title" hint="Leave empty to let the script writer choose."><Input value={f.title} maxLength={100} onChange={set('title')} /></Field>
        <div className="grid two-up" style={{ '--n': 2 }}>
          <Field label="Language"><Select options={['Hindi', 'English']} value={f.language} onChange={set('language')} /></Field>
          <Field label="Length"><Select options={LENGTHS} value={f.durationSec} onChange={set('durationSec')} /></Field>
          <Field label="Quality"><Select options={SIZES} value={f.height} onChange={set('height')} /></Field>
          <Field label="Frames per second"><Select options={[[24, '24'], [30, '30']]} value={f.fps} onChange={set('fps')} /></Field>
        </div>
        <label className="row tick"><input type="checkbox" checked={f.auto} onChange={(e) => set('auto')(e.target.checked)} /><span><b>Automatic mode</b><small className="muted">Do not stop for my approval at the six checkpoints.</small></span></label>
        <div className="row wrap"><Btn type="submit" kind="primary" disabled={busy || !f.prompt.trim()}>Create and start</Btn><Btn disabled={busy || !f.prompt.trim()} onClick={() => send(false)}>Save as draft</Btn></div>
      </form>
    </Modal>
  );
}

const Stat = ({ label, value, sub, tone }) => <section className="card stat"><p className="muted sm">{label}</p><strong style={{ color: tone && `var(--${tone})` }}>{value}</strong><small>{sub}</small></section>;

const Card = ({ p }) => (
  <Link className="card movie-card" to={`/movies/${p._id}/${p.status === 'completed' && p.video ? 'video' : 'overview'}`}>
    <div className="row between"><State s={p.status} /><span className="muted sm">{when(p.updatedAt)}</span></div>
    <h3 className="trunc">{p.title || 'Untitled'}</h3>
    <p className="muted sm clamp">{p.prompt}</p>
    <StageStrip stages={p.stages} />
    <Bar v={p.progress} label={`${p.title} progress`} />
    {p.error && <p className="err sm">{p.error}</p>}
    <p className="muted sm mono row between"><span>{Math.round(p.progress)}%{p.video ? ` · ${mmss(p.video.sec)}` : ''}</span><span>{span(p.elapsedMs)} · {cost(p.cost)}</span></p>
  </Link>
);

export default function Movies() {
  const q = useGet('/movies', { refetchInterval: 3000 });
  const [create, setCreate] = useState(false);
  const make = <Btn kind="primary" onClick={() => setCreate(true)}><Plus size={15} />New movie</Btn>;
  return (
    <Page crumb="3D movies" eyebrow="Make / 3D movies" title="3D movies" sub="Agents turn one idea into an animated film: script, characters, 3D models, camera, sound and render." action={<><Btn to="/movies/agents">Agents</Btn>{make}</>}>
      <Load q={q}>{({ projects, totals }) => (projects.length ? (
        <div className="stack">
          <div className="grid stats two-up" style={{ '--n': 5 }}>
            <Stat label="In production" value={num(totals.active)} sub="movies" />
            <Stat label="Completed" value={num(totals.completed)} sub="movies" />
            <Stat label="Rendering" value={num(totals.rendering)} sub="jobs now" />
            <Stat label="Failed" value={num(totals.failedTasks)} sub="tasks to retry" tone={totals.failedTasks ? 'bad' : undefined} />
            <Stat label="Generation cost" value={`$${(totals.cost?.usd ?? 0).toFixed(2)}`} sub={`${num(totals.cost?.credits)} provider credits`} />
          </div>
          <div className="grid movies">{projects.map((p) => <Card key={p._id} p={p} />)}</div>
        </div>
      ) : <Empty icon={Box} title="Make your first 3D movie" sub="Describe a story in one sentence. You approve the script, the characters and the final video along the way.">{make}</Empty>)}</Load>
      {create && <Create onClose={() => setCreate(false)} />}
    </Page>
  );
}
