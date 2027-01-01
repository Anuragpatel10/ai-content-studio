import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { fmt, left, mmss, useAct, useGet, when } from '../api.js';
import { Art, Badge, Banner, Bar, Btn, Confirm, Field, Input, Load, Page, Text } from '../ui.jsx';
import Player, { Watch, isFresh } from '../Player.jsx';

const EYE = 'Make / Video workspace';
const VIS = { private: 'Private', date: 'Scheduled', unlisted: 'Unlisted', public: 'Public' };
const YouTube = ({ v, kind = '' }) => v.youtube?.url && <a className={`btn ${kind}`} href={v.youtube.url} target="_blank" rel="noreferrer">Open on YouTube</a>;
export const metaLine = (v) => [v.channel?.name, fmt(v.format), v.format === 'short' ? '9:16' : '16:9', v.durationSec > 0 && mmss(v.durationSec)].filter(Boolean).join('  ·  ');
const play = (v, close) => <Player title={v.title} scenes={v.scenes} art={v.art} durationSec={v.durationSec} format={v.format} captions={v.setup?.captions !== 'Off'} grade={v.setup?.grade} volume={(v.mix?.voice ?? 100) / 100} onClose={close} />;

export function Preview() {
  const { id } = useParams();
  const q = useGet(`/videos/${id}`);
  const [open, setOpen] = useState(false);
  return <Load q={q}>{(v) => {
    const live = v.status === 'published';
    return (
      <Page crumb="Videos / Preview" eyebrow={EYE} title={v.title} sub={metaLine(v)}>
        <div className="stack">
          {live
            ? <Banner title="On YouTube" sub={`Marked as published ${when(v.publishedAt).toLowerCase()}.`}><Btn to="/analytics">View analytics</Btn><YouTube v={v} /></Banner>
            : isFresh(v)
              ? <Banner title="Ready for a final review" sub="Watch the picture, captions and sound before you upload."><Btn kind="primary" to={`/videos/${id}/youtube`}>Upload steps</Btn></Banner>
              : <Banner tone="warn" title={v.changed ? 'Changed since it was made' : 'This video is not made yet'} sub={v.changed ? 'Produce it again to get a video with your changes.' : 'Open the editor to continue.'}><Btn kind="primary" to={`/videos/${id}/script`}>Open editor</Btn></Banner>}
          <div className="split collapse" style={{ '--cols': 'minmax(0, 1fr) 350px' }}>
            <section className="card">
              <Watch v={v} onStoryboard={() => setOpen(true)} />
              <p style={{ fontSize: 20, fontWeight: 600, margin: '10px 0' }}>{v.title}</p>
              <div className="row"><Text title={v.channel?.name} sub={when(v.touchedAt)} /><Badge s={v.status} /></div>
            </section>
            <section className="card stack tight">
              <h2>Video details</h2>
              {[['Title', v.title], ['Description', v.description], ['Category', v.category], ['Visibility', VIS[v.visibility]]].map(([l, x]) => <Field key={l} label={l}><Input value={x ?? ''} readOnly /></Field>)}
              <div className="row"><Btn kind="link" to="/videos">Back to library</Btn><Btn kind="link" to={`/videos/${id}/script`}>Open editor</Btn></div>
            </section>
          </div>
        </div>
        {open && play(v, () => setOpen(false))}
      </Page>
    );
  }}</Load>;
}

const PHASES = [['Voice', 'Record the voices', 'On this computer'], ['Visuals', 'Draw the pictures', 'The AI draws the scenes that have none'], ['Render', 'Put the video together', 'Pictures, voices and captions become one MP4']];
const NOW = { Voice: 'Recording line', Visuals: 'Drawing picture', Render: 'Building scene' };

