import { gradeOf, moods } from '../../movie/src/grade.ts';

export { moods };
/** Shows a colour mood on what is inside, with the same numbers as the finished video. `id` must be different for each one on a page. */
export default function Grade({ id, mood, amount = 1, children }) {
  const g = gradeOf(mood, amount);
  return (
    <>
      {g && <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}><filter id={id} colorInterpolationFilters="sRGB" x="0" y="0" width="1" height="1">
        <feColorMatrix type="matrix" values={g.matrix.map((r) => [...r, 0, 0].join(' ')).concat('0 0 0 1 0').join(' ')} />
        <feComponentTransfer><feFuncR type="table" tableValues={g.tables[0].join(' ')} /><feFuncG type="table" tableValues={g.tables[1].join(' ')} /><feFuncB type="table" tableValues={g.tables[2].join(' ')} /></feComponentTransfer>
      </filter></svg>}
      {children(g ? { filter: `url(#${id})` } : undefined)}
    </>
  );
}
