/** Two people face each other in the interior, so that the close shots look to the left and to the right: there must be a wall at the edge of the picture. */
import { at, film, shot } from '../scripts/parts.mjs';
const two = (a, b) => [at('bear', a, [-1.2, 1.5], { rotationY: 90 }), at('mouse', b, [1.2, 1.5], { rotationY: -90 })];
export default film('room', {
  about: 'Close shots to the left and to the right in the interior show only the room',
  cast: ['bear', 'mouse'], places: ['interior'],
  scenes: [{ id: 'scene-1', place: 'interior', duration: 18, action: 'The bear and the mouse talk.', shots: [
    shot('wide', 'bear', 3, two('talk', 'idle')), shot('close-up', 'bear', 3, two('talk', 'idle')), shot('close-up', 'mouse', 3, two('idle', 'talk')), shot('medium', 'mouse', 3, two('idle', 'talk')), shot('medium', 'bear', 3, two('talk', 'idle')), shot('medium', 'bear', 3, two('talk', 'idle')),
  ] }],
});
