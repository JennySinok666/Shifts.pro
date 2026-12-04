// ============================================================
//  Post-processing: HDR scene -> bloom (lights glow), filmic tone
//  mapping, colour grade, vignette and radial speed blur.
//  Plus a graphics-quality setting (high / medium / low) that can
//  also lower itself automatically on slow phones.
// ============================================================
import * as THREE from '../vendor/three.min.js';

const QKEY = 'gearsaga.gfx';
export const QUALITIES = { high: 'גבוהה', medium: 'בינונית', low: 'נמוכה' };

export const gfx = {
  quality: (() => { try { return localStorage.getItem(QKEY) || 'high'; } catch { return 'high'; } })(),
  post: null,
  renderer: null,
  onChange: null,
  set(q) {
    this.quality = q;
    try { localStorage.setItem(QKEY, q); } catch {}
    this.apply();
  },
  apply() {
    const r = this.renderer;
    if (!r) return;
    const dpr = window.devicePixelRatio || 1;
    r.setPixelRatio(this.quality === 'high' ? Math.min(dpr, 1.5) : this.quality === 'medium' ? Math.min(dpr, 1.15) : 1);
    r.shadowMap.enabled = this.quality !== 'low';
    if (this.post) this.post.samples = this.quality === 'high' ? 4 : 0;
    if (this.onChange) this.onChange();
  },
  get usePost() { return this.quality !== 'low' && this.post && this.post.ok; },
};

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const BRIGHT = `
uniform sampler2D tDiffuse; uniform float threshold; varying vec2 vUv;
void main(){
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  float l = max(c.r, max(c.g, c.b));
  float k = smoothstep(threshold, threshold * 1.8, l);
  gl_FragColor = vec4(min(c * k, vec3(24.0)), 1.0);
}`;

const BLUR = `
uniform sampler2D tDiffuse; uniform vec2 dir; varying vec2 vUv;
void main(){
  vec3 s = texture2D(tDiffuse, vUv).rgb * 0.227027;
  s += texture2D(tDiffuse, vUv + dir * 1.3846153846).rgb * 0.3162162162;
  s += texture2D(tDiffuse, vUv - dir * 1.3846153846).rgb * 0.3162162162;
  s += texture2D(tDiffuse, vUv + dir * 3.2307692308).rgb * 0.0702702703;
  s += texture2D(tDiffuse, vUv - dir * 3.2307692308).rgb * 0.0702702703;
  gl_FragColor = vec4(s, 1.0);
}`;

const COMPOSITE = `
uniform sampler2D tScene; uniform sampler2D b0; uniform sampler2D b1; uniform sampler2D b2; uniform sampler2D b3;
uniform float bloom; uniform float exposure; uniform float speedBlur; uniform float vignette;
uniform float saturation; uniform float contrast; uniform vec3 tint;
varying vec2 vUv;
vec3 RRTAndODTFit(vec3 v){ vec3 a = v*(v+0.0245786)-0.000090537; vec3 b = v*(0.983729*v+0.4329510)+0.238081; return a/b; }
vec3 aces(vec3 color){
  const mat3 I = mat3(vec3(0.59719,0.07600,0.02840), vec3(0.35458,0.90834,0.13383), vec3(0.04823,0.01566,0.83777));
  const mat3 O = mat3(vec3(1.60475,-0.10208,-0.00327), vec3(-0.53108,1.10813,-0.07276), vec3(-0.07367,-0.00605,1.07602));
  color *= exposure / 0.6; color = I * color; color = RRTAndODTFit(color); color = O * color;
  return clamp(color, 0.0, 1.0);
}
vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(0.41666)) - 0.055, step(0.0031308, c)); }
void main(){
  vec2 uv = vUv;
  vec3 col = texture2D(tScene, uv).rgb;
  if (speedBlur > 0.001) {
    // radial blur towards the screen centre, stronger at the edges
    vec2 d = (uv - vec2(0.5, 0.45));
    float m = smoothstep(0.12, 0.7, length(d)) * speedBlur;
    vec3 acc = col;
    for (int i = 1; i <= 6; i++) acc += texture2D(tScene, uv - d * m * 0.045 * float(i)).rgb;
    col = acc / 7.0;
  }
  vec3 bl = texture2D(b0, uv).rgb * 0.5 + texture2D(b1, uv).rgb * 0.7 + texture2D(b2, uv).rgb * 0.9 + texture2D(b3, uv).rgb * 1.1;
  col += bl * bloom;
  col = aces(col * tint);
  // grade: contrast & saturation
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, saturation);
  col = (col - 0.5) * contrast + 0.5;
  // vignette
  vec2 v = uv - 0.5; col *= 1.0 - vignette * smoothstep(0.35, 0.85, length(v * vec2(1.2, 1.0)));
  gl_FragColor = vec4(toSRGB(clamp(col, 0.0, 1.0)), 1.0);
}`;

