// One shared breeze for grass, blossoms and tree crowns. Vertex shaders read these uniforms;
// nothing here allocates per frame. prefers-reduced-motion holds everything at rest.
import * as THREE from 'three';

const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export const windUniforms = {
  uTime: { value: 0 },
  uGust: { value: 1 },
};

/** gust scales the sway (rain a little wilder, snow a little quieter). */
export function stepWind(t: number, gust = 1) {
  if (reduced) { windUniforms.uGust.value = 0; return; }
  windUniforms.uTime.value = t;
  windUniforms.uGust.value = gust;
}

/**
 * Lean an instanced toon mesh in the breeze. `amount` is in the mesh's local space
 * (crowns are unit spheres, so ~0.2 reads as a soft nod after the instance scale).
 */
export function attachSway(material: THREE.Material, amount: number) {
  const mat = material as THREE.MeshToonMaterial;
  const base = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    base.call(mat, shader, renderer);
    shader.uniforms.uTime = windUniforms.uTime;
    shader.uniforms.uGust = windUniforms.uGust;
    shader.uniforms.uSway = { value: amount };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uGust;\nuniform float uSway;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          vec3 ip = vec3(instanceMatrix[3].x, 0.0, instanceMatrix[3].z);
          float h = 0.35 + 0.65 * smoothstep(-0.05, 0.55, position.y);
          float ph = uTime * 1.15 + ip.x * 0.33 + ip.z * 0.29;
          float gust = sin(ph) * 0.7 + sin(ph * 0.43 + ip.x * 0.17) * 0.3;
          transformed.x += gust * uSway * uGust * h;
          transformed.z += cos(ph * 0.8 + 0.5) * uSway * uGust * 0.62 * h;
        }`);
  };
  const prev = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => prev() + '|sway' + amount;
}
