import { useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import { ChartColumn, Lightbulb, TrendingUp, CalendarDays } from 'lucide-react';
import { DAYS, api, num, short, useAct, useGet, when } from '../api.js';
import WhatWorks from './WhatWorks.jsx';
import { Banner, Bar, Btn, Empty, Field, Input, Load, Page, Select, Tabs, Text, Thumb, toast } from '../ui.jsx';

const TABS = { overview: 'Overview', videos: 'Videos', 'what-works': 'What works' };
const DAY = 864e5;
const day = (d) => new Date(`${d}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const date = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const n = (c, w) => `${num(c)} ${w}${c === 1 ? '' : 's'}`;
const plus = (v, f = num) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${f(Math.abs(v))}`;
const age = (d) => Math.max(0, Math.floor((Date.now() - new Date(d)) / DAY));
const ago = (d) => (age(d) === 0 ? 'today' : `${n(age(d), 'day')} ago`);
const moreLink = (v) => `/ideas?${new URLSearchParams({ about: `Topics like my video “${v.title}”, but new`.slice(0, 200), channel: v.channel._id })}`;

/** Columns with a value on the highest and the last one, or on `all`; pointing at a column shows its own. `data`: [label, value, longer label]. */
function Bars({ data, label, h = 150, all }) {
  const max = Math.max(1, ...data.map(([, v]) => v));
  const top = data.findIndex(([, v]) => v === max);
  const every = Math.ceil(data.length / 7);
  return (
    <div className={`bars tips ${data.length > 12 ? 'many' : ''}`} style={{ '--h': `${h}px` }} role="img" aria-label={`${label}: ${data.map(([k, v, long]) => `${long ?? k} ${num(v)}`).join(', ')}`}>
      {data.map(([k, v, long], i) => (
        <div key={k} className={`${v === max ? 'max' : ''} ${i >= data.length / 2 ? 'far' : ''}`} data-tip={`${long ?? k} · ${num(v)}`}>
          {v > 0 && (all || i === top || (i === data.length - 1 && data.length - top > 3)) && <b>{short(v)}</b>}
          <i style={{ height: `calc((100% - var(--top)) * ${Math.max(0, v) / max})` }} /><span className="mono">{(data.length - 1 - i) % every === 0 ? k : ''}</span>
        </div>
      ))}
    </div>
  );
}

function Row({ v, max, many }) {
  return (
    <div className="yt-row">
      <a href={v.url} target="_blank" rel="noreferrer" tabIndex={-1} aria-hidden><Thumb art={v.thumb} label={v.title} size="100%" /></a>
      <div>
        <h3>{v.title}</h3>
        <p className="muted sm">{[n(v.views, 'view'), v.gained && `${plus(v.gained.views)} since ${day(v.gained.from)}`, v.likes != null && n(v.likes, 'like'), v.times >= 1.5 && `${v.times}× the usual`].filter(Boolean).join(' · ')}</p>
        <p className="muted sm">{[many && v.channel.name, `Public since ${date(v.publishedAt)}`].filter(Boolean).join(' · ')}</p>
        <Bar v={(v.views / max) * 100} h={6} label={`Views of ${v.title} compared with the most viewed`} />
      </div>
      <div className="acts"><Btn kind="link" to={moreLink(v)}>More like this</Btn>{v.studio && <Btn kind="link" to={`/videos/${v.studio}/preview`}>Open in studio</Btn>}<a className="btn link" href={v.url} target="_blank" rel="noreferrer" aria-label={`Watch ${v.title} on YouTube`}>Watch</a></div>
    </div>
  );
}

/** Link a channel without leaving the page. */
function LinkHere({ all, chosen }) {
  const free = all.filter((c) => !c.connected);
  const [id, setId] = useState(chosen ?? free[0]?._id);
  const c = free.find((x) => x._id === id) ?? free[0];
  const [url, setUrl] = useState(c?.handle ?? '');
  const [act, busy] = useAct();
  if (!all.length) return <Empty icon={ChartColumn} title="Add a channel first" sub="Then link it to YouTube to see its real public views here."><Btn kind="primary" to="/channels?add">Add a channel</Btn></Empty>;
  if (!c) return null;
  const made = [['Videos', c.videos, 'Made in the studio', ''], ['To review', c.review, 'Watch and approve', '&status=review'], ['Ready', c.ready, 'To put on YouTube', '&status=ready'], ['Published', c.published, 'Marked in the studio', '&status=published']];
  return (
    <div className="stack">
      <section className="card stack" style={{ gap: 14 }}>
        <Text title={`Link ${free.length > 1 ? 'a channel' : c.name} to YouTube`} sub="The studio then shows its real public views here and checks them again every few hours." />
        <form className="row wrap" style={{ alignItems: 'flex-end' }} onSubmit={(e) => { e.preventDefault(); act(`/channels/${c._id}/youtube`, { body: { url: url.trim() } }, 'Channel linked'); }}>
          {free.length > 1 && <Field label="Channel"><Select value={c._id} onChange={(v) => { setId(v); setUrl(free.find((x) => x._id === v).handle ?? ''); }} options={free.map((x) => [x._id, x.name])} /></Field>}
          <div className="grow" style={{ minWidth: 220 }}><Field label="YouTube handle or address"><Input value={url} onChange={setUrl} required maxLength={200} placeholder="@yourchannel" /></Field></div>
          <Btn kind="primary" type="submit" style={{ minHeight: 41 }} disabled={busy || !url.trim()}>{busy ? 'Looking…' : 'Link channel'}</Btn>
        </form>
        <p className="note">No sign-in and no password. The studio reads only what everyone can see: the latest 15 public videos, with their views and likes. It cannot change anything on YouTube.</p>
      </section>
      <section className="card"><h2 style={{ marginBottom: 10 }}>What you will see here</h2>
        <div className="list last">{[[TrendingUp, 'Which videos do best', 'Each video compared with what is usual for your channel, from five public videos on.'], [ChartColumn, 'How many views you gain', 'The first number comes after a second daily check.'], [CalendarDays, 'How often you post', 'The days your videos went public, and how long ago the last one was.']].map(([I, t, s]) => <div className="row" key={t}><span className="icon-box" style={{ color: 'var(--sec)' }}><I size={17} /></span><Text title={t} sub={s} /></div>)}</div>
      </section>
      <section className="stack tight"><h2>{c.name} in the studio</h2>
        <div className="grid two-up" style={{ '--n': 4 }}>{made.map(([k, v, s, q]) => <Link key={k} className="card stat" to={`/videos?channel=${c._id}${q}`}><p className="eyebrow" style={{ color: 'var(--muted)' }}>{k}</p><strong>{v}</strong><small>{s}</small></Link>)}</div>
      </section>
    </div>
  );
}

/** Plain sentences about the numbers, each with something to do. Nothing is said without enough videos. */
function findings(a, channel) {
  const out = [];
  const best = a.videos.filter((v) => v.times >= 1.5).sort((x, y) => y.times - x.times)[0];
  if (best) out.push({ icon: TrendingUp, title: `“${best.title}” has ${best.times}× the usual views`, sub: `${n(best.views, 'view')}. Try another video on a similar topic.`, to: moreLink(best), label: 'Get similar ideas' });
  const rising = a.videos.filter((v) => v.gained?.views > 0).sort((x, y) => y.gained.views - x.gained.views)[0];
  if (rising && rising !== best && a.videos.length > 1) out.push({ icon: ChartColumn, title: `“${rising.title}” is gaining the most now`, sub: `${plus(rising.gained.views)} views since ${day(rising.gained.from)}.`, to: moreLink(rising), label: 'Get similar ideas' });
  for (const c of a.perChannel.filter((x) => x.lastAt && age(x.lastAt) >= 7)) out.push({ icon: CalendarDays, title: `${c.name} has no new video for ${n(age(c.lastAt), 'day')}`, sub: 'Plan the next ones, so the channel stays active.', to: `/launch-plan?channel=${c._id}`, label: 'Open launch plan' });
  const few = a.perChannel.filter((c) => c.videos < a.enough);
  if (few.length && (channel || a.perChannel.length === 1)) out.push({ icon: Lightbulb, title: `${few[0].videos} of ${a.enough} public videos so far`, sub: 'With five, the studio can say which ones do better than usual.', to: `/videos/new?channel=${few[0]._id}`, label: 'New video' });
  return out.slice(0, 4);
}

function Gained({ a }) {
  const [span, setSpan] = useState(7);
  const last = a.gained.at(-1);
  const list = a.gained.slice(-span);
  const total = list.reduce((s, g) => s + g.views, 0);
  const long = (g) => `${day(g.from)} to ${day(g.to)}`;
  return (
    <section className="card stack" style={{ gap: 12 }}>
      <div className="row between"><h2>Views gained</h2>{a.gained.length > 7 && <Select className="btn" aria-label="How many checks to show" value={span} onChange={(v) => setSpan(Number(v))} options={[[7, 'Last 7 checks'], [31, 'Last 30 days']]} />}</div>
      {a.gained.length > 1 ? <>
        <Bars label="Views gained" data={list.map((g) => [day(g.to), g.views, long(g)])} />
        <p className="muted sm">{plus(total)} views from {day(list[0].from)} to {day(last.to)}. Each column counts the views since the daily check before it.{list.some((g) => g.views < 0) && ' An empty column can mean that YouTube took views away, which it does after its own checks.'}</p>
        <details><summary>Show as a table</summary><table className="table"><thead><tr><th>Between checks</th><th className="n">Views gained</th></tr></thead><tbody>{[...list].reverse().map((g) => <tr key={g.to}><td>{long(g)}</td><td className="n">{plus(g.views)}</td></tr>)}</tbody></table></details>
      </> : last ? <p className="muted">{plus(last.views)} views from {long(last)}. A chart appears after one more daily check.</p>
        : <p className="muted">The studio keeps today’s view counts and compares them with the next day’s. Come back tomorrow for the first number.</p>}
    </section>
  );
}

function Posting({ a }) {
  const dates = a.videos.map((v) => +new Date(v.publishedAt));
  const gap = dates.length > 2 ? Math.round((dates[0] - dates.at(-1)) / DAY / (dates.length - 1)) : null;
  return (
    <section className="card stack" style={{ gap: 12 }}><h2>Days you post</h2>
      <Bars all label="Videos posted by weekday" data={a.weekdays.map((v, i) => [DAYS[i].slice(0, 3), v, DAYS[i]])} />
      <p className="muted sm">The last video went public {ago(a.videos[0].publishedAt)}.{gap !== null && ` You post ${gap <= 1 ? 'about every day' : `about every ${gap} days`}.`} Days are in this computer’s time zone.</p>
    </section>
  );
}

function Overview({ a, channel, at }) {
  const t = a.totals;
  const last = a.gained.at(-1);
  const list = n(t.videos, 'video');
  const liked = a.videos.filter((v) => v.likes != null);
  const seen = liked.reduce((s, v) => s + v.views, 0);
  const todo = findings(a, channel);
  const max = Math.max(1, a.best[0]?.views);
  const many = a.perChannel.length > 1;
  return (
    <>
      <div className="grid two-up" style={{ '--n': 4 }}>{[
        ['Views', short(t.views), `Latest ${list}, so far`],
        ['Gained', last ? plus(last.views, short) : '—', last ? `Views since ${day(last.from)}` : 'After a second daily check'],
        t.videos < 3 ? ['Usual views', '—', 'After three public videos'] : ['Usual views', short(t.median), 'Half of the videos have more'],
        ['Likes', t.likes === null ? '—' : short(t.likes), t.likes === null ? 'Not public' : seen ? `${Math.round((t.likes / seen) * 1000) / 10} for every 100 views` : `Latest ${list}`],
      ].map(([k, v, s]) => <div className="card stat" key={k}><p className="eyebrow" style={{ color: 'var(--muted)' }}>{k}</p><strong>{v}</strong><small>{s}</small></div>)}</div>
      {todo.length > 0 && <section className="card"><h2 style={{ marginBottom: 10 }}>What stands out</h2><div className="list last">{todo.map((f) => <div className="row wrap ep" key={f.title}><span className="icon-box" style={{ color: 'var(--sec)' }}><f.icon size={17} /></span><Text title={f.title} sub={f.sub} /><Btn to={f.to}>{f.label}</Btn></div>)}</div></section>}
      <div className="split collapse"><Gained a={a} /><Posting a={a} /></div>
      {many && <section className="card"><h2 style={{ marginBottom: 6 }}>Your channels</h2><div className="scroll"><table className="table"><thead><tr><th>Channel</th><th className="n wide">Videos</th><th className="n">Views</th><th className="n wide">Usual views</th><th className="n">Gained</th><th className="n">Last video</th></tr></thead>
        <tbody>{[...a.perChannel].sort((x, y) => y.views - x.views).map((c) => <tr key={c._id}><td><Btn kind="link" to={`/analytics?channel=${c._id}`}>{c.name}</Btn></td><td className="n wide">{c.videos}</td><td className="n">{num(c.views)}</td><td className="n wide">{num(c.median)}</td><td className="n">{c.gained ? plus(c.gained.views) : '—'}</td><td className="n">{c.lastAt ? ago(c.lastAt) : '—'}</td></tr>)}</tbody></table></div></section>}
      <section className="card"><div className="row between" style={{ marginBottom: 10 }}><h2>Most viewed</h2>{t.videos > a.best.length && <Btn kind="link" to={`/analytics/videos${at}`}>All {list}</Btn>}</div>
        <div className="list last">{a.best.map((v) => <Row key={v._id} v={v} max={max} many={many} />)}</div>
        <p className="muted sm" style={{ marginTop: 10 }}>Older videos have had more time to collect views.</p>
      </section>
    </>
  );
}

const SORTS = {
  new: ['Newest first', (x, y) => new Date(y.publishedAt) - new Date(x.publishedAt)],
  views: ['Most views', (x, y) => y.views - x.views],
  gained: ['Gaining the most now', (x, y) => (y.gained?.views ?? -Infinity) - (x.gained?.views ?? -Infinity) || y.views - x.views],
  likes: ['Most likes', (x, y) => (y.likes ?? -1) - (x.likes ?? -1)],
};
function VideoList({ a }) {
  const [sort, setSort] = useState('new');
  const max = Math.max(1, ...a.videos.map((v) => v.views));
  return (
    <section className="card"><div className="row between wrap" style={{ marginBottom: 12 }}><h2>Latest {n(a.videos.length, 'public video')}</h2><Select className="btn" aria-label="Order" value={sort} onChange={setSort} options={Object.entries(SORTS).map(([k, [l]]) => [k, l])} /></div>
      <div className="list last">{[...a.videos].sort(SORTS[sort][1]).map((v) => <Row key={v._id} v={v} max={max} many={a.perChannel.length > 1} />)}</div>
    </section>
  );
}

function Numbers({ tab, at }) {
  const [params, setParams] = useSearchParams();
  const channel = params.get('channel') ?? '';
  const q = useGet(`/analytics?channel=${channel}`, { placeholderData: keepPreviousData });
  const all = useGet('/channels');
  const client = useQueryClient();
  const [checking, setChecking] = useState(false);
  // One channel that cannot be checked must not stop the others.
  const check = async () => {
    setChecking(true);
    const list = q.data.channels.filter((x) => !channel || x._id === channel);
    let good = 0;
    for (const c of list) try { await api(`/channels/${c._id}/sync`, { method: 'POST' }); good++; } catch (e) { toast(`${c.name}: ${e.message}`, true); }
    await client.invalidateQueries();
    if (good) toast(good === list.length ? 'Numbers updated' : `${good} of ${list.length} channels updated`);
    setChecking(false);
  };
  return <Load q={q}>{(a) => {
    if (!a.connected) return <Load q={all}>{(list) => (list.some((c) => c._id === channel && !c.connected) || !a.channels.length ? <LinkHere key={channel} all={list} chosen={channel || undefined} /> : <Banner tone="warn" title="This channel is not here any more" sub="Choose one of the linked channels."><Btn to="/analytics">All linked channels</Btn></Banner>)}</Load>;
    return (
      <div className="stack">
        {a.errors.map((e) => <Banner key={e.channel} tone="warn" title={`${e.channel} could not be checked`} sub={`${e.error} Older numbers are shown.`} />)}
        <div className="row wrap">
          {a.channels.length > 1 && <Select className="btn" aria-label="Channel" value={channel} onChange={(v) => setParams(v ? { channel: v } : {}, { replace: true })} options={[['', 'All linked channels'], ...a.channels.map((c) => [c._id, c.name])]} />}
          <Btn disabled={checking} onClick={check}>{checking ? 'Checking…' : 'Check now'}</Btn>
          <span className="muted sm">{a.channels.length === 1 && `${a.channels[0].name} · `}{a.checkedAt ? `Checked ${when(a.checkedAt, true).toLowerCase()}` : 'Not checked yet'} · latest 15 public videos{a.perChannel.length > 1 && ' of each channel'}</span>
        </div>
        {!a.videos.length ? <Empty icon={ChartColumn} title="No public videos yet" sub="Numbers appear here after the first public video. Private and unlisted videos are not counted."><Btn kind="primary" to={`/videos?status=ready${channel && `&channel=${channel}`}`}>Videos ready to publish</Btn></Empty>
          : tab === 'videos' ? <VideoList a={a} /> : tab === 'what-works' ? <WhatWorks channel={channel} /> : <Overview a={a} channel={channel} at={at} />}
        <section className="card row wrap"><Text title="Watch time, subscribers and comments" sub="YouTube shows these only to you, after you sign in." /><a className="btn" href="https://studio.youtube.com/" target="_blank" rel="noreferrer">Open YouTube Studio</a></section>
      </div>
    );
  }}</Load>;
}

export default function Analytics() {
  const { tab = 'overview' } = useParams();
  const [params] = useSearchParams();
  const at = params.get('channel') ? `?channel=${params.get('channel')}` : '';
  const linked = useGet('/channels').data?.some((c) => c.connected);
  if (!TABS[tab]) return <Navigate to={`/analytics${at}`} replace />;
  return (
    <Page crumb="Analytics" eyebrow="Grow / Performance" title="Analytics" sub="How your public videos are doing on YouTube, and what to make next.">
      {linked && <Tabs items={Object.entries(TABS).map(([k, l]) => [`/analytics${k === 'overview' ? '' : `/${k}`}${at}`, l, k === tab])} />}
      <Numbers tab={tab} at={at} />
    </Page>
  );
}
