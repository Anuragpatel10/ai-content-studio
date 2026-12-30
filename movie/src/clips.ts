/** What to play when a model was made before a movement existed, or came without it. Used by the scene builder and by the engine. */
const NEAR: Record<string, string[]> = {
  run: ['walk'], walk: ['run'], talk: ['idle'], look: ['idle'], dance: ['jump', 'idle'], jump: ['idle'], sit: ['idle'],
  wave: ['talk'], point: ['talk'], clap: ['dance'], cheer: ['jump'], laugh: ['talk'], sad: ['idle'], surprised: ['look'], sleep: ['sit'], nod: ['talk'],
};
/** The same movement with the right arm. The engine takes it when that arm is nearer the camera; models from before it keep the left one. */
export const RIGHT_ARM: Record<string, string> = { wave: 'wave_r' };
/** Whether the right arm is clearly nearer the camera. `yaw`: where the figure faces, in radians, 0 = +Z; `x`, `z`: from the figure to the camera. */
export const rightIsNear = (yaw: number, x: number, z: number) => (x * Math.cos(yaw) - z * Math.sin(yaw)) / (Math.hypot(x, z) || 1) < -0.15;
/** The movement itself, or the nearest one that exists. */
export function closest(clip: string, has: (name: string) => boolean): string | null {
  return [clip, ...(NEAR[clip] ?? []), 'idle'].find(has) ?? null;
}
/** How much lower the face is than in a standing figure, as a share of the height; `face` is its height when standing. Measured on all kit characters. */
export const lowered = (clip: string | undefined, face = 0.7) => ({ sit: 0.28, sleep: 0.47, sad: 0.22 }[clip ?? ''] ?? 0) * face;
