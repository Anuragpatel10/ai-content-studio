import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Check, ChevronDown, FileText, Lightbulb, Sparkles, Volume2 } from 'lucide-react';
import { left, say, useAct, useGet, videoLink } from '../api.js';
import { NARRATORS, STYLES, TYPES, stylePic } from '../looks.js';
import CastPicker from '../CastPicker.jsx';
import VoiceChoice, { useUsual } from '../VoiceChoice.jsx';
import { Area, Art, Banner, Btn, Field, Input, Load, NeedChannel, Opt, Page, Select, Thumb, toast } from '../ui.jsx';

const day = (key) => new Date(`${key}T12:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
const LENGTHS = { long: [[150, '2–3 minutes'], [270, '4–5 minutes'], [450, '6–9 minutes'], [720, '10–14 minutes']], short: [[30, '30 seconds'], [45, '45 seconds'], [60, '60 seconds']] };
const FREE = { long: 'usually 2 to 12 minutes', short: 'usually 20 to 60 seconds' };
const SHORT = 'YouTube Short';
const HELLO = { Asha: 'नमस्ते, मैं आशा हूँ।', Mohan: 'नमस्ते, मैं मोहन हूँ।', Neel: 'नमस्ते, मैं नील हूँ।' };
const MAX_SCENES = 60;

/** The same sums as `sceneCount` (writer.js) and `splitScript` (catalog.js) on the server, to say what to expect. */
const sceneCount = (format, sec) => (format === 'short' ? Math.min(8, Math.max(3, Math.round(sec / 11))) : Math.min(40, Math.max(4, Math.round(sec / 30))));
function readScript(script) {
  const split = (by) => script.trim().split(by).map((s) => s.trim()).filter(Boolean);
  const blocks = split(/\n\s*\n/);
  const parts = blocks.length > 1 ? blocks : split('\n');
  const kept = parts.slice(0, MAX_SCENES);
  return { found: parts.length, scenes: kept.length, sec: kept.reduce((a, s) => a + Math.max(3, Math.round(s.split(/\s+/).length / 2.2)), 0) };
}
/** A topic holds 100 characters. The rest of a longer idea goes to the notes, so nothing is lost. */
const fromIdea = (title = '', why = '') => (title.length > 100 ? { title: title.slice(0, 100), note: `${title}\n${why}`.trim().slice(0, 500) } : { title, note: why.slice(0, 500) });
const defaults = (c) => ({ type: c.defaultType || 'Short story', style: c.defaultStyle || STYLES[0], voice: c.defaultVoice || NARRATORS[0] });
const shape = (format) => ({ format, durationSec: null }) // null: the writer decides;

const Frame = ({ tall }) => <i className={`nv-shape ${tall ? 'tall' : ''}`} />;

function Form({ channels }) {
  const [params] = useSearchParams();
  const [f, setF] = useState(() => {
    const c = channels.find((x) => x._id === params.get('channel')) ?? channels[0];
    const own = defaults(c);
    const type = TYPES.find(([t]) => t === params.get('type'))?.[0] ?? own.type;
    const format = params.get('format') ?? (type === SHORT ? 'short' : 'long');
    return { ...own, ...fromIdea(params.get('title') ?? '', params.get('why') ?? ''), type, ...shape(format === 'short' ? 'short' : 'long'), channel: c._id, slot: params.get('slot') ?? '', series: params.get('series') ?? '', idea: params.get('idea') ?? '', script: '' };
  });
  const [paste, setPaste] = useState(false);
  const [loud, setLoud] = useState(false);
  const [act, busy] = useAct();
  const go = useNavigate();
  const usual = useUsual(); const feeling = f.feeling ?? usual?.forNew;
  const engines = useGet('/summary').data?.engines;
  const videos = useGet('/videos').data?.items ?? [];
  const ideas = (useGet('/ideas').data?.items ?? []).filter((i) => !i.channel || (i.channel._id ?? i.channel) === f.channel).slice(0, 4);
  const mine = (useGet('/series').data ?? []).filter((s) => s.channel?._id === f.channel);
  const channel = channels.find((c) => c._id === f.channel);
  const series = mine.find((s) => s._id === f.series);
  const cast = f.cast ?? series?.cast ?? []; // the series decides until the user does
  const set = (patch) => setF((x) => ({ ...x, ...patch }));

  const pickChannel = (id) => { const own = defaults(channels.find((c) => c._id === id)); set({ ...own, ...((own.type === SHORT) !== (f.type === SHORT) && shape(own.type === SHORT ? 'short' : 'long')), channel: id, series: '', slot: '', cast: undefined }); };
  // "YouTube Short" is a type and a format, so the two follow each other.
  const pickType = (type) => set({ type, ...(type !== f.type && (type === SHORT ? f.format !== 'short' && shape('short') : f.type === SHORT && shape('long'))) });
  const pickFormat = (format) => format !== f.format && set({ ...shape(format), ...(format === 'long' && f.type === SHORT && { type: 'Short story' }) });
  const pickIdea = (i) => set({ ...fromIdea(i.topic ?? i.title, i.source === 'YouTube search' ? '' : i.why ?? ''), idea: i._id, ...(i.format && i.format !== f.format && shape(i.format)) });
  const hear = async () => { setLoud(true); try { await say(HELLO[f.voice.split(' · ')[0]], f.voice); } catch (e) { toast(e.message, true); } setLoud(false); };

  const topic = f.title.trim();
  const twin = topic && videos.find((v) => v.title.trim().toLowerCase() === topic.toLowerCase());
  const own = paste && f.script.trim() ? readScript(f.script) : null;
  const missing = !topic ? 'Type a topic to begin.' : paste && !own ? 'Paste your script to go on.' : null;
  const about = own ? `${own.scenes} ${own.scenes === 1 ? 'scene' : 'scenes'}, about ${left(own.sec)}` : f.durationSec ? `${LENGTHS[f.format].find(([n]) => n === f.durationSec)[1]}, about ${sceneCount(f.format, f.durationSec)} scenes` : `As long as the topic needs, ${FREE[f.format]}`;

  const submit = async (e) => {
    e.preventDefault();
    if (missing) return;
    const { script, series: picked, slot, idea, cast: _, style, voice, note, feeling: chosen, ...rest } = f;
    const v = await act('/videos', { body: { ...rest, setup: { style, voice, ...(chosen !== undefined && { speech: chosen ? 'feeling' : 'simple' }) }, characters: cast, ...(picked && { series: picked }), ...(slot && { slot }), ...(paste ? { script } : { note }) } });
    if (!v) return;
    if (idea) await act(`/ideas/${idea}`, { method: 'PATCH', body: { status: 'used' } });
    go(`/videos/${v._id}/${v.status === 'writing' ? 'writing' : 'script'}`);
  };
  return (
    <form onSubmit={submit} className="stack newvid">
      {engines && !engines.ok && <Banner tone="bad" title={engines.note} sub="Check this before you make a video."><Btn to="/system">Open System</Btn></Banner>}
      {f.slot && /^\d{4}-\d\d-\d\d$/.test(params.get('date')) && <p className="muted">Planned for {day(params.get('date'))}.</p>}

      <section className="card stack tight">
        <Field label="What is the video about?" hint="One sentence is enough."><Input className="input nv-big" value={f.title} onChange={(title) => set({ title, ...(!title.trim() && { idea: '' }) })} maxLength={100} required autoFocus={!f.title && matchMedia('(pointer: fine)').matches} placeholder="शेर और चतुर खरगोश की कहानी" /></Field>
        {twin && <p className="sm warn">You already have a video with this title. <Link to={videoLink(twin)}>Open it</Link></p>}
        {!topic && ideas.length > 0 && <div className="asked" style={{ margin: 0 }}><span className="muted sm">From your ideas:</span>{ideas.map((i) => <button type="button" key={i._id} onClick={() => pickIdea(i)}><Lightbulb size={12} /> {i.topic ?? i.title}</button>)}</div>}
        <div className={mine.length ? 'split' : ''}>
          <Field label="Channel"><span className="row"><Thumb art={channel.art || channel.cover} label={channel.name} size={66} /><Select value={f.channel} onChange={pickChannel} options={channels.map((c) => [c._id, c.name])} /></span></Field>
          {mine.length > 0 && <Field label="Series" hint={series ? `This becomes episode ${series.episodes.length + 1}.${paste || !series.episodes.length ? '' : ' The AI reads the earlier episodes first.'}` : 'Optional.'}><Select value={f.series} onChange={(id) => set({ series: id, cast: undefined })} options={[['', 'Not in a series'], ...mine.map((s) => [s._id, s.name])]} /></Field>}
        </div>
        {!paste && !channel.brief && <p className="muted sm">This channel has no brief yet. With one, the AI knows who watches and what tone you want. <Link to={`/channels/${channel._id}`} target="_blank">Write it in a new tab</Link></p>}
      </section>

      <section className="card stack tight">
        <div className="field" role="group" aria-label="Who writes the script?">
          <span>Who writes the script?</span>
          <div className="split nv-opts"><Opt on={!paste} icon={Sparkles} title="The AI writes it" sub="You read and correct it before anything is made." onClick={() => setPaste(false)} /><Opt on={paste} icon={FileText} title="I have a script" sub="Paste it. Your words stay as they are." onClick={() => setPaste(true)} /></div>
        </div>
        {paste ? (
          <>
            <Field label="Your script" hint="Leave a blank line between scenes."><Area rows={9} value={f.script} onChange={(script) => set({ script })} placeholder={'एक जंगल में एक शेर रहता था।\n\nएक दिन एक चतुर खरगोश उससे मिला।'} /></Field>
            {own && <p className={`sm ${own.found > MAX_SCENES || (f.format === 'short' && own.sec > 180) ? 'warn' : 'muted'}`} role="status">{own.found > MAX_SCENES ? `Your script has ${own.found} scenes. Only the first ${MAX_SCENES} are used.` : f.format === 'short' && own.sec > 180 ? `This is about ${left(own.sec)} long. A Short can be up to 3 minutes. Choose Landscape, or make it shorter.` : `The studio sees ${about}.`}</p>}
          </>
        ) : (
          <>
            <Field label="Notes for the writer" hint="Optional. What must be in the story, how it ends, or what to leave out."><Area rows={2} value={f.note} onChange={(note) => set({ note })} maxLength={500} /></Field>
            <CastPicker label="Who is in it" value={cast} onChange={(x) => set({ cast: x })} hint={cast.length ? 'The AI gives each of them a part.' : 'Optional. If you choose nobody, the AI uses a character only when the topic fits.'} />
          </>
        )}
      </section>

      <section className="card stack tight">
        <div className={paste ? '' : 'split'} style={{ '--cols': 'minmax(0, 2fr) minmax(0, 3fr)' }}>
          <div className="field" role="group" aria-label="Format"><span>Format</span><div className="nv-opts two"><Opt on={f.format === 'long'} icon={() => <Frame />} title="Landscape" sub="16:9" onClick={() => pickFormat('long')} /><Opt on={f.format === 'short'} icon={() => <Frame tall />} title="Short" sub="9:16" onClick={() => pickFormat('short')} /></div></div>
          {!paste && <div className="field" role="group" aria-label="Length"><span>Length</span><div className="nv-opts len"><Opt on={!f.durationSec} title="Fit the topic" sub={FREE[f.format].replace('usually', 'Usually')} onClick={() => set({ durationSec: null })} />{LENGTHS[f.format].map(([n, text]) => <Opt key={n} on={f.durationSec === n} title={text} sub={`About ${sceneCount(f.format, n)} scenes`} onClick={() => set({ durationSec: n })} />)}</div></div>}
        </div>
      </section>

      <section className="card"><VoiceChoice feeling={feeling} usual={usual} onChange={(x) => set({ feeling: x })} /></section>

      <div className="field" role="group" aria-label="Video type">
        <h2 className="sect" style={{ margin: '0 0 6px' }}>Video type</h2>
        <div className="grid looks two-up">
          {TYPES.map(([t, icon, tone, art]) => (
            <button type="button" key={t} className={`pick ${f.type === t ? 'on' : ''}`} aria-pressed={f.type === t} onClick={() => pickType(t)}>
              <Art art={art} icon={icon} tone={tone} ratio="16/9" />
              <span className="row lbl" style={{ gap: 5 }}><b className="grow" style={{ fontSize: 13 }}>{t}</b>{f.type === t && <Check size={16} color="var(--red)" />}</span>
            </button>
          ))}
        </div>
      </div>

      <details className="card nv-look">
        <summary><Thumb art={stylePic(f.style)} label={f.style} size={66} /><span className="grow"><b>{feeling ? 'Art style' : 'Art style and narrator'}</b><small>{f.style}{!feeling && `, ${f.voice.split(' · ')[0]}`}{f.style === defaults(channel).style && f.voice === defaults(channel).voice ? '. From your channel.' : '. For this video only.'}</small></span><ChevronDown size={17} aria-hidden /></summary>
        <div className="stack tight">
          <div className="grid looks two-up" role="group" aria-label="Art style">
            {STYLES.map((s) => <button type="button" key={s} className={`pick ${f.style === s ? 'on' : ''}`} aria-pressed={f.style === s} onClick={() => set({ style: s })}><Art art={stylePic(s)} label={s} ratio="16/9" /><span className="row lbl" style={{ gap: 5 }}><b className="grow" style={{ fontSize: 13 }}>{s}</b>{f.style === s && <Check size={16} color="var(--red)" />}</span></button>)}
          </div>
          {!feeling && <div className="row" style={{ alignItems: 'flex-end', maxWidth: 420 }}><div className="grow"><Field label="Narrator"><Select value={f.voice} onChange={(voice) => set({ voice })} options={NARRATORS} /></Field></div><Btn type="button" style={{ minHeight: 41 }} disabled={loud} onClick={hear}><Volume2 size={15} />{loud ? 'Getting the voice…' : 'Listen'}</Btn></div>}
        </div>
      </details>

      <section className="card save sticky">
        <div className="grow"><b>{missing ?? about}</b><p className="muted sm">{paste ? 'Next you check the scenes.' : 'Next you read the script.'} No picture or voice is made before you choose Produce video.</p></div>
        <Btn kind="primary" type="submit" disabled={busy || !!missing}>{busy ? 'Starting…' : paste ? 'Use this script' : 'Write the script'}</Btn>
      </section>
    </form>
  );
}

export default function NewVideo() {
  const q = useGet('/channels');
  return <Page crumb="New video" eyebrow="Make / New video" title="Make a new video" sub="Say what it is about. The rest is already set for your channel, and you can change it."><Load q={q}>{(c) => (c.length ? <Form channels={c} /> : <NeedChannel sub="Every video belongs to a channel. Its brief tells the AI how to write, and its audience is used for every upload." />)}</Load></Page>;
}
