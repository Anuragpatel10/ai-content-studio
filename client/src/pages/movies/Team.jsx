import { useState } from 'react';
import { Link } from 'react-router';
import { ChevronDown, Moon } from 'lucide-react';
import { useGet } from '../../api.js';
import { Banner, Bar, Btn, Load, Page, Select } from '../../ui.jsx';
import { Pill, Section, State, nice, span } from './shared.jsx';

const LANE = { llm: 'Writing and drawing with AI', cpu: 'Light work', gpu: 'Graphics card', blender: 'Blender', render: 'Making the pictures' };

/** The agents in the order a film needs them, each with its work in one plain sentence. */
const STEPS = [
  ['Plan', { 'media-router': 'Turns your idea into the creative brief that the film follows.', director: 'Splits the film into tasks, says who does what, and delivers the film.' }],
  ['Story', { 'script-writer': 'Writes the script, scene by scene.', storyboard: 'Turns the script into shots.' }],
  ['Characters, places and pictures', { 'character-designer': 'Decides how each character looks.', 'environment-designer': 'Designs and builds the places and the things in them.', 'image-generation': 'Draws characters, places and pictures for scenes.', 'video-generation': 'Makes moving shots. Without a video model it moves the camera over a still picture.', 'asset-library': 'Brings in characters and places from your library.' }],
  ['3D models', { 'image-to-3d': 'Makes a 3D model from the pictures.', 'technical-artist': 'Cleans and checks every model.', rigging: 'Gives a character a skeleton, so that it can move.', animation: 'Makes characters walk, talk, jump and dance.' }],
  ['Scenes and sound', { cinematographer: 'Decides where the camera stands and how it moves.', 'scene-builder': 'Puts places, characters and light together.', 'motion-designer': 'Lays out and animates the slides of explainers and adverts.', 'animation-director': 'Puts all scenes on one timeline.', audio: 'Records the voices, and adds music and effects.' }],
  ['Finish', { rendering: 'Makes every picture of the film and joins them into a video.', 'quality-assurance': 'Checks the finished film for problems.', 'film-editor': 'Exports the versions you cut in the editor.' }],
];

// "waiting" covers tasks in line as well as tasks that need approval.
const BADGE = { waiting: 'Waiting', failed: 'Has a failed task' };
const Agent = ({ a, text }) => (
  <li><details className="tm-row">
    <summary><span className="grow"><b>{a.name}</b><small>{text ?? a.responsibilities[0]}</small></span>{a.status !== 'idle' && <State s={a.status}>{BADGE[a.status]}</State>}<span className="muted sm tm-n">{a.done ? `${a.done} ${a.done === 1 ? 'task' : 'tasks'} done` : 'Not used yet'}</span><ChevronDown size={16} aria-hidden /></summary>
    <div className="tm-in"><ul className="dots sm">{a.responsibilities.map((r) => <li key={r}>{r}</li>)}</ul>
      <dl className="facts sm"><dt>Works with</dt><dd>{a.tools.join(', ') || 'Nothing else'}</dd>{a.avgMs > 0 && <><dt>Usual time</dt><dd>{span(a.avgMs)} for one task</dd></>}{a.failed > 0 && <><dt>Failed</dt><dd>{a.failed} {a.failed === 1 ? 'time' : 'times'} so far</dd></>}<dt>After a problem</dt><dd>Tries up to {a.retry.attempts} times</dd><dt>Tasks</dt><dd>{a.actions.map(nice).join(', ')}</dd></dl></div>
  </details></li>
);

/** Who is working at this moment. */
function Now({ agents, lanes }) {
  const busy = agents.filter((a) => a.current);
  const queued = Object.values(lanes).reduce((n, l) => n + l.queued, 0);
  if (!busy.length) return <Banner tone="wait" icon={Moon} title={queued ? 'The next tasks start soon' : 'Nobody is working right now'} sub={queued ? `${queued} ${queued === 1 ? 'task waits' : 'tasks wait'} in line.` : 'The team starts when you make a film.'}><Btn to="/movies/new">New film</Btn></Banner>;
  return (
    <section className="card stack tight"><div className="row between"><h2>Working now</h2>{queued > 0 && <span className="muted sm">{queued} more in line</span>}</div>
      <ul className="list last">{busy.map((a) => <li key={a.id} className="row between"><div><h3>{a.current.action}</h3><p className="muted sm">{a.name} · <Link className="lnk" to={`/movies/${a.current.projectId}/overview`}>{a.current.projectTitle || 'Untitled'}</Link></p></div><span className="mono sm muted">{span(Date.now() - new Date(a.current.startedAt))}</span></li>)}</ul>
    </section>
  );
}

