import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Navigate, useNavigate, useParams } from 'react-router';
import { Pause, Play, RefreshCw, RotateCcw, Square } from 'lucide-react';
import { api, useAct, useGet } from '../../api.js';
import { Banner, Btn, Confirm, Load, Page, Tabs, toast } from '../../ui.jsx';
import { State, cost, is3d, live, modeName, span } from './shared.jsx';
import { RegenerateFilm, Versions, canRepeat } from '../../Versions.jsx';
import { ChangeLimits } from './Limits.jsx';
import Overview from './Overview.jsx';
import Tasks from './Tasks.jsx';
import Assets from './Assets.jsx';
import Preview from './Preview.jsx';
import VideoTab from './VideoTab.jsx';
import Edit from './Edit.jsx';
import Log from './Log.jsx';

const TABS = { overview: ['Overview', Overview], assets: ['Assets', Assets], preview: ['Scene preview', Preview], tasks: ['Tasks', Tasks], video: ['Video', VideoTab], edit: ['Editor', Edit], log: ['Log', Log] };

function Controls({ d, p }) {
  const [act, working] = useAct();
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const busy = working || pending;
  const go = useNavigate();
  const [ask, setAsk] = useState(null);
  const post = (what, done) => act(`/movies/${p._id}/${what}`, undefined, done);
  // The server resumes only paused work. After a failure, the tasks that stopped it have to run again.
  const stopped = d.tasks.filter((t) => t.status === 'failed');
  const again = stopped.length ? stopped : d.tasks.filter((t) => t.status === 'cancelled');
  const retry = async () => {
    setPending(true);
    try { for (const t of again) await api(`/movies/${p._id}/tasks/${t.taskId}/retry`, { method: 'POST', body: {} }); toast('Trying again'); } catch (e) { toast(e.message, true); }
    await client.invalidateQueries();
    setPending(false);
  };
  const cancel = async () => { if (await post('cancel', 'Production cancelled')) setAsk(null); };
  // Leave first: this page would ask for the removed film once more.
  const remove = async () => { setPending(true); try { await api(`/movies/${p._id}`, { method: 'DELETE' }); toast('Film removed'); go('/movies'); client.invalidateQueries({ queryKey: ['/movies'] }); } catch (e) { toast(e.message, true); setPending(false); } };
  return (
    <>
      {p.status === 'draft' && <Btn kind="primary" disabled={busy} onClick={() => post('start', 'Production started')}><Play size={15} />Start production</Btn>}
      {p.status === 'paused' && <Btn kind="primary" disabled={busy} onClick={() => post('resume', 'Production resumed')}><Play size={15} />Resume</Btn>}
      {p.status === 'cancelled' && <Btn kind="primary" disabled={busy} onClick={() => post('start', 'Production started again')}><Play size={15} />Start again</Btn>}
      {p.status === 'failed' && again.length > 0 && <Btn kind="primary" disabled={busy} onClick={retry}><RotateCcw size={15} />{again.length === 1 ? 'Retry the failed task' : `Retry ${again.length} tasks`}</Btn>}
      {['running', 'waiting_for_approval'].includes(p.status) && <Btn disabled={busy} onClick={() => post('pause', 'Paused. Tasks already running will finish.')}><Pause size={15} />Pause</Btn>}
      {canRepeat(p) && <Btn disabled={busy} onClick={() => setAsk('version')}><RefreshCw size={15} />Regenerate</Btn>}
      {live(p.status) && <Btn kind="danger" disabled={busy} onClick={() => setAsk('cancel')}><Square size={14} />Cancel</Btn>}
      {!live(p.status) && <Btn kind="danger" disabled={busy} onClick={() => setAsk('remove')}>Remove</Btn>}
      {ask === 'version' && <RegenerateFilm p={p} onClose={() => setAsk(null)} />}
      {ask === 'cancel' && <Confirm title="Cancel this production?" text="Running tasks stop now. Finished work is kept, and you can start again later." yes="Cancel production" busy={busy} onYes={cancel} onClose={() => setAsk(null)} />}
      {ask === 'remove' && <Confirm title="Remove this film?" text="It disappears from the studio. Its files stay on this computer until you delete them under System, Storage & backups." yes="Remove film" busy={busy} onYes={remove} onClose={() => setAsk(null)} />}
    </>
  );
}

export default function Movie() {
  const { id, tab } = useParams();
  const q = useGet(`/movies/${id}`, { refetchInterval: (x) => { const v = x.state.data; return v && (live(v.project.status) || v.tasks.some((t) => ['queued', 'running'].includes(t.status))) ? 2000 : 8000; } });
  if (!(tab in TABS)) return <Navigate to={`/movies/${id}/overview`} replace />;
  const [label, Tab] = TABS[tab];
  return (
    <Load q={q}>{(d) => {
      const p = d.project;
      const waiting = (d.approvals ?? []).filter((a) => a.status === 'pending').length;
      return (
        <Page art={p.art} crumb={`AI studio / ${label}`} eyebrow="Make / AI studio" title={p.title || 'Untitled'} action={<div className="row wrap"><Controls d={d} p={p} /></div>}>
          <p className="row wrap movie-meta"><State s={p.status} /><span className="sm">{modeName(p.mode === undefined ? 'animation-3d' : p.mode)}</span>{p.status !== 'draft' && <span className="muted sm">{p.status === 'completed' ? `Made in ${span(p.elapsedMs)}` : `${Math.round(p.progress)}% done · ${span(p.elapsedMs)} so far`} · {cost(p.cost)}</span>}</p>
          {p.error && <div style={{ marginBottom: 17 }}><Banner tone={p.status === 'paused' ? 'warn' : 'bad'} title={p.status === 'paused' ? 'Production paused' : 'Production stopped'} sub={p.error}>{p.status === 'paused' ? p.limits && <ChangeLimits p={p} /> : tab !== 'tasks' && <Btn to={`/movies/${id}/tasks`}>See failed tasks</Btn>}</Banner></div>}
          <Tabs items={Object.entries(TABS).filter(([k]) => k !== 'preview' || k === tab || is3d(p)).map(([k, [l]]) => [`/movies/${id}/${k}`, k === 'overview' && waiting ? `${l} (${waiting})` : l, k === tab])} />
          {d.versions?.length > 0 && <div style={{ marginBottom: 17 }}><Versions list={d.versions} id={p._id} to={(v) => `/movies/${v._id}/${v.status === 'completed' && tab === 'video' ? 'video' : 'overview'}`} /></div>}
          <Tab key={id} d={d} p={p} />
        </Page>
      );
    }}</Load>
  );
}
