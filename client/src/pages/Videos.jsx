import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { keepPreviousData } from '@tanstack/react-query';
import { Clapperboard, Moon, RefreshCw, Search, Trash2 } from 'lucide-react';
import { fmt, left, num, useAct, useGet, videoLink, when } from '../api.js';
import { RegenerateVideo, VersionTag } from '../Versions.jsx';
import { Art, Badge, Bar, Btn, Confirm, Empty, Field, Input, Load, Modal, NeedChannel, Page, Select, Tabs, Thumb } from '../ui.jsx';

function JoinShorts({ onClose }) {
  const q = useGet('/videos?format=short');
  const [ids, setIds] = useState([]);
  const [title, setTitle] = useState('');
  const [act, busy] = useAct();
  const go = useNavigate();
  const join = async () => { const v = await act('/videos/join', { body: { ids, title } }, 'Shorts joined'); if (v) go(`/videos/${v._id}/script`); };
  return (
    <Modal title="Join Shorts" onClose={onClose}>
      <p className="muted">Pick Shorts in the order they should play. The scenes become one landscape video.</p>
      <Load q={q}>{({ items }) => (
        <div className="stack tight">{items.map((v) => {
          const n = ids.indexOf(v._id);
          return <button type="button" key={v._id} className={`opt ${n >= 0 ? 'on' : ''}`} aria-pressed={n >= 0} onClick={() => setIds(n >= 0 ? ids.filter((x) => x !== v._id) : [...ids, v._id])}><Thumb art={v.art} label={v.title} /><span className="grow">{v.title}</span>{n >= 0 && <span className="mono" style={{ padding: 8 }}>{n + 1}</span>}</button>;
        })}</div>
      )}</Load>
      <Field label="Title"><Input value={title} onChange={setTitle} maxLength={100} placeholder="Name the new video" /></Field>
      <div><Btn kind="primary" disabled={ids.length < 2 || busy} onClick={join}>Join {ids.length > 1 ? `${ids.length} Shorts` : 'Shorts'}</Btn></div>
    </Modal>
  );
}

/** Where a video stands in plain words, and the one thing to do with it: [text, button, address or action]. */
function stand(v) {
  const at = (tab) => `/videos/${v._id}/${tab}`;
  const j = v.job;
  if (v.status === 'writing') return ['The AI is writing the script.', 'See progress', at('writing')];
  if (v.status === 'working') return [!j ? 'Starting.' : j.hold ? `Paused. ${j.hold}.` : j.status === 'waiting' ? 'Waiting until the video before it is done.' : `${{ Voice: 'Recording the voices', Visuals: 'Drawing the pictures', Render: 'Putting the video together' }[j.phase]}${j.left > 0 ? `, about ${left(j.left)} left` : ''}.`, 'See progress', at('producing')];
  if (v.status === 'failed') return [v.error?.detail || v.error?.title || 'A step stopped.', 'Try again', v.stage ? 'produce' : 'write'];
  if (j?.overnight) return ['In the night queue.', 'Open the queue', '/overnight'];
  if (v.status === 'draft') return v.stage >= 2 ? ['Read the script, then produce the video.', 'Read the script', at('script')] : ['There is no script yet.', 'Write the script', 'write'];
  if (v.changed) return ['Changed after it was made. Produce it again.', 'See the changes', at('script')];
  if (v.status === 'review') return ['Watch it to the end, then upload it.', 'Watch', at('youtube')];
  if (v.status === 'ready') return ['You approved it. Put it on YouTube.', 'Upload', at('youtube')];
  return [v.youtube?.id && v.views ? `${num(v.views)} ${v.views === 1 ? 'view' : 'views'} on YouTube.` : `On YouTube since ${when(v.publishedAt).toLowerCase()}.`, 'Open', at('preview')];
}

function Card({ v, onDelete, onAgain }) {
  const [act, busy] = useAct();
  const [text, label, to] = stand(v);
  const link = to.startsWith('/');
  const run = v.job?.status === 'running';
  const idle = !v.job && !['writing', 'working'].includes(v.status);
  const again = v.status === 'draft' || v.changed;
  return (
    <article className="card vitem">
      <Link to={videoLink(v)} aria-hidden tabIndex={-1}><Art art={v.art} label={v.title} ratio="16/9" dur={v.durationSec} /></Link>
      <div className="row" style={{ gap: 7 }}><Badge s={v.status === 'working' && v.job?.status === 'waiting' ? 'waiting' : v.status} /><VersionTag n={v.version} /><span className="muted sm">{fmt(v.format)}</span></div>
      <h3 className="two-lines"><Link to={videoLink(v)} title={v.title}>{v.title}</Link></h3>
      <p className="muted sm">{v.channel?.name} · {when(v.touchedAt)}</p>
      <p className={v.status === 'failed' ? 'err sm what' : 'sm what'}>{text}</p>
      {run && <Bar v={v.job.pct} label={`Progress of ${v.title}`} />}
      <div className="row acts">
        {link ? <Btn to={to}>{label}</Btn> : <Btn disabled={busy} onClick={() => act(`/videos/${v._id}/${to}`, { body: {} }, to === 'write' ? 'Writing the script' : 'Trying again')}>{label}</Btn>}
        {idle && again && v.stage >= 2 && <Btn kind="link" disabled={busy} title="Make it in the night" onClick={() => act(`/videos/${v._id}/produce`, { body: { overnight: true } }, 'Added to the night queue')}><Moon size={15} />Tonight</Btn>}
        {idle && v.stage >= 2 && <Btn kind="link" className="bin" aria-label={`Regenerate ${v.title}`} title="Regenerate as a new version" onClick={() => onAgain(v)}><RefreshCw size={15} /></Btn>}
        <Btn kind="link" className="bin" style={idle && v.stage >= 2 ? { marginLeft: 0 } : undefined} aria-label={`Delete ${v.title}`} title="Delete" onClick={() => onDelete(v)}><Trash2 size={15} /></Btn>
      </div>
    </article>
  );
}

