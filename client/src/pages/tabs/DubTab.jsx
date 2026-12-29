import { useState } from 'react';
import { useNavigate } from 'react-router';
import { mmss } from '../../api.js';
import { Languages, RectangleVertical, Scissors } from 'lucide-react';
import { Art, Btn, Field, Modal, Select, Text, toast } from '../../ui.jsx';

const LANGS = ['English', 'Hindi']; // the languages the studio voices speak

export default function DubTab({ v, id, d, act, busy, dirty }) {
  const [open, setOpen] = useState(null);
  const [picked, setPicked] = useState([]);
  const [language, setLanguage] = useState(LANGS.find((l) => l !== v.language));
  const go = useNavigate();
  const total = picked.reduce((a, i) => a + v.scenes[i].durationSec, 0);
  const make = async (body) => { const x = await act(`/videos/${id}/derive`, { body }, 'New draft created'); if (x) go(`/videos/${x._id}/script`); };
  const copy = async (t) => { try { await navigator.clipboard.writeText(t); toast('Copied'); } catch { toast('Your browser blocked copying', true); } };
  const cards = [['short', Scissors, 'Make Shorts from it', 'Pick moments and crop to 9:16.'], ['format', RectangleVertical, 'Change format', 'Switch between landscape and vertical.'], ['language', Languages, 'Another language', 'Copy the scenes and write the lines in another language.']];
  return (
    <>
      <div className="grid">{cards.map(([k, I, t, sub]) => <section key={k} className="card stack tight"><span className="icon-box" style={{ color: 'var(--red)' }}><I size={17} /></span><h2>{t}</h2><p className="muted">{sub}</p><div><Btn disabled={dirty} title={dirty ? 'Save your changes first' : undefined} onClick={() => setOpen(k)}>Set up</Btn></div></section>)}</div>
      {(d.social?.reels || d.social?.whatsapp) && <section className="card"><h2 style={{ marginBottom: 8 }}>Ready to copy</h2>
        <div className="list last">{[['Instagram Reels', d.social?.reels], ['WhatsApp', d.social?.whatsapp]].map(([t, x]) => x && <div className="row" key={t}><Text title={t} sub={x} /><Btn onClick={() => copy(x)}>Copy</Btn></div>)}</div>
      </section>}
      {open === 'short' && (
        <Modal title="Make a Short" onClose={() => setOpen(null)}>
          <p className="muted">Pick scenes that make sense on their own. Up to 3 minutes.</p>
          <div className="stack tight">{v.scenes.map((s, i) => { const on = picked.includes(i); return <button type="button" key={s._id} className={`opt ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setPicked(on ? picked.filter((x) => x !== i) : [...picked, i])}><Art art={s.art} /><span className="grow trunc">{s.title}</span><span className="mono muted">{mmss(s.durationSec)}</span></button>; })}</div>
          <div className="row between"><Btn kind="primary" disabled={!picked.length || total > 180 || busy} onClick={() => make({ kind: 'short', scenes: picked })}>Make Short</Btn><span className="mono" style={{ color: total > 180 ? 'var(--bad)' : 'var(--muted)' }}>{mmss(total)} / 03:00</span></div>
        </Modal>
      )}
      {open === 'format' && <Modal title="Change format" onClose={() => setOpen(null)}><p className="muted">This makes a {v.format === 'long' ? 'vertical 9:16' : 'landscape 16:9'} copy. The original stays the same.</p><div><Btn kind="primary" disabled={busy} onClick={() => make({ kind: 'format' })}>Make copy</Btn></div></Modal>}
      {open === 'language' && <Modal title="Another language" onClose={() => setOpen(null)}><Field label="Language"><Select value={language} onChange={setLanguage} options={LANGS.filter((l) => l !== v.language)} /></Field><p className="muted">This makes a copy with the {v.language} lines still in place. Replace them with your {language} lines before producing. The studio voices speak Hindi and English.</p><div><Btn kind="primary" disabled={busy} onClick={() => make({ kind: 'language', language })}>Make copy</Btn></div></Modal>}
    </>
  );
}