export class Post {
  constructor(renderer) {
    this.renderer = renderer;
    this.ok = renderer.capabilities.isWebGL2 !== false;
    this.samples = 4;
    this.params = { bloom: 0.55, threshold: 1.6, exposure: 1.0, speedBlur: 0, vignette: 0.35, saturation: 1.12, contrast: 1.06, tint: new THREE.Color(1, 1, 1) };
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.qscene = new THREE.Scene(); this.qscene.add(this.quad);
    const mk = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
    this.mBright = mk(BRIGHT, { tDiffuse: { value: null }, threshold: { value: 1 } });
    this.mBlur = mk(BLUR, { tDiffuse: { value: null }, dir: { value: new THREE.Vector2() } });
    this.mComp = mk(COMPOSITE, {
      tScene: { value: null }, b0: { value: null }, b1: { value: null }, b2: { value: null }, b3: { value: null },
      bloom: { value: 0.5 }, exposure: { value: 1 }, speedBlur: { value: 0 }, vignette: { value: 0.3 },
      saturation: { value: 1.1 }, contrast: { value: 1.05 }, tint: { value: new THREE.Color(1, 1, 1) },
    });
    this.w = 0; this.h = 0;
  }

  _alloc(w, h) {
    const opt = { type: THREE.HalfFloatType, depthBuffer: false };
    this.dispose();
    this.scene = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.samples });
    this.curSamples = this.samples;
    this.mips = [];
    let mw = w, mh = h;
    for (let i = 0; i < 4; i++) {
      mw = Math.max(1, Math.round(mw / 2)); mh = Math.max(1, Math.round(mh / 2));
      this.mips.push({ a: new THREE.WebGLRenderTarget(mw, mh, opt), b: new THREE.WebGLRenderTarget(mw, mh, opt), w: mw, h: mh });
    }
    this.w = w; this.h = h;
  }

  pass(mat, target) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.qscene, this.cam);
  }

  render(scene, camera) {
    const r = this.renderer;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    if (size.x !== this.w || size.y !== this.h || this.curSamples !== this.samples) this._alloc(size.x, size.y);
    const P = this.params;
    // 1. scene in linear HDR
    r.setRenderTarget(this.scene);
    r.render(scene, camera);
    // 2. bright pass + blur pyramid
    this.mBright.uniforms.threshold.value = P.threshold;
    this.mBright.uniforms.tDiffuse.value = this.scene.texture;
    this.pass(this.mBright, this.mips[0].a);
    for (let i = 0; i < this.mips.length; i++) {
      const m = this.mips[i];
      if (i > 0) { // downsample from the previous level
        this.mBlur.uniforms.tDiffuse.value = this.mips[i - 1].a.texture;
        this.mBlur.uniforms.dir.value.set(0, 0);
        this.pass(this.mBlur, m.a);
      }
      this.mBlur.uniforms.tDiffuse.value = m.a.texture; this.mBlur.uniforms.dir.value.set(1 / m.w, 0); this.pass(this.mBlur, m.b);
      this.mBlur.uniforms.tDiffuse.value = m.b.texture; this.mBlur.uniforms.dir.value.set(0, 1 / m.h); this.pass(this.mBlur, m.a);
    }
    // 3. composite to screen
    const u = this.mComp.uniforms;
    u.tScene.value = this.scene.texture;
    u.b0.value = this.mips[0].a.texture; u.b1.value = this.mips[1].a.texture; u.b2.value = this.mips[2].a.texture; u.b3.value = this.mips[3].a.texture;
    u.bloom.value = P.bloom; u.exposure.value = P.exposure * r.toneMappingExposure; u.speedBlur.value = P.speedBlur;
    u.vignette.value = P.vignette; u.saturation.value = P.saturation; u.contrast.value = P.contrast; u.tint.value.copy(P.tint);
    this.pass(this.mComp, null);
  }

  dispose() {
    if (this.scene) this.scene.dispose();
    if (this.mips) this.mips.forEach(m => { m.a.dispose(); m.b.dispose(); });
  }
}

/** render helper used by the garage and the race */
export function renderFrame(renderer, scene, camera, params) {
  if (gfx.usePost) {
    if (params) Object.assign(gfx.post.params, params);
    gfx.post.render(scene, camera);
  } else {
    renderer.setRenderTarget(null);
    renderer.render(scene, camera);
  }
}
