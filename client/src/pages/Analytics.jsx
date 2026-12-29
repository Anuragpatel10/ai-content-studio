import { Navigate, useParams, useSearchParams } from 'react-router';
import { keepPreviousData } from '@tanstack/react-query';
import { DAYS, num, short, useAct, useGet, when } from '../api.js';
import { Banner, Btn, Load, Page, Select, Tabs, Text } from '../ui.jsx';

const TABS = { overview: 'Overview', videos: 'Latest videos' };
const day = (d) => new Date(`${d}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const date = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const n = (c, w) => `${num(c)} ${w}${c === 1 ? '' : 's'}`;

function Bars({ data, label, h = 110 }) {
  const max = Math.max(1, ...data.map(([, v]) => v));
  return <div className="bars" style={{ '--h': `${h}px` }} role="img" aria-label={`${label}: ${data.map(([k, v]) => `${k} ${num(v)}`).join(', ')}`}>{data.map(([k, v]) => <div key={k} className={v === max ? 'max' : ''} title={`${k} · ${num(v)}`}><i style={{ height: `calc((100% - 18px) * ${Math.max(0, v) / max})` }} /><span className="mono">{k}</span></div>)}</div>;
}

const Row = ({ v }) => (
  <div className="row" key={v._id}>
    <div className="art" style={{ width: 80, height: 45, flex: 'none' }}>{v.thumb && <img src={v.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" />}</div>
    <Text title={v.title} sub={[v.channel.name, date(v.publishedAt), n(v.views, 'view'), v.likes != null && n(v.likes, 'like')].filter(Boolean).join(' · ')} />
    <a className="btn link" href={v.url} target="_blank" rel="noreferrer" aria-label={`Watch ${v.title} on YouTube`}>Watch</a>
  </div>
);

const NotLinked = ({ any }) => (
  <Banner tone="warn" title="No YouTube channel linked" sub="Link a channel by its handle to see the real public views of its latest videos.">
    <Btn kind="primary" to={any ? '/channels?show=needs' : '/channels?add'}>{any ? 'Choose a channel' : 'Add a channel'}</Btn>
  </Banner>
);

function Overview({ a }) {
  const t = a.totals;
  const best = a.best[0];
  const last = a.gained.at(-1);
  const list = n(t.videos, 'video');
  return (
    <>
      <div className="grid two-up" style={{ '--n': 4 }}>{[
        ['Views', short(t.views), `On these ${list}, so far`], ['Typical video', short(t.median), 'Median views'],
        ['Likes', t.likes === null ? '—' : short(t.likes), t.likes === null ? 'Not public' : `On these ${list}`],
        ['Gained', last ? `${last.views >= 0 ? '+' : ''}${short(last.views)}` : '—', last ? `Views since ${day(last.from)}` : 'Shown after a second daily check'],
      ].map(([k, v, s]) => <div className="card stat" key={k}><p className="eyebrow" style={{ color: 'var(--muted)' }}>{k}</p><strong>{v}</strong><small>{s}</small></div>)}</div>
      <div className="split">
        <section className="card stack" style={{ gap: 12 }}><h2>Views gained between checks</h2>
          {a.gained.length > 1 ? <><Bars label="Views gained" data={a.gained.slice(-7).map((g) => [day(g.to), g.views])} /><hr className="rule" /><p className="muted sm">The studio checks once a day while it is running. Each bar counts the views since the check before.</p></>
            : last ? <p className="muted">{n(last.views, 'view')} between {day(last.from)} and {day(last.to)}. A chart appears after one more daily check.</p>
              : <p className="muted">The studio keeps today’s view counts and compares them with the next day’s. Come back tomorrow for the first bar.</p>}
        </section>
        <section className="card stack" style={{ gap: 12 }}><h2>Videos posted by weekday</h2><Bars label="Videos posted by weekday" data={a.weekdays.map((v, i) => [DAYS[i].slice(0, 3), v])} /><hr className="rule" /><p className="muted sm">When these {list} went public, in this computer’s time zone.</p></section>
      </div>
      <section className="card"><h2 style={{ marginBottom: 10 }}>Most viewed of these</h2><div className="list">{a.best.map((v) => <Row key={v._id} v={v} />)}</div>{best && t.median > 0 && best.views > t.median && <p className="muted sm" style={{ marginTop: 10 }}>The top one has {Math.round((best.views / t.median) * 10) / 10}× the views of a typical video here.</p>}</section>
    </>
  );
}

function Numbers({ tab }) {
  const [params, setParams] = useSearchParams();
  const channel = params.get('channel') ?? '';
  const q = useGet(`/analytics?channel=${channel}`, { placeholderData: keepPreviousData });
  const all = useGet('/channels');
  const [act, busy] = useAct();
  const check = async () => { for (const c of q.data.channels.filter((x) => !channel || x._id === channel)) if (!(await act(`/channels/${c._id}/sync`))) return; };
  return <Load q={q}>{(a) => {
    if (!a.channels.length) return <NotLinked any={!!all.data?.length} />;
    if (!a.connected) return <Banner tone="warn" title="This channel is not linked" sub="Choose a linked channel, or link this one first."><Btn to="/analytics">All linked channels</Btn></Banner>;
    return (
      <div className="stack">
        {a.errors.map((e) => <Banner key={e.channel} tone="warn" title={`${e.channel} could not be checked`} sub={`${e.error} Older numbers are shown.`} />)}
        <div className="row wrap">
          <Select className="btn" aria-label="Channel" value={channel} onChange={(v) => setParams(v ? { channel: v } : {}, { replace: true })} options={[['', 'All linked channels'], ...a.channels.map((c) => [c._id, c.name])]} />
          <Btn disabled={busy} onClick={check}>{busy ? 'Checking…' : 'Check now'}</Btn>
          <span className="muted sm">Public numbers from YouTube{a.checkedAt && ` · checked ${when(a.checkedAt, true).toLowerCase()}`} · latest 15 public videos per channel</span>
        </div>
        {!a.videos.length ? <Banner tone="wait" title="No public videos yet" sub="Numbers appear here after the first public video." />
          : tab === 'videos' ? <section className="card"><h2 style={{ marginBottom: 10 }}>Latest public videos</h2><div className="list">{a.videos.map((v) => <Row key={v._id} v={v} />)}</div></section>
            : <Overview a={a} />}
        <section className="card row wrap"><Text title="Watch time, retention, subscribers and comments" sub="YouTube shows these only to you, after you sign in." /><a className="btn" href="https://studio.youtube.com/" target="_blank" rel="noreferrer">Open YouTube Studio</a></section>
      </div>
    );
  }}</Load>;
}

export default function Analytics() {
  const { tab = 'overview' } = useParams();
  const [params] = useSearchParams();
  const at = params.get('channel') ? `?channel=${params.get('channel')}` : '';
  if (!TABS[tab]) return <Navigate to={`/analytics${at}`} replace />;
  return (
    <Page crumb="Analytics" eyebrow="Grow / Performance" title="Analytics" sub="Real public numbers for the channels you linked.">
      <Tabs items={Object.entries(TABS).map(([k, l]) => [`/analytics${k === 'overview' ? '' : `/${k}`}${at}`, l, k === tab])} />
      <Numbers tab={tab} />
    </Page>
  );
}
