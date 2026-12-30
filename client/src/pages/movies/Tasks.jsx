import { Fragment, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Table2, Workflow } from 'lucide-react';
import { api, useAct, useGet, when } from '../../api.js';
import { Btn, Confirm, Empty, Select, toast } from '../../ui.jsx';
import { Json, STAGES, State, cost, namer, nice, span, stagesFor } from './shared.jsx';
import Graph from './Graph.jsx';

const FILTERS = [['', 'All tasks'], ['active', 'Working or queued'], ['waiting_for_approval', 'Needs approval'], ['failed', 'Failed'], ['completed', 'Done'], ['pending', 'Waiting']];

/** Every time this task ran: how long it waited and worked, what it used and how it ended. */
function Runs({ film, t }) {
  const { data, error } = useGet(`/movies/${film}/tasks/${t.taskId}/runs`, { refetchInterval: ['running', 'queued', 'pending'].includes(t.status) ? 3000 : false });
  const runs = data?.runs;
  if (error) return <p className="err sm">{error.message}</p>;
  if (!runs) return <p className="muted sm">Loading the runs…</p>;
  if (!runs.length) return <p className="sm"><b>Runs</b> <span className="muted">{t.startedAt ? 'It ran before the studio kept this record.' : 'None yet'}</span></p>;
  const spent = (c) => [(c?.usd > 0 || c?.credits > 0) && cost(c), c?.calls > 0 && `${c.calls} AI ${c.calls === 1 ? 'call' : 'calls'}`].filter(Boolean).join(', ') || '–';
  return (
    <div className="runs"><table>
      <caption className="sr">Runs of {t.title}, newest first</caption>
      <thead><tr><th>Started</th><th>Result</th><th title="From the moment nothing but a free place was missing. A pause of the film counts too.">Wait</th><th>Duration</th><th>Made with</th><th title="The most memory in use on the graphics card during this run, by all programs together">Peak video memory</th><th>Cost</th></tr></thead>
      <tbody>{runs.map((r) => (
        <tr key={r._id}>
          <td data-l="Started">{when(r.startedAt, true)}{r.attempt > 1 && <small className="muted"> try {r.attempt}</small>}</td>
          <td data-l="Result"><State s={r.status} />{r.error && <p className="err sm">{r.error}</p>}</td>
          <td data-l="Wait" className="mono" style={{ whiteSpace: 'nowrap' }}>{span(r.waitMs)}</td>
          <td data-l="Duration" className="mono">{span(r.ms)}{r.gpuWaitMs >= 1000 && <small className="muted"> ({span(r.gpuWaitMs)} of it waiting for the graphics card)</small>}</td>
          <td data-l="Made with">{r.providers.join(', ') || '–'}{r.tool?.why && <small className="muted" style={{ display: 'block' }}>{r.tool.why}</small>}</td>
          <td data-l="Video memory" className="mono">{r.vram ? `${r.vram.peakGb} of ${r.vram.totalGb} GB` : '–'}</td>
          <td data-l="Cost">{spent(r.cost)}</td>
        </tr>))}</tbody>
    </table></div>
  );
}

