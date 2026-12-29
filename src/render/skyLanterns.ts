// Wish lanterns: soft paper lanterns that lift off, sway and drift away over the sea. Pooled and instanced (one draw for
// the paper, one for the glow), stepped on their own clock so a cutscene preview can jump ahead.
import * as THREE from 'three';

const N = 48;
const PAPER = ['#ff9f7a', '#ff8fb6', '#ffc46b', '#c79bff', '#8fd8c4'];

export interface LanternOpts { color?: string; delay?: number; /** Climb speed (units / s). */ speed?: number; size?: number; /** Seconds aloft before it has faded away. */ life?: number }

function create() {
  const paperGeo = new THREE.LatheGeometry([[0.001, 0.02], [0.13, 0], [0.17, 0.05], [0.215, 0.24], [0.2, 0.4], [0.12, 0.49], [0.001, 0.51]].map(([x, y]) => new THREE.Vector2(x, y)), 14);
  const paperMat = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `varying vec3 vC; varying float vY; varying float vE;
      void main() { vC = instanceColor; vY = position.y / 0.51; vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * mat3(instanceMatrix) * normal); vE = abs(n.z); gl_Position = projectionMatrix * mv; }`,
    // lit from inside: hot at the flame, richer paper towards the crown and the edges
    fragmentShader: /* glsl */ `varying vec3 vC; varying float vY; varying float vE;
      void main() { float fire = pow(1.0 - vY, 1.6); vec3 c = vC * (0.62 + 0.5 * vE) + vec3(1.0, 0.62, 0.26) * fire * (0.35 + 0.85 * vE);
        c *= 1.0 - 0.16 * smoothstep(0.92, 1.0, abs(sin(vY * 9.42))); gl_FragColor = vec4(c, 1.0); }`,
  });
  const paper = new THREE.InstancedMesh(paperGeo, paperMat, N);
  paper.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
  paper.frustumCulled = false; paper.castShadow = false;

  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), glow = new Float32Array(N);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aGlow', new THREE.BufferAttribute(glow, 1).setUsage(THREE.DynamicDrawUsage));
  const haloMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uScale: { value: 500 } },
    vertexShader: /* glsl */ `attribute vec3 aColor; attribute float aGlow; uniform float uScale; varying vec3 vC;
      void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aGlow <= 0.0 ? 0.0 : min(1.7 * uScale / max(0.1, -mv.z), 300.0); vC = aColor * aGlow; }`,
    fragmentShader: /* glsl */ `varying vec3 vC; void main() { float g = max(0.0, 1.0 - length(gl_PointCoord - 0.5) * 2.0); gl_FragColor = vec4(vC * g * g * 0.5, 1.0); }`,
  });
  const halo = new THREE.Points(geo, haloMat);
  halo.frustumCulled = false; halo.renderOrder = 6;
  const group = new THREE.Group();
  group.add(paper, halo);
  group.visible = false;

  interface L { x: number; y: number; z: number; at: number; life: number; speed: number; size: number; ph: number }
  const live: (L | null)[] = Array.from({ length: N }, () => null);
  let now = 0, next = 0;
  const d = new THREE.Object3D(), c = new THREE.Color(), warm = new THREE.Color('#ffb066');
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < N; i++) paper.setMatrixAt(i, zero);

  return {
    group,
    release(x: number, y: number, z: number, o: LanternOpts = {}) {
      const i = next; next = (next + 1) % N;
      live[i] = { x, y, z, at: now + (o.delay ?? 0), life: o.life ?? 26, speed: o.speed ?? 0.62, size: o.size ?? 1, ph: Math.random() * 6.28 };
      paper.setColorAt(i, c.set(o.color ?? PAPER[i % PAPER.length]));
      paper.instanceColor!.needsUpdate = true;
      c.lerp(warm, 0.5); col.set([c.r, c.g, c.b], i * 3); geo.attributes.aColor.needsUpdate = true;
      group.visible = true;
    },
    clear() { live.fill(null); for (let i = 0; i < N; i++) { paper.setMatrixAt(i, zero); glow[i] = 0; } paper.instanceMatrix.needsUpdate = geo.attributes.aGlow.needsUpdate = true; group.visible = false; },
    update(dt: number, pxScale: number) {
      if (!group.visible) return;
      now += dt; haloMat.uniforms.uScale.value = pxScale;
      let any = false;
      live.forEach((l, i) => {
        const t = l ? now - l.at : -1;
        if (!l || t > l.life) { live[i] = null; paper.setMatrixAt(i, zero); glow[i] = 0; return; }
        any = true;
        if (t < 0) { paper.setMatrixAt(i, zero); glow[i] = 0; return; }
        const grow = Math.min(1, t / 0.5), out = Math.min(1, (l.life - t) / 3), lift = Math.max(0, t - 0.5);
        const up = l.speed * (lift - 1.1 * (1 - Math.exp(-lift / 1.1))); // hangs a moment, then climbs
        d.position.set(l.x + Math.sin(t * 0.6 + l.ph) * 0.05 * Math.min(6, lift) + lift * 0.03, l.y + up, l.z + Math.cos(t * 0.5 + l.ph) * 0.04 * Math.min(6, lift) - lift * 0.09);
        d.rotation.set(Math.sin(t * 1.1 + l.ph) * 0.07, t * 0.15 + l.ph, Math.cos(t * 0.9 + l.ph) * 0.07);
        d.scale.setScalar(l.size * (0.6 + 0.4 * grow) * grow * (0.25 + 0.75 * out)); d.updateMatrix(); paper.setMatrixAt(i, d.matrix);
        pos[i * 3] = d.position.x; pos[i * 3 + 1] = d.position.y + 0.2 * l.size; pos[i * 3 + 2] = d.position.z;
        glow[i] = grow * out * (0.85 + 0.15 * Math.sin(t * 7 + l.ph));
      });
      paper.instanceMatrix.needsUpdate = geo.attributes.position.needsUpdate = geo.attributes.aGlow.needsUpdate = true;
      if (!any) group.visible = false;
    },
  };
}
/** The one lantern sky (one per page). */
export const skyLanterns = create();
