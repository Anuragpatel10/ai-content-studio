import { Fragment, useState } from 'react';
import { ArrowRight, Check, ChevronDown } from 'lucide-react';
import { left, useAct } from '../../api.js';
import { Area, Banner, Bar, Btn, Field, Modal } from '../../ui.jsx';
import { GATES, cost, latest, modeName, namer, span, stagesFor, stateName, useFile } from './shared.jsx';
import { ArtifactView } from './Assets.jsx';
import { ChangeBrief } from './Brief.jsx';
import { Actions, Report } from './VideoTab.jsx';

function Pipeline({ d, p }) {
  const stages = stagesFor(p);
  return (
    <section className="card stack">
      <h2>Steps</h2>
      <ol className="pipe">{stages.map(([k, label, Icon], i) => {
        const s = p.stages?.[k] ?? 'pending';
        const tasks = d.tasks.filter((t) => t.stage === k && t.status !== 'cancelled');
        const done = tasks.filter((t) => t.status === 'completed').length;
        const now = tasks.find((t) => t.status === 'running');
        const frames = k === 'rendering' && d.renders.length > 0 && d.renders.reduce((a, r) => [a[0] + r.done, a[1] + r.total], [0, 0]);
        return (
          <Fragment key={k}>
            <li data-s={s}>
              <span className="icon-box">{s === 'done' ? <Check size={17} /> : <Icon size={17} />}</span>
              <span className="pipe-text"><b>{label}</b><small>{stateName(s)}</small></span>
              <small className="mono pipe-n">{frames ? `${frames[0]}/${frames[1]} frames` : tasks.length > 0 ? `${done}/${tasks.length} tasks` : ''}</small>
              {(now || frames) && <Bar v={frames ? (frames[0] / (frames[1] || 1)) * 100 : ((done + (now.progress ?? 0)) / tasks.length) * 100} label={`${label} progress`} h={3} />}
            </li>
            {i < stages.length - 1 && <ArrowRight className="pipe-arrow" size={13} aria-hidden />}
          </Fragment>
        );
      })}</ol>
    </section>
  );
}

function Approval({ a, d, p }) {
  const [act, busy] = useAct();
  const [reject, setReject] = useState(false);
  const [note, setNote] = useState('');
  const task = d.tasks.find((t) => t.taskId === a.taskId);
  const brief = a.gate === 'creative-brief';
  // What this approval is about, and not a newer file that was never sent.
  const items = latest(d.artifacts.filter((x) => (brief ? a.artifacts?.includes(x._id) : x.taskId === a.taskId)));
  const { data } = useFile(brief ? items[0]?.url : null);
  const name = namer(d);
  const decide = async (approve) => { if (await act(`/movies/${p._id}/approvals/${a._id}`, { body: { approve, note: approve ? undefined : note.trim() } }, approve ? 'Approved' : 'Sent back with your note')) setReject(false); };
  return (
    <section className="card stack approval">
      <div className="row between wrap">
        <div><p className="eyebrow sec">Needs your approval</p><h2>{GATES[a.gate] ?? a.gate}{task?.title && task.title !== GATES[a.gate] ? `: ${task.title}` : ''}</h2></div>
        <div className="row wrap">{brief && <ChangeBrief a={a} b={data} p={p} />}<Btn disabled={busy} onClick={() => setReject(true)}>Ask for changes</Btn><Btn kind="primary" disabled={busy} onClick={() => decide(true)}><Check size={15} />Approve</Btn></div>
      </div>
      {brief && <p className="muted sm">The whole film follows this brief. Check it now: later changes cost more time.</p>}
      {items.length ? <div className={`art-grid ${items.length === 1 ? 'one' : ''}`}>{items.map((x) => <ArtifactView key={x._id} a={x} name={name(x)} poster={p.art} feeling={p.voice === 'ai-voice'} open />)}</div> : <p className="muted">This task saved no files. See its output under Tasks.</p>}
      {a.gate === 'final-video' && d.report && <Report r={d.report} />}
      {reject && (
        <Modal title="What should change?" onClose={() => setReject(false)}>
          <Field label="Note for the agent" hint="The agent makes a new version and asks you again."><Area rows={3} autoFocus maxLength={1000} value={note} onChange={setNote} /></Field>
          <div className="row"><Btn kind="primary" disabled={busy || !note.trim()} onClick={() => decide(false)}>Send back</Btn><Btn onClick={() => setReject(false)}>Close</Btn></div>
        </Modal>
      )}
    </section>
  );
}

