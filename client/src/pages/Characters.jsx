import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { Play } from 'lucide-react';
import { api, say, useAct, useGet, videoLink, when } from '../api.js';
import { Area, Art, Btn, Confirm, Empty, Field, Input, Load, Page, Select, Text, Thumb, toast, useForm } from '../ui.jsx';

const VOICES = ['Asha · Hindi', 'Mohan · Hindi', 'Neel · Hindi'];

function Voices() {
  const { data: list = [] } = useGet('/voices');
  const [act, busy] = useAct();
  const [ok, setOk] = useState(false);
  const [rec, setRec] = useState(null);
  const [sec, setSec] = useState(0);
  const [gone, setGone] = useState(null);
  const file = useRef(null);
  const recRef = useRef(null);
  useEffect(() => () => { const r = recRef.current; if (r) { r.onstop = null; r.stream.getTracks().forEach((t) => t.stop()); } }, []);
  useEffect(() => {
    if (!rec) return undefined;
    const t0 = Date.now();
    const id = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); setSec(s); if (s >= 30) rec.stop(); }, 250);
    return () => clearInterval(id);
  }, [rec]);
  const send = (blob, name) => { const form = new FormData(); form.append('name', name); form.append('consent', String(ok)); form.append('file', blob, name); return act('/voices', { form }, 'Voice sample saved'); };
  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream);
      const chunks = [];
      const t0 = Date.now();
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        recRef.current = null; setRec(null); setSec(0);
        if (Date.now() - t0 < 9500) return toast('Record at least 10 seconds', true);
        return send(new Blob(chunks, { type: r.mimeType.split(';')[0].replace('video/', 'audio/') }), `Recording ${new Date().toLocaleString('en-GB')}`);
      };
      r.start(); recRef.current = r; setRec(r);
    } catch { toast('Allow microphone access to record', true); }
  };
  return (
    <details className="card">
      <summary>Voice samples{list.length > 0 && ` · ${list.length}`}</summary>
      <div className="stack tight" style={{ marginTop: 12 }}>
      <Text title="Add a voice sample" sub="Record or upload 10–30 seconds of clear speech. Samples are only saved for now. To copy a voice, use Voice Cloning in the AI Voice Studio." />
      <label className="row" style={{ cursor: 'pointer' }}><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} style={{ width: 16, height: 16, accentColor: 'var(--accent)' }} /><Text title="Confirm permission" sub="Only use a voice you own or have permission to use." /></label>
      <div className="row">
        {rec ? <Btn kind="danger" onClick={() => rec.stop()}>Stop · {sec} s</Btn> : <Btn disabled={!ok || busy} onClick={start}>Record</Btn>}
        <Btn disabled={!ok || busy || !!rec} onClick={() => file.current.click()}>Upload sample</Btn>
        <input ref={file} type="file" hidden accept="audio/*" aria-label="Voice sample file" onChange={(e) => { const f = e.target.files[0]; if (f) send(f, f.name); e.target.value = ''; }} />
      </div>
      {list.length > 0 && <div className="list last">{list.map((v) => <div className="row wrap" key={v._id}><Text title={v.name} sub={`Added ${when(v.createdAt).toLowerCase()}`} /><audio controls src={v.url} style={{ height: 36, maxWidth: '100%' }} /><Btn kind="danger" onClick={() => setGone(v)}>Remove</Btn></div>)}</div>}
      {gone && <Confirm title="Remove this voice?" text={`“${gone.name}” and its recording will be deleted. This cannot be undone.`} yes="Remove voice" busy={busy} onClose={() => setGone(null)} onYes={async () => { await act(`/voices/${gone._id}`, { method: 'DELETE' }, 'Voice removed'); setGone(null); }} />}
      </div>
    </details>
  );
}

export function Characters() {
  const [loading, setLoading] = useState(null);
  const hear = async (c) => { setLoading(c._id); try { await say(`नमस्ते, मैं ${c.name} हूँ। चलो, एक नई कहानी शुरू करते हैं!`, c.voice); } catch (e) { toast(e.message, true); } setLoading(null); };
  const q = useGet('/characters');
  return (
    <Page crumb="Characters" eyebrow="Make / Cast and voices" title="Characters" sub="People and animals who return in your stories, with the same look and voice each time." action={<Btn to="/characters/new">New character</Btn>}>
      <div className="stack">
        <Load q={q}>{(list) => (!list.length ? <Empty title="No characters yet" sub="Describe people or animals who return in your stories. The AI uses the look and the voice whenever a script includes them."><Btn kind="primary" to="/characters/new">New character</Btn></Empty> : <div className="grid">{list.map((c) => (
          <section className="card stack" style={{ gap: 11, alignContent: 'start' }} key={c._id}>
            <Art art={c.art} label={c.name} ratio="337/214" alt={c.name} />
            <div className="row"><Text title={c.name} sub={c.tagline} /><Btn kind="link" to={`/characters/${c._id}`}>Edit</Btn></div>
            {c.look ? <p className="muted sm">{c.look}</p> : <p className="sm">No look yet. Describe it, so that the pictures can match.</p>}
            <div className="row"><Play size={16} color="var(--teal)" style={{ marginRight: 2 }} /><Text title={c.voice} sub="Voice" /><Btn aria-label={`Play ${c.name}’s voice`} disabled={!!loading} onClick={() => hear(c)}>{loading === c._id ? 'Loading…' : 'Play'}</Btn></div>
            {c.videos.slice(0, 3).map((v) => <Link className="mini" key={v._id} to={videoLink(v)}><Thumb art={v.art} label={v.title} size={48} /><span className="trunc">{v.title}</span></Link>)}
            {c.videos.length !== 0 && c.videos.length <= 3 ? null : <p className="muted sm">{c.videos.length ? `And ${c.videos.length - 3} more` : 'Not in a video yet.'}</p>}
          </section>
        ))}</div>)}</Load>
        <Voices />
      </div>
    </Page>
  );
}

