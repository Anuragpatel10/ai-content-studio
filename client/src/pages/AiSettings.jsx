import { useState } from 'react';
import { api, useAct, useGet } from '../api.js';
import { Badge, Btn, Field, Load, Select, Text, toast, useForm } from '../ui.jsx';

const STATE = { ready: ['ready', 'Ready'], signin: ['review', 'Sign in needed'], missing: ['none', 'Not installed'], unknown: ['review', 'Not checked'] };
const State = ({ e }) => <Badge s={STATE[e.state][0]}>{STATE[e.state][1]}</Badge>;
const help = (e) => ({ ready: e.usage, signin: `${e.login}.`, missing: `Install ${e.tool}, or set ${e.env} in server/.env.`, unknown: 'It did not answer. Check again in a moment.' }[e.state]);
const EFFORT = [['auto', 'Automatic'], ['low', 'Low, fastest'], ['medium', 'Medium'], ['high', 'High, slowest']];

function Model({ e, value, onChange }) {
  const own = e.models.find(([id]) => id === e.model)?.[1] ?? e.model;
  const list = [['', own ? `Default (${own})` : `Let ${e.name} choose`], ...e.models];
  // A model that is no longer offered still shows as the current one.
  return <Field label="Model"><Select value={value} onChange={onChange} options={list.some(([id]) => id === value) ? list : [...list, [value, value]]} /></Field>;
}

function Task({ name, title, sub, value, set, engines, same }) {
  const e = engines.find((x) => x.id === value.engine);
  const options = [...(same ? [{ id: 'same', name: 'Same as writing' }] : []), ...engines];
  return (
    <section className="card stack tight">
      <fieldset className="choices three"><legend>{title}</legend>{options.map((x) => (
        <label key={x.id} className={`choice ${value.engine === x.id ? 'on' : ''}`}><input type="radio" name={name} checked={value.engine === x.id} onChange={() => set({ engine: x.id, model: '' })} />
          <span><b>{x.name}{x.state && <State e={x} />}</b><small className="muted">{x.state ? help(x) : 'One AI for everything.'}</small></span></label>
      ))}</fieldset>
      {e && <div style={{ maxWidth: 360 }}><Model e={e} value={value.model} onChange={(model) => set({ ...value, model })} /></div>}
      <p className="muted sm">{sub}</p>
    </section>
  );
}

function Try({ e, model }) {
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState(null);
  const go = async () => {
    setBusy(true); setOut(null);
    try { setOut({ ok: `Answered in ${(await api('/ai/test', { method: 'POST', body: { engine: e.id, model } })).sec} seconds.` }); } catch (x) { setOut({ error: x.message }); }
    setBusy(false);
  };
  return (
    <div className="row wrap"><Text title={e.tool}><p className={out?.error ? 'err sm' : 'muted sm'} role="status">{busy ? 'Waiting for an answer…' : out?.error ?? out?.ok ?? help(e)}</p></Text><State e={e} /><Btn disabled={busy || e.state === 'missing'} onClick={go}>Test</Btn></div>
  );
}

function Form({ d, refetch }) {
  const { v, set, edits, dirty, reset } = useForm(d.ai);
  const [act, busy] = useAct();
  const [checking, setChecking] = useState(false);
  const check = async () => { setChecking(true); try { await api('/ai?fresh=1'); await refetch(); } catch (e) { toast(e.message, true); } setChecking(false); };
  const claude = d.engines.find((e) => e.id === 'claude');
  const modelOf = (id) => (v.pictures.engine === id && v.writing.engine !== id ? v.pictures : v.writing.engine === id ? v.writing : { model: '' }).model;
  return (
    <form className="stack" onSubmit={async (e) => { e.preventDefault(); if (await act('/settings', { method: 'PATCH', body: { ai: edits } }, 'AI settings saved')) reset(); }}>
      <Task name="writing" title="Writing" sub="Scripts, rewrites and ideas, and the scripts and designs of AI studio." value={v.writing} set={set('writing')} engines={d.engines} />
      <Task name="pictures" title="Pictures" sub="Scene pictures, and AI studio’s drawings when no image model is running." value={v.pictures} set={set('pictures')} engines={d.engines} same />
      <section className="card stack tight">
        <h2>How it works</h2>
        <div style={{ maxWidth: 360 }}><Field label="Thinking" hint="More thinking takes longer and uses more of your limits."><Select value={v.effort} onChange={set('effort')} options={EFFORT} /></Field></div>
        <label className="row tick"><input type="checkbox" checked={v.fallback} onChange={(e) => set('fallback')(e.target.checked)} /><Text title="Use the other AI when the chosen one cannot work" sub="For example, when its usage limit is reached. The other one uses its default model." /></label>
      </section>
      <section className="card stack tight">
        <h2>Facts</h2>
        <label className="row tick"><input type="checkbox" checked={!!v.research} onChange={(e) => set('research')(e.target.checked)} /><Text title="Look up the claims of a film on the web" sub="Claude searches for a source for each claim in explainers, adverts, 2D stories and realistic videos. This sends search words about your topic to the internet, takes longer, and uses more of your limits." /></label>
        {v.research && claude?.state !== 'ready' && <p className="err sm">Only Claude can search. {claude && help(claude)}</p>}
      </section>
      <section className="card stack tight">
        <h2>Same looks</h2>
        <label className="row tick"><input type="checkbox" checked={!!v.compare} onChange={(e) => set('compare')(e.target.checked)} /><Text title="Compare the characters in the pictures and clips of a film" sub="The AI that draws gets small copies of the film’s pictures and of your characters’ own pictures, also those you uploaded. A picture in which a character looks wrong is made again, within the film’s limits. This takes longer and uses more of your limits. For films of the kinds explainer, advert, 2D story and realistic. 3D films do not need it." /></label>
      </section>
      <div className="row wrap"><Btn kind="primary" type="submit" disabled={busy || !dirty}>Save</Btn>{dirty && <Btn disabled={busy} onClick={reset}>Discard changes</Btn>}<span className="muted sm">Applies from the next script or picture, also in a video that is being made.</span></div>
      <section className="card stack tight">
        <div className="row between"><h2>On this computer</h2><Btn kind="link" disabled={checking} onClick={check}>{checking ? 'Checking…' : 'Check again'}</Btn></div>
        <p className="muted sm">A test asks one very small question with the model chosen above. It uses a little of your limits.</p>
        <div className="list last">{d.engines.map((e) => <Try key={e.id} e={e} model={modelOf(e.id)} />)}</div>
      </section>
    </form>
  );
}

export default function AiSettings() {
  const q = useGet('/ai');
  return <Load q={q}>{(d) => <Form d={d} refetch={q.refetch} />}</Load>;
}
