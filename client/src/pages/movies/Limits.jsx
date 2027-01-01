import { useState } from 'react';
import { useAct } from '../../api.js';
import { Btn, Field, Input, Modal } from '../../ui.jsx';

/** The same numbers as DEFAULT_LIMITS in movie/src/media.ts. */
const START = { usd: 0, credits: 0, calls: 60, minutes: 240, repairs: 2 };
/** Limits as the text in the fields. An empty field means no limit; the money fields cannot be empty. */
export const asText = (l) => Object.fromEntries(Object.entries({ ...START, ...l }).map(([k, v]) => [k, v === null ? '' : String(v)]));
export function fromText(t) {
  const free = (v) => (v === '' ? null : +v);
  return { usd: +t.usd, credits: +t.credits, calls: free(t.calls), minutes: free(t.minutes), repairs: +t.repairs };
}
const Num = ({ label, hint, value, set, ...p }) => <Field label={label} hint={hint}><Input type="number" inputMode="decimal" value={value} onChange={set} {...p} /></Field>;

export default function LimitFields({ value, onChange, n = 5 }) {
  const set = (k) => (v) => onChange({ ...value, [k]: v });
  const paid = +value.usd > 0 || +value.credits > 0;
  return (
    <>
      <div className="grid two-up limits" style={{ '--n': n }}>
        <Num label="Money, USD" hint="0 = spend nothing" min={0} step="0.01" required value={value.usd} set={set('usd')} />
        <Num label="Provider credits" hint="0 = use none" min={0} step="1" required value={value.credits} set={set('credits')} />
        <Num label="AI calls" hint="Empty = no limit" min={1} step="1" value={value.calls} set={set('calls')} />
        <Num label="Working minutes" hint="Empty = no limit" min={1} step="1" value={value.minutes} set={set('minutes')} />
        <Num label="Repairs" hint="0 to 10 tries" min={0} max={10} step="1" required value={value.repairs} set={set('repairs')} />
      </div>
      <p className={paid ? 'note' : 'muted sm'}>{paid ? 'Paid providers may now be used, up to these amounts. Your own provider account is charged.' : 'With these limits no paid provider can run.'}</p>
    </>
  );
}

/** For a film that stopped at a limit: raise it here, then resume. */
export function ChangeLimits({ p }) {
  const [act, busy] = useAct();
  const [form, setForm] = useState(null);
  const save = async (e) => { e.preventDefault(); if (await act(`/movies/${p._id}`, { method: 'PATCH', body: { limits: fromText(form) } }, 'Limits changed')) setForm(null); };
  return <><Btn onClick={() => setForm(asText(p.limits))}>Change limits</Btn>{form && <Modal title="Change limits" onClose={() => setForm(null)}><form className="stack" onSubmit={save}><LimitFields value={form} onChange={setForm} n={2} /><div className="row"><Btn type="submit" kind="primary" disabled={busy}>Save limits</Btn><Btn onClick={() => setForm(null)}>Close</Btn></div></form></Modal>}</>;
}
