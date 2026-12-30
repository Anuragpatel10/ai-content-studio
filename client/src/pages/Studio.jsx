import { useState } from 'react';
import { Sparkle } from 'lucide-react';
import { useAct } from '../api.js';
import { Badge, Bar, Btn, Field, Input, Page, Text } from '../ui.jsx';

const resolve = (t) => (t === 'auto' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : t);
matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { if (localStorage.theme === 'auto') document.documentElement.dataset.theme = resolve('auto'); });

export function Appearance() {
  const [now, setNow] = useState({ theme: localStorage.theme || 'dark', accent: localStorage.accent || 'blue' });
  const [act] = useAct();
  const use = (patch) => {
    const n = { ...now, ...patch };
    Object.assign(localStorage, n);
    document.documentElement.dataset.theme = resolve(n.theme);
    document.documentElement.dataset.accent = n.accent;
    setNow(n);
    act('/settings', { method: 'PATCH', body: { appearance: n } });
  };
  const themes = [['dark', 'Dark', 'Default studio theme', '#080d16', '#11182b', '#fff', '#263348'], ['light', 'Light', 'A brighter workspace', '#f3f5fa', '#fff', '#111827', '#111827'], ['auto', 'Auto', 'Match system appearance', '#263348', '#11182b', '#fff', '#263348']];
  return (
    <Page crumb="Appearance" eyebrow="Studio / Preferences" title="Appearance" sub="Choose an interface theme and your studio accent.">
      <div className="stack">
        <div className="grid">{themes.map(([k, t, sub, bg, card, fg, line]) => (
          <section className="card stack" style={{ gap: 12 }} key={k}>
            <div aria-hidden style={{ background: bg, color: fg, border: `1px solid ${line}`, borderRadius: 8, padding: 14 }}><p style={{ fontSize: 16, fontWeight: 600, marginBottom: 8 }}>Content Studio</p><p style={{ background: card, border: `1px solid ${line}`, borderRadius: 8, padding: 8, fontSize: 12 }}>Creator workspace</p></div>
            <Text title={t} sub={sub} /><div><Btn className={now.theme === k ? 'on' : ''} aria-pressed={now.theme === k} onClick={() => use({ theme: k })}>{now.theme === k ? 'In use' : `Use ${t.toLowerCase()}`}</Btn></div>
          </section>
        ))}</div>
        <section className="card stack" style={{ gap: 12 }}><h2>Accent colour</h2>
          <div className="row wrap">{[['blue', 'Studio blue', '#397bff'], ['violet', 'Violet', '#a78bfa'], ['teal', 'Teal', '#2dd4bf']].map(([k, l, c]) => <Btn key={k} className={now.accent === k ? 'on' : ''} aria-pressed={now.accent === k} onClick={() => use({ accent: k })}><Sparkle size={16} color={c} />{l}</Btn>)}</div>
          <p className="muted">Studio blue is the default. Status colours stay the same.</p>
        </section>
      </div>
    </Page>
  );
}

export const UiKit = () => (
  <Page crumb="UI kit" eyebrow="Content Studio / Design system" title="Studio UI kit" sub="Examples of the interface parts. The texts here are samples, not real activity.">
    <div className="stack">
      <div className="row wrap"><Btn kind="primary">Primary action</Btn><Btn>Secondary</Btn><Btn kind="link">Open details</Btn><Btn kind="danger">Remove</Btn></div>
      <section className="card stack" style={{ gap: 12 }}><h2>Palette and typography</h2>
        <div className="grid two-up" style={{ '--n': 6 }}>{[['Dark surface', '#080D16'], ['Dark card', '#11182B'], ['Border', '#263348'], ['Accent', '#397BFF'], ['Light surface', '#F3F5FA'], ['Light card', '#FFFFFF']].map(([l, c]) => <div className="card" style={{ padding: 8 }} key={l}><div style={{ height: 54, borderRadius: 6, background: c }} /><b className="sm">{l}</b><p className="mono muted" style={{ fontSize: 11 }}>{c}</p></div>)}</div>
        <Text title="Inter · interface" sub="28 px title · 16 px card title · 13–14 px body" /><Text title="Noto Sans Devanagari" sub="शेर और चतुर खरगोश की कहानी" /><div><h3>IBM Plex Mono</h3><p className="mono muted sm">42% · 00:42 / 08:42</p></div>
      </section>
      <section className="card stack tight"><div className="row wrap">{['ready', 'review', 'failed', 'working', 'waiting', 'published', 'off'].map((s) => <Badge key={s} s={s} />)}</div><div className="row wrap"><Btn>Default</Btn><Btn className="on">Selected</Btn><Btn disabled>Disabled</Btn></div></section>
      <div className="grid top-align">
        <section className="card row"><Text title="Changes saved" sub="Title and tags updated." /><Badge s="saved" /></section>
        <section className="card stack tight"><div className="row"><Text title="Visuals stopped" sub="GPU memory was full." /><Badge s="failed" /></div><div><Btn>Try again</Btn></div></section>
        <section className="card stack tight"><div className="row"><Text title="Writing your script" sub="Preparing 8 scenes." /><Badge s="working" /></div><Bar v={42} /></section>
      </div>
      <section className="card stack tight"><h2>Fields</h2><Field label="Search"><Input placeholder="Find a video…" /></Field></section>
    </div>
  </Page>
);
