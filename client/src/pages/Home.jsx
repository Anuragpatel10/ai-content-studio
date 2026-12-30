import { useContext, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { CalendarDays, Check, Clapperboard, Lightbulb, Moon, PenLine, TriangleAlert } from 'lucide-react';
import { left, short, useGet, when } from '../api.js';
import { Art, Badge, Bar, Btn, CrumbContext, Input, Load, Text, Thumb, VideoCard } from '../ui.jsx';
import { useSummary } from '../Shell.jsx';

const QUICK = [['/ideas', 'Find an idea', 'Ask the AI for topics', Lightbulb, 'amber'], ['/movies/new', 'Make a film', '3D, explainer or advert', Clapperboard, 'orange'], ['/launch-plan', 'Plan the weeks', 'What comes out when', CalendarDays, 'teal'], ['/overnight', 'Fill the night', 'Videos made while you sleep', Moon, 'indigo']];
const count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const DOING = { Voice: 'Recording the voices', Visuals: 'Drawing the pictures', Render: 'Putting the video together' };

/** Shown until the first video exists. Each step is ticked from real data. */
function Start({ s }) {
  const has = s.channels.all > 0;
  const steps = [
    [has, 'Add your first channel', 'Give it a name, an audience and a short brief for the writer.', '/channels', 'Add a channel'],
    ...(s.engines && !s.engines.ok ? [[false, 'Get the studio ready', s.engines.note || 'One of the engines needs attention.', '/system/engines', 'Open engines']] : []),
    [false, 'Make your first video', 'Type a topic. The AI writes the script, and you check it before anything is made.', '/videos/new', 'New video'],
  ];
  const next = steps.findIndex(([done]) => !done);
  return (
    <>
      <h2 className="sect">Get started</h2>
      <ol className="steps-first">{steps.map(([done, t, sub, to, go], i) => (
        <li key={t} className={`card row wrap ${done ? 'done' : ''}`}><span className="n mono">{done ? <Check size={15} aria-label="Done" /> : i + 1}</span><Text title={t} sub={sub} />{!done && <Btn kind={i === next ? 'primary' : ''} to={to}>{go}</Btn>}</li>
      ))}</ol>
      {has && <><h2 className="sect">No topic yet?</h2><section className="card row wrap"><span className="icon-box" style={{ color: 'var(--amber)' }}><Lightbulb size={16} /></span><Text title="Ask AI for ideas" sub="It reads your channel brief and suggests topics that fit." /><Btn to="/ideas">Open Ideas</Btn></section></>}
    </>
  );
}

/** Start a video from one sentence. The rest is chosen in the form that opens. */
function Ask() {
  const [topic, setTopic] = useState('');
  const go = useNavigate();
  return (
    <form className="ask" onSubmit={(e) => { e.preventDefault(); go(`/videos/new${topic.trim() ? `?${new URLSearchParams({ title: topic.trim() })}` : ''}`); }}>
      <Input aria-label="What is your next video about?" placeholder="What is your next video about?" value={topic} onChange={setTopic} maxLength={100} />
      <Btn kind="primary" type="submit">New video</Btn>
    </form>
  );
}

/** What waits for the user, most urgent first: { key, art or icon, title, sub, to, label }. */
function todos(s, channels, films) {
  const c = s.counts;
  const out = [];
  if (s.hold) out.push({ key: 'hold', bad: true, title: 'Videos are paused', sub: `${s.hold}. Work goes on by itself when this is over.`, to: '/system/protection', label: 'Change the limits' });
  if (s.engines && !s.engines.ok) out.push({ key: 'engine', bad: true, title: s.engines.note, sub: 'Check this before you make a video.', to: '/system', label: 'Open System' });
  if (c.failed) out.push({ key: 'failed', bad: true, title: `${count(c.failed, 'video')} failed`, sub: 'Open a failed video to read why, then try again.', to: '/videos?status=failed', label: 'See why' });
  const FILM = { waiting_for_approval: ['It waits for your approval.', 'Decide'], failed: ['This film stopped with a problem.', 'See why'], paused: ['This film is paused. Open it to see the reason, or to go on.', 'Open'] };
  for (const f of films.filter((x) => FILM[x.status]).slice(0, 3)) out.push({ key: f._id, art: f.art, name: f.title || 'Film', title: f.title || 'Untitled film', sub: FILM[f.status][0], to: `/movies/${f._id}/overview`, label: FILM[f.status][1] });
  const review = s.recent.filter((v) => v.status === 'review').slice(0, 2);
  for (const v of review) out.push({ key: v._id, art: v.art, name: v.title, title: v.title, sub: `Watch it to the end, then upload it to YouTube. ${v.channel?.name ?? ''}`, to: `/videos/${v._id}/youtube`, label: 'Watch' });
  const more = (c.review ?? 0) - review.length;
  if (more > 0) out.push({ key: 'review', icon: PenLine, title: review.length ? `${count(more, 'more video')} to review` : `${count(more, 'video')} to review`, sub: 'Finished, or changed after they were made.', to: '/videos?status=review', label: 'Review' });
  if (c.ready) out.push({ key: 'ready', icon: Check, title: `${count(c.ready, 'video')} ready to upload`, sub: 'You approved them. Put them on YouTube, then paste the link.', to: '/videos?status=ready', label: 'Upload' });
  if (c.draft) out.push({ key: 'draft', icon: PenLine, title: count(c.draft, 'draft'), sub: 'Read the script, then produce the video.', to: '/videos?status=draft', label: 'See drafts' });
  for (const x of channels) {
    if (!x.brief) out.push({ key: `b${x._id}`, art: x.art || x.cover, name: x.name, title: `Write a brief for ${x.name}`, sub: 'Say who watches and what tone you want. The AI reads it for every script.', to: `/channels/${x._id}`, label: 'Write it' });
    else if (!x.connected && x.published) out.push({ key: `y${x._id}`, art: x.art || x.cover, name: x.name, title: `Link ${x.name} to YouTube`, sub: 'Then you can see the views of your videos here.', to: `/analytics?channel=${x._id}`, label: 'Link it' });
  }
  return out;
}

function Next({ s, channels, films }) {
  const all = todos(s, channels, films);
  const [open, setOpen] = useState(false);
  const list = open ? all : all.slice(0, 5);
  return (
    <section className="card"><h2 style={{ marginBottom: 10 }}>What to do next</h2>
      {all.length ? <div className="list last">{list.map(({ key, icon: I = TriangleAlert, ...t }) => (
        <div className="row todo" key={key}>
          {t.name ? <Thumb art={t.art} label={t.name} size={84} /> : <span className="icon-box" style={{ color: `var(--${t.bad ? 'warn' : 'sec'})` }}><I size={17} /></span>}
          <Text title={t.title} sub={t.sub} /><Btn to={t.to}>{t.label}</Btn>
        </div>
      ))}</div> : <div className="row"><span className="icon-box" style={{ color: 'var(--ok)' }}><Check size={17} /></span><Text title="All done" sub="Nothing waits for you. Start a new video, or look for an idea." /><Btn to="/ideas">Find an idea</Btn></div>}
      {!open && all.length > 5 && <Btn kind="link" onClick={() => setOpen(true)}>Show {all.length - 5} more</Btn>}
    </section>
  );
}

function Making({ s, films }) {
  const j = s.job;
  const busy = films.filter((f) => f.status === 'running');
  if (!j && !busy.length) return null;
  return (
    <section className="card stack tight"><h2>Being made now</h2>
      {j && <Link to={`/videos/${j.video._id}/producing`} className="stack tight">
        <Art art={j.video.art} label={j.video.title} ratio="16/9" />
        <Text title={j.video.title} sub={j.hold ? `Paused · ${j.hold}` : [DOING[j.phase], j.scene > 0 && `scene ${j.scene} of ${j.scenes}`].filter(Boolean).join(' · ')} />
        <Bar v={j.pct} />
        <p className="row between mono sm"><span>{j.pct}%</span>{j.left > 0 && !j.hold && <span className="muted">about {left(j.left)} left</span>}</p>
      </Link>}
      {busy.map((f) => <Link to={`/movies/${f._id}/overview`} key={f._id} className="stack tight"><Text title={f.title || 'Untitled film'} sub="AI studio film" /><Bar v={f.progress} /></Link>)}
    </section>
  );
}

function Coming({ channels, night }) {
  const list = channels.filter((c) => c.next).map((c) => ({ ...c.next, channel: c.name })).sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)).slice(0, 4);
  const day = (key) => new Date(`${key}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const waiting = night?.queue?.length ?? 0;
  return (
    <section className="card stack tight"><h2>Coming up</h2>
      {list.length ? <div className="list last">{list.map((x) => <Link className="soon" to={`/videos/${x.video}/script`} key={x.video}><p className="sm" style={{ color: 'var(--link)' }}>{day(x.date)}, {x.time}{channels.length > 1 && ` · ${x.channel}`}</p><h3 className="two-lines">{x.title}</h3></Link>)}</div>
        : <p className="muted sm">No video is planned. <Link className="lnk" to="/launch-plan">Open the launch plan</Link></p>}
      {night && <p className="muted sm row"><Moon size={15} color="var(--indigo)" /><Link to="/overnight">{!night.settings.on ? 'The night queue is off' : waiting ? `${count(waiting, 'video')} in the night queue, ${night.open ? 'working now' : `from ${night.settings.from}`}` : 'The night queue is empty'}</Link></p>}
    </section>
  );
}

const Film = ({ f }) => (
  <Link className="card vcard" to={`/movies/${f._id}/${f.video ? 'video' : 'overview'}`}>
    <Art art={f.art} label={f.title || 'Film'} ratio="1.83" dur={f.video?.sec} />
    <div className="row" style={{ marginTop: 9, gap: 7 }}><Badge s={{ completed: 'saved', failed: 'failed', running: 'working', waiting_for_approval: 'review' }[f.status] ?? 'waiting'}>{{ completed: 'Finished', paused: 'Paused' }[f.status]}</Badge><span className="meta fmt">AI studio</span></div>
    <h3 className="trunc">{f.title || 'Untitled film'}</h3>
    <p className="muted sm">Film &nbsp;·&nbsp; {when(f.updatedAt)}</p>
  </Link>
);

function Dashboard({ s }) {
  const channels = useGet('/channels').data ?? [];
  const night = useGet('/overnight').data;
  // AI studio is a separate part. Home still works when it does not answer.
  const m = useGet('/movies', { retry: false, refetchInterval: 15_000 }).data;
  const films = m?.projects ?? [];
  const c = s.counts;
  const work = [...s.recent.map((v) => ({ at: v.touchedAt, v })), ...films.map((f) => ({ at: f.updatedAt, f }))].sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 4);
  const stats = [['Video', c.all ?? 0, '/videos'], ['Published', c.published ?? 0, '/videos?status=published'], ...(m ? [['Film', films.length, '/movies']] : []), ['Channel', s.channels.all, '/channels']];
  return (
    <div className="stack" style={{ marginTop: 17 }}>
      <div className="split collapse" style={{ '--cols': 'minmax(0, 1fr) 330px' }}>
        <Next s={s} channels={channels} films={films} />
        <div className="stack"><Making s={s} films={films} /><Coming channels={channels} night={night} /></div>
      </div>
      {work.length > 0 && <section className="stack tight">
        <div className="row between wrap"><h2 className="h2">Latest work</h2><div className="row"><Btn kind="link" to="/videos">All videos</Btn>{films.length > 0 && <Btn kind="link" to="/movies">All films</Btn>}</div></div>
        <div className="grid close two-up" style={{ '--n': 4 }}>{work.map(({ v, f }) => (v ? <VideoCard key={v._id} v={v} ratio="1.83" /> : <Film key={f._id} f={f} />))}</div>
      </section>}
      <section className="stack tight"><h2 className="h2">Start something</h2>
        <div className="grid close two-up" style={{ '--n': 4 }}>{QUICK.map(([to, t, sub, I, col]) => <Link key={to} to={to} className="card quick"><span className="row"><span className="icon-box" style={{ color: `var(--${col})` }}><I size={16} /></span><b className="h3" style={{ fontSize: 13 }}>{t}</b></span><small>{sub}</small></Link>)}</div>
      </section>
      <div className="grid close two-up" style={{ '--n': stats.length }}>{stats.map(([k, n, to]) => <Link key={k} to={to} className="card tally"><strong className="mono">{short(n)}</strong><span className="muted">{k}{n !== 1 && k !== 'Published' && 's'}</span></Link>)}</div>
    </div>
  );
}

const hello = (h = new Date().getHours()) => (h < 5 ? 'Hello' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening');

export default function Home() {
  const q = useSummary();
  const setCrumb = useContext(CrumbContext);
  useEffect(() => { setCrumb('Home'); document.title = 'Content Studio'; }, [setCrumb]);
  return (
    <>
      <section className="hero">
        <p className="eyebrow">{hello()} &nbsp;/&nbsp; {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <h1>From a topic to a finished video</h1>
        {q.data?.channels.all > 0 ? <Ask /> : <p className="muted" style={{ fontSize: 14 }}>Write and make Hindi videos on your own computer.</p>}
      </section>
      <Load q={q}>{(s) => (s.counts.all ? <Dashboard s={s} /> : <Start s={s} />)}</Load>
    </>
  );
}
