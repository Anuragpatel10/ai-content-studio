/** The cinematic engine. Draws any moment of a Movie as a pure function of time; used by the renderer and by the live preview. */
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as THREE from 'three';
import type { Movie } from '../src/contracts.ts';
import { AssetLoader } from './AssetLoader.ts';
import { RenderManager } from './RenderManager.ts';
import { SceneManager } from './SceneManager.ts';
import { TimelineManager, type Beat } from './TimelineManager.ts';

export interface EngineOptions {
  canvas: HTMLCanvasElement; movie: Movie;
  /** Where the project folder is served, for example "/movie-files/rabbit-adventure". */
  baseUrl: string;
  /** Below 1 for a light preview. */
  pixelRatio?: number;
  /** Load only these scenes (and any scene they dissolve from). */
  scenes?: string[];
}
export interface Engine {
  ready: Promise<void>; duration: number;
  /** Draw the film at `t` seconds. */
  seek(t: number): void;
  /** Let the mouse move the camera instead of the shot plan. */
  orbit(on: boolean): void;
  dispose(): void;
}

export function createEngine({ canvas, movie, baseUrl, pixelRatio = 1, scenes }: EngineOptions): Engine {
  const render = new RenderManager(canvas, movie.width, movie.height, pixelRatio);
  const assets = new AssetLoader(baseUrl);
  const timeline = new TimelineManager(movie);
  const stages: (SceneManager | undefined)[] = [];
  let free: THREE.PerspectiveCamera | null = null;
  let controls: OrbitControls | null = null;
  let now = 0; let loaded = false; let gone = false;

  const wanted = movie.scenes.map((s, i) => !scenes || scenes.includes(s.sceneId) || (!!movie.scenes[i + 1] && scenes.includes(movie.scenes[i + 1].sceneId) && movie.scenes[i + 1].shots[0].transition.type === 'dissolve'));
  const ready = (async () => {
    const size = { width: movie.width, height: movie.height, pixels: movie.height * pixelRatio };
    for (const [i, s] of movie.scenes.entries()) if (wanted[i] && !gone) stages[i] = await SceneManager.create(s, assets, render.renderer, size);
    loaded = !gone;
  })();

  const view = (beat: Beat, camera: THREE.PerspectiveCamera | null) => () => {
    const stage = stages[beat.sceneIndex];
    if (!stage) throw new Error(`Scene ${beat.scene.sceneId} is not loaded`);
    return { scene: stage.scene, ...stage.update(beat, camera) };
  };
  const seek = (t: number) => {
    if (!loaded) throw new Error('Wait for engine.ready before seeking');
    now = t;
    const m = timeline.at(t);
    render.draw(view(m, free), !free && m.from ? view(m.from, null) : null, m.mix, m.light);
  };

  return {
    ready, duration: timeline.duration, seek,
    orbit(on) {
      if (on === !!free) return;
      if (!on) { controls?.dispose(); controls = null; free = null; } else {
        const m = timeline.at(now); const stage = stages[m.sceneIndex];
        if (!stage) return;
        stage.update(m);
        free = stage.cameras.camera.clone();
        controls = new OrbitControls(free, canvas);
        const ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(free.quaternion);
        const { target } = m.shot.camera;
        const far = m.shot.camera.follow ? free.position.length() : free.position.distanceTo(new THREE.Vector3(...target));
        controls.target.copy(free.position).addScaledVector(ahead, Math.max(1, far));
        controls.maxPolarAngle = Math.PI / 2 - 0.02;
        controls.addEventListener('change', () => { if (loaded && !gone) seek(now); });
        controls.update();
      }
      if (loaded) seek(now);
    },
    dispose() {
      gone = true; loaded = false;
      controls?.dispose(); timeline.dispose();
      stages.forEach((s) => s?.dispose());
      void assets.dispose(); render.dispose();
    },
  };
}
