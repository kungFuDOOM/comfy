// Post stack: MSAA HDR scene -> bloom on HDR-bright pixels only -> a gentle grade + light vignette -> tone map + sRGB.
// Lit surfaces stay <= ~1.0 (the rim is screen-blended), and only 'lamp' glow materials go HDR at night,
// so the bloom threshold isolates lamps/lanterns without a separate selective-bloom pass.
// Low quality skips bloom, grade and vignette and keeps the tone-mapped scene (still MSAA'd).
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { graphicsQuality, msaaSamples, vignetteStrength } from './quality';

// Night only. A slightly lower threshold + wider radius gives lamps and lanterns a soft round halo; lit surfaces
// still top out near 1.0, so nothing but 'lamp' glow (LAMP_HDR) crosses it.
export const BLOOM = { strength: 0.68, radius: 0.62, threshold: 1.22 };
/** Neutral tone mapping starts rolling off at ~0.76; a hair under 1 keeps sunlit whites/pinks creamy instead of
 *  clipping toward flat white, while the warmer key light keeps the overall brightness where it was. */
const EXPOSURE = 0.97;

export interface PostMood {
  /** 0..1 morning/evening warmth. */
  warm: number;
  /** 0..1 how far the sky has moved into the cool night. */
  cool: number;
  /** 0..1 overcast, for a whisper of desaturation. */
  over: number;
  /** Scales the bloom (default 1): a square full of little lights needs less of it. */
  glow?: number;
}

export interface Post {
  render(night: number, mood?: PostMood): void;
  setSize(w: number, h: number, dpr: number): void;
  bloom: UnrealBloomPass;
}

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uWarm: { value: 0 },
    uCool: { value: 0 },
    uOver: { value: 0 },
    uVignette: { value: 0.26 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uWarm, uCool, uOver, uVignette;
    varying vec2 vUv;
    void main() {
      vec4 src = texture2D(tDiffuse, vUv);
      vec3 c = src.rgb;
      float luma = dot(c, vec3(0.22, 0.67, 0.11));
      // a hair of contrast: lift the shadows, keep the pastels from going flat
      c = mix(c, c * 1.04 + vec3(0.012) * (1.0 - c), 0.85);
      c = mix(c, vec3(luma), uOver * 0.1);
      vec3 warm = vec3(1.0 + 0.055 * uWarm, 1.0 + 0.018 * uWarm, 1.0 - 0.045 * uWarm);
      vec3 cool = vec3(1.0 - 0.035 * uCool, 1.0 + 0.005 * uCool, 1.0 + 0.07 * uCool);
      c *= mix(warm, cool, smoothstep(0.15, 0.85, uCool));
      float v = length((vUv - 0.5) * vec2(1.05, 0.9));
      c *= 1.0 - uVignette * smoothstep(0.42, 1.12, v);
      gl_FragColor = vec4(max(c, vec3(0.0)), src.a);
    }`,
};

export function createPost(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): Post {
  const quality = graphicsQuality();
  const skipPretty = quality === 'low';
  renderer.toneMapping = THREE.NeutralToneMapping; // keeps pastels saturated; only rolls off HDR highlights
  renderer.toneMappingExposure = EXPOSURE;
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: msaaSamples(quality) });
  const composer = new EffectComposer(renderer, target);
  const bloomBase = quality === 'high' ? BLOOM.strength : quality === 'medium' ? BLOOM.strength * 0.62 : 0;
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), bloomBase, BLOOM.radius, BLOOM.threshold);
  const grade = new ShaderPass(GradeShader);
  grade.enabled = !skipPretty;
  if (grade.uniforms) grade.uniforms.uVignette.value = vignetteStrength(quality);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(grade);
  composer.addPass(new OutputPass());
  const mood: PostMood = { warm: 0, cool: 0, over: 0 };
  let glow = 1;
  return {
    bloom,
    render(night, next) {
      if (next) { mood.warm = next.warm; mood.cool = next.cool; mood.over = next.over; }
      // low skips the blur chain and the grade; the scene still tone-maps through OutputPass
      bloom.enabled = !skipPretty && night > 0.02;
      if (next) glow = next.glow ?? 1;
      bloom.strength = bloomBase * Math.min(1, night * 1.45) * glow;
      if (!skipPretty && grade.uniforms) {
        grade.uniforms.uWarm.value = mood.warm;
        grade.uniforms.uCool.value = mood.cool;
        grade.uniforms.uOver.value = mood.over;
      }
      composer.render();
    },
    setSize(w, h, dpr) { composer.setPixelRatio(dpr); composer.setSize(w, h); },
  };
}
