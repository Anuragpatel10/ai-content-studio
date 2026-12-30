/** Voice Cloning, the Voice Library and the Character Voice Manager. */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Mic, Sparkles, Users } from 'lucide-react';
import { api, useAct, useGet, when } from '../../api.js';
import { Area, Banner, Btn, Confirm, Empty, Field, Input, Load, Modal, Select, Text, Thumb, toast } from '../../ui.jsx';
import { DEFAULTS, Feeling, NeedsModel, Progress, Sound, Tuning, VS, VoiceSelect, jobSound, secs, useJob, useModel, useOptions, useVoices } from './parts.jsx';

const LANGS = ['Hindi', 'English'];

/** Record with the microphone. Gives the sound back when it is stopped, at the latest after 30 seconds. */
function Recorder({ onDone, disabled }) {
  const [rec, setRec] = useState(null); const [sec, setSec] = useState(0); const ref = useRef(null);
  useEffect(() => () => { const r = ref.current; if (r) { r.onstop = null; r.stream.getTracks().forEach((t) => t.stop()); } }, []);
  useEffect(() => { if (!rec) return undefined; const t0 = Date.now(); const id = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); setSec(s); if (s >= 30) rec.stop(); }, 250); return () => clearInterval(id); }, [rec]);
  const start = async () => {
    try {
      // The browser's own cleaning changes how a voice sounds.
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const r = new MediaRecorder(stream); const chunks = []; r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = () => { stream.getTracks().forEach((t) => t.stop()); ref.current = null; setRec(null); setSec(0); onDone(new Blob(chunks, { type: r.mimeType.split(';')[0].replace('video/', 'audio/') })); };
      r.start(); ref.current = r; setRec(r);
    } catch { toast('Allow microphone access to record', true); }
  };
  return rec ? <Btn kind="danger" onClick={() => rec.stop()}>Stop · {sec} s</Btn> : <Btn disabled={disabled} onClick={start}><Mic size={15} />Record</Btn>;
}

