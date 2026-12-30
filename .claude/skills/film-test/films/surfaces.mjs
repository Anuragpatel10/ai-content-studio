/** Pictures on the ground, the bark and the rocks, for the set and for a thing of the story. */
import { at, film, shot } from '../scripts/parts.mjs';
export default film('surfaces', {
  about: 'Pictures on ground, bark and rock',
  cast: ['rabbit'], places: ['forest'], props: ['tree'], surfaces: true,
  scenes: [{
    id: 'scene-1', place: 'forest', duration: 6, action: 'The rabbit walks to a tree.', lines: [],
    shots: [
      shot('wide', 'rabbit', 3, [at('rabbit', 'walk', [-2, 0], { to: [0, 0] })], [['tree', [-1, 0, -3]]]),
      shot('medium', 'rabbit', 3, [at('rabbit', 'idle', [0, 0])], [['tree', [-1, 0, -3]]]),
    ],
  }],
});