export function Producing() {
  const { id } = useParams();
  const go = useNavigate();
  const q = useGet(`/videos/${id}`, { refetchInterval: 1500 });
  const [act, busy] = useAct();
  const [stop, setStop] = useState(false);
  const [open, setOpen] = useState(false);
  return <Load q={q}>{(v) => {
    const j = v.job;
    if (j?.kind === 'script') return <Navigate to={`/videos/${id}/writing`} replace />;
    if (!j && !isFresh(v) && !v.error?.title) return <Navigate to={`/videos/${id}/script`} replace />;
    const sub = `${v.title} · ${v.channel?.name}`;
    if (!j && v.error?.title) {
      return (
        <Page art={v.art} crumb="Videos / Producing" eyebrow={EYE} title="The video was not made" sub={sub}>
          <Banner tone="bad" title={v.error.title} sub={v.error.detail}><Btn to={`/videos/${id}/script`}>Open editor</Btn><Btn kind="primary" disabled={busy} onClick={() => act(`/videos/${id}/produce`, { body: {} })}>Try again</Btn></Banner>
        </Page>
      );
    }
    if (!j) {
      return (
        <Page art={v.art} crumb="Videos / Producing" eyebrow={EYE} title="Video finished" sub={sub}>
          <div className="stack">
            <Banner title="Ready to check" sub="Watch it to the end, then upload it to YouTube."><Btn to={`/videos/${id}/script`}>Open editor</Btn><Btn kind="primary" to={`/videos/${id}/youtube`}>Upload steps</Btn></Banner>
            <section className="card"><Watch v={v} onStoryboard={() => setOpen(true)} /></section>
          </div>
          {open && play(v, () => setOpen(false))}
        </Page>
      );
    }
    const waiting = j.status === 'waiting';
    const count = j.scene ? ` ${j.scene} of ${j.scenes}` : '';
    const line = waiting ? 'Waiting' : j.phase ? `${NOW[j.phase] ?? j.phase}${count}` : 'Starting';
    const under = j.hold ? `Paused · ${j.hold}` : waiting ? (j.overnight ? 'Starts in tonight’s window' : j.behind ? `Starts after ${j.behind}` : 'Starting soon') : [j.doing, `${j.pct}% complete`, j.left != null && `about ${left(j.left)} left`].filter(Boolean).join(' · ');
    const step = waiting ? -1 : Math.max(0, PHASES.findIndex(([k]) => k === j.phase));
    const shown = v.scenes[Math.max(0, (j.scene || 1) - 1)]?.art || v.scenes.findLast((s) => s.art)?.art;
    return (
      <Page art={v.art} crumb="Videos / Producing" eyebrow={EYE} title={j.note ? 'Producing changes' : 'Producing video'} sub={sub}>
        <div className="stack">
          {j.hold && <Banner tone="warn" title={waiting ? 'Your video has not started yet' : 'Your video is paused'} sub={`${j.hold}. It goes on by itself when this is over.`}><Btn to="/system/protection">Change the limits</Btn></Banner>}
          <Banner tone="work" title={waiting ? 'Your video is in the queue' : j.note ? `The studio is rebuilding: ${j.note.toLowerCase()}` : 'The studio is making your video'} sub="You can leave this page. Keep this computer awake until it finishes.">
            {waiting && <Btn disabled={busy} onClick={() => act(`/videos/${id}/first`, {}, 'Moved to the front')}>Make this first</Btn>}
            <Btn kind="danger" onClick={() => setStop(true)}>Cancel</Btn>
            <Btn to={`/videos/${id}/script`}>Open editor</Btn>
          </Banner>
          <section className="card stack tight">
            <div className="row"><Text title={line} sub={under} /><Badge s={waiting ? 'waiting' : 'working'} /></div>
            <Bar v={j.pct} />
            {PHASES.map(([k, t, s], i) => <Text key={k} title={`${i < step ? '✓' : `0${i + 1}`} ${t}`} sub={i < step ? 'Done' : i === step ? 'Working on it now' : s} />)}
            {shown && <Art art={shown} ratio={v.format === 'short' ? '9/16' : '16/9'} style={v.format === 'short' ? { width: 180 } : { maxWidth: 520 }} />}
          </section>
        </div>
        {stop && <Confirm title="Stop this job?" text="Your script and settings stay saved. Finished recordings and pictures are kept for next time." yes="Stop job" busy={busy} onClose={() => setStop(false)} onYes={async () => { if (await act(`/videos/${id}/cancel`, {}, 'Job stopped')) go(`/videos/${id}/script`); }} />}
      </Page>
    );
  }}</Load>;
}

export function Writing() {
  const { id } = useParams();
  const q = useGet(`/videos/${id}`, { refetchInterval: 1000 });
  const v = q.data;
  const go = useNavigate();
  const [act, busy] = useAct();
  const done = v && v.status !== 'writing';
  useEffect(() => { if (done) go(`/videos/${id}/script`, { replace: true }); }, [done, id, go]);
  return <Load q={q}>{(d) => {
    const j = d.job ?? {};
    return (
      <Page crumb="Videos / Writing script" eyebrow={EYE} title={d.title} sub={metaLine(d)}>
        <div className="stack">
          <Banner tone="work" title="Writing your first draft" sub={`A scene-by-scene script for ${d.channel?.name}. It opens here when it is done.`}><Btn kind="danger" disabled={busy} onClick={() => act(`/videos/${id}/cancel`, {}, 'Writing stopped')}>Cancel</Btn></Banner>
          <section className="card stack tight">
            <div className="row"><Text title={j.status === 'waiting' ? 'Waiting for another script to finish' : `${d.writer ?? 'The AI'} is writing${j.scenes ? ` ${j.scenes} scenes` : ''}`} sub={j.status === 'waiting' ? 'It starts by itself.' : 'A Short usually takes under a minute. Long videos take a few minutes.'} /><Badge s={j.status === 'waiting' ? 'waiting' : 'working'} /></div>
            {j.status !== 'waiting' && j.pct != null && <Bar v={j.pct} label="Estimated progress" />}
            <Text title="Topic" sub={d.title} />
            {d.note && <Text title="Your note" sub={d.note} />}
          </section>
        </div>
      </Page>
    );
  }}</Load>;
}

export function Uploaded() {
  const { id } = useParams();
  const q = useGet(`/videos/${id}`);
  const [open, setOpen] = useState(false);
  return <Load q={q}>{(v) => {
    if (v.status !== 'published') return <Navigate to={`/videos/${id}/youtube`} replace />;
    return (
      <Page crumb="Videos / Uploaded" eyebrow={EYE} title="Published" sub={`${v.title} · ${v.channel?.name}`}>
        <div className="stack">
          <Banner title="Your video is on YouTube" sub={v.youtube?.title ? `YouTube shows it as “${v.youtube.title}”.` : 'The link is saved with this video.'}><Btn to="/analytics">View analytics</Btn><YouTube v={v} kind="primary" /></Banner>
          <section className="card stack tight">
            <div className="row"><Text title={v.youtube?.url ?? 'No link saved'} sub={`Planned visibility: ${VIS[v.visibility]}${v.visibility === 'date' && v.scheduledAt ? `, ${when(v.scheduledAt, true)}` : ''}. Change it on YouTube.`} /><Badge s="published" /></div>
            <Watch v={v} onStoryboard={() => setOpen(true)} />
            <div><Btn kind="link" to="/videos">Back to Videos</Btn></div>
          </section>
        </div>
        {open && play(v, () => setOpen(false))}
      </Page>
    );
  }}</Load>;
}
