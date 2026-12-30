import { useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Check, ChevronDown, Film, Lightbulb, SlidersHorizontal, Wand2 } from 'lucide-react';
import { api, useAct, useGet } from '../../api.js';
import { Area, Art, Btn, Field, Input, Load, Opt, Page, Select } from '../../ui.jsx';
import { FILM_PICS } from '../../looks.js';
import LimitFields, { asText, fromText } from './Limits.jsx';
import CastPicker from '../../CastPicker.jsx';
import VoiceChoice, { useUsual } from '../../VoiceChoice.jsx';
import { forBrief, lessonText } from '../WhatWorks.jsx';
import { AUTONOMY, MODES, Pill, modeName, span } from './shared.jsx';

const LENGTHS = [[10, '10 seconds'], [20, '20 seconds'], [30, '30 seconds'], [60, '1 minute'], [120, '2 minutes'], [180, '3 minutes']];
const SIZES = [[360, '360p, quick draft'], [720, '720p'], [1080, '1080p'], [2160, '4K, very slow']];
const lengthName = (n) => LENGTHS.find(([x]) => x === n)?.[1] ?? `${n} seconds`;
const EXAMPLES = [['A little rabbit finds a star that fell from the sky', 'animation-3d'], ['How plants drink water, explained for children', 'explainer'], ['An advert for a handmade clay lamp', 'advert']];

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

/** What did well on a linked channel. Clear results are used unless you say no, hints only when you choose them. */
function useLessons() {
  const q = useGet('/what-works', { staleTime: 60_000 });
  const [channel, setChannel] = useState(null);
  const [choice, setChoice] = useState({}); // by key, only what the person changed
  const channels = q.data?.channels ?? [];
  const c = channels.find((x) => x.channel._id === (channel ?? (channels.length === 1 ? channels[0].channel._id : '')));
  const found = c?.traits.filter((t) => t.sure !== 'none') ?? [];
  const offered = found.filter(forBrief).slice(0, 12);
  const used = (t) => choice[t.key] ?? t.sure === 'clear';
  return { channels, c, need: q.data?.need, error: q.error, offered, own: found.filter((t) => !forBrief(t)), used, pick: (id) => { setChannel(id); setChoice({}); }, turn: (t, on) => setChoice((x) => ({ ...x, [t.key]: on })), chosen: offered.filter(used).map((t) => ({ key: t.key, text: lessonText(t), sure: t.sure })) };
}
function Learned({ l }) {
  if (l.error) return <p className="muted sm">The lessons from your channel could not load, so the film is made without them. {l.error.message}</p>;
  if (!l.channels.length) return null;
  return (
    <section className="card stack tight"><div><h2>Lessons from your channel</h2><p className="muted sm">Ticked lessons go into the creative brief. They only shape details; your request comes first. <Link className="lnk" to="/analytics/what-works">See the numbers</Link></p></div>
      {l.channels.length > 1 && <Field label="Which channel is this film for?"><Select value={l.c?.channel._id ?? ''} options={[['', 'No channel'], ...l.channels.map((x) => [x.channel._id, x.channel.name])]} onChange={l.pick} /></Field>}
      {l.c && l.c.measured < l.need && <p className="muted sm">{l.c.measured} of the {l.need} public videos needed so far, so there are no lessons yet.</p>}
      {l.c && l.c.measured >= l.need && !l.offered.length && <p className="muted sm">No topic or kind of picture stands out yet, so nothing goes into the brief.</p>}
      {l.offered.length > 0 && <div className="choices">{l.offered.map((t) => <label key={t.key} className={`choice ${l.used(t) ? 'on' : ''}`}><input type="checkbox" checked={l.used(t)} onChange={(e) => l.turn(t, e.target.checked)} /><span><b>{lessonText(t)}</b><small className="muted">{t.sure === 'clear' ? 'Clear' : 'Only a hint, it can be luck'}</small></span></label>)}</div>}
      {l.own.length > 0 && <div><h3>For you to decide</h3><p className="muted sm">You choose the title and length yourself, so these are not given to the AI.</p><ul className="dots sm">{l.own.map((t) => <li key={t.key}>{lessonText(t)}{t.sure === 'hint' && <span className="muted"> · only a hint</span>}</li>)}</ul></div>}
    </section>
  );
}

