import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ChevronDown, StickyNote } from 'lucide-react';
import { num, useAct, useGet, when } from '../../api.js';
import { Bar, Btn, Confirm, Empty, Load, Page, Select, Thumb } from '../../ui.jsx';
import { GATES, Json, Pill, Section, nice, span } from './shared.jsx';

/** What each step does, in plain words. The key is the action of an agent. */
const STEP = {
  'write-brief': 'Write the creative brief', 'choose-mode': 'Choose the kind of film', 'plan-production': 'Plan the film', 'assign-production': 'Share out the work', deliver: 'Deliver the film',
  'write-script': 'Write the script of a 3D film', 'write-motion-script': 'Write the script of other films', 'draw-storyboard': 'Plan the shots',
  'design-character': 'Design a character', 'design-environment': 'Design a place', 'build-set': 'Build a place', 'build-prop': 'Build an object',
  'character-references': 'Draw a character', 'environment-reference': 'Draw a place', 'slide-picture': 'Draw a picture for a scene', 'generate-clip': 'Make a moving shot',
  'reuse-design': 'Take a design from the library', 'reuse-model': 'Take a 3D model from the library', 'generate-character': 'Make a 3D character', 'process-model': 'Clean a 3D model', 'check-model': 'Check a 3D model',
  'rig-character': 'Give a character a skeleton', 'animate-character': 'Make a character move', 'plan-cameras': 'Plan the cameras', 'build-scene': 'Put a scene together', 'direct-timeline': 'Put the scenes in order',
  'build-slide': 'Lay out a scene', 'direct-motion': 'Set the movement', 'record-voices': 'Record the voices', 'mix-sound': 'Mix the sound', 'render-scene': 'Make the pictures of one scene', 'assemble-video': 'Join everything into a video',
  'review-film': 'Check the finished 3D film', 'review-motion': 'Check other finished films', 'export-edit': 'Export your edit',
};

/** One line per step. A failed try is stored without the name of the tool, so the rows of one step belong together. */
function stepsOf(items) {
  const by = new Map();
  for (const { key, value: v } of items) {
    const id = key.split('/')[1] ?? key;
    const s = by.get(id) ?? { id, runs: 0, failed: 0, ms: 0 };
    by.set(id, { ...s, runs: s.runs + (v?.runs ?? 0), failed: s.failed + (v?.failed ?? 0), ms: s.ms + (v?.totalMs ?? 0) });
  }
  return [...by.values()].map((s) => ({ ...s, avg: s.runs > s.failed ? s.ms / (s.runs - s.failed) : 0 })).sort((a, b) => b.avg - a.avg);
}

/** What a note is about, and its words. */
function read(m) {
  const text = typeof m.value === 'string' ? m.value : m.value?.text;
  const d = m.kind === 'decision' && text?.match(/^(.+?) (approved|rejected): ([\s\S]+)$/);
  if (d) { const what = GATES[d[1].replaceAll(' ', '-')] ?? nice(d[1]); return [`${what}: ${d[2] === 'approved' ? 'approved' : 'sent back'}`, d[3], 'Your note', 'sec']; }
  if (m.kind === 'lesson') return ['A problem that was repaired', text, 'From the studio', 'sky'];
  return [nice(m.kind), text, 'Note', 'wait'];
}

function Note({ m, onForget }) {
  const [title, text, from, tone] = read(m);
  return (
    <li className="row mem-note"><div className="grow stack tight"><div className="row wrap"><h3>{title}</h3><Pill tone={tone}>{from}</Pill></div>
      {text ? <p className="pre">{text}</p> : <Json value={m.value} />}
      <p className="muted sm">{[when(m.createdAt), m.uses > 0 ? `given to the AI ${num(m.uses)} ${m.uses === 1 ? 'time' : 'times'}` : 'not used yet'].filter(Boolean).join(' · ')}</p></div>
      <Btn aria-label={`Forget: ${title}`} onClick={() => onForget(m)}>Forget</Btn></li>
  );
}