export function Clone() {
  const [act, busy] = useAct(); const file = useRef(null); const go = useNavigate(); const { model, known } = useModel('voxcpm2');
  const [sound, setSound] = useState(null); const [check, setCheck] = useState(null); const [url, setUrl] = useState('');
  const [v, setV] = useState({ name: '', description: '', language: 'Hindi', who: 'me', person: '' }); const [yes, setYes] = useState(false); const [saved, setSaved] = useState(null);
  const set = (k) => (x) => setV((o) => ({ ...o, [k]: x }));
  useEffect(() => { if (!sound) return undefined; const u = URL.createObjectURL(sound); setUrl(u); return () => URL.revokeObjectURL(u); }, [sound]);
  const take = async (blob) => { if (!blob) return; setSound(blob); setSaved(null); setCheck({ busy: true }); const f = new FormData(); f.append('file', blob, blob.name ?? 'recording'); try { setCheck(await api(`${VS}/voices/check`, { method: 'POST', form: f })); } catch (e) { setCheck({ ok: false, problems: [e.message], advice: [] }); } };
  const save = async () => { const f = new FormData(); for (const [k, x] of Object.entries(v)) f.append(k, x); f.append('consent', String(yes)); f.append('file', sound, sound.name ?? 'recording'); const p = await act(`${VS}/voices/clone`, { form: f }, 'Voice saved'); if (p) { setSaved(p); setSound(null); setCheck(null); setYes(false); setV((o) => ({ ...o, name: '', description: '' })); } };
  const i = check?.info;
  return (
    <div className="stack">
      <NeedsModel model={model} known={known} />
      {saved && <Banner title={`“${saved.name}” is saved`} sub="Try it now. You can also give it to a character."><Btn kind="primary" onClick={() => go(`${VS}/speech?voice=${saved._id}`)}>Try the voice</Btn><Btn to={`${VS}/characters`}>Give it to a character</Btn></Banner>}
      <div className="split">
        <section className="card stack tight">
          <Text title="1. A recording" sub="8 to 20 seconds of one person speaking clearly, without music. A quiet room matters more than the microphone." />
          <div className="row wrap"><Recorder disabled={check?.busy} onDone={take} /><Btn disabled={check?.busy} onClick={() => file.current.click()}>Upload</Btn><input ref={file} type="file" hidden accept="audio/*" aria-label="Voice recording" onChange={(e) => { take(e.target.files[0]); e.target.value = ''; }} /></div>
          {sound && <audio controls src={url} style={{ width: '100%', height: 40 }} aria-label="Your recording" />}
          {check?.busy && <p className="muted sm" role="status">Checking the recording…</p>}
          {check && !check.busy && <div className="stack tight" role="status">
            {check.ok ? <p className="sm" style={{ color: 'var(--ok)' }}>This recording can be used.</p> : check.problems.map((p) => <p key={p} className="sm" style={{ color: 'var(--bad)' }}>{p}</p>)}
            {check.advice?.map((p) => <p key={p} className="sm warn">{p}</p>)}
            {i?.rate && <dl className="facts" style={{ gridTemplateColumns: '110px minmax(0, 1fr)' }}><dt>Length</dt><dd>{secs(i.sec)}</dd><dt>Format</dt><dd>{i.codec}, {i.rate} Hz, {i.channels === 1 ? 'mono' : 'stereo'}</dd><dt>Over the noise</dt><dd>{Math.round(i.snrDb)} dB</dd><dt>Silence</dt><dd>{i.silencePct}%</dd></dl>}
          </div>}
        </section>
        <section className="card stack tight">
          <h2>2. Name and permission</h2>
          <Field label="Name"><Input value={v.name} onChange={set('name')} maxLength={80} placeholder="My voice" /></Field>
          <Field label="Description"><Input value={v.description} onChange={set('description')} maxLength={400} placeholder="Calm, for bedtime stories" /></Field>
          <div className="grid" style={{ '--n': 2 }}><Field label="Language of the recording"><Select value={v.language} onChange={set('language')} options={LANGS} /></Field><Field label="Whose voice is it?"><Select value={v.who} onChange={set('who')} options={[['me', 'My own'], ['permission', 'Another person’s']]} /></Field></div>
          {v.who === 'permission' && <Field label="Who gave permission?"><Input value={v.person} onChange={set('person')} maxLength={80} /></Field>}
          <label className="row" style={{ cursor: 'pointer' }}><input type="checkbox" checked={yes} onChange={(e) => setYes(e.target.checked)} style={{ width: 16, height: 16, accentColor: 'var(--accent)' }} /><span className="sm">{v.who === 'me' ? 'This is my own voice, and I allow the studio to copy it.' : 'This person clearly allowed me to copy the voice for my videos.'}</span></label>
          <p className="muted sm">The date and this answer are saved with the voice. The recording stays on this computer. Never copy somebody without permission or to deceive people.</p>
          <div><Btn kind="primary" disabled={busy || !check?.ok || !yes || !v.name.trim() || (v.who === 'permission' && !v.person.trim())} onClick={save}>{busy ? 'Saving…' : 'Save the voice'}</Btn></div>
        </section>
      </div>
    </div>
  );
}

function Design({ onClose }) {
  const [v, setV] = useState({ name: '', design: '', language: 'Hindi' }); const [act, busy] = useAct(); const set = (k) => (x) => setV((o) => ({ ...o, [k]: x }));
  return <Modal title="A voice from a description" onClose={onClose}>
    <Field label="Name"><Input value={v.name} onChange={set('name')} maxLength={80} placeholder="Village teacher" /></Field>
    <Field label="How it sounds" hint="In English: age, tone, pace. Describe nobody real."><Area rows={3} value={v.design} onChange={set('design')} maxLength={300} placeholder="a middle-aged Indian man, warm deep voice, speaks slowly and clearly" /></Field>
    <Field label="Language of the sample"><Select value={v.language} onChange={set('language')} options={LANGS} /></Field>
    <div className="row"><Btn kind="primary" disabled={busy || !v.name.trim() || v.design.trim().length < 8} onClick={async () => { if (await act(`${VS}/voices/design`, { body: v }, 'The voice is being made')) onClose(); }}>Make the voice</Btn></div>
  </Modal>;
}

