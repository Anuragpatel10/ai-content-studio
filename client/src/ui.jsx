import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, NavLink } from 'react-router';
import { Check, Image as ImageIcon, Play, Sparkle } from 'lucide-react';
import { fmt, mmss, src, videoLink, when } from './api.js';

/* toasts */
let toasts = [];
const subs = new Set();
const emit = (next) => { toasts = next; subs.forEach((f) => f()); };
export function toast(text, bad = false) {
  const t = { id: Math.random(), text, bad };
  emit([...toasts.slice(-3), t]);
  setTimeout(() => emit(toasts.filter((x) => x !== t)), bad ? 7000 : 3500);
}
export function Toasts() {
  const list = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => toasts);
  return <div className="toasts" role="status" aria-live="polite">{list.map((t) => <div key={t.id} className={`toast ${t.bad ? 'bad' : ''}`}>{t.text}</div>)}</div>;
}

export const CrumbContext = createContext(() => {});

/** Page heading; `crumb` also feeds the top bar and the tab title. */
export function Page({ crumb, eyebrow, title, sub, action, art, children }) {
  const setCrumb = useContext(CrumbContext);
  useEffect(() => { setCrumb(crumb); document.title = `${crumb} · Content Studio`; }, [crumb, setCrumb]);
  return (
    <>
      <div className="head">
        <div className={src(art) && 'with-art'}>
          {src(art) && <Thumb art={art} size={142} />}
          <div>
            <p className="eyebrow">{eyebrow}</p>
            <h1>{title}</h1>
            {sub && <p className="sub">{sub}</p>}
          </div>
        </div>
        {action && <div>{action}</div>}
      </div>
      {children}
    </>
  );
}

export function Btn({ to, kind = '', className = '', children, ...rest }) {
  const cls = `btn ${kind} ${className}`;
  return to ? <Link className={cls} to={to} {...rest}>{children}</Link> : <button type="button" className={cls} {...rest}>{children}</button>;
}

const STATUS = {
  review: ['Needs review', 'warn'], ready: ['Ready', 'ok'], published: ['Published', 'ok'], failed: ['Failed', 'bad'], working: ['Working', 'work'],
  writing: ['Writing', 'work'], waiting: ['Waiting', 'wait'], draft: ['Draft', 'wait'], connected: ['Connected', 'ok'], off: ['Not connected', 'warn'], saved: ['Saved', 'ok'], none: ['Not available', 'wait'],
};
export const Badge = ({ s, children }) => { const [label, tone] = STATUS[s] ?? [s, 'wait']; return <span className="badge" style={{ '--t': `var(--${tone})` }}>{children ?? label}</span>; };

export const Bar = ({ v, c, label = 'Progress', h }) => (
  <div className="bar" style={{ height: h }} role="progressbar" aria-label={label} aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100}>
    <i style={{ width: `${Math.min(100, Math.max(0, v))}%`, '--c': c && `var(--${c})` }} />
  </div>
);

const TONES = ['blue', 'violet', 'teal', 'orange', 'pink', 'sky', 'amber', 'green'];
const toneOf = (s) => TONES[[...s].reduce((a, c) => (a * 31 + c.codePointAt(0)) % 9973, 7) % TONES.length];
/** First letter as people see it, so a Hindi letter keeps its vowel sign. */
const initial = (s) => new Intl.Segmenter('hi').segment(s.trim())[Symbol.iterator]().next().value?.segment.toUpperCase();

/** A picture, or a quiet placeholder until there is one: `icon` if given, else the first letter of `label`. */
export function Art({ art, h, ratio, dur, onPlay, playLabel = 'Play preview', style, alt = '', label = '', icon: Icon, tone }) {
  const url = src(art);
  const letter = !Icon && label && initial(label);
  return (
    <div className={`art ${url ? '' : 'blank'}`} style={{ height: h, aspectRatio: ratio, '--c': `var(--${tone ?? (label ? toneOf(label) : 'blue')})`, ...style }}>
      {url ? <img src={url} alt={alt} loading="lazy" /> : <span className="ph" aria-hidden>{letter ? <b>{letter}</b> : Icon ? <Icon /> : <ImageIcon />}</span>}
      {dur != null && <span className="dur mono">{mmss(dur)}</span>}
      {onPlay && <button type="button" className="play" onClick={onPlay} aria-label={playLabel}><Play size={15} /></button>}
    </div>
  );
}

/** A small picture beside a title in a list. */
export const Thumb = ({ size = 72, ...p }) => <Art {...p} style={{ width: size, aspectRatio: '16/9', flex: 'none' }} />;

