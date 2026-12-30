/** Feelings at the river, where the storyboard rules turn everybody to the water. */
import { at, film, shot } from '../scripts/parts.mjs';
export default film('river-feelings', {
  about: 'Sad and surprised at the river',
  cast: ['bear', 'mouse'], places: ['river'], props: ['butterfly'],
  scenes: [{
    id: 'scene-1', place: 'river', duration: 12, action: 'The bear is sad and looks at the waves of the river. The mouse is surprised by a butterfly.',
    lines: [['narrator', 'The bear was sad.']],
    shots: [
      shot('wide', 'bear', 3, [at('bear', 'sad', [-1, -2.6], { rotationY: 180 }), at('mouse', 'walk', [3, -2.6], { to: [0.4, -2.6] })], [], { says: [0] }),
      shot('medium', 'bear', 3, [at('bear', 'sad', [-1, -2.6], { rotationY: 180 }), at('mouse', 'look', [0.4, -2.6], { lookAt: 'bear' })]),
      shot('two-shot', 'mouse', 3, [at('bear', 'sad', [-1, -2.6], { rotationY: 180 }), at('mouse', 'sad', [0.4, -2.6], { rotationY: 180 })]),
      shot('medium', 'mouse', 3, [at('bear', 'sad', [-1, -2.6], { rotationY: 180 }), at('mouse', 'surprised', [0.4, -2.6], { lookAt: 'butterfly' })], [['butterfly', [0.6, 0.9, -3.6], [1, 1.1, -3.8], 'flutter']]),
    ],
  }],
});
