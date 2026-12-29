import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Select } from '../../ui.jsx';

/** One GLB with orbit controls and a picker for its animation clips. Stops drawing while it is off screen. */
export default function GlbViewer({ url, label }) {
  const box = useRef(null);
  const play = useRef(() => {});
  const [info, setInfo] = useState(null);
  const [clip, setClip] = useState('');

  useEffect(() => {
    const el = box.current;
    let gone = false; let seen = true; let mixer; let model;
    setInfo(null);
    let gl;
    try { gl = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { setInfo({ error: 'This browser cannot show 3D (WebGL is off).' }); return undefined; }
    gl.setPixelRatio(Math.min(2, devicePixelRatio));
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.domElement.setAttribute('role', 'img');
    gl.domElement.setAttribute('aria-label', `3D model: ${label}`);
    el.append(gl.domElement);
    const scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(gl);
    const env = pm.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = env.texture;
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(2, 4, 3);
    scene.add(sun);
    const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 500);
    const orbit = new OrbitControls(camera, gl.domElement);
    orbit.enableDamping = true;
    const fit = () => { const w = el.clientWidth; const h = el.clientHeight; if (!w || !h) return; gl.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); };
    const size = new ResizeObserver(fit); size.observe(el); fit();
    const view = new IntersectionObserver(([e]) => { seen = e.isIntersecting; }); view.observe(el);
    const clock = new THREE.Timer();
    gl.setAnimationLoop((now) => { clock.update(now); if (!seen) return; mixer?.update(Math.min(0.1, clock.getDelta())); orbit.update(); gl.render(scene, camera); });

    new GLTFLoader().loadAsync(url).then((g) => {
      if (gone) return;
      model = g.scene;
      scene.add(model);
      const b = new THREE.Box3().setFromObject(model);
      const mid = b.getCenter(new THREE.Vector3());
      const r = b.getSize(new THREE.Vector3()).length() / 2 || 1;
      orbit.target.copy(mid);
      camera.position.copy(mid).add(new THREE.Vector3(0.45, 0.25, 1).normalize().multiplyScalar((r / Math.sin((35 / 2) * (Math.PI / 180))) * 0.95 / Math.min(1, camera.aspect)));
      camera.near = r / 100; camera.far = r * 40; camera.updateProjectionMatrix();
      let tris = 0;
      model.traverse((o) => { if (o.isMesh) tris += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; });
      if (g.animations.length) {
        mixer = new THREE.AnimationMixer(model);
        play.current = (name) => { mixer.stopAllAction(); const c = g.animations.find((x) => x.name === name); if (c) mixer.clipAction(c).play(); else mixer.setTime(0); };
        const first = g.animations.find((x) => x.name === 'idle') ?? g.animations[0];
        play.current(first.name); setClip(first.name);
      }
      setInfo({ tris: Math.round(tris), clips: g.animations.map((x) => x.name) });
    }, (e) => { console.error(e); if (!gone) setInfo({ error: 'The model could not be loaded.' }); });

    return () => {
      gone = true; play.current = () => {};
      gl.setAnimationLoop(null); size.disconnect(); view.disconnect(); orbit.dispose(); env.dispose(); pm.dispose();
      model?.traverse((o) => { o.geometry?.dispose(); for (const m of [o.material].flat()) if (m) { for (const v of Object.values(m)) if (v?.isTexture) v.dispose(); m.dispose(); } });
      gl.dispose(); gl.forceContextLoss(); gl.domElement.remove();
    };
  }, [url, label]);

  return (
    <div className="glb">
      <div className="glb-view" ref={box}>{!info && <p className="muted">Loading the model…</p>}{info?.error && <p className="err">{info.error}</p>}</div>
      {info && !info.error && <div className="row wrap between"><span className="muted sm mono">{info.tris.toLocaleString('en-US')} triangles</span>
        {info.clips.length > 0 && <label className="row sm">Clip <Select className="btn" options={[...info.clips, ['', 'Rest pose']]} value={clip} onChange={(v) => { setClip(v); play.current(v); }} /></label>}</div>}
    </div>
  );
}
