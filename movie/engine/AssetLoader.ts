import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

export interface Asset { root: THREE.Object3D; clips: THREE.AnimationClip[]; size: THREE.Vector3 }

/** Loads each GLB once and hands out independent copies. Paths are relative to the project folder. */
export class AssetLoader {
  private loader = new GLTFLoader();
  private cache = new Map<string, Promise<{ scene: THREE.Object3D; animations: THREE.AnimationClip[] }>>();
  private baseUrl: string;
  constructor(baseUrl: string) { this.baseUrl = baseUrl.replace(/\/$/, ''); }

  url(file: string) { return `${this.baseUrl}/${file.split('/').map(encodeURIComponent).join('/')}`; }

  async load(model: string): Promise<Asset> {
    let job = this.cache.get(model);
    if (!job) {
      job = this.loader.loadAsync(this.url(model)).catch((e) => { throw new Error(`The model ${model} could not be loaded: ${e?.message ?? e}`); });
      this.cache.set(model, job);
    }
    const gltf = await job;
    const root = clone(gltf.scene);
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    if (box.isEmpty()) throw new Error(`The model ${model} has no geometry`);
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) mesh.frustumCulled = false;
      for (const m of [mesh.material].flat()) { const map = (m as THREE.MeshStandardMaterial).map; if (map) map.anisotropy = 4; }
    });
    return { root, clips: gltf.animations, size: box.getSize(new THREE.Vector3()) };
  }

  async dispose() {
    for (const job of this.cache.values()) {
      const gltf = await job.catch(() => null);
      gltf?.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
        for (const m of [mesh.material].flat()) { for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose(); m.dispose(); }
      });
    }
    this.cache.clear();
  }
}
