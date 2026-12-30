import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useBlocker, useNavigate, useParams } from 'react-router';
import { api, useAct, useGet } from '../api.js';
import { Moon, RefreshCw, Trash2 } from 'lucide-react';
import { RegenerateVideo, Versions } from '../Versions.jsx';
import { Banner, Btn, Confirm, Load, Modal, Page, Tabs, toast } from '../ui.jsx';
import { metaLine } from './VideoStates.jsx';
import ScriptTab from './tabs/ScriptTab.jsx';
import SetupTab from './tabs/SetupTab.jsx';
import EditTab from './tabs/EditTab.jsx';
import YouTubeTab from './tabs/YouTubeTab.jsx';
import DubTab from './tabs/DubTab.jsx';
import ActivityTab from './tabs/ActivityTab.jsx';

const TABS = { script: ['Script', ScriptTab], setup: ['Setup', SetupTab], edit: ['Timeline', EditTab], youtube: ['Video & YouTube', YouTubeTab], dub: ['Make copies', DubTab], activity: ['Activity', ActivityTab] };
// Name, and the stage that is current while it runs. A stored stage runs from 0 to 7; 4 is no longer used.
const STEPS = [['Script', 1], ['Voices', 2], ['Pictures', 3], ['Video file', 5], ['On YouTube', 6]];
const KEYS = ['title', 'type', 'format', 'setup', 'mix', 'scenes', 'description', 'tags', 'category', 'visibility', 'scheduledAt', 'audience', 'thumbnails', 'altTitles', 'social', 'art'];
const NAMES = { scenes: 'Scenes', setup: 'Setup', type: 'Video type', format: 'Format', mix: 'Voice volume', title: 'Title', description: 'Description', tags: 'Tags', category: 'Category', visibility: 'Visibility', scheduledAt: 'Publish date', audience: 'Audience', thumbnails: 'Thumbnail', altTitles: 'Other titles', social: 'Captions' };
const slice = (v) => Object.fromEntries(KEYS.map((k) => [k, v[k]]));

/** Unsaved copy of the video with undo and redo, shared by every tab. */
function useDraft(video) {
  const [h, setH] = useState({ past: [], now: null, future: [] });
  const last = useRef({ key: '', at: 0 });
  const now = h.now ?? slice(video);
  const changed = h.now ? KEYS.filter((k) => JSON.stringify(h.now[k]) !== JSON.stringify(video[k])) : [];
  const edit = (patch, key = '') => setH((s) => {
    const cur = s.now ?? slice(video);
    const next = { ...cur, ...(typeof patch === 'function' ? patch(cur) : patch) };
    // Typing in one field counts as a single undo step.
    const t = Date.now();
    const merge = key && key === last.current.key && t - last.current.at < 900 && s.past.length;
    last.current = { key, at: t };
    return { past: merge ? s.past : [...s.past.slice(-99), cur], now: next, future: [] };
  });
  const undo = () => { last.current.key = ''; setH((s) => (s.past.length ? { past: s.past.slice(0, -1), now: s.past.at(-1), future: [s.now, ...s.future] } : s)); };
  const redo = () => { last.current.key = ''; setH((s) => (s.future.length ? { past: [...s.past, s.now], now: s.future[0], future: s.future.slice(1) } : s)); };
  return { d: now, edit, undo, redo, changed, dirty: changed.length > 0, canUndo: h.past.length > 0, canRedo: h.future.length > 0, reset: () => setH({ past: [], now: null, future: [] }) };
}

