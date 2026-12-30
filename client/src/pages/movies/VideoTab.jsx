import { Check, Copy, Download, Scissors, TriangleAlert, X } from 'lucide-react';
import { mmss, when } from '../../api.js';
import { Banner, Bar, Btn, Empty } from '../../ui.jsx';
import { Origin } from './shared.jsx';

/** What to do with a finished film. */
export const Actions = ({ p }) => (
  <div className="row wrap"><a className="btn primary" href={p.video.url} download={`${p.slug}.mp4`}><Download size={15} />Download MP4</a><Btn to={`/movies/${p._id}/edit`}><Scissors size={15} />Edit</Btn><Btn to={`/movies/new?like=${p._id}`}><Copy size={15} />Make a similar one</Btn></div>
);

const Checks = ({ list }) => <ul className="list last checks">{list.map((c) => <li key={c.name} className="row"><span className="icon-box" style={{ color: `var(--${c.ok ? 'ok' : c.severity === 'warning' ? 'warn' : 'bad'})` }}>{c.ok ? <Check size={15} /> : c.severity === 'warning' ? <TriangleAlert size={15} /> : <X size={15} />}</span><div className="grow"><h3>{c.name}<span className="sr">{c.ok ? ': passed' : ': problem'}</span></h3>{c.detail && <p className="muted sm">{c.detail}</p>}</div></li>)}</ul>;
/** Problems stay in view; what passed is folded away. */
const ASKED = 'What the brief asks for';
export function Report({ r }) {
  const asked = r.checks.find((c) => c.name === ASKED); // nothing measured this, so it did not pass or fail
  const all = r.checks.filter((c) => c !== asked);
  const bad = all.filter((c) => !c.ok);
  const good = all.filter((c) => c.ok);
  return (
    <section className="card stack tight">
      <h2>Quality checks</h2>
      <p className="muted sm">{bad.length ? `${bad.length} of ${all.length} checks need a look.` : `All ${good.length} checks passed. They find technical problems, so still watch the film yourself.`}</p>
      {asked && <p className="note"><b>{asked.name}.</b> {asked.detail}</p>}
      {bad.length > 0 && <Checks list={bad} />}
      {good.length > 0 && <details className="sm"><summary>Show the {good.length === 1 ? 'check' : `${good.length} checks`} that passed</summary><div className="fm-in"><Checks list={good} /></div></details>}
    </section>
  );
}

const Versions = ({ title, sub, list, name }) => list.length > 0 && (
  <section className="card stack tight"><div><h2>{title}</h2><p className="muted sm">{sub}</p></div><ul className="list last">{list.map((v) => <li key={v._id} className="row between"><div><h3>{name} {v.version}</h3><p className="muted sm">{[v.meta?.sec > 0 && mmss(v.meta.sec), when(v.createdAt, true)].filter(Boolean).join(' · ')}</p></div><span className="row"><a className="lnk" href={v.url} target="_blank" rel="noreferrer" aria-label={`Watch ${name.toLowerCase()} ${v.version}`}>Watch</a><a className="lnk" href={v.url} download aria-label={`Download ${name.toLowerCase()} ${v.version}`}><Download size={15} /></a></span></li>)}</ul></section>
);

export default function VideoTab({ d, p }) {
  const videos = d.artifacts.filter((a) => a.kind === 'video').sort((a, b) => b.version - a.version);
  // Exports from the editor are videos too, but not versions of the film.
  const films = videos.filter((a) => a.name === p.slug);
  const [done, total] = d.renders.reduce((a, r) => [a[0] + r.done, a[1] + r.total], [0, 0]);
  if (!p.video) return total > 0 ? <section className="card stack tight"><h2>Making the pictures</h2><Bar v={(done / total) * 100} label="Rendering" /><p className="muted sm mono">{done} of {total} frames</p></section> : <Empty title="No video yet" sub="The finished film appears here when all steps are done." />;
  return (
    <div className="stack">
      {p.status === 'waiting_for_approval' && <Banner tone="warn" title="Watch it, then approve it" sub="The final video needs your approval."><Btn kind="primary" to={`/movies/${p._id}/overview`}>Go to approval</Btn></Banner>}
      <section className="card stack">
        <video className="film" controls preload="metadata" poster={p.art ?? undefined} src={p.video.url} aria-label={p.title} />
        <div className="row between wrap"><div>{p.video.sec > 0 && <p className="mono sm">{mmss(p.video.sec)}</p>}{films[0] && <Origin a={films[0]} />}</div><Actions p={p} /></div>
      </section>
      {d.report && <Report r={d.report} />}
      <Versions title="Your exports" sub="Films you exported from the editor." list={videos.filter((a) => a.name !== p.slug)} name="Export" />
      <Versions title="Earlier versions" sub="Kept from before a step was done again." list={films.filter((a) => a.url !== p.video.url)} name="Version" />
    </div>
  );
}
