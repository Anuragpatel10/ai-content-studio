import { Link } from 'react-router';
import { Check, Clapperboard, Lightbulb, Moon, Plus, SquarePlay } from 'lucide-react';
import { left, two } from '../api.js';
import { Art, Badge, Bar, Btn, Load, Text, Thumb, VideoCard } from '../ui.jsx';
import { useSummary } from '../Shell.jsx';
import { useContext, useEffect } from 'react';
import { CrumbContext } from '../ui.jsx';

const QUICK = [['/videos/new', 'New video', 'Start with a topic', Plus, 'blue'], ['/ideas', 'Pick an idea', 'See your topics', Lightbulb, 'amber'], ['/movies', 'Make a film', 'Open AI studio', Clapperboard, 'orange'], ['/overnight', 'Fill the night', 'Set up the queue', Moon, 'indigo']];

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

export default function Home() {
  const q = useSummary();
  const setCrumb = useContext(CrumbContext);
  useEffect(() => { setCrumb('Home'); document.title = 'Content Studio'; }, [setCrumb]);
  return (
    <>
      <section className="hero">
        <p className="eyebrow">Creator workspace &nbsp;/&nbsp; Today</p>
        <h1>From a topic to a finished video</h1>
        <p className="muted" style={{ fontSize: 14 }}>Write, make and publish Hindi videos from one place.</p>
      </section>
      <Load q={q}>{(s) => {
        const c = s.counts;
        if (!c.all) return <Start s={s} />;
        const stats = [
          ['Videos', c.all, `Across ${s.channels.all} ${s.channels.all === 1 ? 'channel' : 'channels'}`, 'muted', '/videos'],
          ['Working now', s.job ? 1 : 0, s.job ? `${s.job.phase} in progress` : 'Nothing is running', 'work', s.job ? `/videos/${s.job.video._id}/producing` : '/overnight'],
          ['Needs review', c.review, 'Ready for your eyes', 'warn', '/videos?status=review'],
          ['Ready', c.ready, 'Can be published', 'ok', '/videos?status=ready'],
          ['Published', c.published, 'With a YouTube link', 'muted', '/videos?status=published'],
        ];
        return (
          <>
            <div className="grid stats two-up" style={{ '--n': 5, marginTop: 17 }}>
              {stats.map(([k, n, sub, tone, to]) => <Link key={k} to={to} className="card stat"><p className="eyebrow" style={{ color: `var(--${tone})` }}>{k}</p><strong>{two(n)}</strong><small>{sub}</small></Link>)}
            </div>
            <h2 className="sect">Quick starts</h2>
            <div className="grid close two-up" style={{ '--n': 4 }}>
              {QUICK.map(([to, t, sub, I, col]) => <Link key={to} to={to} className="card quick"><span className="row"><span className="icon-box" style={{ color: `var(--${col})` }}><I size={16} /></span><b className="h3" style={{ fontSize: 13 }}>{t}</b></span><small>{sub}</small></Link>)}
            </div>
            <div className="split collapse" style={{ '--cols': 'minmax(0, 1fr) 310px', marginTop: 17, gap: 16 }}>
              <div className="stack" style={{ gap: 11 }}>
                <div className="row between"><h2 className="h2">Recent videos</h2><Btn kind="link" to="/videos">View all</Btn></div>
                {s.recent.length ? <div className="grid close">{s.recent.map((v) => <VideoCard key={v._id} v={v} ratio="1.83" />)}</div> : <section className="card"><Text title="Your drafts are in the library" sub="Videos show up here once you start making them." /></section>}
                {s.latest && <Link to={`/videos/${s.latest._id}/preview`} className="card row"><Thumb art={s.latest.art} label={s.latest.title} /><Text title="Latest publish" sub={`${s.latest.title} · ${s.latest.channel?.name}`} /><Badge s="published" /></Link>}
              </div>
              <div className="stack tight">
                <section className="card">
                  <div className="row between"><h2>Live</h2><Badge s={s.job ? 'working' : 'waiting'}>{s.job ? undefined : 'Idle'}</Badge></div>
                  {s.job ? (
                    <Link to={`/videos/${s.job.video._id}/producing`}>
                      <div style={{ marginTop: 9 }}><Art art={s.job.video.art} label={s.job.video.title} ratio="16/9" /></div>
                      <p style={{ fontSize: 16, fontWeight: 600, margin: '9px 0 8px' }}>{s.job.video.title}</p>
                      <p className="muted sm" style={{ marginBottom: 9 }}>{s.job.hold ? `Paused · ${s.job.hold}` : `${s.job.phase} · scene ${s.job.scene} of ${s.job.scenes}`}</p>
                      <Bar v={s.job.pct} />
                      <p className="row between mono" style={{ fontSize: 11, marginTop: 9 }}><span style={{ color: 'var(--link)' }}>{s.job.pct}% complete</span><span className="muted">~{left(s.job.left)} left</span></p>
                    </Link>
                  ) : <p className="muted sm" style={{ marginTop: 8 }}>Videos you produce show up here.</p>}
                </section>
                <section className="card">
                  <h2>Needs you</h2>
                  <div className="row" style={{ margin: '6px 0 12px' }}><SquarePlay size={17} color="var(--red)" />
                    {c.review ? <Text title={`${c.review} ${c.review === 1 ? 'video' : 'videos'} to review`} sub="Start with your newest story" /> : <Text title="All caught up" sub="Nothing is waiting for review" />}
                  </div>
                  <Btn kind="link" to={c.review ? '/videos?status=review' : '/videos/new'}>{c.review ? 'Review videos' : 'Start a video'}</Btn>
                </section>
              </div>
            </div>
          </>
        );
      }}</Load>
    </>
  );
}
