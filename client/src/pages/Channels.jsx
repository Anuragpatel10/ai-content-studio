import { useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { api, useAct, useGet, when } from '../api.js';
import { Area, Art, Badge, Banner, Btn, Confirm, Field, Input, Load, Modal, Page, Select, Tabs, Text, Thumb, toast, useForm } from '../ui.jsx';
import { TYPE_NAMES, typePic } from '../looks.js';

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

export function Channels() {
  const q = useGet('/channels');
  const [params, setParams] = useSearchParams();
  const [add, setAdd] = useState(params.has('add'));
  const show = params.get('show') in FILTERS ? params.get('show') : 'all';
  const close = () => { setAdd(false); if (params.has('add')) setParams({}, { replace: true }); };
  return (
    <Page crumb="Channels" eyebrow="Grow / Your channels" title="Channels" sub="Set the defaults and the YouTube link for each channel." action={<Btn kind="primary" onClick={() => setAdd(true)}>Add channel</Btn>}>
      <Load q={q}>{(all) => {
        if (!all.length) return <section className="card stack tight"><Text title="No channels yet" sub="Every video belongs to a channel. Add your first one to start." /><div><Btn kind="primary" onClick={() => setAdd(true)}>Add your first channel</Btn></div></section>;
        const list = all.filter(FILTERS[show][1]);
        return (
          <>
            <Tabs items={Object.entries(FILTERS).map(([k, [l, f]]) => [k === 'all' ? '/channels' : `/channels?show=${k}`, `${l} · ${all.filter(f).length}`, k === show])} />
            <div className={`six ${show === 'all' && list.length > 3 && list.length % 3 === 2 ? 'tail2' : ''}`}>{list.map((c) => (
              <section className="card stack" style={{ gap: 11 }} key={c._id}>
                <Art art={c.art || c.cover} label={c.name} h={148} />
                <div className="row"><Text title={c.name} sub={c.handle} /><Linked c={c} /></div>
                {c.blurb && <p className="muted">{c.blurb}</p>}
                <p className="eyebrow" style={{ color: 'var(--muted)' }}>{c.videos} in the studio · {c.published} published</p>
                <div><Btn to={`/channels/${c._id}`}>Open channel</Btn></div>
              </section>
            ))}</div>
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

function Detail({ c }) {
  const { v, set, dirty, reset, edits } = useForm(c);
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
  return (
    <Page crumb={`Channels / ${c.name}`} eyebrow="Grow / Channel settings" title={c.name} sub="Set the defaults for every new video on this channel." action={<Btn to="/channels">All channels</Btn>}>
      <div className="stack">
        {c.connected && yt?.error && <Banner tone="warn" title="The last YouTube check failed" sub={`${yt.error} The numbers from the check before are still shown.`} />}
        <div className="split collapse" style={{ '--cols': '380px minmax(0, 1fr)' }}>
          <section className="card stack" style={{ gap: 11, alignSelf: 'start' }}>
            <Art art={c.art} label={c.name} ratio="346/214" />
            <input ref={file} type="file" hidden accept="image/png,image/jpeg,image/webp" aria-label="Channel picture" onChange={(e) => { picture(e.target.files[0]); e.target.value = ''; }} />
            <div><Btn disabled={sending} onClick={() => file.current.click()}>{c.art ? 'Change picture' : 'Add a picture'}</Btn></div>
            <div className="row"><Text title={c.name} sub={c.handle} /><Linked c={c} /></div>
            <Text title="YouTube" sub={c.connected ? `${yt?.title || 'Linked'} · checked ${when(c.lastSync, true).toLowerCase()}` : 'Link the public channel to see its real views here.'} />
            <div className="row wrap">
              {c.connected ? <><Btn disabled={busy} onClick={() => act(`/channels/${c._id}/sync`, {}, 'Numbers updated')}>Check now</Btn><Btn to={`/analytics?channel=${c._id}`}>View numbers</Btn><Btn kind="link" onClick={() => setOpen('link')}>Edit link</Btn></> : <Btn kind="primary" onClick={() => setOpen('link')}>Link YouTube</Btn>}
            </div>
            <hr className="rule" />
            <div><Btn kind="danger" onClick={() => setOpen('delete')}>Delete channel</Btn></div>
          </section>
          <form className="card stack" style={{ gap: 12 }} onSubmit={async (e) => { e.preventDefault(); if (await act(`/channels/${c._id}`, { method: 'PATCH', body: edits }, 'Saved')) reset(); }}>
            <div className="split" style={{ gap: 10 }}>
              <Field label="Name"><Input value={v.name} onChange={set('name')} required maxLength={80} /></Field>
              <Field label="Handle"><Input value={v.handle ?? ''} onChange={set('handle')} maxLength={60} placeholder="@yourchannel" /></Field>
            </div>
            <Field label="What it is about"><Input value={v.blurb ?? ''} onChange={set('blurb')} maxLength={300} /></Field>
            <Field label="Brief for the writer" hint="Tone, rules and habits that every script on this channel should follow."><Area value={v.brief ?? ''} onChange={set('brief')} /></Field>
            <Field label="Default video type"><span className="row"><Thumb art={typePic(v.defaultType)} label={v.defaultType} /><Select value={v.defaultType} onChange={set('defaultType')} options={TYPE_NAMES} /></span></Field>
            <Field label="Look"><Input value={v.look ?? ''} onChange={set('look')} /></Field>
            <Field label="Sound"><Input value={v.sound ?? ''} onChange={set('sound')} /></Field>
            <div className="split" style={{ gap: 10 }}>
              <Field label="Audience"><Select value={v.madeForKids ? 'yes' : 'no'} onChange={(x) => set('madeForKids')(x === 'yes')} options={KIDS} /></Field>
              <Field label="Visibility"><Select value={v.defaultVisibility} onChange={set('defaultVisibility')} options={[['private', 'Private by default'], ['unlisted', 'Unlisted by default'], ['public', 'Public by default']]} /></Field>
            </div>
            <div><Btn kind="primary" type="submit" disabled={busy || !dirty || !v.name?.trim()}>Save</Btn></div>
          </form>
        </div>
      </div>
      {open === 'link' && <LinkYouTube c={c} onClose={() => setOpen(null)} />}
      {open === 'delete' && <Confirm title="Delete this channel?" text="Its plan, series and saved YouTube numbers are deleted too. Nothing changes on YouTube. A channel that still has videos in the studio cannot be deleted." yes="Delete channel" busy={busy} onClose={() => setOpen(null)} onYes={async () => { if (await act(`/channels/${c._id}`, { method: 'DELETE' }, 'Channel deleted')) go('/channels'); else setOpen(null); }} />}
    </Page>
  );
}

export function ChannelPage() {
  const { id } = useParams();
  const q = useGet(`/channels/${id}`);
  return <Load q={q}>{(c) => <Detail key={c._id} c={c} />}</Load>;
}
