import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';

export interface View { scene: THREE.Scene; camera: THREE.Camera }

/** First step of the picture: draws the shot, or two shots mixed during a dissolve. */
export class TransitionManager extends Pass {
  /** `prepare` sets up the shot just before it is drawn, because both sides of a dissolve can share one scene. */
  current: (() => View) | null = null;
  previous: (() => View) | null = null;
  mix = 1;
  private a: THREE.WebGLRenderTarget;
  private b: THREE.WebGLRenderTarget;
  private quad: FullScreenQuad;
  private material = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, uniforms: { a: { value: null }, b: { value: null }, k: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: 'varying vec2 vUv; uniform sampler2D a, b; uniform float k; void main(){ vec4 y = texture2D(b, vUv); gl_FragColor = k >= 1. ? y : mix(texture2D(a, vUv), y, k); }',
  });

  constructor(width: number, height: number, samples: number) {
    super();
    const options = { type: THREE.HalfFloatType, samples };
    this.a = new THREE.WebGLRenderTarget(width, height, options);
    this.b = new THREE.WebGLRenderTarget(width, height, options);
    this.quad = new FullScreenQuad(this.material);
    this.needsSwap = true;
  }

  setSize(width: number, height: number) { this.a.setSize(width, height); this.b.setSize(width, height); }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget) {
    const draw = (view: () => View, target: THREE.WebGLRenderTarget) => {
      const { scene, camera } = view();
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, camera);
    };
    if (this.previous && this.mix < 1) draw(this.previous, this.a);
    if (this.current) draw(this.current, this.b);
    const u = this.material.uniforms;
    u.a.value = this.a.texture; u.b.value = this.b.texture; u.k.value = this.previous ? this.mix : 1;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose() { this.a.dispose(); this.b.dispose(); this.material.dispose(); this.quad.dispose(); }
}
