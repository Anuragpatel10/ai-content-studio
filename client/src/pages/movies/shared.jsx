import { useEffect, useState } from 'react';
import { Tabs } from '../../ui.jsx';
import { Box, Clapperboard, FileText, Film, Images, LayoutPanelTop, Mountain, PersonStanding, ShieldCheck, UserRound } from 'lucide-react';

export const STAGES = [
  ['script', 'Script', FileText], ['storyboard', 'Storyboard', LayoutPanelTop], ['characters', 'Characters', UserRound], ['images', 'Images', Images], ['models', '3D models', Box],
  ['animation', 'Animation', PersonStanding], ['scene', 'Scene', Mountain], ['rendering', 'Rendering', Film], ['qa', 'QA', ShieldCheck], ['final', 'Final video', Clapperboard],
];
/** Films from before the modes existed are 3D. null: the studio still has to choose. */
export const is3d = (p) => p.mode === undefined || p.mode === 'animation-3d';
const ONLY_3D = ['characters', 'models', 'animation'];
const PLAIN = { scene: 'Scenes', images: 'Pictures and clips' };
/** The stages this film really has. A stage that belongs to 3D, or that the production went past without using, is not "waiting". */
export function stagesFor(p) {
  const at = (k) => p.stages?.[k] ?? 'pending';
  if (is3d(p)) return p.status === 'completed' ? STAGES.filter(([k]) => at(k) !== 'pending') : STAGES;
  const last = STAGES.findLastIndex(([k]) => at(k) !== 'pending');
  return STAGES.filter(([k], i) => at(k) !== 'pending' || (i > last && !ONLY_3D.includes(k))).map(([k, l, I]) => [k, PLAIN[k] ?? l, I]);
}

export const MODES = { 'animation-3d': '3D animation', explainer: 'Explainer', advert: 'Advertisement', 'animation-2d': '2D illustrated story', 'anime-3d': '3D anime film', realistic: 'Realistic video' };
/** What a new film can be. The other names are for films made before. */
export const OFFERED = Object.entries(MODES).filter(([k]) => !['animation-3d', 'realistic'].includes(k));
export const modeName = (m) => (m ? MODES[m] ?? nice(m) : 'Kind not chosen yet');
export const AUTONOMY = {
  autonomous: ['Autonomous', 'Never stops for approval. You see the finished film.'],
  supervised: ['Supervised', 'Stops three times: you approve the brief, the script and the final video.'],
  manual: ['Manual', 'Stops at every checkpoint and waits for you.'],
};

