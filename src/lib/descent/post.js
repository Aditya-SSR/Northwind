import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { Pass, FullScreenQuad } from "three/addons/postprocessing/Pass.js";

/**
 * The "cinematic lens". Chain (all HDR until OutputPass):
 *   ScenePass  - MSAA scene render + depth-aware depth of field
 *   Bloom      - engines/sun glow
 *   Anamorphic - horizontal blue streak on very bright highlights
 *   Lens       - radial chromatic aberration
 *   Output     - ACES + sRGB
 *   Final      - vignette + film grain (display space)
 *
 * When disabled the director renders straight to the canvas (tone mapping
 * only) and none of this runs.
 */

/* -------------------------------------------------------------------------- */
/* Scene + DOF                                                                 */
/* -------------------------------------------------------------------------- */

const DOF_FRAG = /* glsl */ `
  uniform sampler2D tColor;
  uniform sampler2D tDepth;
  uniform float uNear, uFar, uFocus, uAperture, uMax, uAspect, uOn;
  varying vec2 vUv;
  float lin(float d){
    float z = d * 2.0 - 1.0;
    return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear));
  }
  float cocAt(vec2 uv){
    float d = textureLod(tDepth, uv, 0.0).x;
    if (d > 0.99995) return 0.0;
    float z = min(lin(d), 900.0);
    return clamp(abs(z - uFocus) / z * uAperture, 0.0, uMax);
  }
  vec3 san(vec3 c){
    c = vec3(c.r >= 0.0 && c.r < 1e4 ? c.r : 0.0, c.g >= 0.0 && c.g < 1e4 ? c.g : 0.0, c.b >= 0.0 && c.b < 1e4 ? c.b : 0.0);
    return min(c, vec3(48.0));
  }
  void main(){
    vec4 base = vec4(san(textureLod(tColor, vUv, 0.0).rgb), 1.0);
    if (uOn < 0.5) { gl_FragColor = base; return; }
    float coc = cocAt(vUv);
    if (coc < 0.0004) { gl_FragColor = base; return; }
    vec4 acc = base; float wsum = 1.0;
    for (int i = 0; i < 16; i++) {
      float fi = float(i);
      float r = sqrt((fi + 0.5) / 16.0) * coc;
      float a = fi * 2.39996323;
      vec2 o = vec2(cos(a) * r / uAspect, sin(a) * r);
      vec2 uv = vUv + o;
      float c2 = cocAt(uv);
      float w = clamp(c2 / max(r, 1e-4), 0.0, 1.0);
      acc += vec4(san(textureLod(tColor, uv, 0.0).rgb), 1.0) * w;
      wsum += w;
    }
    gl_FragColor = vec4(san((acc / wsum).rgb), 1.0);
  }
`;

class ScenePass extends Pass {
  constructor(scene, camera, w, h, samples) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.needsSwap = true;
    const depthTexture = new THREE.DepthTexture(w, h);
    depthTexture.type = THREE.UnsignedIntType;
    this.rt = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples,
      depthTexture,
    });
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: null },
        tDepth: { value: null },
        uNear: { value: camera.near },
        uFar: { value: camera.far },
        uFocus: { value: 10 },
        uAperture: { value: 0.008 },
        uMax: { value: 0.005 },
        uAspect: { value: w / h },
        uOn: { value: 1 },
      },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: DOF_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.fsq = new FullScreenQuad(this.material);
  }
  setSize(w, h) {
    this.rt.setSize(w, h);
    this.material.uniforms.uAspect.value = w / h;
  }
  render(renderer, writeBuffer) {
    const u = this.material.uniforms;
    u.uNear.value = this.camera.near;
    u.uFar.value = this.camera.far;
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    u.tColor.value = this.rt.texture;
    u.tDepth.value = this.rt.depthTexture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.fsq.render(renderer);
  }
  dispose() {
    this.rt.depthTexture?.dispose();
    this.rt.dispose();
    this.material.dispose();
    this.fsq.dispose();
  }
}

/* -------------------------------------------------------------------------- */
/* Anamorphic streak                                                           */
/* -------------------------------------------------------------------------- */

const VERT = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";