const Fold = ({ title, sub, children }) => <details className="fm-fold"><summary className="card"><span className="grow"><b>{title}</b><small>{sub}</small></span><ChevronDown size={18} aria-hidden /></summary>{children}</details>;

function Computer({ lanes, gpu, providers }) {
  const ready = providers.filter((p) => p.ready).length;
  return (
    <Fold title="This computer" sub={`How much can run at the same time, and the tools: ${ready} of ${providers.length} ready`}>
      <section className="card stack tight"><ul className="list last">{Object.entries(lanes).map(([k, l]) => <li key={k} className="row"><span className="tm-lane">{LANE[k] ?? nice(k)}</span><div className="grow"><Bar v={l.limit ? (l.running / l.limit) * 100 : 0} label={`${LANE[k] ?? k} in use`} /></div><span className="sm muted">{l.running} of {l.limit} in use{l.queued > 0 && `, ${l.queued} waiting`}</span></li>)}</ul>
        <p className="muted sm">{gpu ? `${gpu.name}: ${gpu.freeGb.toFixed(1)} of ${gpu.totalGb.toFixed(1)} GB of its memory is free${gpu.reserved ? `. In use by: ${gpu.reserved}` : ''}.` : 'No graphics card was found.'}</p><p className="sm"><Link className="lnk" to="/movies/providers">See every tool and its cost</Link></p></section>
    </Fold>
  );
}

const STATUS = { implemented: ['Works', 'ok'], partial: ['Works in part', 'warn'], planned: ['Not yet', 'wait'] };
function Skills() {
  const q = useGet('/movies/specialists', { staleTime: 30_000 });
  const [show, setShow] = useState('');
  return (
    <Load q={q}>{({ departments = [] }) => {
      const all = departments.flatMap((d) => d.specialists);
      const count = (s) => all.filter((x) => x.status === s).length;
      const shown = departments.map((d) => [d.name, d.specialists.filter((x) => !show || x.status === show)]).filter(([, l]) => l.length);
      return all.length > 0 && (
        <Fold title="What the studio can and cannot do" sub={`${all.length} skills: ${count('implemented')} work, ${count('partial')} work in part, ${count('planned')} do not exist yet`}>
          <div className="stack">
            <div><Select className="btn" aria-label="Show" value={show} onChange={setShow} options={[['', 'All skills'], ...Object.entries(STATUS).map(([k, [l]]) => [k, `${l} (${count(k)})`])]} /></div>
            {shown.map(([name, list]) => <section key={name} className="card stack tight"><h2>{name}</h2><ul className="list last">{list.map((x) => { const [label, tone] = STATUS[x.status] ?? [x.status, 'wait']; return <li key={x.id} className="row between"><div><h3>{x.name}</h3><p className="muted sm">{x.description}</p>{x.note && <p className="sm">{x.note}</p>}</div><Pill tone={tone}>{label}</Pill></li>; })}</ul></section>)}
          </div>
        </Fold>
      );
    }}</Load>
  );
}

export default function Team() {
  const q = useGet('/movies/agents', { refetchInterval: (x) => (x.state.data?.agents.some((a) => a.status !== 'idle') ? 2000 : 6000) });
  return (
    <Page crumb="AI studio / Studio team" eyebrow="Make / AI studio" title="Studio team" sub="The AI agents and programs that make your films, and what each one is doing.">
      <Section />
      <Load q={q}>{({ agents, lanes, gpu, providers }) => {
        const known = new Set(STEPS.flatMap(([, l]) => Object.keys(l)));
        const steps = [...STEPS.map(([title, l]) => [title, Object.entries(l).map(([id, text]) => [agents.find((a) => a.id === id), text]).filter(([a]) => a)]), ['Others', agents.filter((a) => !known.has(a.id)).map((a) => [a])]].filter(([, l]) => l.length);
        return (
          <div className="stack">
            <Now agents={agents} lanes={lanes} />
            <section className="card stack"><div><h2>Who does what</h2><p className="muted sm">In the order of a film. A film uses only the ones it needs. Select one for details.</p></div>
              <ol className="stack">{steps.map(([title, list]) => <li key={title}><p className="eyebrow sec">{title}</p><ul className="tm-list">{list.map(([a, text]) => <Agent key={a.id} a={a} text={text} />)}</ul></li>)}</ol>
            </section>
            <Skills />
            <Computer lanes={lanes} gpu={gpu} providers={providers} />
          </div>
        );
      }}</Load>
    </Page>
  );
}
