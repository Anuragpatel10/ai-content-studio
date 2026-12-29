import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { DAYS, useAct, useGet, videoLink } from '../api.js';
import { Art, Banner, Btn, Field, Input, Load, Modal, NeedChannel, Page, Select, Text, useForm } from '../ui.jsx';

const KIND = { short: 'Short · ', long: 'Story · ', task: '' };
const hm = (m) => `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'];
const dateOf = (start, day) => { const [y, m, d] = start.split('-').map(Number); return new Date(y, m - 1, d + day); };

function Week({ p, move, onEdit }) {
  const [drag, setDrag] = useState(null);
  const [over, setOver] = useState(null);
  const [pick, setPick] = useState(null);
  const first = dateOf(p.weekStart, 0);
  return (
    <section className="card">
      <h2 style={{ marginBottom: 12 }}>Week of {first.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}</h2>
      <div className="week">
        {DAYS.map((name, day) => {
          const items = p.items.filter((i) => i.day === day);
          return (
            <div key={name} className={`day ${over === day ? 'over' : ''}`} onDragOver={(e) => { if (drag) { e.preventDefault(); setOver(day); } }} onDragLeave={() => setOver(null)} onDrop={(e) => { if (!drag) return; e.preventDefault(); setOver(null); if (drag.day !== day) move(drag, day); setDrag(null); }}>
              <p className="eyebrow sec">{name.slice(0, 3)}</p><strong>{dateOf(p.weekStart, day).getDate()}</strong>
              {items.map((i) => (i.kind === 'task' ? <span key={i._id} className="item">{i.label}</span>
                : <button type="button" key={i._id} className="item mov" draggable title="Drag to another day, or select to move" onDragStart={(e) => { setDrag(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', i._id); }} onDragEnd={() => { setDrag(null); setOver(null); }} onClick={() => setPick(i)}>{KIND[i.kind]}{i.label}</button>))}
              {!items.length && <span className="item">Available</span>}
            </div>
          );
        })}
      </div>
      {onEdit && <Btn kind="link" style={{ marginTop: 10 }} onClick={onEdit}>Edit plan</Btn>}
      {pick && (
        <Modal title={pick.label} onClose={() => setPick(null)}>
          <Field label="Move to"><Select value={pick.day} onChange={(d) => { const x = pick; setPick(null); if (Number(d) !== x.day) move(x, Number(d)); }} options={DAYS.map((d, i) => [i, d])} /></Field>
          {pick.video && <div><Btn to={videoLink(pick.video)}>Open video</Btn></div>}
        </Modal>
      )}
    </section>
  );
}

function Plan({ p, channels, channel, setChannel }) {
  const { v, set, dirty, reset } = useForm(p);
  const [moved, setMoved] = useState(null);
  const [act, busy] = useAct();
  const name = channels.find((c) => c._id === channel)?.name;
  const move = async (item, day, undo = false) => { if (await act(`/plans/${channel}/move`, { body: { item: item._id, day } })) setMoved(undo ? null : { item, from: item.day, day }); };
  const save = async (e) => { e.preventDefault(); if (await act(`/plans/${channel}`, { method: 'PUT', body: { hours: Number(v.hours), shortsDays: v.shortsDays, longDay: Number(v.longDay), time: v.time } }, 'Plan saved')) reset(); };

  if (moved) {
    const d = dateOf(p.weekStart, moved.day);
    return (
      <Page crumb="Launch plan" eyebrow="Plan / Publishing rhythm" title="Launch plan" sub={`${name} · ${p.hours} hours per week · Publish at ${p.time}`}>
        <div className="stack">
          <Banner title={`Moved to ${DAYS[moved.day]}, ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`} sub={`${moved.item.label} is now planned for ${DAYS[moved.day]} at ${p.time}.`}><Btn disabled={busy} onClick={() => move({ ...moved.item, day: moved.day }, moved.from, true)}>Undo</Btn></Banner>
          <Week p={p} move={move} onEdit={() => setMoved(null)} />
        </div>
      </Page>
    );
  }
  const shorts = v.shortsDays.filter((d) => d !== Number(v.longDay));
  const effort = shorts.length * 75 + 135;
  const spare = v.hours * 60 - effort;
  const today = (new Date().getDay() + 6) % 7;
  const nextUp = p.items.filter((i) => i.kind !== 'task' && i.day >= today).sort((a, b) => a.day - b.day)[0];
  return (
    <Page crumb="Launch plan" eyebrow="Plan / Publishing rhythm" title="Launch plan" sub="Make a schedule you can keep every week.">
      <div className="stack">
        <div className="split">
          <form className="card stack" style={{ gap: 12 }} onSubmit={save}>
            <h2>Your schedule</h2>
            <Field label="Channel"><Select value={channel} onChange={setChannel} options={channels.map((c) => [c._id, c.name])} /></Field>
            <Field label="Hours per week"><Input type="number" min="1" max="80" value={v.hours} onChange={set('hours')} required /></Field>
            <div className="field" role="group" aria-label="Shorts days"><span>Shorts days</span><div className="row wrap" style={{ gap: 6 }}>{DAYS.map((d, i) => { const on = shorts.includes(i); return <Btn key={d} className={on ? 'on' : ''} aria-pressed={on} disabled={i === Number(v.longDay)} aria-label={d} onClick={() => set('shortsDays')(on ? shorts.filter((x) => x !== i) : [...shorts, i].sort())}>{d.slice(0, 3)}</Btn>; })}</div></div>
            <Field label="Long video day"><Select value={v.longDay} onChange={(x) => set('longDay')(Number(x))} options={DAYS.map((d, i) => [i, d])} /></Field>
            <Field label="Publish time"><Input type="time" value={v.time} onChange={set('time')} required /></Field>
            <div><Btn kind="primary" type="submit" disabled={busy || (!dirty && !p.isNew)}>Save plan</Btn></div>
          </form>
          <section className="card stack tight">
            <p className="eyebrow sec">Your strategy</p>
            <p style={{ fontSize: 21, fontWeight: 600 }}>{shorts.length ? `${COUNT[shorts.length]} Short${shorts.length > 1 ? 's' : ''} and one story` : 'One story a week'}</p>
            <p className="muted">Batch writing on Monday. {shorts.length ? `Use ${shorts.map((d) => DAYS[d]).join(' and ')} Shorts to lead viewers to ${DAYS[v.longDay]}’s full story.` : `Publish the full story on ${DAYS[v.longDay]}.`}</p>
            {nextUp?.video && <Art art={nextUp.video.art} label={nextUp.video.title} h={130} />}
            <Text title="Estimated effort" sub={`${hm(effort)} · ${spare >= 0 ? `Leaves ${spare ? hm(spare).replace(/^0 h /, '') : 'no time'} for review.` : `${hm(-spare).replace(/^0 h /, '')} more than you have. Drop a Short or add hours.`}`} />
            <div className="row"><Text title="Next slot" sub={nextUp ? `${DAYS[nextUp.day].slice(0, 3)} at ${p.time} · ${nextUp.label}` : 'Nothing left this week'} />{nextUp?.video && <Btn to={videoLink(nextUp.video)}>Open video</Btn>}</div>
          </section>
        </div>
        {p.isNew ? <p className="muted">Save this plan to fill your week.</p> : <Week p={p} move={move} />}
      </div>
    </Page>
  );
}

export default function LaunchPlan() {
  const [params, setParams] = useSearchParams();
  const cq = useGet('/channels');
  const channel = params.get('channel') ?? cq.data?.[0]?._id;
  const q = useGet(channel && `/plans/${channel}`);
  return <Load q={cq}>{(channels) => (!channels.length ? <Page crumb="Launch plan" eyebrow="Plan / Publishing rhythm" title="Launch plan" sub="Make a schedule you can keep every week."><NeedChannel sub="A plan is made for one channel at a time." /></Page> : <Load q={q}>{(p) => <Plan key={channel} p={p} channels={channels} channel={channel} setChannel={(c) => setParams({ channel: c })} />}</Load>)}</Load>;
}
