import { useGet } from './api.js';

/** Tick the regular characters who should be in a video or series. Shows nothing while there are none. */
export default function CastPicker({ value, onChange, label, hint }) {
  const { data: list = [] } = useGet('/characters');
  if (!list.length) return null;
  return (
    <div className="field" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="row wrap">{list.map((c) => (
        <label className="row tick" style={{ gap: 7, marginRight: 8 }} key={c._id}>
          <input type="checkbox" checked={value.includes(c._id)} onChange={(e) => onChange(e.target.checked ? [...value, c._id] : value.filter((x) => x !== c._id))} />{c.name}
        </label>
      ))}</div>
      <small>{hint}</small>
    </div>
  );
}