const FIGURES = ['rabbit', 'bear', 'cat', 'fox', 'dog', 'mouse', 'lion', 'elephant', 'monkey', 'bird', 'tiger', 'cow', 'tortoise', 'crocodile', 'child', 'adult'];
const COLOURS = [['body', 'Body'], ['belly', 'Belly'], ['accent', 'Accent'], ['clothes', 'Clothes'], ['eyes', 'Eyes']];
const DETAILS = [['body', 'Body', 'Round and small, with short legs'], ['face', 'Face', 'Big brown eyes, freckles, a gap between the teeth'], ['clothes', 'Clothes', 'Yellow kurta, blue scarf'], ['manner', 'How they act and speak', 'Asks many questions, laughs easily']];
const MAX_REFS = 8;

/** What keeps a character the same: figure, size, body, face, clothes, colours, manner and pictures. All of it is optional. */
function Details({ d, onChange, name }) {
  const [up, setUp] = useState(false);
  const file = useRef(null);
  const now = useRef(d); now.current = d;
  const put = (more) => onChange({ ...now.current, ...more });
  const refs = d.refs ?? [];
  const add = async (list) => {
    setUp(true);
    try { for (const f of [...list].slice(0, MAX_REFS - refs.length)) { const form = new FormData(); form.append('file', f); const { url } = await api('/uploads', { method: 'POST', form }); put({ refs: [...(now.current.refs ?? []), { url }] }); now.current = { ...now.current, refs: [...(now.current.refs ?? []), { url }] }; } } catch (e) { toast(e.message, true); }
    setUp(false);
  };
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="grid two-up" style={{ '--n': 2 }}>
        <Field label="Figure in 3D films"><Select value={d.species ?? ''} options={[['', 'Let the studio choose'], ...FIGURES.map((s) => [s, s[0].toUpperCase() + s.slice(1)])]} onChange={(species) => put({ species })} /></Field>
        <Field label="Height in metres"><Input type="number" min={0.2} max={3} step={0.05} value={d.height ?? ''} onChange={(x) => put({ height: x === '' ? '' : +x })} placeholder="1.2" /></Field>
      </div>
      {DETAILS.map(([k, label, eg]) => <Field key={k} label={label}><Area rows={2} maxLength={300} value={d[k] ?? ''} onChange={(x) => put({ [k]: x })} placeholder={eg} /></Field>)}
      <div className="field" role="group" aria-label="Colours"><span>Colours</span>
        <div className="row wrap">{COLOURS.map(([k, label]) => { const on = d.colors?.[k]; const pick = (x) => put({ colors: { ...now.current.colors, [k]: x } }); return on
          ? <span className="row" style={{ gap: 5 }} key={k}><input type="color" aria-label={`${label} colour`} value={on} onChange={(e) => pick(e.target.value)} /><span className="sm">{label}</span><Btn kind="link" aria-label={`Remove the ${label.toLowerCase()} colour`} onClick={() => pick('')}>Remove</Btn></span>
          : <Btn key={k} aria-label={`Set the ${label.toLowerCase()} colour`} onClick={() => pick('#c98f68')}>{label}</Btn>; })}</div>
      </div>
      <div className="field" role="group" aria-label="Reference pictures"><span>Reference pictures</span>
        {refs.length > 0 && <div className="row wrap">{refs.map((r, i) => <span key={r.url} className="stack tight" style={{ width: 84 }}><img src={r.url} alt={`Reference ${i + 1} of ${name || 'the character'}`} style={{ width: 84, height: 84, objectFit: 'contain', borderRadius: 8, background: 'var(--btn)' }} /><Btn kind="link" aria-label={`Remove reference ${i + 1}`} onClick={() => put({ refs: refs.filter((x) => x.url !== r.url) })}>Remove</Btn></span>)}</div>}
        <div><Btn disabled={up || refs.length >= MAX_REFS} onClick={() => file.current.click()}>{up ? 'Uploading…' : 'Add pictures'}</Btn><input ref={file} type="file" hidden multiple accept="image/png,image/jpeg,image/webp" aria-label="Reference picture files" onChange={(e) => { add([...e.target.files]); e.target.value = ''; }} /></div>
        <small>Put the best front view first. Only ComfyUI can look at pictures. The AI that draws follows the words.</small>
      </div>
    </div>
  );
}

