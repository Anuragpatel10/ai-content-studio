/** Fixed films for steps.test.ts. Changing them changes every recorded plan, so add a new film instead. */
export const story: any = {
  cast: [{ id: 'mia', name: 'Mia', species: 'rabbit' }, { id: 'bo', name: 'Bo', species: 'bear' }], places: [{ id: 'wood', name: 'The wood', kind: 'forest' }, { id: 'lake', name: 'The lake', kind: 'river' }], props: [{ id: 'ball', name: 'Ball', kind: 'ball' }],
  scenes: [{ id: 's1', title: 'Start', place: 'wood', cast: ['mia'], props: [] }, { id: 's2', title: 'End', place: 'lake', cast: ['mia', 'bo'], props: ['ball'] }],
};
/** Bo and the lake come from the library. */
export const kept: any[] = [{ _id: 'b'.repeat(24), kind: 'character', key: 'bo', design: { species: 'bear' } }, { _id: 'c'.repeat(24), kind: 'environment', key: 'lake', design: { kind: 'river' } }];
export const slides: any = { scenes: [{ id: 'a', title: 'Title', slide: { template: 'title' } }, { id: 'b', title: 'Sea', slide: { template: 'picture' } }, { id: 'c', title: 'Waves', slide: { template: 'clip' } }] };
export const anime: any = { cast: [{ id: 'kalu', name: 'Kalu', figure: 'crow' }], scenes: [{ id: 'a', title: 'Sky', shots: [{}] }, { id: 'b', title: 'Pot', shots: [{}, {}] }] };
export const film: any = { mode: null, library: ['b'.repeat(24)], characters: ['d'.repeat(24)] };
/** One task a line, so that a difference is easy to read. */
export const text = (plan: Record<string, unknown[]>) => `{\n${Object.entries(plan).map(([k, l]) => `"${k}": [\n${l.map((t) => JSON.stringify(t)).join(',\n')}\n]`).join(',\n')}\n}\n`;
