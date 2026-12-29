import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { Pause, Play, Square } from 'lucide-react';
import { useAct, useGet } from '../../api.js';
import { Banner, Btn, Confirm, Load, Page, Tabs } from '../../ui.jsx';
import { State, cost, live, span } from './shared.jsx';
import Overview from './Overview.jsx';
import Tasks from './Tasks.jsx';
import Assets from './Assets.jsx';
import Preview from './Preview.jsx';
import VideoTab from './VideoTab.jsx';
import Log from './Log.jsx';

const TABS = { overview: ['Overview', Overview], tasks: ['Tasks', Tasks], assets: ['Assets', Assets], preview: ['Scene preview', Preview], video: ['Video', VideoTab], log: ['Log', Log] };

function Controls({ p }) {
  const [act, busy] = useAct();
  const go = useNavigate();
  const [ask, setAsk] = useState(null);
  const post = (what, done) => act(`/movies/${p._id}/${what}`, undefined, done);
  const cancel = async () => { if (await post('cancel', 'Production cancelled')) setAsk(null); };
  const remove = async () => { if (await act(`/movies/${p._id}`, { method: 'DELETE' }, 'Movie removed')) go('/movies'); };
  return (
    <>
      {p.status === 'draft' && <Btn kind="primary" disabled={busy} onClick={() => post('start', 'Production started')}><Play size={15} />Start production</Btn>}
      {['paused', 'failed', 'cancelled'].includes(p.status) && <Btn kind="primary" disabled={busy} onClick={() => post('resume', 'Production resumed')}><Play size={15} />Resume</Btn>}
      {['running', 'waiting_for_approval'].includes(p.status) && <Btn disabled={busy} onClick={() => post('pause', 'Paused. Tasks already running will finish.')}><Pause size={15} />Pause</Btn>}
      {live(p.status) && <Btn kind="danger" disabled={busy} onClick={() => setAsk('cancel')}><Square size={14} />Cancel</Btn>}
      {!live(p.status) && <Btn kind="danger" disabled={busy} onClick={() => setAsk('remove')}>Remove</Btn>}
      {ask === 'cancel' && <Confirm title="Cancel this production?" text="Running tasks stop now. Finished work is kept, and you can resume later." yes="Cancel production" busy={busy} onYes={cancel} onClose={() => setAsk(null)} />}
      {ask === 'remove' && <Confirm title="Remove this movie?" text="It disappears from the studio. Its files stay in the projects folder on this computer." yes="Remove movie" busy={busy} onYes={remove} onClose={() => setAsk(null)} />}
    </>
  );
}

export default function Movie() {
  const { id, tab } = useParams();
  const q = useGet(`/movies/${id}`, { refetchInterval: (x) => (live(x.state.data?.project.status) ? 2000 : 8000) });
  if (!(tab in TABS)) return <Navigate to={`/movies/${id}/overview`} replace />;
  const [label, Tab] = TABS[tab];
  return (
    <Load q={q}>{(d) => {
      const p = d.project;
      const waiting = d.approvals.filter((a) => a.status === 'pending').length;
      return (
        <Page crumb={`3D movies / ${label}`} eyebrow="Make / 3D movies" title={p.title || 'Untitled'} action={<div className="row wrap"><Controls p={p} /></div>}>
          <p className="row wrap movie-meta"><State s={p.status} /><span className="muted sm mono">{Math.round(p.progress)}% · {span(p.elapsedMs)} · {cost(p.cost)}</span></p>
          {p.error && <div style={{ marginBottom: 17 }}><Banner tone="bad" title="Production stopped" sub={p.error}>{tab !== 'tasks' && <Btn to={`/movies/${id}/tasks`}>See failed tasks</Btn>}</Banner></div>}
          <Tabs items={Object.entries(TABS).map(([k, [l]]) => [`/movies/${id}/${k}`, k === 'overview' && waiting ? `${l} (${waiting})` : l, k === tab])} />
          <Tab key={id} d={d} p={p} />
        </Page>
      );
    }}</Load>
  );
}
