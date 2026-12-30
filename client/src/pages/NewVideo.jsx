import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Blocks, BookOpen, Check, Flame, Ghost, Leaf, Lightbulb, Moon, PencilLine, Smartphone } from 'lucide-react';
import { useAct, useGet } from '../api.js';
import { Area, Art, Btn, Field, Input, Load, NeedChannel, Page, Select } from '../ui.jsx';

const TYPES = [['Sleep and bedtime', Moon, 'indigo'], ['Short story', BookOpen, 'orange'], ['Kids cartoon 3D', Blocks, 'pink'], ['Horror and mystery', Ghost, 'violet'], ['YouTube Short', Smartphone, 'red'], ['Facts and explainers', Lightbulb, 'amber'], ['Devotional', Flame, 'orange'], ['Relax and nature', Leaf, 'green'], ['Hand-drawn story', PencilLine, 'teal']];
const LENGTHS = { long: [[150, '2–3 minutes'], [270, '4–5 minutes'], [450, '6–9 minutes'], [720, '10–14 minutes']], short: [[30, '30 seconds'], [45, '45 seconds'], [60, '60 seconds']] };

function Form({ channels }) {
  const [params] = useSearchParams();
  const first = channels.find((c) => c._id === params.get('channel')) ?? channels[0];
  const [f, setF] = useState({ channel: first?._id, title: params.get('title') ?? '', type: first?.defaultType ?? 'Short story', format: params.get('format') === 'short' ? 'short' : 'long', durationSec: params.get('format') === 'short' ? 45 : 450, script: '' });
  const [paste, setPaste] = useState(false);
  const [act, busy] = useAct();
  const go = useNavigate();
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const format = (v) => set({ format: v, durationSec: v === 'short' ? 45 : 450 });
  const submit = async (e) => {
    e.preventDefault();
    const { script, ...rest } = f;
    const v = await act('/videos', { body: { ...rest, ...(paste && script.trim() && { script }) } });
    if (!v) return;
    const idea = params.get('idea');
    if (idea) await act(`/ideas/${idea}`, { method: 'PATCH', body: { status: 'used' } });
    go(`/videos/${v._id}/${v.status === 'writing' ? 'writing' : 'script'}`);
  };
  return (
    <form onSubmit={submit}>
      <section className="card stack tight">
        <div className="split">
          <Field label="Channel"><Select value={f.channel} onChange={(id) => set({ channel: id, type: channels.find((c) => c._id === id).defaultType })} options={channels.map((c) => [c._id, c.name])} /></Field>
          <Field label="Topic" hint={params.get('why') ?? 'One sentence is enough.'}><Input value={f.title} onChange={(title) => set({ title })} maxLength={100} required placeholder="शेर और चतुर खरगोश की कहानी" /></Field>
        </div>
        {paste && <Field label="Your script" hint="Leave a blank line between scenes."><Area rows={6} value={f.script} onChange={(script) => set({ script })} /></Field>}
        <div><Btn kind="link" onClick={() => setPaste(!paste)}>{paste ? 'Write it for me instead' : 'Paste your own script'}</Btn></div>
      </section>
      <h2 className="sect">Video type</h2>
      <div className="grid">
        {TYPES.map(([t, icon, tone]) => {
          const on = f.type === t;
          return (
            <button type="button" key={t} className={`pick ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => { set({ type: t }); if (t === 'YouTube Short') format('short'); }}>
              <Art icon={icon} tone={tone} h={73} />
              <span className="row lbl">{on && <Check size={16} color="var(--red)" style={{ marginRight: 2 }} />}<span><b className="h3" style={{ fontSize: 14 }}>{t}</b>{on && <span className="muted sm" style={{ display: 'block' }}>Selected</span>}</span></span>
            </button>
          );
        })}
      </div>
      <section className="card stack tight" style={{ marginTop: 17 }}>
        <div className="split">
          <Field label="Format"><Select value={f.format} onChange={format} options={[['long', 'Landscape · 16:9'], ['short', 'Short · 9:16']]} /></Field>
          {paste && f.script.trim() ? <Field label="Length"><Input value="Set by your script" disabled /></Field>
            : <Field label="Length"><Select value={f.durationSec} onChange={(v) => set({ durationSec: Number(v) })} options={LENGTHS[f.format]} /></Field>}
        </div>
        <div><Btn kind="primary" type="submit" disabled={busy || !f.title.trim()}>{paste && f.script.trim() ? 'Use this script' : 'Write the script'}</Btn></div>
      </section>
    </form>
  );
}

export default function NewVideo() {
  const q = useGet('/channels');
  return <Page crumb="New video" eyebrow="Make / New video" title="Make a new video" sub="Pick a channel and tell the studio what your video is about."><Load q={q}>{(c) => (c.length ? <Form channels={c} /> : <NeedChannel sub="Every video belongs to a channel. Its brief tells the AI how to write, and its audience is used for every upload." />)}</Load></Page>;
}
