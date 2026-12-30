import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Check, SquarePlay } from 'lucide-react';
import { api, mmss, src, when } from '../../api.js';
import { Area, Art, Btn, Field, Input, Select, Text, toast } from '../../ui.jsx';
import Player, { Watch, fileUrl, isFresh } from '../../Player.jsx';

const VIS = [['private', 'Private'], ['date', 'Scheduled'], ['unlisted', 'Unlisted'], ['public', 'Public']];
const CATEGORIES = ['Education', 'Entertainment', 'Film & Animation', 'Music', 'People & Blogs', 'Travel & Events', 'Howto & Style', 'Science & Technology'];
const localDate = (d) => { if (!d) return ''; const x = new Date(d); return new Date(x - x.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };

function Tags({ value, onChange }) {
  const [text, setText] = useState(value.join(' · '));
  const parse = (t) => [...new Set(t.split(/[·,]/).map((x) => x.trim()).filter(Boolean))];
  useEffect(() => { setText((t) => (JSON.stringify(parse(t)) === JSON.stringify(value) ? t : value.join(' · '))); }, [value]);
  return <Input value={text} onChange={(t) => { setText(t); onChange(parse(t)); }} />;
}

/** Check first, so a missing file shows its reason instead of a failed download. */
async function download(url, failed) {
  const stop = new AbortController();
  try {
    const res = await fetch(url, { signal: stop.signal });
    if (!res.ok) return toast((await res.json().catch(() => null))?.error ?? failed, true);
    stop.abort();
    window.location.assign(url);
  } catch { toast('The studio server is not responding', true); }
  return undefined;
}
const copy = async (text, what) => { try { await navigator.clipboard.writeText(text); toast(`${what} copied`); } catch { toast('Your browser blocked copying', true); } };
const size = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);

/** The upload happens on YouTube. The studio prepares everything and then checks the link. */
function Upload({ v, d, act, busy, dirty }) {
  const [url, setUrl] = useState('');
  const [seen, setSeen] = useState(false);
  const go = useNavigate();
  const thumb = d.thumbnails.find((t) => t.art)?.art;
  const pick = { private: 'Private', unlisted: 'Unlisted', public: 'Public', date: d.scheduledAt ? `Schedule, ${when(d.scheduledAt, true)}` : 'Schedule, and pick a date' }[d.visibility];
  const submit = async (e) => {
    e.preventDefault();
    if (await act(`/videos/${v._id}/publish`, { body: { reviewed: true, url: url.trim() } }, 'Link checked and saved')) go(`/videos/${v._id}/uploaded`);
  };
  return (
    <section className="card stack" style={{ gap: 14 }}>
      <div><h2>Upload to YouTube</h2><p className="muted sm">You upload the file yourself. The studio has no access to your YouTube account.</p></div>
      <div className="stack tight">
        <Text title="1 · Save the files" sub={`MP4 · ${v.output.width}×${v.output.height} · ${mmss(v.output.sec)} · ${size(v.output.bytes)}`} />
        <div className="row wrap"><Btn onClick={() => download(fileUrl(v, true), 'The video could not be downloaded')}>Download video</Btn>{thumb && <a className="btn" href={src(thumb)} download>Download thumbnail</a>}</div>
      </div>
      <div className="stack tight">
        <Text title="2 · Copy the details" sub="Paste them into the same fields on YouTube." />
        <div className="row wrap"><Btn onClick={() => copy(d.title, 'Title')}>Copy title</Btn><Btn disabled={!d.description} onClick={() => copy(d.description, 'Description')}>Copy description</Btn><Btn disabled={!d.tags.length} onClick={() => copy(d.tags.join(', '), 'Tags')}>Copy tags</Btn></div>
      </div>
      <div className="stack tight">
        <Text title="3 · Upload it in YouTube Studio" sub={`Choose “${d.audience === 'Made for kids' ? 'Yes, it’s made for kids' : 'No, it’s not made for kids'}”, category ${d.category}, and visibility: ${pick}.`} />
        <div><a className="btn" href="https://www.youtube.com/upload" target="_blank" rel="noreferrer">Open YouTube Studio</a></div>
      </div>
      <form className="stack tight" onSubmit={submit}>
        <Text title="4 · Paste the link" sub="The studio checks that the video is there. A private video cannot be checked until it is unlisted or public." />
        <Field label="YouTube link"><Input type="url" inputMode="url" value={url} onChange={setUrl} required placeholder="https://youtu.be/…" /></Field>
        <label className="row" style={{ alignItems: 'flex-start' }}><input type="checkbox" checked={seen} onChange={(e) => setSeen(e.target.checked)} style={{ marginTop: 3 }} /><span>I watched the whole video and checked its facts.</span></label>
        <div><Btn kind="primary" type="submit" disabled={busy || dirty || !seen || !url.trim()}>Mark as published</Btn></div>
        {dirty && <p className="muted sm">Save your changes first.</p>}
      </form>
    </section>
  );
}