export default function Tasks({ d, p }) {
  const [act, busy] = useAct();
  const client = useQueryClient();
  const [open, setOpen] = useState(null);
  const [show, setShow] = useState('');
  const [folds, setFolds] = useState({});
  const [force, setForce] = useState(null);
  const [params, setParams] = useSearchParams();
  const graph = params.get('view') === 'graph';
  const names = Object.fromEntries(d.tasks.map((t) => [t.taskId, t.title]));
  const state = Object.fromEntries(d.tasks.map((t) => [t.taskId, t.status]));
  const list = d.tasks.filter((t) => !show || (show === 'active' ? ['running', 'queued'].includes(t.status) : t.status === show));
  const name = namer(d);
  const took = (t) => (t.status === 'running' && t.startedAt ? Date.now() - new Date(t.startedAt) : t.elapsedMs ?? 0);
  const labels = Object.fromEntries([...STAGES, ...stagesFor(p)]);
  const groups = [...new Set([...STAGES.map(([k]) => k), ...list.map((t) => t.stage)])].map((k) => [k, labels[k] ?? nice(k), list.filter((t) => t.stage === k)]).filter(([, , l]) => l.length > 0);

  const retry = async (t, sure) => {
    try {
      await api(`/movies/${p._id}/tasks/${t.taskId}/retry`, { method: 'POST', body: sure ? { force: true } : {} });
      setForce(null);
      toast('Task queued again');
      await client.invalidateQueries();
    } catch (e) {
      if (e.status === 409 && !sure && ['completed', 'waiting_for_approval'].includes(t.status)) setForce({ t, why: e.message }); else toast(e.message, true);
    }
  };
  const buttons = (t) => (
    <>
      {['failed', 'cancelled', 'completed', 'waiting_for_approval'].includes(t.status) && <Btn kind={t.status === 'failed' ? 'primary' : ''} onClick={() => retry(t)}>{t.status === 'failed' || t.status === 'cancelled' ? 'Retry' : 'Redo'}</Btn>}
      {['running', 'queued'].includes(t.status) && <Btn kind="danger" disabled={busy} onClick={() => act(`/movies/${p._id}/tasks/${t.taskId}/cancel`, undefined, 'Task cancelled')}>Cancel</Btn>}
    </>
  );
  const view = (v) => () => setParams(v ? { view: v } : {}, { replace: true });
  if (!d.tasks.length) return <Empty title="No tasks yet" sub="Tasks appear when production starts." />;
  return (
    <div className="stack">
      <div className="row wrap"><div className="row toggle" role="group" aria-label="View as"><Btn className={graph ? '' : 'on'} aria-pressed={!graph} onClick={view('')}><Table2 size={15} />List</Btn><Btn className={graph ? 'on' : ''} aria-pressed={graph} onClick={view('graph')}><Workflow size={15} />Graph</Btn></div>
        {!graph && <><Select className="btn" aria-label="Show" options={FILTERS} value={show} onChange={(v) => { setShow(v); setFolds({}); }} /><span className="muted sm">{show ? `${list.length} of ${d.tasks.length}` : `${d.tasks.length} tasks`}</span></>}</div>
      {graph ? <Graph tasks={d.tasks} buttons={buttons} /> : <section className="card table-card">
        <table className="tasks">
          <thead><tr><th>Task</th><th>Agent</th><th>Status</th><th>Time</th><th><span className="sr">Actions</span></th></tr></thead>
          {groups.map(([key, label, tasks]) => {
            const done = tasks.filter((t) => t.status === 'completed').length;
            // Steps that are finished or not started are folded. Work that is going on or went wrong is in view.
            const unfold = folds[key] ?? (Boolean(show) || tasks.some((t) => !['completed', 'pending'].includes(t.status)));
            const time = tasks.reduce((n, t) => n + took(t), 0);
            return <tbody key={key}>
              <tr className="t-group"><td colSpan={5}><button type="button" aria-expanded={unfold} onClick={() => setFolds({ ...folds, [key]: !unfold })}><ChevronDown size={15} style={{ rotate: unfold ? '0deg' : '-90deg' }} /><b className="grow">{label}</b><span className="muted sm">{show ? tasks.length : done === tasks.length ? `${done} done` : `${done} of ${tasks.length} done`}{time > 0 && ` · ${span(time)}`}</span></button></td></tr>
              {unfold && tasks.map((t) => {
                const on = open === t.taskId;
                const waits = (t.dependencies ?? []).filter((x) => state[x] !== 'completed');
                const files = d.artifacts.filter((x) => x.taskId === t.taskId);
                return (
                  <Fragment key={t.taskId}>
                    <tr>
                      <td className="t-name"><button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : t.taskId)}><ChevronDown size={14} style={{ rotate: on ? '0deg' : '-90deg' }} />{t.title}</button>
                        {t.error && <p className="err sm">{t.error}</p>}{!t.error && t.note && (t.status === 'running' || (t.status === 'pending' && t.note.startsWith('Waiting: '))) && <p className="muted sm">{t.note}</p>}
                        {t.status === 'pending' && waits.length > 0 && <p className="muted sm">Waits for: {names[waits[0]] ?? waits[0]}{waits.length > 1 && ` and ${waits.length - 1} more`}</p>}</td>
                      <td data-l="Agent">{nice(t.agentId)}</td>
                      <td data-l="Status"><State s={t.status} />{t.status === 'running' && t.progress > 0 && <span className="mono sm muted"> {Math.round(t.progress * 100)}%</span>}</td>
                      <td data-l="Time" className="mono sm">{span(took(t))}{t.attempts > 1 && <small className="muted"> try {t.attempts}/{t.maxAttempts}</small>}</td>
                      <td className="t-acts">{buttons(t)}</td>
                    </tr>
                    {on && <tr className="t-more"><td colSpan={5}><div className="stack tight">
                      {t.dependencies?.length > 0 && <p className="sm"><b>Needs</b> <span className="muted">{t.dependencies.map((x) => names[x] ?? x).join(', ')}</span></p>}
                      <p className="sm"><b>Files it made</b> {files.length ? files.map((x, i) => <Fragment key={x._id}>{i > 0 && ', '}<a className="lnk" href={x.url} target="_blank" rel="noreferrer">{name(x)}{x.version > 1 && ` v${x.version}`}</a></Fragment>) : <span className="muted">None</span>}</p>
                      <Runs film={p._id} t={t} />
                      <details className="sm"><summary>Technical details</summary><div className="split collapse"><div><h3>Input</h3><Json value={t.input ?? {}} /></div><div><h3>Output</h3>{t.output == null ? <p className="muted sm">No output yet.</p> : <Json value={t.output} />}</div></div></details>
                    </div></td></tr>}
                  </Fragment>
                );
              })}
            </tbody>;
          })}
        </table>
        {!list.length && <p className="muted" style={{ padding: 16 }}>No tasks match.</p>}
      </section>}
      {force && <Confirm title="Redo finished work?" text={`${force.why} Later steps that used it will run again. Earlier versions are kept.`} yes="Redo it" onYes={() => retry(force.t, true)} onClose={() => setForce(null)} />}
    </div>
  );
}