function Times({ items, onClear }) {
  const all = stepsOf(items);
  const shown = all.filter((s) => s.avg >= 1000 || s.failed > 0);
  const quick = all.length - shown.length;
  const max = Math.max(1, ...shown.map((s) => s.avg));
  return (
    <details className="fm-fold"><summary className="card"><span className="grow"><b>How long each step takes</b><small>{all[0].avg > 0 ? `Slowest: ${(STEP[all[0].id] ?? nice(all[0].id)).toLowerCase()}, ${span(all[0].avg)} on average` : 'Measured over all films'}</small></span><ChevronDown size={18} aria-hidden /></summary>
      <section className="card stack">
        <p className="muted sm">Average of all your films, slowest first. This is only for you to see. It does not change how films are made.</p>
        {shown.length > 0 && <ul className="list last">{shown.map((s) => { const name = STEP[s.id] ?? nice(s.id); return (
          <li key={s.id} className="mem-step"><span><b>{name}</b><small>Done {num(s.runs - s.failed)} {s.runs - s.failed === 1 ? 'time' : 'times'}{s.failed > 0 && <span className="mem-bad"> · failed {num(s.failed)} {s.failed === 1 ? 'time' : 'times'}</span>}</small></span><Bar v={(s.avg / max) * 100} label={`${name}, compared with the slowest step`} /><span className="mono sm">{span(s.avg)}</span></li>
        ); })}</ul>}
        {quick > 0 && <p className="muted sm">{shown.length ? `${quick} more ${quick === 1 ? 'step takes' : 'steps take'}` : `${quick === 1 ? 'The only step takes' : `All ${quick} steps take`}`} less than a second.</p>}
        <div><Btn onClick={onClear}>Clear these times</Btn></div>
      </section>
    </details>
  );
}

export default function Memory() {
  const [params, setParams] = useSearchParams();
  const film = params.get('project') ?? '';
  const q = useGet('/movies/memory');
  const films = useGet('/movies');
  const [act, busy] = useAct();
  const [gone, setGone] = useState(null);
  const [clear, setClear] = useState(false);
  const forget = async () => { if (await act(`/movies/memory/${gone._id}`, { method: 'DELETE' }, 'Forgotten')) setGone(null); };
  const wipe = async () => { if (await act('/movies/memory/times', { method: 'DELETE' }, 'Times cleared')) setClear(false); };
  const known = new Map((films.data?.projects ?? []).map((p) => [p._id, p]));
  const name = (id) => known.get(id)?.title || 'Untitled film';
  return (
    <Page crumb="AI studio / Memory" eyebrow="Make / AI studio" title="Memory" sub="Notes the AI follows while it makes a film, and how long the work takes.">
      <Section />
      <Load q={q}>{({ items = [] }) => {
        const times = items.filter((m) => m.kind === 'tool');
        const notes = items.filter((m) => m.kind !== 'tool');
        const groups = Object.entries(Object.groupBy(notes, (m) => m.project ?? ''));
        // A film from the address stays in the list, also when its last note is gone.
        const ids = [...new Set([...groups.map(([id]) => id), film])].filter(Boolean);
        const shown = groups.filter(([id]) => !film || id === film);
        return (
          <div className="stack">
            {(ids.length > 1 || film) && <div><Select className="btn film-pick" aria-label="Film" value={film} onChange={(v) => setParams(v ? { project: v } : {}, { replace: true })} options={[['', 'All films'], ...ids.map((id) => [id, name(id)])]} /></div>}
            {!shown.length && <Empty icon={StickyNote} title={film && notes.length ? 'No notes for this film' : 'No notes yet'} sub="When a film waits for your approval, you can send the work back with a note. The note is kept here. The studio also keeps a note when it repairs a problem in a film."><Btn to={film ? `/movies/${film}/overview` : '/movies'}>{film ? 'Open the film' : 'See your films'}</Btn></Empty>}
            {shown.map(([id, list]) => (
              <section key={id} className="card stack">
                <div className="row">{known.get(id) && <Thumb art={known.get(id).art} label={name(id)} />}<div className="grow"><h2>{known.get(id) ? <Link to={`/movies/${id}/overview`}>{name(id)}</Link> : name(id)}</h2><p className="muted sm">{list.length} {list.length === 1 ? 'note' : 'notes'}</p></div></div>
                <ul className="list last">{list.map((m) => <Note key={m._id} m={m} onForget={setGone} />)}</ul>
              </section>
            ))}
            {shown.length > 0 && <p className="muted sm">The AI reads the 12 newest notes of a film when it writes the script or plans the shots again. Notes never go to another film.</p>}
            {times.length > 0 && <Times items={times} onClear={() => setClear(true)} />}
          </div>
        );
      }}</Load>
      {gone && <Confirm title="Forget this note?" text="The AI will not read it again. Work that is already done stays the same." yes="Forget" busy={busy} onYes={forget} onClose={() => setGone(null)} />}
      {clear && <Confirm title="Clear these times?" text="The studio starts measuring again with your next film. Your films and notes stay the same." yes="Clear" busy={busy} onYes={wipe} onClose={() => setClear(false)} />}
    </Page>
  );
}
