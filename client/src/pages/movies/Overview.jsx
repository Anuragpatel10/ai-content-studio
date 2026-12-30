import { Fragment, useState } from 'react';
import { ArrowRight, Check, ChevronDown } from 'lucide-react';
import { left, useAct, when } from '../../api.js';
import { Area, Banner, Bar, Btn, Field, Modal, Select } from '../../ui.jsx';
import { AUTONOMY, GATES, Pill, cost, latest, modeName, namer, nice, span, stagesFor, stateName, useFile } from './shared.jsx';
import LimitFields, { asText, fromText } from './Limits.jsx';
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

const LIMITS = [['usd', 'Money', (n) => `$${n.toFixed(2)}`], ['credits', 'Provider credits'], ['calls', 'AI calls'], ['minutes', 'Working minutes']];
/** What this film used, next to what it may use. An older server sends neither. */
function Usage({ p }) {
  const used = { ...p.usage }; const limits = { ...p.limits };
  const rows = LIMITS.map(([k, label, show = (n) => String(Math.round(n * 10) / 10)]) => ({ k, label, show, v: used[k], max: limits[k] }));
  if (p.repairs && p.limits) rows.push({ k: 'repairs', label: 'Repairs', show: String, v: p.repairs.used, max: p.repairs.max });
  const list = rows.filter((r) => typeof r.v === 'number');
  const [act, busy] = useAct();
  const [form, setForm] = useState(null);
  const save = async (e) => { e.preventDefault(); if (await act(`/movies/${p._id}`, { method: 'PATCH', body: { limits: fromText(form) } }, 'Limits changed')) setForm(null); };
  return (
    <section className="card stack tight"><h2>Kind and limits</h2>
      <dl className="facts sm"><dt>Kind of film</dt><dd>{modeName(p.mode === undefined ? 'animation-3d' : p.mode)}</dd>{p.modeReason && <><dt>Why</dt><dd>{p.modeReason}</dd></>}{p.steps && <><dt>Production steps</dt><dd>Version {p.steps.version}{p.steps.newest > p.steps.version && <span className="muted">. New films use version {p.steps.newest}. This one keeps its own; Regenerate makes a new film with the newest.</span>}</dd></>}</dl>
      {list.length > 0 && <><h3>Used so far</h3><ul className="usage">{list.map(({ k, label, show, v, max }) => {
        const limited = typeof max === 'number';
        const full = limited && max > 0 && v >= max;
        return <li key={k}><span className="sm">{label}</span><span className="mono sm">{show(v)} <span className="muted">{limited ? `of ${show(max)}` : 'no limit'}</span>{full && <b className="err"> limit reached</b>}</span>{limited && <Bar v={max ? (v / max) * 100 : v ? 100 : 0} c={full ? 'warn' : undefined} label={`${label} used`} h={3} />}</li>;
      })}</ul></>}
      {p.limits && <div><Btn onClick={() => setForm(asText(p.limits))}>Change limits</Btn></div>}
      {form && <Modal title="Change limits" onClose={() => setForm(null)}><form className="stack" onSubmit={save}><LimitFields value={form} onChange={setForm} n={2} /><div className="row"><Btn type="submit" kind="primary" disabled={busy}>Save limits</Btn><Btn onClick={() => setForm(null)}>Close</Btn></div></form></Modal>}
    </section>
  );
}