export const Tabs = ({ items }) => (
  <nav className="tabs" aria-label="Sections">
    {items.map(([to, label, on]) => (on === undefined
      ? <NavLink key={to} to={to} end className={({ isActive }) => `tab ${isActive ? 'on' : ''}`}>{label}</NavLink>
      : <Link key={to} to={to} className={`tab ${on ? 'on' : ''}`} aria-current={on ? 'page' : undefined}>{label}</Link>))}
  </nav>
);

export const Field = ({ label, hint, children }) => <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
export const Input = ({ onChange, ...p }) => <input className="input" onChange={onChange && ((e) => onChange(e.target.value))} {...p} />;
export const Area = ({ onChange, ...p }) => <textarea className="input" rows={1} onChange={onChange && ((e) => onChange(e.target.value))} {...p} />;
export const Select = ({ options, onChange, value, className = 'input', ...p }) => (
  <select className={className} value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...p}>
    {options.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return <option key={v} value={v}>{l}</option>; })}
  </select>
);

export const Text = ({ title, sub, children }) => <div className="grow"><h3>{title}</h3>{sub && <p className="muted sm">{sub}</p>}{children}</div>;

/** One of a few choices, as a button. */
export const Opt = ({ on, icon: I, title, sub, ...p }) => (
  <button type="button" className={`opt nv-opt ${on ? 'on' : ''}`} aria-pressed={on} {...p}>{I && <span className="ic"><I size={18} /></span>}<span className="grow">{title}{sub && <small>{sub}</small>}</span>{on && <Check size={16} />}</button>
);

/** What to show in place of a list that has nothing in it yet. */
export const Empty = ({ icon: I = Sparkle, title, sub, children }) => (
  <section className="card empty"><span className="icon-box" style={{ color: 'var(--sec)' }}><I size={20} /></span><h2>{title}</h2>{sub && <p className="muted">{sub}</p>}{children && <div className="row wrap">{children}</div>}</section>
);
export const NeedChannel = ({ sub = 'The studio uses it to pick the audience, the voice and the style.' }) => (
  <Empty title="Add your first channel" sub={sub}><Btn kind="primary" to="/channels">Add a channel</Btn></Empty>
);

export function Banner({ tone = 'ok', icon: Icon, title, sub, art, label, children }) {
  const I = Icon ?? (tone === 'ok' ? Check : Sparkle);
  return (
    <section className="banner">
      <span className="icon-box" style={{ color: `var(--${tone})` }}><I size={17} /></span>
      {label && <Thumb art={art} label={label} />}
      <Text title={title} sub={sub} />
      {children && <div className="acts">{children}</div>}
    </section>
  );
}

export function Modal({ title, onClose, wide, children }) {
  const el = useRef(null);
  useEffect(() => { const d = el.current; d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={el} className={wide ? 'wide' : ''} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onMouseDown={(e) => e.target === el.current && onClose()}>
      <div className="stack" onMouseDown={(e) => e.stopPropagation()}>
        <div className="row between"><h2 className="h2">{title}</h2><Btn kind="link" onClick={onClose}>Close</Btn></div>
        {children}
      </div>
    </dialog>
  );
}

export const Confirm = ({ title, text, yes, onYes, onClose, busy }) => (
  <Modal title={title} onClose={onClose}>
    <p className="muted">{text}</p>
    <div className="row"><Btn kind="danger" disabled={busy} onClick={onYes}>{yes}</Btn><Btn onClick={onClose}>Keep</Btn></div>
  </Modal>
);

/** Shows loading and error states for a query, then renders its data. */
export function Load({ q, children }) {
  if (q.data !== undefined) return children(q.data);
  if (q.isError) return <Banner tone="bad" title="This page could not load" sub={q.error.message}><Btn onClick={() => q.refetch()}>Try again</Btn></Banner>;
  return <p className="loading" role="status">Loading…</p>;
}

export const VideoCard = ({ v, ratio = '2/1' }) => (
  <Link className="card vcard" to={videoLink(v)}>
    <Art art={v.art} label={v.title} ratio={ratio} dur={v.durationSec} />
    <div className="row" style={{ marginTop: 9, gap: 7 }}><Badge s={v.status} /><span className="meta fmt">{fmt(v.format)}</span></div>
    <h3 className="trunc">{v.title}</h3>
    <p className="muted sm">{v.channel?.name} &nbsp;·&nbsp; {when(v.touchedAt)}</p>
  </Link>
);

/** Local copy of server data that can be edited, and that follows the server until it is. */
export function useForm(data) {
  const [edits, setEdits] = useState({});
  return { v: { ...data, ...edits }, set: (k) => (x) => setEdits((e) => ({ ...e, [k]: x })), edits, dirty: Object.keys(edits).length > 0, reset: () => setEdits({}) };
}
