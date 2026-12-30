import { useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { Sparkle, Volume2 } from 'lucide-react';
import { api, say, short, useAct, useGet, when } from '../api.js';
import { Area, Art, Badge, Banner, Btn, Confirm, Empty, Field, Input, Load, Modal, Page, Select, Tabs, Text, Thumb, VideoCard, toast, useForm } from '../ui.jsx';
import { NARRATORS, STYLES, TYPE_NAMES, stylePic, typePic } from '../looks.js';

const FILTERS = { all: ['All', () => true], needs: ['Not linked', (c) => !c.connected], connected: ['Linked', (c) => c.connected], kids: ['Made for kids', (c) => c.madeForKids] };
const KIDS = [['no', 'Not made for kids'], ['yes', 'Made for kids']];
const Linked = ({ c }) => <Badge s={c.connected ? 'connected' : 'off'}>{c.connected ? 'Linked' : 'Not linked'}</Badge>;

/** Add a channel to the studio. It does not create anything on YouTube. */
function AddChannel({ onClose }) {
  const [f, setF] = useState({ name: '', blurb: '', defaultType: 'Short story', madeForKids: false });
  const [act, busy] = useAct();
  const go = useNavigate();
  const set = (k) => (x) => setF({ ...f, [k]: x });
  const submit = async (e) => { e.preventDefault(); const c = await act('/channels', { body: f }, 'Channel added'); if (c) go(`/channels/${c._id}`); };
  return (
    <Modal title="Add a channel" onClose={onClose}>
      <form className="stack tight" onSubmit={submit}>
        <Field label="Name"><Input value={f.name} onChange={set('name')} required maxLength={80} autoFocus /></Field>
        <Field label="What it is about" hint="One sentence. The script writer reads it."><Input value={f.blurb} onChange={set('blurb')} maxLength={300} /></Field>
        <Field label="Usual video type"><span className="row"><Thumb art={typePic(f.defaultType)} label={f.defaultType} /><Select value={f.defaultType} onChange={set('defaultType')} options={TYPE_NAMES} /></span></Field>
        <Field label="Audience"><Select value={f.madeForKids ? 'yes' : 'no'} onChange={(x) => set('madeForKids')(x === 'yes')} options={KIDS} /></Field>
        <p className="muted sm">You can link it to YouTube next.</p>
        <div><Btn kind="primary" type="submit" disabled={busy || !f.name.trim()}>Add channel</Btn></div>
      </form>
    </Modal>
  );
}

const count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const day = (key) => new Date(`${key}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
/** The one thing a channel needs most: what, button text, where. Without a third part there is nothing to do. */
export const nextStep = (c) => {
  const page = `/channels/${c._id}`; const videos = (status) => `/videos?status=${status}&channel=${c._id}`;
  if (c.failed) return [`${count(c.failed, 'video')} failed`, 'See why', videos('failed')];
  if (c.review) return [`${count(c.review, 'video')} to review`, 'Review', videos('review')];
  if (c.ready) return [`${count(c.ready, 'video')} ready to upload`, 'Upload', videos('ready')];
  if (!c.brief) return ['The writer has no brief yet', 'Write the brief', page];
  if (!c.videos) return ['No videos yet', 'Make the first video', `/videos/new?channel=${c._id}`];
  if (!c.connected) return ['Not linked to YouTube', 'Link YouTube', page];
  return ['Nothing right now', 'Open', page];
};
export const planned = (n) => (n ? `${day(n.date)}, ${n.time} · ${n.title}` : 'Nothing planned');

export function Channels() {
  const q = useGet('/channels');
  const [params, setParams] = useSearchParams();
  const [add, setAdd] = useState(params.has('add'));
  const show = params.get('show') in FILTERS ? params.get('show') : 'all';
  const close = () => { setAdd(false); if (params.has('add')) setParams({}, { replace: true }); };
  return (
    <Page crumb="Channels" eyebrow="Grow / Your channels" title="Channels" sub="What each channel is about, how its videos should look and what it needs next." action={<Btn kind="primary" onClick={() => setAdd(true)}>Add channel</Btn>}>
      <Load q={q}>{(all) => {
        if (!all.length) return <Empty title="No channels yet" sub="Every video belongs to a channel. Its brief tells the AI how to write, and its settings are used for every new video."><Btn kind="primary" onClick={() => setAdd(true)}>Add your first channel</Btn></Empty>;
        const list = all.filter(FILTERS[show][1]);
        return (
          <>
            {all.length > 1 && <Tabs items={Object.entries(FILTERS).map(([k, [l, f]]) => [k === 'all' ? '/channels' : `/channels?show=${k}`, `${l} · ${all.filter(f).length}`, k === show])} />}
            <div className="grid" style={{ '--n': 2 }}>{list.map((c) => {
              const [what, label, to] = nextStep(c);
              return (
                <section className="card stack" style={{ gap: 11, alignContent: 'start' }} key={c._id}>
                  <div className="row" style={{ alignItems: 'flex-start' }}>
                    <Link to={`/channels/${c._id}`} aria-hidden tabIndex={-1}><Thumb art={c.art || c.cover} label={c.name} size={128} /></Link>
                    <div className="grow"><h2 className="trunc"><Link to={`/channels/${c._id}`}>{c.name}</Link></h2><p className="muted sm">{[c.handle, c.madeForKids && 'Made for kids'].filter(Boolean).join(' · ') || c.defaultType}</p><div style={{ marginTop: 6 }}><Linked c={c} /></div></div>
                  </div>
                  {c.blurb && <p className="muted">{c.blurb}</p>}
                  <dl className="facts"><dt>Videos</dt><dd>{c.videos} · {c.published} published{c.busy > 0 && ` · ${c.busy} being made`}</dd><dt>Next out</dt><dd>{planned(c.next)}</dd><dt>To do</dt><dd>{what}</dd></dl>
                  <div className="row wrap"><Btn kind="primary" to={`/videos/new?channel=${c._id}`}>New video</Btn>{to !== `/channels/${c._id}` && to !== `/videos/new?channel=${c._id}` && <Btn to={to}>{label}</Btn>}<Btn to={`/channels/${c._id}`}>Open channel</Btn></div>
                </section>
              );
            })}</div>
            {!list.length && <p className="muted">No channels here.</p>}
          </>
        );
      }}</Load>
      {add && <AddChannel onClose={close} />}
    </Page>
  );
}

function LinkYouTube({ c, onClose }) {
  const [url, setUrl] = useState(c.youtube?.url ?? c.handle ?? '');
  const [act, busy] = useAct();
  return (
    <Modal title={c.connected ? 'YouTube link' : `Link ${c.name} to YouTube`} onClose={onClose}>
      <form className="stack tight" onSubmit={async (e) => { e.preventDefault(); if (await act(`/channels/${c._id}/youtube`, { body: { url } }, 'Channel linked')) onClose(); }}>
        <Field label="Channel handle or address" hint="Such as @yourchannel, or the address of your channel page."><Input value={url} onChange={setUrl} required maxLength={200} autoFocus /></Field>
        <p className="note">The studio reads only what everyone can see: your latest 15 public videos, with their views and likes. It does not sign in to your account and cannot upload.</p>
        <div className="row wrap">
          <Btn kind="primary" type="submit" disabled={busy || !url.trim()}>{busy ? 'Working…' : c.connected ? 'Change link' : 'Link channel'}</Btn>
          {c.connected && <Btn kind="danger" disabled={busy} onClick={async () => { if (await act(`/channels/${c._id}/youtube`, { method: 'DELETE' }, 'Link removed')) onClose(); }}>Remove link and its numbers</Btn>}
        </div>
      </form>
    </Modal>
  );
}

/** What the AI reads about the channel, and the settings a new video starts with. */
function Settings({ c }) {
  const { v, set, dirty, reset, edits } = useForm(c);
  const [act, busy] = useAct();
  const [ai, thinking] = useAct();
  const [undo, setUndo] = useState(null);
  const submit = async (e) => { e.preventDefault(); if (await act(`/channels/${c._id}`, { method: 'PATCH', body: edits }, 'Saved')) { reset(); setUndo(null); } };
  const draft = async () => {
    const before = v.brief ?? '';
    const out = await ai(`/channels/${c._id}/brief`, { body: { name: v.name, blurb: v.blurb, brief: before, defaultType: v.defaultType, madeForKids: v.madeForKids } });
    if (out) { set('brief')(out.brief); setUndo(before); }
  };
  const hear = async () => { try { await say(`नमस्ते, मैं ${{ Asha: 'आशा', Mohan: 'मोहन', Neel: 'नील' }[v.defaultVoice.split(' · ')[0]]} हूँ। चलिए, आज की कहानी शुरू करते हैं।`, v.defaultVoice); } catch (e) { toast(e.message, true); } };
  return (
    <form className="stack" onSubmit={submit}>
      <section className="card stack" style={{ gap: 12 }}>
        <Text title="What the AI knows" sub="It reads this when it writes scripts, finds ideas and draws pictures." />
        <div className="split" style={{ gap: 10 }}>
          <Field label="Name"><Input value={v.name} onChange={set('name')} required maxLength={80} /></Field>
          <Field label="Handle"><Input value={v.handle ?? ''} onChange={set('handle')} maxLength={60} placeholder="@yourchannel" /></Field>
        </div>
        <Field label="What it is about" hint="One sentence."><Input value={v.blurb ?? ''} onChange={set('blurb')} maxLength={300} placeholder="Short moral stories for children aged 3 to 7" /></Field>
        <Field label="Brief for the writer" hint="Who watches, the tone, how a video opens and ends, and what to avoid."><Area rows={4} value={v.brief ?? ''} onChange={set('brief')} maxLength={3000} disabled={thinking} /></Field>
        <div className="row wrap"><Btn disabled={thinking} onClick={draft}><Sparkle size={15} />{thinking ? 'Writing…' : v.brief ? 'Improve it with AI' : 'Draft it with AI'}</Btn>{undo !== null && <Btn kind="link" disabled={thinking} onClick={() => { set('brief')(undo); setUndo(null); }}>Undo the AI’s version</Btn>}</div>
        <Field label="Look" hint="Colours, shapes and mood that every picture should share."><Input value={v.look ?? ''} onChange={set('look')} maxLength={500} placeholder="Round friendly shapes, warm yellow and teal, soft morning light" /></Field>
      </section>
      <section className="card stack" style={{ gap: 12 }}>
        <Text title="Every new video starts with" sub="You can still change these for each video. Videos you already have stay as they are." />
        <div className="split" style={{ gap: 10 }}>
          <Field label="Video type"><span className="row"><Thumb art={typePic(v.defaultType)} label={v.defaultType} /><Select value={v.defaultType} onChange={set('defaultType')} options={TYPE_NAMES} /></span></Field>
          <Field label="Art style"><span className="row"><Thumb art={stylePic(v.defaultStyle)} label={v.defaultStyle} /><Select value={v.defaultStyle} onChange={set('defaultStyle')} options={STYLES} /></span></Field>
          <div className="row" style={{ alignItems: 'flex-end' }}><div className="grow"><Field label="Narrator"><Select value={v.defaultVoice} onChange={set('defaultVoice')} options={NARRATORS} /></Field></div><Btn style={{ minHeight: 41 }} onClick={hear}><Volume2 size={15} />Listen</Btn></div>
          <Field label="Audience"><Select value={v.madeForKids ? 'yes' : 'no'} onChange={(x) => set('madeForKids')(x === 'yes')} options={KIDS} /></Field>
          <Field label="Visibility on YouTube"><Select value={v.defaultVisibility} onChange={set('defaultVisibility')} options={[['private', 'Private'], ['unlisted', 'Unlisted'], ['public', 'Public']]} /></Field>
        </div>
      </section>
      <div className={`card save ${dirty ? 'sticky' : ''}`}><span className="muted">{dirty ? 'You have changes that are not saved.' : 'Everything is saved.'}</span><div className="row">{dirty && <Btn kind="link" disabled={busy} onClick={() => { reset(); setUndo(null); }}>Discard</Btn>}<Btn kind="primary" type="submit" disabled={busy || thinking || !dirty || !v.name?.trim()}>Save</Btn></div></div>
    </form>
  );
}

function Detail({ c }) {
  const [open, setOpen] = useState(null);
  const [act, busy] = useAct();
  const [sending, setSending] = useState(false);
  const file = useRef(null);
  const go = useNavigate();
  const picture = async (f) => {
    if (!f) return;
    setSending(true);
    try { const form = new FormData(); form.append('file', f); const { url } = await api('/uploads', { method: 'POST', form }); await act(`/channels/${c._id}`, { method: 'PATCH', body: { art: url } }, 'Picture saved'); } catch (e) { toast(e.message, true); }
    setSending(false);
  };
  const yt = c.youtube;
  const [what, label, to] = nextStep(c);
  const stats = [['Videos', c.videos, c.busy ? `${c.busy} being made` : 'In the studio', `/videos?channel=${c._id}`], ['Published', c.published, 'Marked in the studio', `/videos?status=published&channel=${c._id}`], ['Series', c.series, 'With this channel', '/series'], ...(c.public ? [['Public views', short(c.public.views), `Latest ${count(c.public.videos, 'video')}`, `/analytics?channel=${c._id}`]] : [])];
  return (
    <Page crumb={`Channels / ${c.name}`} eyebrow="Grow / Channel" title={c.name} sub={c.blurb || 'Say what this channel is about, so the AI can write for it.'} action={<div className="row wrap"><Btn to="/channels">All channels</Btn><Btn kind="primary" to={`/videos/new?channel=${c._id}`}>New video</Btn></div>}>
      <div className="stack">
        {c.connected && yt?.error && <Banner tone="warn" title="The last YouTube check failed" sub={`${yt.error} The numbers from the check before are still shown.`} />}
        {to !== `/channels/${c._id}` && to !== `/videos/new?channel=${c._id}` && <Banner tone={c.failed ? 'bad' : 'sec'} icon={Sparkle} title={what} sub="This is the next step for this channel."><Btn kind="primary" to={to}>{label}</Btn></Banner>}
        <div className="grid stats two-up" style={{ '--n': stats.length }}>{stats.map(([k, x, sub, link]) => <Link className="card stat" key={k} to={link}><p className="eyebrow" style={{ color: 'var(--muted)' }}>{k}</p><strong>{x}</strong><small>{sub}</small></Link>)}</div>
        {c.recent.length > 0 && <section className="stack tight"><div className="row between"><h2>Latest videos</h2><Btn kind="link" to={`/videos?channel=${c._id}`}>See all</Btn></div><div className="grid two-up" style={{ '--n': 4 }}>{c.recent.map((x) => <VideoCard key={x._id} v={{ ...x, channel: c }} ratio="16/9" />)}</div></section>}
        <div className="split collapse" style={{ '--cols': 'minmax(0, 1fr) 320px' }}>
          <Settings c={c} />
          <div className="stack">
            <section className="card stack tight">
              <Art art={c.art || c.cover} label={c.name} ratio="16/9" />
              <input ref={file} type="file" hidden accept="image/png,image/jpeg,image/webp" aria-label="Channel picture" onChange={(e) => { picture(e.target.files[0]); e.target.value = ''; }} />
              {!c.art && c.cover && <p className="muted sm">From your newest video, until you add a picture.</p>}
              <div><Btn disabled={sending} onClick={() => file.current.click()}>{sending ? 'Sending…' : c.art ? 'Change picture' : 'Add a picture'}</Btn></div>
            </section>
            <section className="card stack tight">
              <div className="row between"><h2>YouTube</h2><Linked c={c} /></div>
              <p className="muted sm">{c.connected ? `${yt?.title || 'Linked'} · checked ${when(c.lastSync, true).toLowerCase()}` : 'Link the public channel to see its real views here.'}</p>
              <div className="row wrap">
                {c.connected ? <><Btn disabled={busy} onClick={() => act(`/channels/${c._id}/sync`, {}, 'Numbers updated')}>Check now</Btn><Btn to={`/analytics?channel=${c._id}`}>View numbers</Btn><Btn kind="link" onClick={() => setOpen('link')}>Edit link</Btn></> : <Btn onClick={() => setOpen('link')}>Link YouTube</Btn>}
              </div>
            </section>
            <section className="card stack tight">
              <h2>Plan</h2>
              <p className="muted sm">{c.next ? `Next out: ${planned(c.next)}` : 'No video is planned.'}</p>
              <div className="row wrap"><Btn to={`/launch-plan?channel=${c._id}`}>Launch plan</Btn><Btn to={`/ideas?channel=${c._id}`}>Get ideas</Btn></div>
            </section>
            <section className="card stack tight">
              <h2>Delete channel</h2>
              <p className="muted sm">{c.videos ? `Delete its ${count(c.videos, 'video')} first.` : 'Its plan, series and saved numbers go too. Nothing changes on YouTube.'}</p>
              <div><Btn kind="danger" disabled={c.videos > 0} onClick={() => setOpen('delete')}>Delete channel</Btn></div>
            </section>
          </div>
        </div>
      </div>
      {open === 'link' && <LinkYouTube c={c} onClose={() => setOpen(null)} />}
      {open === 'delete' && <Confirm title="Delete this channel?" text="Its plan, series and saved YouTube numbers are deleted too. Nothing changes on YouTube." yes="Delete channel" busy={busy} onClose={() => setOpen(null)} onYes={async () => { if (await act(`/channels/${c._id}`, { method: 'DELETE' }, 'Channel deleted')) go('/channels'); else setOpen(null); }} />}
    </Page>
  );
}

export function ChannelPage() {
  const { id } = useParams();
  const q = useGet(`/channels/${id}`);
  return <Load q={q}>{(c) => <Detail key={c._id} c={c} />}</Load>;
}
