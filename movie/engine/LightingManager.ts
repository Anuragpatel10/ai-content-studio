import * as THREE from 'three';
import type { SceneConfig } from '../src/contracts.ts';

export type LightName = SceneConfig['lighting']['type'];
export interface Look {
  sun: string; sunPower: number; /** Degrees: 0 = from the camera side, 90 = from the right. */ azimuth: number; elevation: number;
  sky: string; ground: string; fill: number; rim: string; rimPower: number; env: number;
  zenith: string; horizon: string; glow: string; fog: [number, number]; exposure: number; bloom: number; saturation: number; motes: string; stars: number;
}
export const LOOKS: Record<LightName, Look> = {
  day: { sun: '#fff1d6', sunPower: 3.6, azimuth: 48, elevation: 48, sky: '#cfe8ff', ground: '#8aa860', fill: 0.6, rim: '#ffffff', rimPower: 0.9, env: 0.4, zenith: '#3f92e0', horizon: '#cfeaf7', glow: '#fff3d0', fog: [22, 85], exposure: 1, bloom: 0.16, saturation: 1.08, motes: '#fff7d8', stars: 0 },
  'golden-hour': { sun: '#ffc987', sunPower: 4.2, azimuth: 48, elevation: 36, sky: '#ffe3c0', ground: '#8d8a4c', fill: 0.55, rim: '#ffd9a0', rimPower: 1.6, env: 0.4, zenith: '#6fa6d8', horizon: '#ffd391', glow: '#ffc46b', fog: [16, 70], exposure: 1, bloom: 0.24, saturation: 1.1, motes: '#ffe2a0', stars: 0 },
  sunset: { sun: '#ff9b5c', sunPower: 3.6, azimuth: 52, elevation: 30, sky: '#ffc3a8', ground: '#6d5560', fill: 0.65, rim: '#ff9f7a', rimPower: 1.8, env: 0.45, zenith: '#5a6cb4', horizon: '#ffb184', glow: '#ff8b4a', fog: [14, 65], exposure: 1.02, bloom: 0.28, saturation: 0.98, motes: '#ffcf96', stars: 0.15 },
  night: { sun: '#a9c3ff', sunPower: 2.1, azimuth: -50, elevation: 46, sky: '#6f8bd0', ground: '#27324f', fill: 0.55, rim: '#9fc0ff', rimPower: 1.6, env: 0.45, zenith: '#0d1a44', horizon: '#3b5590', glow: '#8fb0ff', fog: [14, 60], exposure: 1.1, bloom: 0.35, saturation: 1.02, motes: '#ffe88a', stars: 1 },
  magic: { sun: '#ffd2ec', sunPower: 2.9, azimuth: -46, elevation: 42, sky: '#c3b4ff', ground: '#4b7f86', fill: 0.65, rim: '#8ff0ff', rimPower: 2.4, env: 0.45, zenith: '#4c4fb0', horizon: '#ffc4e0', glow: '#ffd9f2', fog: [14, 62], exposure: 1.02, bloom: 0.42, saturation: 1.12, motes: '#aef7ff', stars: 0.5 },
  interior: { sun: '#ffe2b8', sunPower: 2.8, azimuth: 40, elevation: 52, sky: '#fff0da', ground: '#a5764e', fill: 1.15, rim: '#ffd6a8', rimPower: 0.8, env: 0.55, zenith: '#e9d8c0', horizon: '#f6e6cf', glow: '#fff0d8', fog: [40, 120], exposure: 1, bloom: 0.14, saturation: 1.06, motes: '#fff2d2', stars: 0 },
};

/** Sun with shadows, soft sky fill and a rim light that stays behind the subject as seen from the camera. */
export class LightingManager {
  readonly group = new THREE.Group();
  private sun = new THREE.DirectionalLight();
  private rim = new THREE.DirectionalLight();
  private fill = new THREE.HemisphereLight();

  constructor(shadows: boolean) {
    const { sun, rim, fill } = this;
    sun.castShadow = shadows;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { near: 1, far: 70 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.025;
    sun.shadow.radius = 3;
    this.group.add(sun, sun.target, rim, rim.target, fill);
  }

  static direction(look: Look) {
    const [a, e] = [THREE.MathUtils.degToRad(look.azimuth), THREE.MathUtils.degToRad(look.elevation)];
    return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
  }

  update(look: Look, camera: THREE.Camera, focus: THREE.Vector3) {
    const { sun, rim, fill } = this;
    sun.color.set(look.sun); sun.intensity = look.sunPower;
    // Shadows are sharpest where the camera looks: the lit area grows with the camera's distance. Steps stop the edges from crawling.
    const reach = Math.min(20, Math.max(5, Math.ceil(camera.position.distanceTo(focus) * 0.55) * 2));
    const c = sun.shadow.camera;
    if (c.right !== reach) { c.left = -reach; c.right = reach; c.top = reach; c.bottom = -reach; c.updateProjectionMatrix(); }
    const step = reach / 8;
    const at = new THREE.Vector3(Math.round(focus.x / step) * step, 0, Math.round(focus.z / step) * step);
    sun.target.position.copy(at);
    sun.position.copy(at).addScaledVector(LightingManager.direction(look), 32);
    const away = focus.clone().sub(camera.position).setY(0).normalize();
    rim.color.set(look.rim); rim.intensity = look.rimPower;
    rim.target.position.copy(focus);
    rim.position.copy(focus).addScaledVector(away, 6).add(new THREE.Vector3(-away.z * 2.5, 4.2, away.x * 2.5));
    fill.color.set(look.sky); fill.groundColor.set(look.ground); fill.intensity = look.fill;
  }
  dispose() { this.sun.shadow.map?.dispose(); this.sun.dispose(); this.rim.dispose(); this.fill.dispose(); }
}