function Editor({ c }) {
  const { v, set, dirty, reset } = useForm(c);
  const [act, busy] = useAct();
  const [ask, setAsk] = useState(false);
  const [up, setUp] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const file = useRef(null);
  const go = useNavigate();
  const isNew = !c._id;
  const save = async (e) => { e.preventDefault(); const { name, aka, look, voice, art, tagline, dna } = v; if (await act(isNew ? '/characters' : `/characters/${c._id}`, { method: isNew ? 'POST' : 'PATCH', body: { name, aka, look, voice, art, tagline, ...(dna && { dna }) } }, 'Character saved')) { reset(); go('/characters'); } };
  const upload = async (f) => { if (!f) return; setUp(true); try { const form = new FormData(); form.append('file', f); set('art')((await api('/uploads', { method: 'POST', form })).url); } catch (e) { toast(e.message, true); } setUp(false); };
  const draw = async () => { setDrawing(true); try { set('art')((await api('/characters/draw', { method: 'POST', body: { name: v.name, tagline: v.tagline, look: v.look, dna: v.dna } })).art); } catch (e) { toast(e.message, true); } setDrawing(false); };
  return (
    <Page crumb={`Characters / ${isNew ? 'New character' : c.name}`} eyebrow="Make / Cast and voices" title={isNew ? 'New character' : c.name} sub="Describe the look, draw it to check, and pick a voice." action={<Btn to="/characters">Back</Btn>}>
      <div className="stack">
        <div className="split">
          <form className="card stack" style={{ gap: 12 }} onSubmit={save}>
            <Field label="Name"><Input value={v.name} onChange={set('name')} required maxLength={60} placeholder="मीरा" /></Field>
            <Field label="Other spellings" hint="Add the name in English letters. Scripts sometimes use it for the pictures. Separate names with commas."><Input value={v.aka ?? ''} onChange={set('aka')} maxLength={120} placeholder="Meera" /></Field>
            <Field label="In a few words"><Input value={v.tagline ?? ''} onChange={set('tagline')} maxLength={120} placeholder="Curious village explorer" /></Field>
            <Field label="Describe the look" hint="The AI follows this in every picture. Give colours, clothes and size."><Area rows={3} value={v.look ?? ''} onChange={set('look')} maxLength={600} placeholder="An eight-year-old adventurer in a yellow kurta with two braids." /></Field>
            <Field label="Studio voice"><Select value={v.voice} onChange={set('voice')} options={VOICES} /></Field>{!isNew && <p className="muted sm">For a voice with feeling, or a copied one, open <Link className="lnk" to="/voice-studio/characters">Character Voices</Link> in the AI Voice Studio.</p>}
            <div className="row wrap"><Btn disabled={drawing || up || !v.look?.trim()} title={v.look?.trim() ? undefined : 'Describe the look first'} onClick={draw}>{drawing ? 'Drawing…' : v.art ? 'Draw another' : 'Draw portrait'}</Btn><Btn disabled={up || drawing} onClick={() => file.current.click()}>{up ? 'Uploading…' : 'Upload picture'}</Btn>{v.art && <Btn kind="link" onClick={() => set('art')('')}>Remove picture</Btn>}<input ref={file} type="file" hidden accept="image/png,image/jpeg,image/webp" aria-label="Portrait file" onChange={(e) => { upload(e.target.files[0]); e.target.value = ''; }} /></div>
            {drawing && <p className="muted sm" role="status">The AI is drawing. It takes about a minute.</p>}
            <details className="stack" open={!!c.dna}><summary>More about the character</summary><p className="muted sm" style={{ margin: '8px 0 12px' }}>All of this is optional. Pictures, films and scripts keep to what you fill in.</p><Details d={v.dna ?? {}} onChange={set('dna')} name={v.name} /></details>
            <div className="row"><Btn kind="primary" type="submit" disabled={busy || drawing || up || !v.name.trim() || (!isNew && !dirty)}>Save character</Btn>{!isNew && <Btn kind="danger" onClick={() => setAsk(true)}>Remove</Btn>}</div>
          </form>
          <section className="card stack tight"><Art art={v.art} label={v.name} ratio="529/283" alt="Portrait preview" /><Text title="Portrait" sub="It shows you the look. The AI draws each scene from the description, not from this picture." /></section>
        </div>
      </div>
      {ask && <Confirm title="Remove this character?" text={`${c.name} will be deleted. Videos that already use this character stay the same.`} yes="Remove character" busy={busy} onClose={() => setAsk(false)} onYes={async () => { if (await act(`/characters/${c._id}`, { method: 'DELETE' }, 'Character removed')) go('/characters'); }} />}
    </Page>
  );
}

export function CharacterEditor() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const given = (k) => params.get(k) ?? '';
  const q = useGet(id === 'new' ? null : `/characters/${id}`);
  if (id === 'new') return <Editor key="new" c={{ name: given('name'), aka: '', look: given('look'), tagline: '', voice: VOICES.find((x) => x.startsWith(`${params.get('voice')} `)) ?? VOICES[0], art: '' }} />;
  return <Load q={q}>{(c) => <Editor key={c._id} c={c} />}</Load>;
}
