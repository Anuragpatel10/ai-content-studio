import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Film, Wand2 } from 'lucide-react';
import { api, useAct, useGet } from '../../api.js';
import { Area, Btn, Field, Input, Page, Select, Thumb } from '../../ui.jsx';
import { FILM_PICS } from '../../looks.js';
import LimitFields, { asText, fromText } from './Limits.jsx';
import { AUTONOMY, MODES, Origin, Pill, modeName } from './shared.jsx';

const LENGTHS = [[10, '10 seconds'], [20, '20 seconds'], [30, '30 seconds'], [60, '1 minute'], [120, '2 minutes'], [180, '3 minutes']];
const SIZES = [[360, '360p, quick draft'], [720, '720p'], [1080, '1080p'], [2160, '4K, very slow']];

const Radio = ({ name, value, now, set, title, sub, badge, art, icon }) => (
  <label className={`choice ${now === value ? 'on' : ''}`}><input type="radio" name={name} value={value} checked={now === value} onChange={() => set(value)} />
    {(art || icon) && <Thumb art={art} icon={icon} size={96} />}<span><b>{title}{badge}</b>{sub && <small className="muted">{sub}</small>}</span></label>
);

/** Asks the server which kind of film fits. Only when the person wants to know: it may use an AI call. */
function Suggest({ prompt, pick }) {
  const [s, set] = useState({});
  const ask = async () => { set({ busy: true }); try { set({ prompt, ...(await api('/movies/route', { method: 'POST', body: { prompt } })) }); } catch (e) { set({ error: e.message }); } };
  const old = s.mode && s.prompt !== prompt;
  return (
    <div className="suggest" aria-live="polite">
      <Btn disabled={!prompt || s.busy} onClick={ask}><Wand2 size={15} />{s.busy ? 'Reading your idea…' : 'Which one would you choose?'}</Btn>
      {s.error && <p className="err sm">{s.error}</p>}
      {s.mode && <p className="sm"><b>{modeName(s.mode)}.</b> {s.reason} <span className="muted">{s.by === 'ai' ? 'Suggested by AI.' : s.by === 'rules' ? 'Suggested by simple rules, not by AI.' : ''}{old && ' For your earlier text.'}</span> <button type="button" className="lnk" onClick={() => pick(s.mode)}>Use this</button></p>}
    </div>
  );
}

