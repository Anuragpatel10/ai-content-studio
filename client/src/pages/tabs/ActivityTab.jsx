import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Check } from 'lucide-react';
import { when } from '../../api.js';
import { Badge, Btn, Confirm, Text } from '../../ui.jsx';

export default function ActivityTab({ v, id, act, busy, reset }) {
  const [ask, setAsk] = useState(false);
  const go = useNavigate();
  const remove = async () => { reset(); if (await act(`/videos/${id}`, { method: 'DELETE' }, 'Video deleted')) go('/videos'); };
  return (
    <>
      <section className="card list">{v.activity.map((a, i) => <div className="row" key={i}><Check size={16} color={`var(--${a.status === 'review' ? 'warn' : 'link'})`} style={{ marginRight: 2 }} /><Text title={a.title} sub={`${when(a.at, true)} · ${a.detail ?? ''}`} />{a.status && <Badge s={a.status} />}</div>)}</section>
      <section className="card row"><Text title="Delete this video" sub="Deletes the script, the finished file and this history. A copy on YouTube stays." /><Btn kind="danger" onClick={() => setAsk(true)}>Delete</Btn></section>
      {ask && <Confirm title="Delete this video?" text={`“${v.title}”, its script and its finished file will be deleted. This cannot be undone.`} yes="Delete video" busy={busy} onYes={remove} onClose={() => setAsk(false)} />}
    </>
  );
}
