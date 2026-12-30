import { Link } from 'react-router';
import { Box, Plus } from 'lucide-react';
import { mmss, num, useGet, when } from '../../api.js';
import { Art, Bar, Btn, Empty, Load, Page } from '../../ui.jsx';
import { Section, StageStrip, State, cost, modeName, span } from './shared.jsx';

const Stat = ({ label, value, sub, tone }) => <section className="card stat"><p className="muted sm">{label}</p><strong style={{ color: tone && `var(--${tone})` }}>{value}</strong><small>{sub}</small></section>;

const Card = ({ p }) => (
  <Link className="card movie-card" to={`/movies/${p._id}/${p.status === 'completed' && p.video ? 'video' : 'overview'}`}>
    <Art art={p.art} label={p.title || 'Untitled'} dur={p.video?.sec} />
    <div className="row between"><State s={p.status} /><span className="muted sm">{when(p.updatedAt)}</span></div>
    <h3 className="trunc">{p.title || 'Untitled'}</h3>
    {p.mode !== undefined && <p className="sm movie-mode">{modeName(p.mode)}</p>}
    <p className="muted sm clamp">{p.prompt}</p>
    <StageStrip p={p} />
    <Bar v={p.progress} label={`${p.title} progress`} />
    {p.error && <p className="err sm">{p.error}</p>}
    <p className="muted sm mono row between"><span>{Math.round(p.progress)}%{p.video ? ` · ${mmss(p.video.sec)}` : ''}</span><span>{span(p.elapsedMs)} · {cost(p.cost)}</span></p>
  </Link>
);

export default function Movies() {
  const q = useGet('/movies', { refetchInterval: 3000 });
  const make = <Btn kind="primary" to="/movies/new"><Plus size={15} />New production</Btn>;
  return (
    <Page crumb="AI studio" eyebrow="Make / AI studio" title="AI studio" sub="One idea in, a finished film out: 3D animation, explainers, adverts, 2D animation and realistic video." action={make}>
      <Section />
      <Load q={q}>{({ projects, totals }) => (projects.length ? (
        <div className="stack">
          <div className="grid stats two-up" style={{ '--n': 5 }}>
            <Stat label="In production" value={num(totals?.active)} sub="films" />
            <Stat label="Completed" value={num(totals?.completed)} sub="films" />
            <Stat label="Rendering" value={num(totals?.rendering)} sub="jobs now" />
            <Stat label="Failed" value={num(totals?.failedTasks)} sub="tasks to retry" tone={totals?.failedTasks ? 'bad' : undefined} />
            <Stat label="Generation cost" value={`$${(totals?.cost?.usd ?? 0).toFixed(2)}`} sub={`${num(totals?.cost?.credits)} provider credits`} />
          </div>
          <div className="grid movies">{projects.map((p) => <Card key={p._id} p={p} />)}</div>
        </div>
      ) : <Empty icon={Box} title="Make your first film" sub="Describe it in one sentence. The studio picks the kind of film, writes it and makes it.">{make}</Empty>)}</Load>
    </Page>
  );
}
