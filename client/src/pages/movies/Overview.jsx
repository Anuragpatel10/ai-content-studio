import { Fragment, useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { useAct, when } from '../../api.js';
import { Area, Bar, Btn, Field, Modal } from '../../ui.jsx';
import { GATES, STAGES, latest, stateName } from './shared.jsx';
import { ArtifactView } from './Assets.jsx';
import { Report } from './VideoTab.jsx';

function Pipeline({ d, p }) {
  return (
    <section className="card stack">
      <h2>Pipeline</h2>
      <ol className="pipe">{STAGES.map(([k, label, Icon], i) => {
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
            {i < STAGES.length - 1 && <ArrowRight className="pipe-arrow" size={13} aria-hidden />}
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
  const items = latest(d.artifacts.filter((x) => x.taskId === a.taskId));
  const decide = async (approve) => { if (await act(`/movies/${p._id}/approvals/${a._id}`, { body: { approve, note: approve ? undefined : note.trim() } }, approve ? 'Approved' : 'Sent back with your note')) setReject(false); };
  return (
    <section className="card stack approval">
      <div className="row between wrap">
        <div><p className="eyebrow sec">Needs your approval</p><h2>{GATES[a.gate] ?? a.gate}{task?.title && task.title !== GATES[a.gate] ? `: ${task.title}` : ''}</h2></div>
        <div className="row"><Btn disabled={busy} onClick={() => setReject(true)}>Ask for changes</Btn><Btn kind="primary" disabled={busy} onClick={() => decide(true)}><Check size={15} />Approve</Btn></div>
      </div>
      {items.length ? <div className={`art-grid ${items.length === 1 ? 'one' : ''}`}>{items.map((x) => <ArtifactView key={x._id} a={x} open />)}</div> : <p className="muted">This task saved no files. See its output under Tasks.</p>}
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

export default function Overview({ d, p }) {
  const [act, busy] = useAct();
  const pending = d.approvals.filter((a) => a.status === 'pending');
  const past = d.approvals.filter((a) => a.status !== 'pending').sort((a, b) => new Date(b.at) - new Date(a.at));
  const running = d.tasks.filter((t) => t.status === 'running');
  return (
    <div className="stack">
      {pending.map((a) => <Approval key={a._id} a={a} d={d} p={p} />)}
      <Pipeline d={d} p={p} />
      <div className="split collapse">
        <section className="card stack tight"><h2>Working now</h2>
          {running.length ? <ul className="list last">{running.map((t) => <li key={t.taskId}><div className="row between"><h3>{t.title}</h3><span className="mono sm muted">{Math.round((t.progress ?? 0) * 100)}%</span></div><Bar v={(t.progress ?? 0) * 100} label={t.title} />{t.note && <p className="muted sm">{t.note}</p>}</li>)}</ul> : <p className="muted">{pending.length ? 'Waiting for your approval above.' : p.status === 'draft' ? 'Not started yet.' : 'Nothing is running.'}</p>}
        </section>
        <section className="card stack tight"><h2>Approvals</h2>
          <label className="row tick"><input type="checkbox" checked={p.auto} disabled={busy} onChange={(e) => act(`/movies/${p._id}`, { method: 'PATCH', body: { auto: e.target.checked } }, e.target.checked ? 'Automatic mode is on' : 'The studio will ask you again')} /><span><b>Automatic mode</b><small className="muted">Do not stop at the checkpoints.</small></span></label>
          {past.length > 0 && <ul className="list last">{past.map((a) => <li key={a._id} className="row"><div className="grow"><h3>{GATES[a.gate] ?? a.gate}</h3><p className="muted sm">{when(a.at, true)} · {a.by === 'automatic' ? 'Automatic mode' : 'You'}{a.note && ` · ${a.note}`}</p></div><span className="badge" style={{ '--t': `var(--${a.status === 'approved' ? 'ok' : 'bad'})` }}>{a.status === 'approved' ? 'Approved' : 'Sent back'}</span></li>)}</ul>}
        </section>
      </div>
      <section className="card stack tight"><h2>Story request</h2><p className="muted pre">{p.prompt}</p></section>
    </div>
  );
}
