import { Check } from 'lucide-react';
import { when } from '../../api.js';
import { Badge, Btn, Text } from '../../ui.jsx';

export default function ActivityTab({ v, busy, onDelete }) {
  return (
    <>
      <section className="card list">{v.activity.map((a, i) => <div className="row" key={i}><Check size={16} color={`var(--${a.status === 'review' ? 'warn' : 'link'})`} style={{ marginRight: 2 }} /><Text title={a.title} sub={`${when(a.at, true)} · ${a.detail ?? ''}`} />{a.status && <Badge s={a.status} />}</div>)}</section>
      <section className="card row"><Text title="Delete this video" sub="Deletes the script, the finished file and this history. A copy on YouTube stays." /><Btn kind="danger" disabled={busy} onClick={onDelete}>Delete</Btn></section>
    </>
  );
}
