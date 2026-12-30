import { useState } from 'react';
import { two, useAct, useGet } from '../api.js';
import { Art, Btn, Field, Input, Load, Modal, Page, Text } from '../ui.jsx';
import { useSummary } from '../Shell.jsx';

const need = (c) => (!c.connected ? ['Link YouTube', `/channels/${c._id}`] : c.review ? [`Review ${c.review} ${c.review === 1 ? 'draft' : 'drafts'}`, `/videos?status=review&channel=${c._id}`] : c.videos ? ['Nothing right now', `/channels/${c._id}`] : ['Make its first video', `/videos/new?channel=${c._id}`]);

function Brand({ s, onClose }) {
  const [f, setF] = useState({ ...s.brand, words: s.pronunciation });
  const [act, busy] = useAct();
  const word = (i, k, x) => setF({ ...f, words: f.words.map((w, n) => (n === i ? { ...w, [k]: x } : w)) });
  return (
    <Modal title="Edit brand" onClose={onClose}>
      <form className="stack tight" onSubmit={async (e) => { e.preventDefault(); if (await act('/settings', { method: 'PATCH', body: { brand: { name: f.name, mark: f.mark, colors: f.colors }, pronunciation: f.words } }, 'Brand saved')) onClose(); }}>
        <Field label="Brand name"><Input value={f.name} onChange={(name) => setF({ ...f, name })} required maxLength={60} /></Field>
        <Field label="Brand mark"><Input value={f.mark} onChange={(mark) => setF({ ...f, mark })} maxLength={60} /></Field>
        <div className="field"><span>Colours</span><div className="row">{f.colors.map((c, i) => <input key={i} type="color" aria-label={`Colour ${i + 1}`} value={c} onChange={(e) => setF({ ...f, colors: f.colors.map((x, n) => (n === i ? e.target.value : x)) })} />)}</div></div>
        <div className="field"><span>Shared pronunciation</span><small className="muted">Write the word, then how it sounds in Hindi letters. Example: <span style={{ whiteSpace: 'nowrap' }}>पंचतंत्र → पंच तंत्र</span></small>{f.words.map((w, i) => <div className="row" key={i}><Input aria-label="Word" value={w.word} onChange={(x) => word(i, 'word', x)} /><Input aria-label="Say it as" value={w.say} onChange={(x) => word(i, 'say', x)} /><Btn kind="link" aria-label="Remove word" onClick={() => setF({ ...f, words: f.words.filter((_, n) => n !== i) })}>×</Btn></div>)}</div>
        <div className="row"><Btn kind="primary" type="submit" disabled={busy}>Save brand</Btn><Btn onClick={() => setF({ ...f, words: [...f.words, { word: '', say: '' }] })}>Add word</Btn></div>
      </form>
    </Modal>
  );
}

export default function NetworkPage() {
  const sum = useSummary();
  const channels = useGet('/channels');
  const settings = useGet('/settings');
  const [edit, setEdit] = useState(false);
  const n = channels.data?.length;
  return (
    <Page crumb="Network" eyebrow="Grow / Linked channels" title="Network" sub={n ? `Manage ${n} ${n === 1 ? 'channel' : 'channels'} under one studio brand.` : 'Manage your channels under one studio brand.'}>
      <Load q={sum}>{(s) => (
        <div className="stack">
          <div className="grid stats two-up" style={{ '--n': 5 }}>{[['Channels', s.channels.all, 'In this network'], ['On YouTube', s.channels.connected, 'Linked'], ['With a plan', s.channels.planned, 'Weekly plan'], ['Videos', s.counts.all, 'All formats'], ['Published', s.counts.published, 'Marked in the studio']].map(([k, x, sub]) => <div className="card stat" key={k}><p className="eyebrow" style={{ color: 'var(--muted)' }}>{k}</p><strong>{two(x)}</strong><small>{sub}</small></div>)}</div>
          <div className="split collapse" style={{ '--cols': 'minmax(0, 1fr) 380px' }}>
            <section className="card"><h2 style={{ marginBottom: 10 }}>What each channel needs</h2>
              <Load q={channels}>{(list) => !list.length ? <div className="stack tight"><p className="muted">No channels yet.</p><div><Btn kind="primary" to="/channels?add">Add a channel</Btn></div></div> : <div className="list">{list.map((c) => { const [t, to] = need(c); return <div className="row" key={c._id}><Art art={c.art || c.cover} label={c.name} style={{ width: 64, height: 43, flex: 'none' }} /><Text title={c.name} sub={t} /><Btn kind="link" to={to}>Open</Btn></div>; })}</div>}</Load>
            </section>
            <Load q={settings}>{(x) => (
              <section className="card stack tight">
                <h2>Brand settings</h2>
                <Field label="Brand name"><Input value={x.brand.name} readOnly /></Field>{x.brand.mark && <Field label="Brand mark"><Input value={x.brand.mark} readOnly /></Field>}
                <div className="row">{x.brand.colors.map((c) => <span key={c} title={c} style={{ width: 16, height: 36, borderRadius: 6, background: c }} />)}</div>
                <h2>Shared pronunciation</h2>{!x.pronunciation.length && <p className="muted sm">No words yet. Add one when a voice says it wrong.</p>}{x.pronunciation.map((w) => <Text key={w.word} title={w.word} sub={w.say} />)}
                <div><Btn kind="link" onClick={() => setEdit(true)}>Edit brand</Btn></div>
                {edit && <Brand s={x} onClose={() => setEdit(false)} />}
              </section>
            )}</Load>
          </div>
        </div>
      )}</Load>
    </Page>
  );
}