export function Library() {
  const q = useVoices(); const o = useOptions(); const [act, busy] = useAct(); const [open, setOpen] = useState(null); const { model, works, known } = useModel('voxcpm2');
  const { data: s } = useGet(`${VS}/settings`);
  return (
    <div className="stack">
      <NeedsModel model={model} known={known} />
      <div className="row wrap"><Btn kind="primary" to={`${VS}/clone`}><Mic size={15} />Copy a voice</Btn><Btn disabled={!works} onClick={() => setOpen('design')}><Sparkles size={15} />Describe a voice</Btn></div>
      <Load q={q}>{(list) => (
        <>
          {list.length ? <div className="grid">{list.map((v) => (
            <section className="card stack tight" key={v._id} style={{ alignContent: 'start' }}>
              <div className="row"><Text title={v.name} sub={v.kind === 'cloned' ? `Copied · ${v.consent?.who === 'me' ? 'your own voice' : `with permission from ${v.consent?.person}`}` : 'Made from a description'} />{v.narrator && <span className="badge" style={{ '--t': 'var(--ok)' }}>Narrator</span>}</div>
              {v.description && <p className="muted sm">{v.description}</p>}
              {v.status === 'making' ? <p className="sm" role="status">Being made…</p> : v.playable ? <Sound src={`${VS}/voices/${v._id}/audio`} version={v.version} label={`Play ${v.name}`} /> : null}
              {v.error && <p className="sm warn">{v.error}</p>}
              {v.characters.length > 0 && <p className="muted sm">Used by {v.characters.map((c) => c.name).join(', ')}</p>}
              <div className="row wrap" style={{ gap: 6 }}>
                {v.playable && <Btn to={`${VS}/speech?voice=${v._id}`}>Use</Btn>}<Btn onClick={() => setOpen(v)}>Edit</Btn>
                {v.kind === 'designed' && <Btn disabled={busy || v.status === 'making' || !works} title="The same description, another voice" onClick={() => act(`${VS}/voices/${v._id}/again`)}>{v.status === 'failed' ? 'Try again' : 'Another version'}</Btn>}
                {!v.narrator && v.playable && <Btn kind="link" disabled={busy} title="Reads every line without a voice of its own" onClick={() => act(`${VS}/settings`, { method: 'PATCH', body: { narrator: v._id } }, `${v.name} is now the narrator`)}>Make narrator</Btn>}
              </div>
            </section>
          ))}</div> : <Empty title="No voices yet" sub={`Copy your own voice, or start with one below. ${s?.narrator ? '' : 'Without a choice, “Storyteller” is made the first time you need it.'}`} />}
          <h2 className="sect">Ready to make</h2>
          <div className="grid">{o.starters.filter((x) => !list.some((v) => v.starter === x.id && v.status !== 'failed')).map((x) => <section className="card row" key={x.id}><Text title={x.name} sub={x.about} /><Btn disabled={busy || !works} onClick={() => act(`${VS}/voices/design`, { body: { starter: x.id } }, 'The voice is being made')}>Make</Btn></section>)}</div>
        </>
      )}</Load>
      {open === 'design' && <Design onClose={() => setOpen(null)} />}
      {open?._id && <EditVoice v={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
function EditVoice({ v, onClose }) {
  const [f, setF] = useState({ name: v.name, description: v.description ?? '' }); const [act, busy] = useAct(); const [ask, setAsk] = useState(false);
  if (ask) return <Confirm title="Delete this voice?" text={`“${v.name}” and its recording are deleted for good.${v.characters.length ? ` ${v.characters.map((c) => c.name).join(', ')} will have no voice.` : ''} Finished sounds stay.`} yes="Delete voice" busy={busy} onClose={() => setAsk(false)} onYes={async () => { if (await act(`${VS}/voices/${v._id}`, { method: 'DELETE' }, 'Voice deleted')) onClose(); }} />;
  return <Modal title="Edit voice" onClose={onClose}>
    <Field label="Name"><Input value={f.name} onChange={(name) => setF({ ...f, name })} maxLength={80} /></Field><Field label="Description"><Area rows={2} value={f.description} onChange={(description) => setF({ ...f, description })} maxLength={400} /></Field>
    <dl className="facts" style={{ gridTemplateColumns: '110px minmax(0, 1fr)' }}><dt>Recording</dt><dd>{secs(v.sec)}</dd>{v.design && <><dt>Description</dt><dd>{v.design}</dd></>}{v.consent?.at && <><dt>Permission</dt><dd>{v.consent.statement} {when(v.consent.at)}</dd></>}</dl>
    {v.advice?.map((a) => <p key={a} className="sm warn">{a}</p>)}
    <div className="row between"><Btn kind="primary" disabled={busy || !f.name.trim()} onClick={async () => { if (await act(`${VS}/voices/${v._id}`, { method: 'PATCH', body: f }, 'Saved')) onClose(); }}>Save</Btn><Btn kind="danger" onClick={() => setAsk(true)}>Delete</Btn></div>
  </Modal>;
}

function CastVoice({ c, model, works }) {
  const [v, setV] = useState({ ...DEFAULTS, ...c.speech }); const [open, setOpen] = useState(false); const [act, busy] = useAct(); const [test, setTest] = useState(null); const { data: job } = useJob(test);
  const [text, setText] = useState(`नमस्ते, मैं ${c.name} हूँ। चलो, एक नई कहानी शुरू करते हैं!`); const { data: voices = [] } = useVoices();
  const set = (k) => (x) => setV((o) => ({ ...o, [k]: x })); const name = voices.find((x) => x._id === c.speech?.profile)?.name;
  const hear = async () => { const j = await act(`${VS}/speech`, { body: { ...v, text, preview: true, speaker: c.name, model: 'voxcpm2' } }); if (j) setTest(j._id); };
  return (
    <section className="card stack tight">
      <div className="row wrap"><Thumb art={c.art} label={c.name} /><Text title={c.name} sub={name ? `Voice: ${name}` : 'No voice yet. The narrator speaks these lines.'} /><Btn aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close' : name ? 'Change' : 'Choose a voice'}</Btn></div>
      {open && <>
        <div className="grid" style={{ '--n': 2 }}><VoiceSelect value={v.profile} model={model} none="No voice of its own" onChange={(p) => setV((o) => ({ ...o, profile: p.profile }))} /></div>
        <Feeling v={v} set={set} model={model} /><Tuning v={v} set={set} model={model} />
        <Field label="Words to try"><Area rows={1} value={text} onChange={setText} maxLength={160} /></Field>
        {job && <><Progress job={job} />{job.output?.file && !job.open && <Sound {...jobSound(job)} version={job.output.file} />}</>}
        <div className="row wrap"><Btn disabled={busy || !works || !v.profile || !text.trim() || job?.open} onClick={hear}>Listen first</Btn><Btn kind="primary" disabled={busy} onClick={async () => { if (await act(`${VS}/characters/${c._id}`, { method: 'PUT', body: v }, `${c.name}’s voice is saved`)) setOpen(false); }}>Save for this character</Btn></div>
      </>}
    </section>
  );
}
export function Cast() {
  const q = useGet(`${VS}/characters`); const { model, works, known } = useModel('voxcpm2');
  return <div className="stack"><NeedsModel model={model} known={known} /><p className="muted">A character keeps this voice in every script, scene and episode. A line’s own feeling still comes first.</p>
    <Load q={q}>{(list) => (list.length ? list.map((c) => <CastVoice key={`${c._id}${JSON.stringify(c.speech)}`} c={c} model={model} works={works} />) : <Empty icon={Users} title="No characters yet" sub="Save the people and animals of your stories first. Then each can have a voice."><Btn kind="primary" to="/characters/new">New character</Btn></Empty>)}</Load></div>;
}
