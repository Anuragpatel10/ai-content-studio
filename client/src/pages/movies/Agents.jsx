import { Link } from 'react-router';
import { useGet } from '../../api.js';
import { Bar, Load, Page } from '../../ui.jsx';
import { Section, State, nice, span } from './shared.jsx';

const LANE = { llm: 'Writing', cpu: 'Processor', gpu: 'Graphics card', blender: 'Blender', render: 'Rendering' };
const KIND = { llm: 'Writer', image: 'Images', model3d: 'Image to 3D', voice: 'Voices', blender: 'Blender', browser: 'Browser', ffmpeg: 'Video encoder', queue: 'Task queue' };

const Agent = ({ a }) => (
  <article className="card stack tight agent" data-s={a.status}>
    <div className="row between"><h3 className="trunc">{a.name}</h3><State s={a.status} /></div>
    {a.current
      ? <p className="sm"><Link className="lnk" to={`/movies/${a.current.projectId}/tasks`}>{a.current.projectTitle}</Link> · {nice(a.current.action)} · <span className="mono">{span(Date.now() - new Date(a.current.startedAt))}</span></p>
      : <p className="muted sm">{a.responsibilities[0]}</p>}
    <p className="muted sm mono">{a.done} done · {a.failed > 0 ? <span className="err">{a.failed} failed</span> : '0 failed'} · {a.avgMs ? `avg ${span(a.avgMs)}` : 'no runs yet'}</p>
    <details><summary>Responsibilities and tools</summary>
      <ul className="dots sm">{a.responsibilities.map((r) => <li key={r}>{r}</li>)}</ul>
      <dl className="facts sm"><dt>Actions</dt><dd>{a.actions.map(nice).join(', ')}</dd><dt>Tools</dt><dd>{a.tools.join(', ') || 'None'}</dd><dt>Lane</dt><dd>{LANE[a.lane] ?? a.lane}</dd><dt>Retries</dt><dd>{a.retry.attempts} attempts, {span(a.retry.backoffMs)} apart</dd></dl>
    </details>
  </article>
);

export default function Agents() {
  const q = useGet('/movies/agents', { refetchInterval: 2000 });
  return (
    <Page crumb="AI studio / Agents at work" eyebrow="Make / AI studio" title="Agents at work" sub="Who does what, what each one is working on, and what this computer has ready.">
      <Section />
      <Load q={q}>{({ agents, lanes, gpu, providers }) => (
        <div className="stack">
          <div className="split collapse">
            <section className="card stack tight"><h2>Work lanes</h2>
              <ul className="list last">{Object.entries(lanes).map(([k, l]) => <li key={k} className="row"><span className="lane-name">{LANE[k] ?? k}</span><div className="grow"><Bar v={l.limit ? (l.running / l.limit) * 100 : 0} label={`${LANE[k] ?? k} in use`} /></div><span className="mono sm muted">{l.running}/{l.limit}{l.queued > 0 && ` · ${l.queued} queued`}</span></li>)}</ul>
              <p className="muted sm">{gpu ? `${gpu.name}: ${gpu.freeGb.toFixed(1)} of ${gpu.totalGb.toFixed(1)} GB free${gpu.reserved ? `, ${gpu.reserved} GB reserved` : ''}` : 'No graphics card found. AI models need a remote server.'}</p>
            </section>
            <section className="card stack tight"><div className="row between"><h2>Tools and providers</h2><Link className="lnk" to="/movies/providers">Details and cost</Link></div>
              <ul className="list last">{providers.map((p) => <li key={`${p.kind}${p.name}`} className="row provider"><div className="grow"><h3>{p.name}</h3><p className="muted sm">{KIND[p.kind] ?? p.kind}{p.note && ` · ${p.note}`}</p></div><span className="badge" style={{ '--t': `var(--${p.ready ? 'ok' : 'wait'})` }}>{p.ready ? 'Ready' : 'Not available'}</span></li>)}</ul>
            </section>
          </div>
          <div className="grid movies">{agents.map((a) => <Agent key={a.id} a={a} />)}</div>
        </div>
      )}</Load>
    </Page>
  );
}