function Inner({ v, tab, id }) {
  const go = useNavigate();
  const [act, busy] = useAct();
  const draft = useDraft(v);
  const [saved, setSaved] = useState(false);
  const [again, setAgain] = useState(false);
  const [gone, setGone] = useState(false);
  const [scene, setScene] = useState(Math.max(0, (Number(/scene (\d+)/.exec((v.changed && v.changeNote) || '')?.[1]) || 1) - 1)) // open at the scene that changed;
  const { dirty, changed, d } = draft;
  const locked = !!v.job;
  useEffect(() => { if (dirty) setSaved(false); }, [dirty]);

  const blocker = useBlocker(({ nextLocation }) => dirty && !new RegExp(`^/videos/${id}/(${Object.keys(TABS).join('|')})$`).test(nextLocation.pathname));
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [dirty]);

  const save = async () => {
    if (!dirty) return true;
    const out = await act(`/videos/${id}`, { method: 'PATCH', body: Object.fromEntries(changed.map((k) => [k, d[k]])) });
    if (!out) return false;
    draft.reset();
    setSaved(true);
    return true;
  };
  const keys = useRef(null);
  keys.current = save;
  useEffect(() => {
    const down = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); keys.current(); } };
    addEventListener('keydown', down);
    return () => removeEventListener('keydown', down);
  }, []);
  const tonight = async () => { if (await save()) await act(`/videos/${id}/produce`, { body: { overnight: true } }, 'Added to tonight’s queue'); };
  const produce = async () => { if ((await save()) && (await act(`/videos/${id}/produce`, { body: {} }))) setTimeout(() => go(`/videos/${id}/producing`)); };
  const remove = async () => { if (await act(`/videos/${id}`, { method: 'DELETE' }, 'Video deleted')) { draft.reset(); setTimeout(() => go('/videos')); } };
  const write = async () => { if (await act(`/videos/${id}/write`)) go(`/videos/${id}/writing`); };
  const suggest = async (action, s) => { try { return await api(`/videos/${id}/scenes/suggest`, { method: 'POST', body: { action, scene: s } }); } catch (e) { toast(e.message, true); return null; } };

  const draw = async (s) => { try { return await api(`/videos/${id}/scenes/${s._id}/picture`, { method: 'POST' }); } catch (e) { toast(e.message, true); return null; } };

  const Tab = TABS[tab][1];
  const makeBtn = (label) => <><Btn kind="link" disabled={busy || !d.scenes.length} onClick={tonight}><Moon size={15} />Tonight</Btn><Btn kind="primary" disabled={busy || !d.scenes.length} onClick={produce}>{label}</Btn></>;
  const toDraw = d.scenes.filter((s) => !s.art?.startsWith('/uploads/')).length;
  const work = toDraw ? `The studio records the voices and draws ${toDraw} ${toDraw === 1 ? 'picture' : 'pictures'}, about one to two minutes each.` : 'The studio records the voices and makes the video file.';
  let banner;
  if (v.job) banner = <Banner tone="work" title={v.job.kind === 'script' ? 'Writing your script' : v.job.status === 'waiting' && v.job.overnight ? 'In tonight’s queue' : v.job.status === 'waiting' ? 'Waiting in the queue' : 'The studio is making this video'} sub="You can read everything, but not change it until the work ends."><Btn to={`/videos/${id}/${v.job.kind === 'script' ? 'writing' : 'producing'}`}>View progress</Btn></Banner>;
  else if (!v.scenes.length && !d.scenes.length) banner = <Banner tone={v.error?.title ? 'bad' : 'warn'} title={v.error?.title ?? 'No script yet'} sub={v.error?.detail ?? 'Your topic is saved. Write the script to continue.'}><Btn kind="primary" disabled={busy || dirty} onClick={write}>{v.error?.title ? 'Try again' : 'Write script'}</Btn></Banner>;
  else if (saved && !dirty) banner = <Banner title="Changes saved" sub={v.changed ? `${v.changeNote}. Make the video again before you upload it.` : v.stage < 6 ? work : 'The finished video stays as it is.'}>{v.changed ? makeBtn('Produce changes') : v.stage < 6 ? makeBtn('Produce video') : v.status !== 'published' && tab !== 'youtube' && <Btn to={`/videos/${id}/youtube`}>Watch and upload</Btn>}</Banner>;
  else if (v.error?.title) banner = <Banner tone="bad" title={v.error.title} sub={v.error.detail}>{makeBtn('Try again')}</Banner>;
  else if (v.changed) banner = <Banner tone="warn" title="Changed since it was made" sub={`${v.changeNote}. ${work}`}>{makeBtn('Produce changes')}</Banner>;
  else if (v.status === 'published') banner = <Banner title="On YouTube" sub="Changes here do not alter the copy on YouTube.">{v.youtube?.url && <a className="btn" href={v.youtube.url} target="_blank" rel="noreferrer">Open on YouTube</a>}</Banner>;
  else if (v.stage < 6) banner = <Banner tone="work" title="Read the script, then produce the video" sub={work}>{makeBtn('Produce video')}</Banner>;
  else if (!v.output?.file) banner = <Banner tone="warn" title="The video file is missing" sub="Produce the video again to make a new one.">{makeBtn('Produce video')}</Banner>;
  else banner = <Banner title="Your video is ready to watch" sub="Watch it to the end, then upload it to YouTube.">{tab !== 'youtube' && <Btn kind="primary" to={`/videos/${id}/youtube`}>Watch and upload</Btn>}</Banner>;

  const ctx = { v, id, ...draft, act, busy, locked, scene: Math.min(scene, Math.max(0, d.scenes.length - 1)), setScene, suggest, draw, onDelete: () => setGone(true) };
  return (
    <Page action={<div className="row wrap">{v.scenes.length > 0 && <Btn disabled={busy || locked || dirty} title={dirty ? 'Save your changes first' : 'Make a new version and keep this one'} onClick={() => setAgain(true)}><RefreshCw size={15} />Regenerate</Btn>}<Btn kind="danger" disabled={busy} onClick={() => setGone(true)}><Trash2 size={15} />Delete</Btn></div>} art={d.thumbnails?.find((t) => t.art)?.art ?? v.art} crumb={`Videos / ${TABS[tab][0]}`} eyebrow="Make / Video workspace" title={d.title || 'Untitled'} sub={<>{metaLine({ ...v, format: d.format })}{v.series && <>{'  ·  '}<Link className="lnk" to="/series">Episode {v.series.number} of {v.series.name}</Link></>}{v.planned && v.status !== 'published' && <>{'  ·  '}<Link className="lnk" to={`/launch-plan?channel=${v.channel?._id}`}>Planned for {new Date(`${v.planned.date}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}, {v.planned.time}</Link></>}</>}>
      <div className="stack">
        {banner}
        <Versions list={v.versions} id={v._id} to={(x) => `/videos/${x._id}/${x.status === 'published' || x.status === 'review' ? 'youtube' : 'script'}`} />
        {again && <RegenerateVideo v={v} onClose={() => setAgain(false)} />}
        {v.status !== 'published' && <ol className="steps" aria-label="Production steps" style={{ gridTemplateColumns: `repeat(${STEPS.length}, minmax(0, 1fr))` }}>{STEPS.map(([s, at], i) => { const done = at < v.stage; const now = !done && (i === 0 || STEPS[i - 1][1] < v.stage); return <li key={s} className={done ? 'done' : now ? 'now' : ''} aria-current={now ? 'step' : undefined}><i>{done ? '✓' : `0${i + 1}`}</i>{s}{done && <span className="sr"> done</span>}</li>; })}</ol>}
      </div>
      <div style={{ height: 17 }} />
      <Tabs items={Object.entries(TABS).map(([k, [label]]) => [`/videos/${id}/${k}`, label, k === tab])} />
      <div className="stack">
        <Tab {...ctx} />
        {dirty && (
          <section className="card save sticky keep">
            <div className="grow" role="status"><h3>Not saved yet</h3><p className="muted sm">{changed.map((k) => NAMES[k]).filter(Boolean).join(', ')}</p></div>
            <Btn disabled={!draft.canUndo} onClick={draft.undo}>Undo</Btn>
            <Btn kind="primary" title="Ctrl+S" disabled={busy} onClick={save}>Save</Btn>
          </section>
        )}
      </div>
      {gone && <Confirm title="Delete this video?" text={`“${v.title}”, its script and its finished file will be deleted. This cannot be undone.${v.job ? ' Work on it stops.' : ''}${v.youtube?.id ? ' The video on YouTube stays.' : ''}`} yes="Delete video" busy={busy} onYes={remove} onClose={() => setGone(false)} />}
      {blocker.state === 'blocked' && (
        <Modal title="Leave without saving?" onClose={() => blocker.reset()}>
          <p className="muted">You have changes that are not saved yet.</p>
          <div className="row wrap">
            <Btn kind="primary" disabled={busy} onClick={async () => { if (await save()) blocker.proceed(); else blocker.reset(); }}>Save and leave</Btn>
            <Btn kind="danger" onClick={() => blocker.proceed()}>Discard changes</Btn>
            <Btn onClick={() => blocker.reset()}>Stay</Btn>
          </div>
        </Modal>
      )}
    </Page>
  );
}

export default function Workspace() {
  const { id, tab } = useParams();
  const q = useGet(`/videos/${id}`, { refetchInterval: (x) => (x.state.data?.job ? 2000 : false) });
  const known = useMemo(() => tab in TABS, [tab]);
  if (!known) return <Navigate to={`/videos/${id}/script`} replace />;
  return <Load q={q}>{(v) => <Inner key={v._id} v={v} id={id} tab={tab} />}</Load>;
}