export default function NewProduction() {
  const go = useNavigate();
  const [params] = useSearchParams();
  const [act, busy] = useAct();
  const modes = useGet('/movies/modes', { staleTime: 60_000 });
  const library = useGet('/movies/library');
  const [f, setF] = useState({ prompt: '', title: '', mode: 'auto', autonomy: 'autonomous', language: 'Hindi', durationSec: 20, height: 1080, fps: 24 });
  const [lim, setLim] = useState(() => asText());
  const [reuse, setReuse] = useState(() => params.getAll('library'));
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const prompt = f.prompt.trim();
  const list = modes.data?.modes ?? [];
  const items = library.data?.items ?? [];
  const can3d = ['auto', 'animation-3d'].includes(f.mode);

  const send = async (start) => {
    const body = {
      ...f, prompt, title: f.title.trim(), durationSec: +f.durationSec, height: +f.height, fps: +f.fps, auto: f.autonomy === 'autonomous',
      limits: fromText(lim),
      library: can3d ? reuse.filter((id) => items.some((x) => x._id === id)) : [],
    };
    const p = await act('/movies', { body });
    const id = p?._id ?? p?.project?._id;
    if (!id) return;
    if (start) await act(`/movies/${id}/start`);
    go(`/movies/${id}/overview`);
  };
  const submit = (e) => { e.preventDefault(); send(e.nativeEvent.submitter?.value !== 'draft'); };

  return (
    <Page crumb="AI studio / New production" eyebrow="Make / AI studio" title="New production" sub="Describe the film. Everything else already has a sensible setting." action={<Btn to="/movies">All films</Btn>}>
      <form className="stack" onSubmit={submit}>
        <section className="card stack">
          <Field label="What should the film be about?" hint="One sentence is enough. A full script works too."><Area rows={4} required maxLength={8000} value={f.prompt} onChange={set('prompt')} placeholder="How plants drink water, explained for children" /></Field>
          <Field label="Title" hint="Leave empty to use the first words of your idea."><Input value={f.title} maxLength={100} onChange={set('title')} /></Field>
        </section>

        <section className="card stack">
          <fieldset className="choices"><legend>Kind of film</legend>
            <Radio name="mode" value="auto" now={f.mode} set={set('mode')} icon={Wand2} title="Let the studio choose" sub="It reads your idea and picks the kind that fits." />
            {list.map((m) => <Radio key={m.id} name="mode" value={m.id} now={f.mode} set={set('mode')} art={FILM_PICS[m.id]} icon={Film} title={m.name ?? MODES[m.id]} badge={m.ready === false && <Pill tone="warn">Limited</Pill>} sub={[m.description, m.note].filter(Boolean).join(' ')} />)}
          </fieldset>
          {modes.isError && <p className="muted sm">The list of kinds could not load, so the studio will choose. {modes.error.message}</p>}
          <Suggest prompt={prompt} pick={set('mode')} />
        </section>

        <section className="card stack">
          <fieldset className="choices three"><legend>How much do you want to decide?</legend>{Object.entries(AUTONOMY).map(([k, [title, sub]]) => <Radio key={k} name="autonomy" value={k} now={f.autonomy} set={set('autonomy')} title={title} sub={sub} />)}</fieldset>
          <p className="muted sm">The studio never publishes anything by itself.</p>
        </section>

        <section className="card stack"><h2>Format</h2>
          <div className="grid two-up" style={{ '--n': 4 }}>
            <Field label="Language"><Select options={['Hindi', 'English']} value={f.language} onChange={set('language')} /></Field>
            <Field label="Length"><Select options={LENGTHS} value={f.durationSec} onChange={set('durationSec')} /></Field>
            <Field label="Height"><Select options={SIZES} value={f.height} onChange={set('height')} /></Field>
            <Field label="Frames per second"><Select options={[[24, '24'], [30, '30']]} value={f.fps} onChange={set('fps')} /></Field>
          </div>
          <p className="muted sm">Films are made wide (16:9). When the film is finished, the editor can also export it tall (9:16) or square (1:1).</p>
        </section>

        <section className="card stack"><div><h2>Limits</h2><p className="muted sm">The production stops and tells you why when it reaches one of these.</p></div>
          <LimitFields value={lim} onChange={setLim} />
        </section>

        {items.length > 0 && (
          <section className="card stack"><div><h2>Reuse from the library</h2><p className="muted sm">{can3d ? 'Characters and places are 3D models, so choosing one makes this a 3D film.' : 'Characters and places are 3D models. This kind of film cannot use them.'}</p></div>
            <div className="choices">{items.map((x) => (
              <label key={x._id} className={`choice ${reuse.includes(x._id) && can3d ? 'on' : ''} ${can3d ? '' : 'off'}`}><input type="checkbox" disabled={!can3d} checked={can3d && reuse.includes(x._id)} onChange={(e) => setReuse((r) => (e.target.checked ? [...r, x._id] : r.filter((id) => id !== x._id)))} />
                {x.preview && <img src={x.preview} alt="" loading="lazy" />}<span><b>{x.name}</b><small className="muted">{x.kind === 'environment' ? 'Place' : 'Character'}{x.source?.title && ` from ${x.source.title}`}</small><Origin a={x} /></span></label>
            ))}</div>
          </section>
        )}
        <div className="row wrap"><Btn type="submit" kind="primary" disabled={busy || !prompt}>Create and start</Btn><Btn type="submit" value="draft" disabled={busy || !prompt}>Save as draft</Btn></div>
      </form>
    </Page>
  );
}
