import { Badge, Bar, Btn, Field, Input, Page, Text } from '../ui.jsx';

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