/** The finished film, with what you can do next. */
function Finished({ d, p }) {
  const checks = d.report?.checks ?? [];
  const bad = checks.filter((c) => !c.ok).length;
  const facts = [['Kind', modeName(p.mode === undefined ? 'animation-3d' : p.mode)], ['Length', p.video.sec > 0 && left(Math.round(p.video.sec))], ['Language', p.language], ['Voices', p.voice === 'ai-voice' ? 'With feeling' : p.voice === 'studio' && 'Simple'], ['Made in', span(p.elapsedMs)], ['Cost', cost(p.cost)], ['Checks', checks.length > 0 && (bad ? `${bad} of ${checks.length} need a look` : `All ${checks.length} passed`)]].filter(([, v]) => v);
  return (
    <section className="card split collapse fm-done">
      <video className="film" controls preload="none" poster={p.art ?? undefined} src={p.video.url} aria-label={p.title} />
      <div className="stack"><div><h2>Your film is ready</h2><p className="muted sm">{bad ? 'Some checks need a look. Open Video to see them.' : 'Watch it to the end before you publish it.'}</p></div>
        <dl className="facts sm">{facts.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}</dl>
        <Actions p={p} /></div>
    </section>
  );
}

/** What is happening, or what the film is waiting for. The buttons are at the top of the page. */
function Now({ d, p, pending }) {
  const running = d.tasks.filter((t) => t.status === 'running');
  if (running.length) return <section className="card stack tight"><h2>Working now</h2><ul className="list last">{running.map((t) => <li key={t.taskId}><div className="row between"><h3>{t.title}</h3><span className="mono sm muted">{Math.round((t.progress ?? 0) * 100)}%</span></div><Bar v={(t.progress ?? 0) * 100} label={t.title} />{t.note && <p className="muted sm">{t.note}</p>}</li>)}</ul></section>;
  if (p.status === 'draft') return <Banner tone="work" title="Ready to start" sub="Check your idea below, then choose Start production." />;
  if (p.status === 'cancelled') return <Banner tone="warn" title="This film was cancelled" sub="The finished work is kept. Start again goes on from there." />;
  if (p.status === 'paused' && !p.error) return <Banner tone="warn" title="Paused" sub="Nothing new starts until you choose Resume." />;
  if (p.status === 'running' && !pending) return <Banner tone="work" title="The next step starts soon" sub="You can leave this page. The studio goes on by itself." />;
  return null;
}

export default function Overview({ d, p }) {
  const pending = d.approvals.filter((a) => a.status === 'pending');
  const finished = p.status === 'completed' && p.video;
  const steps = <Pipeline d={d} p={p} />;
  const idea = <section className="card stack tight"><h2>Your idea</h2><p className="muted pre">{p.prompt}</p></section>;
  return (
    <div className="stack">
      {pending.map((a) => <Approval key={a._id} a={a} d={d} p={p} />)}
      {finished && <Finished d={d} p={p} />}
      <Now d={d} p={p} pending={pending.length} />
      {finished
        ? <>{idea}<details className="fm-fold"><summary className="card"><span className="grow"><b>How it was made</b><small>The steps of the production</small></span><ChevronDown size={18} /></summary><div className="stack">{steps}</div></details></>
        : <>{steps}{idea}</>}
    </div>
  );
}
