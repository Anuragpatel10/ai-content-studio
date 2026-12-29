import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { Look } from './LightingManager.ts';
import { TransitionManager, type View } from './TransitionManager.ts';

/** Grade: colour, vignette and fade, then tone mapping. Runs last, straight to the canvas. */
const GRADE = {
  uniforms: { tDiffuse: { value: null }, light: { value: 1 }, saturation: { value: 1 }, vignette: { value: 0.32 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `varying vec2 vUv; uniform sampler2D tDiffuse; uniform float light, saturation, vignette;
    void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb; float l = dot(c, vec3(.2126, .7152, .0722)); c = max(mix(vec3(l), c, saturation), 0.);
      vec2 q = vUv - .5; c *= 1. - vignette * smoothstep(.12, .62, dot(q, q) * 1.35); gl_FragColor = vec4(c * light, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

/** Owns the WebGL renderer and the effects. */
export class RenderManager {
  readonly renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private source: TransitionManager;
  private bloom: UnrealBloomPass;
  private grade: ShaderPass;

  constructor(canvas: HTMLCanvasElement, width: number, height: number, pixelRatio: number, samples = 4) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer = renderer;
    const [w, h] = [Math.round(width * pixelRatio), Math.round(height * pixelRatio)];
    this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false }));
    this.source = new TransitionManager(w, h, samples);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.2, 0.7, 1);
    this.grade = new ShaderPass(GRADE);
    this.composer.addPass(this.source); this.composer.addPass(this.bloom); this.composer.addPass(this.grade);
  }

  draw(current: () => View & { look: Look }, previous: (() => View) | null, mix: number, light: number) {
    this.source.current = () => { const v = current(); this.bloom.strength = v.look.bloom; this.renderer.toneMappingExposure = v.look.exposure; this.grade.uniforms.saturation.value = v.look.saturation; return v; };
    this.source.previous = previous;
    this.source.mix = mix;
    this.grade.uniforms.light.value = light;
    this.composer.render(0);
  }

  dispose() { this.source.dispose(); this.bloom.dispose(); this.grade.dispose(); this.composer.dispose(); this.renderer.dispose(); }
}