export default function YouTubeTab({ v, d, edit, act, busy, dirty }) {
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const file = useRef(null);
  const set = (k) => (x) => edit({ [k]: x }, k);
  const vertical = d.format === 'short';
  const chosen = d.thumbnails[0]?.art ? d.thumbnails[0] : null;
  const live = v.status === 'published';
  const ready = isFresh(v) && !v.job;
  // Pictures from this video, plus any the user uploaded as a thumbnail. The order does not depend on the choice.
  const scenes = d.scenes.map((s, i) => ({ art: s.art, label: `Scene ${i + 1} · ${s.title}` }));
  const own = d.thumbnails.filter((t) => t.art && !scenes.some((s) => s.art === t.art)).sort((a, b) => (a.art < b.art ? -1 : 1));
  const choices = [...own, ...scenes].filter((t, i, all) => t.art && all.findIndex((x) => x.art === t.art) === i);
  const choose = (t) => edit((x) => ({ thumbnails: [t, ...x.thumbnails.filter((y) => y.art && y.art !== t.art)] }));
  const upload = async (f) => {
    if (!f) return;
    setSending(true);
    try { const form = new FormData(); form.append('file', f); choose({ art: (await api('/uploads', { method: 'POST', form })).url, label: 'Your picture' }); } catch (e) { toast(e.message, true); }
    setSending(false);
  };
  const useTitle = (t) => edit((x) => ({ title: t.title, altTitles: x.altTitles.map((y) => (y === t ? { ...y, title: x.title } : y)) }));
  return (
    <div className="split collapse" style={{ '--cols': 'minmax(0, 1fr) 380px' }}>
      <div className="stack">
        <section className="card stack tight">
          <Watch v={{ ...v, thumbnails: d.thumbnails }} onStoryboard={() => setOpen(true)} />
          <div><p style={{ fontSize: vertical ? 16 : 20, fontWeight: 600 }}>{d.title}</p></div>
          <div className="row"><SquarePlay size={17} color="var(--pink)" /><Text title={v.channel.name} sub={v.channel.handle} /></div>
        </section>
        <section className="card stack tight">
          <h2>Details</h2>
          <Field label="Title" hint={`${d.title.length} of 100 characters`}><Input value={d.title} onChange={set('title')} maxLength={100} required /></Field>
          {d.altTitles.length > 0 && <div className="stack tight"><p className="muted sm">Other titles the AI suggested</p>{d.altTitles.map((t) => <div className="row" key={t.title}><Text title={t.title} /><Btn onClick={() => useTitle(t)}>Use</Btn></div>)}</div>}
          <Field label="Description"><Area value={d.description} onChange={set('description')} maxLength={5000} /></Field>
          <Field label="Tags" hint="Separate tags with a comma."><Tags value={d.tags} onChange={set('tags')} /></Field>
          <Field label="Category"><Select value={d.category} onChange={set('category')} options={CATEGORIES} /></Field>
        </section>
      </div>
      <div className="stack">
        {ready && !live && <Upload v={v} d={d} act={act} busy={busy} dirty={dirty} />}
        {live && v.youtube?.url && <section className="card stack tight"><h2>On YouTube</h2><Text title={v.youtube.title || v.title} sub={`Added ${when(v.publishedAt).toLowerCase()}`} /><div className="row wrap"><a className="btn" href={v.youtube.url} target="_blank" rel="noreferrer">Open on YouTube</a>{ready && <Btn onClick={() => download(fileUrl(v, true), 'The video could not be downloaded')}>Download video</Btn>}</div></section>}
        <section className="card stack tight">
          <h2>Settings to pick on YouTube</h2>
          <div role="group" aria-label="Visibility"><h3>Visibility</h3><div className="row wrap" style={{ gap: 4, marginTop: 6 }}>{VIS.map(([k, l]) => <Btn key={k} kind="link" className={d.visibility === k ? 'on' : ''} aria-pressed={d.visibility === k} onClick={() => set('visibility')(k)}>{l}</Btn>)}</div></div>
          {d.visibility === 'date' && <Field label="Publish date"><Input type="datetime-local" value={localDate(d.scheduledAt)} min={localDate(new Date())} onChange={(x) => set('scheduledAt')(x ? new Date(x).toISOString() : null)} /></Field>}
          <Field label="Audience"><Select value={d.audience} onChange={set('audience')} options={['Made for kids', 'Not made for kids']} /></Field>
          <p className="muted sm">These are notes for your upload. They do not change anything on YouTube.</p>
        </section>
        <section className="card stack tight">
          <div className="row between"><h2>Thumbnail</h2><Btn disabled={sending} onClick={() => file.current.click()}>{sending ? 'Uploading…' : 'Upload'}</Btn><input ref={file} type="file" hidden accept="image/png,image/jpeg,image/webp" aria-label="Thumbnail picture" onChange={(e) => { upload(e.target.files[0]); e.target.value = ''; }} /></div>
          {choices.length ? (
            <div className="grid close two-up" style={{ '--n': 2, maxHeight: 280, overflowY: 'auto' }}>
              {choices.map((t) => <button type="button" key={t.art} className={`pick ${t.art === chosen?.art ? 'on' : ''}`} style={{ padding: 0, borderRadius: 9 }} aria-label={t.label} aria-pressed={t.art === chosen?.art} onClick={() => t.art !== chosen?.art && choose(t)}><Art art={t.art} h={80} /></button>)}
            </div>
          ) : <p className="muted">Pictures from your scenes appear here when they are made. You can also upload your own.</p>}
          {chosen && <div className="row"><Check size={16} color="var(--ok)" /><Text title={chosen.label} sub="Selected thumbnail" /></div>}
        </section>
        {v.stage >= 3 && !v.job && <section className="card stack tight"><Text title="Voice track" sub="The narration as one WAV, timed to the scenes, for a video editor." /><div><Btn onClick={() => download(`/api/videos/${v._id}/voice.wav`, 'The voice track could not be downloaded')}>Download voice track</Btn></div></section>}
      </div>
      {open && <Player title={d.title} scenes={d.scenes} art={v.art} durationSec={v.durationSec} format={d.format} captions={d.setup.captions !== 'Off'} grade={d.setup.grade} volume={d.mix.voice / 100} onClose={() => setOpen(false)} />}
    </div>
  );
}