class AnamorphicPass extends Pass {
  constructor(w, h) {
    super();
    this.needsSwap = true;
    const mk = (frag, uniforms) =>
      new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: frag, depthTest: false, depthWrite: false });
    this.strength = 0.6;
    this.threshold = 16.0;
    this.matThresh = mk(
      /* glsl */ `
      uniform sampler2D tDiffuse; uniform float uThreshold; uniform vec2 uTexel; varying vec2 vUv;
      void main(){
        vec3 c = texture2D(tDiffuse, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tDiffuse, vUv + uTexel * vec2(1.0, -1.0)).rgb
               + texture2D(tDiffuse, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tDiffuse, vUv + uTexel * vec2(1.0, 1.0)).rgb;
        c *= 0.25;
        float l = max(max(c.r, c.g), c.b);
        float k = smoothstep(uThreshold, uThreshold + 8.0, l);
        gl_FragColor = vec4(c * k, 1.0);
      }`,
      { tDiffuse: { value: null }, uThreshold: { value: this.threshold }, uTexel: { value: new THREE.Vector2() } }
    );
    this.matBlur = mk(
      /* glsl */ `
      uniform sampler2D tDiffuse; uniform vec2 uStep; varying vec2 vUv;
      void main(){
        vec3 s = texture2D(tDiffuse, vUv).rgb * 0.2;
        s += (texture2D(tDiffuse, vUv + uStep).rgb + texture2D(tDiffuse, vUv - uStep).rgb) * 0.17;
        s += (texture2D(tDiffuse, vUv + uStep * 2.0).rgb + texture2D(tDiffuse, vUv - uStep * 2.0).rgb) * 0.12;
        s += (texture2D(tDiffuse, vUv + uStep * 3.0).rgb + texture2D(tDiffuse, vUv - uStep * 3.0).rgb) * 0.08;
        s += (texture2D(tDiffuse, vUv + uStep * 4.0).rgb + texture2D(tDiffuse, vUv - uStep * 4.0).rgb) * 0.03;
        gl_FragColor = vec4(s, 1.0);
      }`,
      { tDiffuse: { value: null }, uStep: { value: new THREE.Vector2() } }
    );
    this.matComp = mk(
      /* glsl */ `
      uniform sampler2D tDiffuse; uniform sampler2D tStreak; uniform float uStrength; varying vec2 vUv;
      void main(){
        vec3 base = texture2D(tDiffuse, vUv).rgb;
        vec3 st = texture2D(tStreak, vUv).rgb;
        vec3 tint = vec3(0.45, 0.65, 1.0);
        float l = dot(st, vec3(0.333));
        gl_FragColor = vec4(base + (tint * l * 1.2 + st * 0.25) * uStrength, 1.0);
      }`,
      { tDiffuse: { value: null }, tStreak: { value: null }, uStrength: { value: this.strength } }
    );
    const opts = { type: THREE.HalfFloatType, depthBuffer: false };
    this.rtA = new THREE.WebGLRenderTarget(8, 8, opts);
    this.rtB = new THREE.WebGLRenderTarget(8, 8, opts);
    this.fsq = new FullScreenQuad(this.matThresh);
    this.setSize(w, h);
  }
  setSize(w, h) {
    const qw = Math.max(4, Math.floor(w / 4));
    const qh = Math.max(4, Math.floor(h / 4));
    this.rtA.setSize(qw, qh);
    this.rtB.setSize(qw, qh);
    this.matThresh.uniforms.uTexel.value.set(1 / qw, 1 / qh);
    this.qw = qw;
    this.qh = qh;
  }
  render(renderer, writeBuffer, readBuffer) {
    if (this.strength <= 0.002) {
      // pass-through
      this.matComp.uniforms.tDiffuse.value = readBuffer.texture;
      this.matComp.uniforms.tStreak.value = this.rtA.texture;
      this.matComp.uniforms.uStrength.value = 0;
      this.fsq.material = this.matComp;
      renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
      this.fsq.render(renderer);
      return;
    }
    this.matThresh.uniforms.tDiffuse.value = readBuffer.texture;
    this.matThresh.uniforms.uThreshold.value = this.threshold;
    this.fsq.material = this.matThresh;
    renderer.setRenderTarget(this.rtA);
    this.fsq.render(renderer);

    let src = this.rtA;
    let dst = this.rtB;
    const steps = [1.0, 2.2, 4.5, 9.0];
    this.fsq.material = this.matBlur;
    for (let i = 0; i < steps.length; i++) {
      this.matBlur.uniforms.tDiffuse.value = src.texture;
      this.matBlur.uniforms.uStep.value.set(steps[i] / this.qw, 0);
      renderer.setRenderTarget(dst);
      this.fsq.render(renderer);
      const t = src;
      src = dst;
      dst = t;
    }
    this.matComp.uniforms.tDiffuse.value = readBuffer.texture;
    this.matComp.uniforms.tStreak.value = src.texture;
    this.matComp.uniforms.uStrength.value = this.strength;
    this.fsq.material = this.matComp;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.fsq.render(renderer);
  }
  dispose() {
    this.rtA.dispose();
    this.rtB.dispose();
    this.matThresh.dispose();
    this.matBlur.dispose();
    this.matComp.dispose();
    this.fsq.dispose();
  }
}

/* -------------------------------------------------------------------------- */
/* Lens + final                                                                */
/* -------------------------------------------------------------------------- */

