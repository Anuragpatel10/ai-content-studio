/** A small thing: it lies on the ground through two scenes, and is picked up by somebody small (drawn in the air at them, as an AI did) and somebody big (said with `heldBy`). */
import { at, film, shot } from '../scripts/parts.mjs';
export default film('ball', {
  about: 'A ball stays where it lies, and is held',
  cast: ['bear', 'mouse'], places: ['meadow'], props: ['ball'],
  scenes: [
    { id: 'scene-1', place: 'meadow', duration: 3, action: 'They find a ball.', shots: [
      shot('wide', 'mouse', 3, [at('bear', 'look', [-1.2, 0], { lookAt: 'ball' }), at('mouse', 'look', [0.2, 0], { lookAt: 'ball' })], [['ball', [1.6, 0, 0.6]]])] },
    { id: 'scene-2', place: 'meadow', duration: 4, action: 'The mouse cheers.', shots: [
      shot('wide', 'mouse', 4, [at('bear', 'idle', [-1.2, 0], { rotationY: 20 }), at('mouse', 'cheer', [0.2, 0], { rotationY: 10 })], [['ball', [-2.4, 0, 0.6]]])] },
    { id: 'scene-3', place: 'meadow', duration: 3, action: 'The mouse holds the ball and laughs.', shots: [
      shot('medium', 'mouse', 3, [at('bear', 'idle', [-1.2, 0], { rotationY: 20 }), at('mouse', 'laugh', [0.2, 0], { rotationY: 10 })], [['ball', [0.2, 0.68, 0]]])] },
    { id: 'scene-4', place: 'meadow', duration: 3, action: 'The bear holds the ball.', shots: [
      shot('medium', 'bear', 3, [at('bear', 'idle', [-1.2, 0], { rotationY: 20 }), at('mouse', 'look', [0.2, 0], { lookAt: 'bear' })], [['ball', [1.6, 0, 0.6], [1.6, 0, 0.6], 'none', 'bear']])] },
  ],
});
