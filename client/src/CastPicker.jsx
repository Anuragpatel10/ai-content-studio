import { useGet } from './api.js';
import { Art } from './ui.jsx';

/** Tick the regular characters who should be in a video or series. Shows nothing while there are none. */
export default function CastPicker({ value, onChange, label, hint, max = Infinity }) {
  const { data: list = [] } = useGet('/characters');
  if (!list.length) return null;
  return (
    <div className="field" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="row wrap">{list.map((c) => (
        <label className="pic" style={{ marginRight: 12, cursor: 'pointer' }} key={c._id}>
          <input type="checkbox" style={{ width: 17, height: 17, accentColor: 'var(--accent)' }} checked={value.includes(c._id)} disabled={!value.includes(c._id) && value.length >= max} onChange={(e) => onChange(e.target.checked ? [...value, c._id] : value.filter((x) => x !== c._id))} /><Art art={c.art} label={c.name} />{c.name}
        </label>
      ))}</div>
      <small>{hint}</small>
    </div>
  );
}