const TABS = [['', 'All', ['all']], ['draft', 'Drafts', ['draft']], ['writing,working', 'Being made', ['writing', 'working']], ['review', 'Needs review', ['review']], ['ready', 'Ready', ['ready']], ['published', 'Published', ['published']], ['failed', 'Failed', ['failed']]];
const NONE = { draft: 'No drafts', 'writing,working': 'Nothing is being made', review: 'Nothing to review', ready: 'Nothing is ready to upload', published: 'Nothing is published yet', failed: 'Nothing failed' };
const WHEN = {
  draft: 'A new video waits here until you produce it.', 'writing,working': 'Videos appear here while the studio works on them.',
  review: 'Finished videos come here for you to watch.', ready: 'Videos come here when you approve them on the Overnight page.',
  published: 'After you upload a video, add its YouTube link to move it here.', failed: 'If a step stops, the video comes here with the reason.',
};
const SORTS = [['', 'Last changed'], ['old', 'Oldest first'], ['title', 'Title'], ['long', 'Longest'], ['views', 'Most views']];

export default function Videos() {
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState(params.get('q') ?? '');
  const [join, setJoin] = useState(false);
  const [gone, setGone] = useState(null);
  const [again, setAgain] = useState(null);
  const [act, busy] = useAct();
  const status = params.get('status') ?? '';
  const set = (k, v) => setParams((p) => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });
  useEffect(() => { const id = setTimeout(() => (params.get('q') ?? '') !== text && set('q', text), 250); return () => clearTimeout(id); }, [text]); // eslint-disable-line
  const q = useGet(`/videos?${params}`, { placeholderData: keepPreviousData, refetchInterval: 5000 });
  const channels = useGet('/channels');
  const shorts = useGet('/videos?format=short').data?.items.length ?? 0;
  const filtered = ['q', 'format', 'channel'].some((k) => params.get(k));
  const clear = () => { setText(''); setParams(status ? { status } : {}, { replace: true }); };
  const tabs = (c) => [...TABS, ...(status && !TABS.some(([s]) => s === status) ? [[status, 'Finished', status.split(',')]] : [])]
    .map(([s, label, keys]) => { const n = new URLSearchParams(params); if (s) n.set('status', s); else n.delete('status'); return [`/videos?${n}`, `${label} · ${keys.reduce((sum, k) => sum + (c[k] ?? 0), 0)}`, status === s]; });
  return (
    <Page crumb="Videos" eyebrow="Make / Library" title="Videos" sub="Every video, where it stands and what it needs next." action={shorts > 1 && <Btn onClick={() => setJoin(true)}>Join Shorts</Btn>}>
      <Load q={q}>{({ items, counts: c, total }) => (!total ? (channels.data?.length === 0 ? <NeedChannel /> : <Empty icon={Clapperboard} title="Make your first video" sub="Type a topic, or paste your own script. You read the script before anything is made."><Btn kind="primary" to="/videos/new">New video</Btn><Btn to="/ideas">Find an idea</Btn></Empty>) : (
        <>
          <Tabs items={tabs(c)} />
          <div className="stack">
            <div className="row filters">
              <div className="grow guide-search" style={{ margin: 0 }}><Search size={16} aria-hidden /><Input type="search" aria-label="Search" value={text} onChange={setText} placeholder="Search titles or channels" /></div>
              <Select className="btn" aria-label="Format" value={params.get('format')} onChange={(v) => set('format', v)} options={[['', 'All formats'], ['long', 'Long-form'], ['short', 'Shorts']]} />
              {(channels.data?.length > 1 || params.get('channel')) && <Select className="btn" aria-label="Channel" value={params.get('channel')} onChange={(v) => set('channel', v)} options={[['', 'All channels'], ...(channels.data ?? []).map((x) => [x._id, x.name])]} />}
              <Select className="btn" aria-label="Order" value={params.get('sort')} onChange={(v) => set('sort', v)} options={SORTS} />
              {filtered && <Btn kind="link" onClick={clear}>Clear</Btn>}
            </div>
            {items.length > 0 ? <div className="grid vlist">{items.map((v) => <Card key={v._id} v={v} onDelete={setGone} onAgain={setAgain} />)}</div>
              : filtered ? <Empty icon={Search} title="No videos match" sub="Try another word, or remove the filters."><Btn kind="primary" onClick={clear}>Remove the filters</Btn></Empty>
                : <Empty icon={Clapperboard} title={NONE[status] ?? 'No videos here'} sub={WHEN[status] ?? 'Finished videos come here.'}><Btn to="/videos">All videos</Btn><Btn kind="primary" to="/videos/new">New video</Btn></Empty>}
          </div>
        </>
      ))}</Load>
      {join && <JoinShorts onClose={() => setJoin(false)} />}
      {again && <RegenerateVideo v={again} onClose={() => setAgain(null)} />}
      {gone && <Confirm title="Delete this video?" text={`“${gone.title}”, its script and its finished file will be deleted. This cannot be undone.${gone.job ? ' Work on it stops.' : ''}${gone.youtube?.id ? ' The video on YouTube stays.' : ''}`} yes="Delete video" busy={busy} onClose={() => setGone(null)} onYes={async () => { if (await act(`/videos/${gone._id}`, { method: 'DELETE' }, 'Video deleted')) setGone(null); }} />}
    </Page>
  );
}
