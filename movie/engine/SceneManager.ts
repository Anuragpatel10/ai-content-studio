import * as THREE from 'three';
import type { SceneConfig } from '../src/contracts.ts';
import type { AssetLoader } from './AssetLoader.ts';
import { CameraManager } from './CameraManager.ts';
import { CharacterManager } from './CharacterManager.ts';
import { EnvironmentManager } from './EnvironmentManager.ts';
import { LightingManager, LOOKS, type Look } from './LightingManager.ts';
import { dropSurfaces, loadSurfaces, type Surfaces } from './Surfaces.ts';
import type { Beat } from './TimelineManager.ts';

/** One scene of the film: its set, its cast, its light and its camera. */
export class SceneManager {
  readonly scene = new THREE.Scene();
  readonly cameras: CameraManager;
  private env: EnvironmentManager;
  private cast: CharacterManager;
  private light: LightingManager;
  private surfaces: Surfaces;

  private constructor(config: SceneConfig, cast: CharacterManager, env: EnvironmentManager, surfaces: Surfaces, aspect: number) {
    this.cast = cast; this.env = env; this.surfaces = surfaces;
    this.light = new LightingManager(config.lighting.shadows);
    this.cameras = new CameraManager(aspect);
    this.scene.add(env.group, cast.group, this.light.group);
    this.scene.fog = env.fog;
  }

  static async create(config: SceneConfig, assets: AssetLoader, renderer: THREE.WebGLRenderer, size: { width: number; height: number; pixels: number }) {
    const [set, characters, props, surfaces] = await Promise.all([
      assets.load(config.environment.model), Promise.all(config.characters.map((c) => assets.load(c.model))), Promise.all(config.props.map((p) => assets.load(p.model))), loadSurfaces(config.environment.surfaces, (f) => assets.url(f)),
    ]);
    return new SceneManager(config, new CharacterManager(config, { characters, props }, surfaces), new EnvironmentManager(config, set, renderer, size.pixels, surfaces), surfaces, size.width / size.height);
  }

  /** Set everything for one moment. Pass `free` to look through another camera, as the preview does. */
  update(beat: Beat, free?: THREE.PerspectiveCamera | null): { camera: THREE.PerspectiveCamera; look: Look } {
    const { shot, shotIndex, t } = beat;
    this.cast.update(shotIndex, t);
    const subject = shot.camera.follow ? this.cast.position(shot.camera.follow, shotIndex, t) : null;
    const focus = this.cameras.update(shot, beat.camera, subject);
    const camera = free ?? this.cameras.camera;
    const name = shot.lighting ?? beat.scene.lighting.type;
    const look = LOOKS[name];
    this.light.update(look, camera, focus);
    this.env.update(this.scene, name, look, camera, t);
    return { camera, look };
  }

  dispose() { this.cast.dispose(); this.env.dispose(); this.light.dispose(); dropSurfaces(this.surfaces); }
}