const LensShader = {
  uniforms: { tDiffuse: { value: null }, uCA: { value: 0.0016 } },
  vertexShader: VERT,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uCA; varying vec2 vUv;
    void main(){
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      vec2 off = c * r2 * uCA * 6.0;
      float r = texture2D(tDiffuse, vUv + off).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - off).b;
      gl_FragColor = vec4(r, g, b, 1.0);
    }`,
};

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVig: { value: 0.32 },
    uGrain: { value: 0.045 },
    uContrast: { value: 0.14 },
    uAspect: { value: 1.77 },
    uRes: { value: new THREE.Vector2(1920, 1080) },
  },
  vertexShader: VERT,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime, uVig, uGrain, uAspect, uContrast; uniform vec2 uRes; varying vec2 vUv;
    float h(vec2 p){ p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
      float d = length(q);
      float vig = smoothstep(0.38, 1.05, d);
      c *= 1.0 - uVig * vig * vig * 1.6;
      float l0 = dot(c, vec3(0.299, 0.587, 0.114));
      c = clamp(c, 0.0, 1.0); c = mix(c, c * c * (3.0 - 2.0 * c), uContrast);
      c = mix(vec3(l0), c, 1.0 + uContrast * 0.6);
      float t = floor(uTime * 24.0);
      float g = h(vUv * uRes + t * 1.37) + h(vUv * uRes * 0.7 - t * 2.11) - 1.0;
      float lum = dot(c, vec3(0.299, 0.587, 0.114));
      c += g * uGrain * (1.0 - lum * 0.6);
      gl_FragColor = vec4(c, 1.0);
    }`,
};

/* -------------------------------------------------------------------------- */

export function createPost({ renderer, scene, camera, width, height, pixelRatio }) {
  const w = Math.max(2, Math.floor(width * pixelRatio));
  const h = Math.max(2, Math.floor(height * pixelRatio));
  const samples = pixelRatio > 1.5 ? 2 : 4;

  const composer = new EffectComposer(
    renderer,
    new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false })
  );
  composer.setPixelRatio(pixelRatio);
  composer.setSize(width, height);

  const scenePass = new ScenePass(scene, camera, w, h, samples);
  const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.5, 0.5, 3.0);
  const anamorphic = new AnamorphicPass(w, h);
  const lens = new ShaderPass(LensShader);
  const output = new OutputPass();
  const final = new ShaderPass(FinalShader);

  composer.addPass(scenePass);
  composer.addPass(bloom);
  composer.addPass(anamorphic);
  composer.addPass(lens);
  composer.addPass(output);
  composer.addPass(final);

  const params = { focus: 10, aperture: 0.008, maxCoc: 0.005, flare: 0, fade: 1, bloom: 0.5, whiteout: 0, damp: 0 };
  let time = 0;

  return {
    composer,
    /**
     * @param {object} p
     *  focus: world distance to the subject (DOF)
     *  aperture / maxCoc: DOF strength and the largest blur radius (fraction of the screen height)
     *  flare: 0..1 extra bloom/streak (ignition, flare moments)
     *  fade: 1 = full lens, 0 = clean (vignette/grain/CA off for the hand-off)
     *  whiteout: 0..1 reduces bloom so the cloud whiteout stays crisp
     */
    setParams(p) {
      Object.assign(params, p);
    },
    resize(width, height, pixelRatio) {
      composer.setPixelRatio(pixelRatio);
      composer.setSize(width, height);
      const w = Math.max(2, Math.floor(width * pixelRatio));
      const h = Math.max(2, Math.floor(height * pixelRatio));
      scenePass.setSize(w, h);
      anamorphic.setSize(w, h);
      final.uniforms.uRes.value.set(w, h);
      final.uniforms.uAspect.value = width / height;
    },
    render(dt) {
      time += dt;
      const f = params.fade;
      const su = scenePass.material.uniforms;
      su.uFocus.value = Math.max(0.5, params.focus);
      su.uAperture.value = params.aperture;
      su.uMax.value = params.maxCoc;
      su.uOn.value = f > 0.02 ? 1 : 0;
      bloom.strength = (params.bloom + params.flare * 0.45) * (1 - 0.7 * params.damp) * (1 - 0.6 * params.whiteout) * (0.25 + 0.75 * f);
      anamorphic.strength = (0.16 + params.flare * 0.4) * f * (1 - 0.85 * params.damp) * (1 - params.whiteout);
      lens.uniforms.uCA.value = 0.0016 * f;
      final.uniforms.uTime.value = time;
      final.uniforms.uVig.value = 0.22 * f;
      final.uniforms.uGrain.value = 0.045 * f;
      final.uniforms.uContrast.value = 0.14 * f;
      composer.render(dt);
    },
    dispose() {
      scenePass.dispose();
      anamorphic.dispose();
      bloom.dispose();
      lens.dispose();
      output.dispose();
      final.dispose();
      composer.renderTarget1.dispose();
      composer.renderTarget2.dispose();
      composer.copyPass?.dispose?.();
    },
  };
}