/** `like` is a finished or planned film whose idea and settings are copied. */
function Form({ films, like }) {
  const go = useNavigate();
  const [params] = useSearchParams();
  const [act, busy] = useAct();
  const modes = useGet('/movies/modes', { staleTime: 60_000 });
  const library = useGet('/movies/library');
  const [reuse, setReuse] = useState(() => params.getAll('library'));
  const people = useGet('/characters');
  const [cast, setCast] = useState(() => like?.characters ?? params.getAll('character'));
  const [f, setF] = useState(() => ({
    prompt: like?.prompt ?? params.get('prompt') ?? '', title: '', mode: like ? like.mode ?? (like.mode === null ? 'auto' : 'animation-3d') : params.get('mode') in MODES ? params.get('mode') : params.has('library') ? 'animation-3d' : 'auto',
    autonomy: like?.autonomy ?? 'autonomous', language: like?.language ?? 'Hindi', durationSec: like?.durationSec ?? 20, height: like?.height ?? 1080, fps: like?.fps ?? 24, ...(like?.voice && { voice: like.voice }),
  }));
  const usual = useUsual();
  const learned = useLessons();
  const [lim, setLim] = useState(() => asText(like?.limits));
  const more = useRef(null);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const prompt = f.prompt.trim();
  const list = modes.data?.modes ?? [];
  const items = library.data?.items ?? [];
  const can3d = ['auto', 'animation-3d'].includes(f.mode);
  const chosen = can3d ? reuse.filter((id) => items.some((x) => x._id === id)) : [];
  const who = cast.filter((id) => people.data?.some((c) => c._id === id)); // one that was removed since is left out
  const info = list.find((m) => m.id === f.mode);
  const lengths = LENGTHS.some(([n]) => n === f.durationSec) ? LENGTHS : [...LENGTHS, [f.durationSec, lengthName(f.durationSec)]].sort((a, b) => a[0] - b[0]);
  // The best guess for the time is a real film of the same kind and about the same length.
  const past = films.filter((p) => p.status === 'completed' && p.elapsedMs && (p.mode ?? 'animation-3d') === f.mode).sort((a, b) => Math.abs(a.durationSec - f.durationSec) - Math.abs(b.durationSec - f.durationSec))[0];
  const free = !(+lim.usd > 0 || +lim.credits > 0);

  const send = async (start) => {
    const body = { ...f, prompt, title: f.title.trim(), height: +f.height, fps: +f.fps, auto: f.autonomy === 'autonomous', limits: fromText(lim), library: chosen, characters: who, lessons: learned.chosen };
    const p = await act('/movies', { body });
    const id = p?._id ?? p?.project?._id;
    if (!id) return;
    if (start) await act(`/movies/${id}/start`);
    go(`/movies/${id}/overview`);
  };
  const submit = (e) => { e.preventDefault(); send(e.nativeEvent.submitter?.value !== 'draft'); };
  const kind = (id, name, art, icon, limited) => (
    <button type="button" key={id} className={`pick ${f.mode === id ? 'on' : ''}`} aria-pressed={f.mode === id} onClick={() => set('mode')(id)}>
      <Art art={art} icon={icon} ratio="16/9" /><span className="row lbl" style={{ gap: 5 }}><b className="grow" style={{ fontSize: 13 }}>{name}</b>{limited && <Pill tone="warn">Limited</Pill>}{f.mode === id && <Check size={16} color="var(--sec)" />}</span>
    </button>
  );

  return (
    // A field inside the closed settings cannot show its message, so open them first.
    <form className="stack newvid film-form" onSubmit={submit} onInvalidCapture={(e) => { if (more.current?.contains(e.target)) more.current.open = true; }}>
      <section className="card stack tight">
        <Field label="What should the film be about?" hint="One sentence is enough. A full script works too."><Area className="input nv-big" rows={3} required maxLength={8000} value={f.prompt} onChange={set('prompt')} autoFocus={!f.prompt && matchMedia('(pointer: fine)').matches} /></Field>
        {!prompt && <div className="asked" style={{ margin: 0 }}><span className="muted sm">For example:</span>{EXAMPLES.map(([t, mode]) => <button type="button" key={t} onClick={() => setF((x) => ({ ...x, prompt: t, mode }))}><Lightbulb size={12} /> {t}</button>)}</div>}
      </section>

      <div className="field" role="group" aria-label="Kind of film">
        <h2 className="sect" style={{ margin: '0 0 6px' }}>Kind of film</h2>
        <div className="grid looks two-up">
          {kind('auto', 'Let the studio choose', '', Wand2)}
          {list.map((m) => kind(m.id, m.name ?? MODES[m.id], FILM_PICS[m.id], Film, m.ready === false))}
        </div>
        <p className="muted sm" style={{ fontWeight: 400 }} aria-live="polite">{f.mode === 'auto' ? 'The studio reads your idea and proposes the kind in its creative brief.' : [info?.description, info?.note].filter(Boolean).join(' ')}{info?.ready === false && <> <Link to="/movies/providers">See how to set one up</Link></>}</p>
        {modes.isError && <p className="muted sm">The list of kinds could not load, so the studio will choose. {modes.error.message}</p>}
        {f.mode === 'auto' && prompt && <Suggest prompt={prompt} pick={set('mode')} />}
      </div>

      <section className="card stack">
        <div className="field" role="group" aria-label="Length"><span>Length</span><div className="nv-opts len">{lengths.map(([n, text]) => <Opt key={n} on={f.durationSec === n} title={text} onClick={() => set('durationSec')(n)} />)}</div></div>
        <div className="field" role="group" aria-label="Language"><span>Language of the voices and text</span><div className="nv-opts two" style={{ maxWidth: 420 }}>{['Hindi', 'English'].map((l) => <Opt key={l} on={f.language === l} title={l} onClick={() => set('language')(l)} />)}</div></div>
        <VoiceChoice usual={usual} feeling={f.voice ? f.voice === 'ai-voice' : usual?.forNew} onChange={(x) => set('voice')(x ? 'ai-voice' : 'studio')} />
        <div className="field" role="group" aria-label="How much do you want to decide?"><span>How much do you want to decide?</span><div className="nv-opts film-level">{Object.entries(AUTONOMY).map(([k, [title, sub]]) => <Opt key={k} on={f.autonomy === k} title={title} sub={sub} onClick={() => set('autonomy')(k)} />)}</div><small>The studio never publishes anything by itself.</small></div>
      </section>

      {people.data?.length > 0 && <section className="card"><CastPicker label="Who is in it" value={who} onChange={setCast} max={6} hint={who.length ? `Each of them gets a part and looks and sounds as saved under Characters.${who.length === 6 ? ' Six is the most.' : ''}` : 'Optional. If you choose nobody, a character is used only when your text names it.'} /></section>}

      {items.length > 0 && can3d && (
        <section className="card stack tight"><div><h2>Use a character or place again</h2><p className="muted sm">Optional. These are 3D models from your library, so choosing one makes this a 3D film.</p></div>
          <div className="choices">{items.map((x) => (
            <label key={x._id} className={`choice ${reuse.includes(x._id) ? 'on' : ''}`}><input type="checkbox" checked={reuse.includes(x._id)} onChange={(e) => setReuse((r) => (e.target.checked ? [...r, x._id] : r.filter((id) => id !== x._id)))} />
              {x.preview && <img src={x.preview} alt="" loading="lazy" />}<span><b>{x.name}</b><small className="muted">{x.kind === 'environment' ? 'Place' : x.character ? `3D model of ${x.character.name}` : 'Character'}{x.source?.title && ` from ${x.source.title}`}</small></span></label>
          ))}</div>
        </section>
      )}

      <Learned l={learned} />

      <details className="card nv-look" ref={more}>
        <summary><span className="icon-box"><SlidersHorizontal size={17} /></span><span className="grow"><b>Title, quality and limits</b><small>{f.height === 2160 ? '4K' : `${f.height}p`}, {f.fps} frames a second, {free ? 'no money spent' : 'paid services allowed'}{lim.calls && `, at most ${lim.calls} AI calls`}{lim.minutes && ` and ${lim.minutes} minutes`}</small></span><ChevronDown size={17} aria-hidden /></summary>
        <div className="stack">
          <Field label="Title" hint="Leave empty to use the first words of your idea."><Input value={f.title} maxLength={100} onChange={set('title')} /></Field>
          <div className="grid two-up" style={{ '--n': 2 }}>
            <Field label="Picture size"><Select options={SIZES} value={f.height} onChange={(v) => set('height')(+v)} /></Field>
            <Field label="Frames per second"><Select options={[[24, '24'], [30, '30']]} value={f.fps} onChange={(v) => set('fps')(+v)} /></Field>
          </div>
          <p className="muted sm">Films are made wide (16:9). When the film is finished, the editor can also export it tall (9:16) or square (1:1).</p>
          <div><h3>Limits</h3><p className="muted sm">The film pauses and tells you why when it reaches one of these.</p></div>
          <LimitFields value={lim} onChange={setLim} />
        </div>
      </details>

      <section className="card save sticky film-end">
        <div className="grow"><b>{prompt ? `${f.mode === 'auto' ? (chosen.length ? modeName('animation-3d') : 'The studio chooses the kind') : modeName(f.mode)}, ${lengthName(f.durationSec)}, ${f.language}` : 'Describe the film to begin.'}</b><p className="muted sm">{past ? `Your film “${past.title}” (${lengthName(past.durationSec)}) took ${span(past.elapsedMs)}.` : 'You can leave the page while the film is made.'}</p></div>
        <Btn type="submit" value="draft" disabled={busy || !prompt}>Save as draft</Btn><Btn type="submit" kind="primary" disabled={busy || !prompt}>{busy ? 'Starting…' : 'Make the film'}</Btn>
      </section>
    </form>
  );
}

export default function NewProduction() {
  const [params] = useSearchParams();
  const q = useGet('/movies');
  const id = params.get('like');
  return (
    <Page crumb="AI studio / New film" eyebrow="Make / AI studio" title="New film" sub="Describe the film. Everything else already has a sensible setting." action={<Btn to="/movies">All films</Btn>}>
      <Load q={q}>{({ projects }) => <Form key={id ?? ''} films={projects} like={projects.find((p) => p._id === id)} />}</Load>
    </Page>
  );
}