const RESULT = { working: ['Repairing', 'work'], fixed: ['Fixed', 'ok'], 'not-fixed': ['Not fixed', 'bad'], 'gave-up': ['Gave up', 'bad'] };
function Repairs({ d, p }) {
  if (!d.repairs) return null;
  const list = d.repairs.toSorted((a, b) => new Date(b.at) - new Date(a.at));
  return (
    <section className="card stack tight"><h2>Repairs</h2>
      <p className="muted sm">When a check finds a problem, the studio redoes the task that caused it{p.repairs?.max > 0 ? `, at most ${p.repairs.max} times` : ''}.</p>
      {list.length ? <ul className="list last">{list.map((r, i) => { const [label, tone] = RESULT[r.result] ?? [r.result, 'wait']; return <li key={`${r.at}${r.taskId}${i}`} className="row"><div className="grow"><h3>{nice(r.check)}</h3><p className="sm">{r.problem}</p><p className="muted sm">{[r.title, r.note, when(r.at, true)].filter(Boolean).join(' · ')}</p></div><Pill tone={tone}>{label}</Pill></li>; })}</ul> : <p className="muted">Nothing needed a repair{p.status === 'completed' ? '' : ' so far'}.</p>}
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
  if (p.status === 'draft') return <Banner tone="work" title="Ready to start" sub="Check your idea and the limits below, then choose Start production." />;
  if (p.status === 'cancelled') return <Banner tone="warn" title="This film was cancelled" sub="The finished work is kept. Start again goes on from there." />;
  if (p.status === 'paused' && !p.error) return <Banner tone="warn" title="Paused" sub="Nothing new starts until you choose Resume." />;
  if (p.status === 'running' && !pending) return <Banner tone="work" title="The next step starts soon" sub="You can leave this page. The studio goes on by itself." />;
  return null;
}

export default function Overview({ d, p }) {
  const [act, busy] = useAct();
  const pending = d.approvals.filter((a) => a.status === 'pending');
  const past = d.approvals.filter((a) => a.status !== 'pending').sort((a, b) => new Date(b.at) - new Date(a.at));
  const finished = p.status === 'completed' && p.video;
  const steps = <Pipeline d={d} p={p} />;
  const idea = <section className="card stack tight"><h2>Your idea</h2><p className="muted pre">{p.prompt}</p></section>;
  const more = (
    <div className="split collapse">
      <div className="stack"><Usage p={p} /></div>
      <div className="stack">
        <section className="card stack tight"><h2>Approvals</h2>
          {AUTONOMY[p.autonomy]
            ? <Field label="How much you decide" hint={AUTONOMY[p.autonomy][1]}><Select value={p.autonomy} disabled={busy} options={Object.entries(AUTONOMY).map(([k, [l]]) => [k, l])} onChange={(autonomy) => act(`/movies/${p._id}`, { method: 'PATCH', body: { autonomy } }, `${AUTONOMY[autonomy][0]} from now on`)} /></Field>
            : <label className="row tick"><input type="checkbox" checked={p.auto} disabled={busy} onChange={(e) => act(`/movies/${p._id}`, { method: 'PATCH', body: { auto: e.target.checked } }, e.target.checked ? 'Automatic mode is on' : 'The studio will ask you again')} /><span><b>Automatic mode</b><small className="muted">Do not stop at the checkpoints.</small></span></label>}
          {past.length > 0 && <ul className="list last">{past.map((a) => <li key={a._id} className="row"><div className="grow"><h3>{GATES[a.gate] ?? a.gate}</h3><p className="muted sm">{when(a.at, true)} · {a.by === 'automatic' ? 'Approved by the studio' : `By you${a.note ? ` · ${a.note}` : ''}`}</p></div><span className="badge" style={{ '--t': `var(--${a.status === 'approved' ? 'ok' : 'bad'})` }}>{a.status === 'approved' ? 'Approved' : 'Sent back'}</span></li>)}</ul>}
        </section>
        <Repairs d={d} p={p} />
      </div>
    </div>
  );
  return (
    <div className="stack">
      {pending.map((a) => <Approval key={a._id} a={a} d={d} p={p} />)}
      {finished && <Finished d={d} p={p} />}
      <Now d={d} p={p} pending={pending.length} />
      {finished
        ? <>{idea}<details className="fm-fold"><summary className="card"><span className="grow"><b>How it was made</b><small>Steps, limits, approvals and repairs</small></span><ChevronDown size={18} /></summary><div className="stack">{steps}{more}</div></details></>
        : <>{steps}{p.status === 'draft' && idea}{more}{p.status !== 'draft' && idea}</>}
    </div>
  );
}
