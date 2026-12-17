// 後処理: 場面を HDR で描き、bloom（光のにじみ）・色調整（絶望の冷たさ→希望の暖かさ）・ビネット・ACES を1回で重ねる。
// 携帯は MSAA なし・bloom は 1/4 の1段・ぼかし1往復に落とす。
import * as THREE from 'three'

const VERT = `varying vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`
const fsq = new THREE.BufferGeometry(); fsq.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))

export function createPost(renderer, { mobile = false } = {}) {
  const hdr = renderer.extensions.has('EXT_color_buffer_half_float') || renderer.extensions.has('EXT_color_buffer_float') || renderer.capabilities.isWebGL2
  const type = hdr ? THREE.HalfFloatType : THREE.UnsignedByteType
  const mkRT = (w, h, depth = false, samples = 0) => new THREE.WebGLRenderTarget(w, h, { type, format: THREE.RGBAFormat, depthBuffer: depth, samples, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false })
  let rt = mkRT(4, 4, true, mobile ? 0 : 4)
  const levels = mobile ? 1 : 2
  const rts = []
  for (let i = 0; i < levels; i++) rts.push([mkRT(4, 4), mkRT(4, 4)])
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const quad = new THREE.Mesh(fsq, null); quad.frustumCulled = false
  const scn = new THREE.Scene(); scn.add(quad)
  const mat = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false })

  const bright = mat(`varying vec2 vUv; uniform sampler2D tS; uniform vec2 px; uniform float uTh;
    void main(){
      vec3 c = texture2D(tS, vUv + px*vec2(-1.,-1.)).rgb + texture2D(tS, vUv + px*vec2(1.,-1.)).rgb + texture2D(tS, vUv + px*vec2(-1.,1.)).rgb + texture2D(tS, vUv + px*vec2(1.,1.)).rgb;
      c *= .25; float l = max(c.r, max(c.g, c.b));
      float k = clamp((l - uTh) / (l + .35), 0., 1.);
      gl_FragColor = vec4(min(c * k, vec3(8.)), 1.);
    }`, { tS: { value: null }, px: { value: new THREE.Vector2() }, uTh: { value: 0.85 } })
  const blur = mat(`varying vec2 vUv; uniform sampler2D tS; uniform vec2 dir;
    void main(){
      vec3 c = texture2D(tS, vUv).rgb * .2270270270;
      c += (texture2D(tS, vUv + dir*1.3846153846).rgb + texture2D(tS, vUv - dir*1.3846153846).rgb) * .3162162162;
      c += (texture2D(tS, vUv + dir*3.2307692308).rgb + texture2D(tS, vUv - dir*3.2307692308).rgb) * .0702702703;
      gl_FragColor = vec4(c, 1.);
    }`, { tS: { value: null }, dir: { value: new THREE.Vector2() } })
  const comp = mat(`varying vec2 vUv; uniform sampler2D tS; uniform sampler2D tB0; uniform sampler2D tB1; uniform float uTime, uMood, uClear, uDark, uFlash, uBloom, uAspect; uniform float uHasB1;
    vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14), 0., 1.); }
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec3 c = texture2D(tS, vUv).rgb;
      vec3 b = texture2D(tB0, vUv).rgb * .7 + texture2D(tB1, vUv).rgb * .9 * uHasB1;
      c += b * uBloom;
      float lum = dot(c, vec3(.2126,.7152,.0722));
      // 暖かさ: 冷たく暗い(0) → 暖色の光(1)。影に青緑、明部に金
      float warm = clamp(uMood + uClear * .4, 0., 1.);
      vec3 sh = mix(vec3(.82,.95,1.18), vec3(1.0,.96,.92), warm);
      vec3 hi = mix(vec3(.96,.98,1.04), vec3(1.14,1.0,.8), warm);
      sh = mix(sh, vec3(.94,.98,1.06), uClear); hi = mix(hi, vec3(1.07,1.03,.96), uClear);
      c *= mix(sh, hi, smoothstep(.05, 1.4, lum));
      float sat = mix(.78, 1.06, warm) * (1. - uDark * .45) + uClear * .08;
      c = mix(vec3(dot(c, vec3(.2126,.7152,.0722))), c, sat);
      float ex = mix(.94, 1.08, warm) * (1. - uDark * .3) + uClear * .08;
      c *= ex;
      c += vec3(.62,.74,1.) * uFlash * .5;
      c = aces(c);
      // 少しだけ締まる階調（黒を深く）
      c = mix(c, c * c * (3. - 2. * c), .4);
      vec2 q = vUv - .5; q.x *= mix(1., uAspect, .5);
      float v = smoothstep(.2, .95, length(q) * 1.28);
      c *= 1. - v * mix(.55, .3, warm) * (1. + uDark * .3);
      c = pow(c, vec3(1. / 2.2));
      c += (hash(gl_FragCoord.xy + fract(uTime) * 91.) - .5) * .014;
      gl_FragColor = vec4(c, 1.);
    }`, { tS: { value: null }, tB0: { value: null }, tB1: { value: null }, uTime: { value: 0 }, uMood: { value: 0 }, uClear: { value: 0 }, uDark: { value: 0 }, uFlash: { value: 0 }, uBloom: { value: mobile ? 0.42 : 0.5 }, uAspect: { value: 1 }, uHasB1: { value: levels > 1 ? 1 : 0 } })

  const run = (m, target) => { quad.material = m; renderer.setRenderTarget(target); renderer.render(scn, cam) }
  const api = {
    enabled: true, bloom: true, U: comp.uniforms, rt,
    resize() {
      const s = renderer.getDrawingBufferSize(new THREE.Vector2()), w = Math.max(2, s.x | 0), h = Math.max(2, s.y | 0)
      rt.setSize(w, h)
      let bw = w, bh = h
      for (let i = 0; i < levels; i++) { const d = i === 0 ? 4 : 2; bw = Math.max(2, Math.round(bw / d)); bh = Math.max(2, Math.round(bh / d)); rts[i][0].setSize(bw, bh); rts[i][1].setSize(bw, bh) }
      comp.uniforms.uAspect.value = w / h
    },
    render(scene, camera, t, w) {
      if (!api.enabled) { renderer.setRenderTarget(null); renderer.render(scene, camera); return }
      renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, camera)
      if (!api.bloom) { const U0 = comp.uniforms; U0.tS.value = rt.texture; U0.uBloom.value = 0; U0.tB0.value = rts[0][0].texture; U0.tB1.value = rts[0][0].texture; U0.uTime.value = t; U0.uMood.value = w.mood; U0.uClear.value = w.clear; U0.uDark.value = w.dark; U0.uFlash.value = Math.min(1, w.flashV); run(comp, null); return }
      comp.uniforms.uBloom.value = mobile ? 0.42 : 0.5
      bright.uniforms.tS.value = rt.texture; bright.uniforms.px.value.set(0.5 / rt.width, 0.5 / rt.height)
      bright.uniforms.uTh.value = 1.25 + 0.2 * w.clear
      run(bright, rts[0][0])
      for (let i = 0; i < levels; i++) {
        const [a, b] = rts[i]
        if (i > 0) { bright.uniforms.tS.value = rts[i - 1][1].texture; bright.uniforms.px.value.set(0.5 / rts[i - 1][1].width, 0.5 / rts[i - 1][1].height); bright.uniforms.uTh.value = 0; run(bright, a) }
        blur.uniforms.tS.value = a.texture; blur.uniforms.dir.value.set(1 / a.width, 0); run(blur, b)
        blur.uniforms.tS.value = b.texture; blur.uniforms.dir.value.set(0, 1 / a.height); run(blur, a)
        if (!mobile) { blur.uniforms.tS.value = a.texture; blur.uniforms.dir.value.set(1.6 / a.width, 0); run(blur, b); blur.uniforms.tS.value = b.texture; blur.uniforms.dir.value.set(0, 1.6 / a.height); run(blur, a) }
        // 次の段の元にするため結果を b に置く
        if (i < levels - 1) { blur.uniforms.dir.value.set(0, 0); blur.uniforms.tS.value = a.texture; run(blur, b) }
      }
      const U = comp.uniforms
      U.tS.value = rt.texture; U.tB0.value = rts[0][0].texture; U.tB1.value = levels > 1 ? rts[1][0].texture : rts[0][0].texture
      U.uTime.value = t; U.uMood.value = w.mood; U.uClear.value = w.clear; U.uDark.value = w.dark; U.uFlash.value = Math.min(1, w.flashV)
      run(comp, null)
    },
  }
  return api
}
