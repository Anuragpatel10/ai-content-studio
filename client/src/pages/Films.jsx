import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { mmss, useAct, useGet } from '../api.js';
import { Area, Art, Badge, Btn, Confirm, Field, Input, Load, Page, Select, Text, toast, useForm } from '../ui.jsx';
import Player from '../Player.jsx';
import { TEMPLATES, cover, lines, record } from './filmTools.js';

function Download({ film }) {
  const [p, setP] = useState(null);
  const go = async () => { setP(0); try { await record(film, setP); toast('Film saved to your downloads'); } catch (e) { toast(e.message, true); } setP(null); };
  return <Btn kind="link" disabled={p !== null} title={`Recording takes ${film.durationSec} seconds. Keep this tab open.`} onClick={go}>{p === null ? 'Download' : `Recording ${Math.round(p * 100)}%`}</Btn>;
}

export function Films() {
  const q = useGet('/films');
  const [show, setShow] = useState('all');
  return (
    <Page crumb="Films" eyebrow="Make / Quick films" title="Films" sub="Make a short film from a template and a few details.">
      <Load q={q}>{(films) => {
        const list = show === 'all' ? films : films.filter((f) => f.status === show);
        const n = (s) => films.filter((f) => f.status === s).length;
        return (
          <>
            <h2 className="sect" style={{ marginTop: 0 }}>Your films</h2>
            {films.length > 0 && <div className="row wrap" style={{ marginBottom: 17 }}>{[['all', `All · ${films.length}`], ['ready', `Ready · ${n('ready')}`], ['draft', `Drafts · ${n('draft')}`]].map(([k, l]) => <Btn key={k} className={show === k && k !== 'all' ? 'on' : ''} aria-pressed={show === k} onClick={() => setShow(k)}>{l}</Btn>)}</div>}
            {list.length ? <div className="grid">{list.map((f) => (
              <section className="card stack" style={{ gap: 11 }} key={f._id}>
                <Art art={cover(f.template)} h={110} />
                <div className="row"><Text title={f.title} sub={`${TEMPLATES[f.template]?.name} · ${mmss(f.durationSec)}`} /><Badge s={f.status} /></div>
                <div className="row"><Btn to={`/films/${f._id}`}>{f.status === 'ready' ? 'Edit' : 'Continue'}</Btn>{f.status === 'ready' && <Download film={f} />}</div>
              </section>
            ))}</div> : <p className="muted">No films here yet. Pick a template below.</p>}
            <h2 className="sect">Pick a template</h2>
            <div className="grid">{Object.entries(TEMPLATES).map(([k, t]) => <Link key={k} to={`/films/new/${k}`} className="card quick" style={{ padding: 10, gap: 6 }}><Art art={cover(k)} h={105} /><Text title={t.name} sub={t.blurb} /></Link>)}</div>
          </>
        );
      }}</Load>
    </Page>
  );
}

function Editor({ film, tpl }) {
  const t = TEMPLATES[tpl];
  const isNew = !film._id;
  const { v, set, dirty, reset } = useForm(film);
  const [act, busy] = useAct();
  const [open, setOpen] = useState(false);
  const [ask, setAsk] = useState(false);
  const go = useNavigate();
  const missing = t.fields.filter((x) => !x.optional && !v.fields[x.key]?.trim());
  const say = lines(tpl, v.fields);
  const save = async () => {
    const body = { template: tpl, title: isNew ? `${v.fields.name?.trim() || t.name} · ${t.name}` : v.title, fields: v.fields, format: v.format, durationSec: t.sec, status: missing.length ? 'draft' : 'ready' };
    const out = await act(isNew ? '/films' : `/films/${film._id}`, { method: isNew ? 'POST' : 'PATCH', body }, missing.length ? 'Saved as a draft' : 'Film saved');
    if (out) { reset(); go('/films'); }
  };
  return (
    <Page crumb={`Films / ${t.name}`} eyebrow="Make / Film template" title={t.name} sub="Add your message and check the live preview." action={<Btn to="/films">Back to films</Btn>}>
      <div className="split">
        <form className="card stack" style={{ gap: 12 }} onSubmit={(e) => { e.preventDefault(); save(); }}>
          <h2>Card details</h2>
          {!isNew && <Field label="Film title"><Input value={v.title} onChange={set('title')} maxLength={100} required /></Field>}
          {t.fields.map((x) => <Field key={x.key} label={x.label + (x.optional ? ' (optional)' : '')}>{x.key === 'message' ? <Area value={v.fields[x.key] ?? ''} placeholder={x.placeholder} maxLength={600} onChange={(y) => set('fields')({ ...v.fields, [x.key]: y })} /> : <Input value={v.fields[x.key] ?? ''} placeholder={x.placeholder} maxLength={100} onChange={(y) => set('fields')({ ...v.fields, [x.key]: y })} />}</Field>)}
          <Field label="Format" hint="Films have no sound. Add music in YouTube or a video editor."><Select value={v.format} onChange={set('format')} options={[['long', 'Landscape · 16:9'], ['short', 'Vertical · 9:16']]} /></Field>
          <div className="row"><Btn type="submit" kind="primary" disabled={busy || (!isNew && !dirty)}>{missing.length ? 'Save draft' : 'Save film'}</Btn>{!isNew && <Btn kind="danger" onClick={() => setAsk(true)}>Remove</Btn>}</div>
        </form>
        <section className="card stack tight">
          <h2>Live preview</h2>
          <Art art={cover(tpl, v.format === 'short')} ratio={v.format === 'short' ? '9/16' : '529/306'} style={v.format === 'short' ? { width: 240, margin: '0 auto' } : undefined} onPlay={() => setOpen(true)} />
          <Text title={say[0] || t.fields.find((x) => x.key === 'message').placeholder} sub={`${mmss(t.sec)} · ${v.format === 'short' ? 'Vertical' : 'Landscape'}`} />
        </section>
      </div>
      {open && <Player title={t.name} format={v.format} scenes={[v.fields.name || t.name, ...say].map((x, _, a) => ({ art: cover(tpl, v.format === 'short'), narration: x, durationSec: t.sec / a.length }))} onClose={() => setOpen(false)} />}
      {ask && <Confirm title="Remove this film?" text={`“${v.title}” will be deleted. This cannot be undone.`} yes="Remove film" busy={busy} onClose={() => setAsk(false)} onYes={async () => { if (await act(`/films/${film._id}`, { method: 'DELETE' }, 'Film removed')) go('/films'); }} />}
    </Page>
  );
}

export function FilmEditor() {
  const { id, template } = useParams();
  const q = useGet(template ? null : `/films/${id}`);
  if (template) return TEMPLATES[template] ? <Editor key={template} tpl={template} film={{ fields: {}, format: 'long' }} /> : <Navigate to="/films" replace />;
  return <Load q={q}>{(f) => <Editor key={f._id} film={{ ...f, fields: f.fields ?? {} }} tpl={f.template in TEMPLATES ? f.template : 'birthday'} />}</Load>;
}