/** The pages of the AI studio. */
export const Section = () => <Tabs items={[['/movies', 'Films'], ['/movies/team', 'Studio team'], ['/movies/providers', 'Providers'], ['/movies/memory', 'Memory']]} />;
export const Pill = ({ tone = 'wait', children }) => <span className="badge" style={{ '--t': `var(--${tone})` }}>{children}</span>;
/** Text from the server that may be a sentence, a number, a list or an object. */
export const words = (v) => (v == null || v === '' ? '' : Array.isArray(v) ? v.map(words).join(', ') : typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${nice(k)}: ${words(x)}`).join(', ') : String(v));

const STATE = {
  draft: ['Draft', 'wait'], pending: ['Waiting', 'wait'], queued: ['Queued', 'wait'], running: ['Working', 'work'], working: ['Working', 'work'], paused: ['Paused', 'warn'],
  waiting: ['Needs approval', 'warn'], waiting_for_approval: ['Needs approval', 'warn'], completed: ['Done', 'ok'], done: ['Done', 'ok'], approved: ['Approved', 'ok'],
  rejected: ['Rejected', 'bad'], failed: ['Failed', 'bad'], cancelled: ['Cancelled', 'wait'], interrupted: ['Interrupted', 'warn'], idle: ['Idle', 'wait'],
};
export const State = ({ s, children }) => { const [label, tone] = STATE[s] ?? [s, 'wait']; return <span className="badge" style={{ '--t': `var(--${tone})` }}>{children ?? label}</span>; };
export const stateName = (s) => STATE[s]?.[0] ?? s;
export const GATES = { 'creative-brief': 'Creative brief', script: 'Script', 'character-design': 'Character design', 'environment-design': 'Environment design', 'character-3d': '3D character', 'animation-preview': 'Animation', 'final-video': 'Final video' };

/** "image-to-3d" → "Image to 3d". Used only where the server gives no name. */
export const nice = (s = '') => { const t = s.replaceAll('-', ' ').replace(/\b3d\b/, '3D'); return t.charAt(0).toUpperCase() + t.slice(1); };
export const span = (ms) => {
  if (!ms) return '–';
  const s = Math.round(ms / 1000);
  return s < 1 ? '<1 s' : s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
};
export const cost = (c) => [`$${(c?.usd ?? 0).toFixed(2)}`, c?.credits > 0 && `${c.credits} credits`].filter(Boolean).join(' + ');
export const live = (s) => ['running', 'paused', 'waiting_for_approval'].includes(s);

/** Where something really came from. Fallback geometry is always marked. */
export const Origin = ({ a }) => (
  <span className="origin">{a.procedural && <span className="badge" style={{ '--t': 'var(--warn)' }}>Procedural</span>}<span className="muted sm">{a.label || a.provider}</span></span>
);

export const StageStrip = ({ p }) => {
  const list = stagesFor(p);
  const at = (k) => stateName(p.stages?.[k] ?? 'pending');
  return <ol className="stage-strip" style={{ '--n': list.length }} aria-label="Stages">{list.map(([k, label]) => <li key={k} data-s={p.stages?.[k] ?? 'pending'} title={`${label}: ${at(k)}`}><span className="sr">{label}: {at(k)}</span></li>)}</ol>;
};

/** Newest version of each artifact, in the order given. */
export function latest(artifacts) {
  const top = new Map();
  for (const a of artifacts) { const k = `${a.kind}/${a.name}`; if (!top.has(k) || top.get(k).version < a.version) top.set(k, a); }
  return [...top.values()];
}

const FIXED = { brief: 'Creative brief', script: 'Script', storyboard: 'Storyboard', poster: 'Cover picture', subtitles: 'Subtitles', manifest: 'Production summary', quality: 'Quality checks', mix: 'Full sound', 'mix-music': 'Music', 'mix-without-music': 'Sound without music', edit: 'Your edit' };
/** Names people know for the files of a film. Files are named after ids such as "star-falls-line-1"; the tasks know what each id is called. */
export function namer(d) {
  const names = {};
  for (const t of d.tasks) {
    const id = t.taskId.match(/\.(scene|render|art|design|set)\.(.+)$/);
    if (!id) continue;
    const name = ['design', 'set'].includes(id[1]) ? t.title.match(/^(?:Take|Design|Build) (.+?)(?: from the library| in 3D)?$/)?.[1] : t.title.match(/"(.+)"/)?.[1];
    if (name) names[id[2]] ??= name;
  }
  const ids = Object.keys(names).sort((a, b) => b.length - a.length);
  return (a) => {
    if (a.kind === 'video') return a.name === d.project.slug ? 'The film' : 'Exported film';
    if (a.kind === 'movie') return 'Timeline';
    if (FIXED[a.name]) return FIXED[a.name];
    const id = ids.find((x) => a.name === x || a.name.startsWith(`${x}-`));
    if (!id) return nice(a.name);
    const rest = a.name.slice(id.length + 1).replace('optimized', 'ready for the film');
    return rest ? `${names[id]}: ${nice(rest).toLowerCase()}` : names[id];
  };
}

/** A JSON file from the project folder. */
export function useFile(url) {
  const [s, set] = useState({});
  useEffect(() => {
    if (!url) return undefined;
    const stop = new AbortController();
    set({});
    fetch(url, { signal: stop.signal }).then((r) => { if (!r.ok) throw new Error('The file could not be read'); return r.json(); }).then((data) => set({ data }), (e) => { if (!stop.signal.aborted) set({ error: e.message }); });
    return () => stop.abort();
  }, [url]);
  return s;
}
export const Json = ({ value }) => <pre className="json mono" tabIndex={0}>{typeof value === 'string' ? value : JSON.stringify(value, null, 2)}</pre>;
