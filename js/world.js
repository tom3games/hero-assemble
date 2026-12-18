// 戦場: 空・地面・遠景・光・粒子・衝撃波・稲妻
import * as THREE from 'three'

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const lerp = (a, b, t) => a + (b - a) * t
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
function hash(x, y) { const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h) }
function vnoise(x, y) { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf); return lerp(lerp(hash(xi, yi), hash(xi + 1, yi), u), lerp(hash(xi, yi + 1), hash(xi + 1, yi + 1), u), v) }
function fbm(x, y, o = 4) { let a = 0.5, s = 0, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5 } return s }
let seedv = 7; const rnd = () => { seedv = (seedv * 16807) % 2147483647; return (seedv - 1) / 2147483646 }

export function groundY(x, z) {
  const flat = 1 - 0.7 * sstep(260, 120, Math.abs(x)) * sstep(-250, -120, z) * sstep(190, 80, z)
  const flatC = clamp(flat, 0.3, 1)
  let h = (fbm(x * 0.012 + 3, z * 0.012 + 9, 4) - 0.5) * 7 * flatC + (fbm(x * 0.07, z * 0.07, 2) - 0.5) * 0.9 * flatC
  h += 26 * sstep(205, 330, z) * (0.7 + 0.5 * fbm(x * 0.01, z * 0.01 + 4, 3))
  h += 34 * sstep(250, 420, Math.abs(x)) * (0.6 + 0.6 * fbm(x * 0.01 + 8, z * 0.012, 3))
  h += 46 * sstep(-330, -520, z) * (0.6 + 0.6 * fbm(x * 0.012, z * 0.01 + 5, 3))
  const c = Math.abs(fbm(x * 0.03 + 20, z * 0.03 + 11, 3) - 0.5)
  h -= 1.3 * (1 - sstep(0.0, 0.018, c)) * flatC
  return h
}

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); draw(g, w, h)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping } t.anisotropy = 4
  return t
}
const softTex = () => canvasTex(64, 64, (g, w, h) => { const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h) })
const crackTex = () => canvasTex(512, 512, (g, w, h) => {
  g.clearRect(0, 0, w, h); const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(255,255,255,.16)'); gr.addColorStop(0.5, 'rgba(255,255,255,.04)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h)
  g.strokeStyle = '#fff'; g.lineCap = 'round'
  for (let i = 0; i < 18; i++) { let a = (i / 18) * Math.PI * 2 + rnd() * 0.3, x = w / 2, y = h / 2, r = 6; g.lineWidth = 5; g.beginPath(); g.moveTo(x, y); while (r < w / 2 - 8) { r += 14 + rnd() * 22; a += (rnd() - 0.5) * 0.7; x = w / 2 + Math.cos(a) * r; y = h / 2 + Math.sin(a) * r; g.lineWidth = Math.max(1, 5 - r / 60); g.lineTo(x, y); if (rnd() < 0.18) { g.stroke(); const aa = a + (rnd() - 0.5) * 1.6; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(aa) * 50, y + Math.sin(aa) * 50) } } g.stroke() }
})
const windowTex = () => canvasTex(128, 256, (g, w, h) => {
  g.fillStyle = '#3c3f46'; g.fillRect(0, 0, w, h)
  for (let y = 8; y < h - 8; y += 26) for (let x = 8; x < w - 8; x += 24) { const lit = rnd() < 0.025; g.fillStyle = lit ? '#ff9a50' : rnd() < 0.5 ? '#2a2d34' : '#33373e'; g.fillRect(x, y, 14, 16) }
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(0,0,0,${rnd() * 0.25})`; g.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 10, 1 + rnd() * 3) }
}, true)
const groundTex = () => canvasTex(512, 512, (g, w, h) => {
  const id = g.createImageData(w, h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const n = fbm(x * 0.03, y * 0.03, 4) * 0.6 + fbm(x * 0.2, y * 0.2, 2) * 0.4, c = Math.abs(fbm(x * 0.012 + 5, y * 0.012, 3) - 0.5), crack = 1 - sstep(0.0, 0.014, c)
    const v = (0.5 + n * 0.75) * (1 - crack * 0.72) * 255, o = (y * w + x) * 4
    id.data[o] = v * 1.02; id.data[o + 1] = v * 0.96; id.data[o + 2] = v * 0.9; id.data[o + 3] = 255
  }
  g.putImageData(id, 0, 0)
}, true)

// ---------- 粒子（点スプライト）
class Particles {
  constructor(n, additive, tex) {
    this.n = n; this.i = 0
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 4); this.size = new Float32Array(n)
    this.vel = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n); this.grow = new Float32Array(n); this.drag = new Float32Array(n); this.grav = new Float32Array(n); this.a0 = new Float32Array(n); this.s0 = new Float32Array(n)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage))
    this.geo = g
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uPx: { value: 800 }, uTex: { value: tex } },
      vertexShader: `attribute vec4 aCol; attribute float aSize; uniform float uPx; varying vec4 vCol; varying float vD;
        void main(){ vCol=aCol; vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv; float d=-mv.z; vD=d; gl_PointSize=clamp(aSize*uPx/max(d,.1),0.,420.); if(aCol.a<=.001) gl_Position=vec4(2.,2.,2.,1.); }`,
      fragmentShader: `uniform sampler2D uTex; varying vec4 vCol; varying float vD; void main(){ vec4 t=texture2D(uTex,gl_PointCoord); float a=t.a*vCol.a*smoothstep(.4,2.5,vD); gl_FragColor=vec4(vCol.rgb*vCol.rgb,a); }`,
    })
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false
    for (let i = 0; i < n; i++) this.pos[i * 3 + 1] = -9999
  }
  spawn(x, y, z, vx, vy, vz, life, size, r, g, b, a, grow = 0, drag = 0.5, grav = 0) {
    const i = this.i; this.i = (this.i + 1) % this.n
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z; this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz
    this.life[i] = life; this.max[i] = life; this.size[i] = size; this.s0[i] = size; this.grow[i] = grow; this.drag[i] = drag; this.grav[i] = grav
    this.col[i * 4] = r; this.col[i * 4 + 1] = g; this.col[i * 4 + 2] = b; this.col[i * 4 + 3] = a; this.a0[i] = a
  }
  update(dt) {
    const { pos, vel, life, max, size, col, n } = this
    for (let i = 0; i < n; i++) {
      if (life[i] <= 0) continue
      life[i] -= dt
      if (life[i] <= 0) { col[i * 4 + 3] = 0; pos[i * 3 + 1] = -9999; continue }
      const k = Math.exp(-this.drag[i] * dt)
      vel[i * 3] *= k; vel[i * 3 + 2] *= k; vel[i * 3 + 1] = vel[i * 3 + 1] * k - this.grav[i] * dt
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt
      const u = 1 - life[i] / max[i]
      size[i] = this.s0[i] * (1 + this.grow[i] * u)
      col[i * 4 + 3] = this.a0[i] * Math.min(1, u * 8) * (1 - u) * (1 - u * 0.2)
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.aCol.needsUpdate = true; this.geo.attributes.aSize.needsUpdate = true
  }
}

// ---------- 艦船（暗い影の船体・赤と紫の光の点）
function loft(L, st) {
  // 断面を並べた船体。st: [t, 半幅, 上の高さ, 下の深さ]（長さ L に対する比）
  const R = (w, ht, hb) => [[0, ht], [w * 0.5, ht * 0.82], [w, ht * 0.12], [w * 0.62, -hb * 0.8], [0, -hb], [-w * 0.62, -hb * 0.8], [-w, ht * 0.12], [-w * 0.5, ht * 0.82]]
  const rings = st.map(([t, w, ht, hb]) => ({ x: (t - 0.5) * L, pts: R(w * L, ht * L, hb * L) }))
  const pos = []
  const P = (r, i) => { const q = r.pts[i % 8]; return [r.x, q[1], q[0]] }
  for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < 8; i++) { const a = P(rings[k], i), b = P(rings[k], i + 1), c = P(rings[k + 1], i), d = P(rings[k + 1], i + 1); pos.push(...a, ...c, ...b, ...b, ...c, ...d) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g
}
function makeShip(L, seed = 1) {
  const g = new THREE.Group()
  const st = [[0, 0.07, 0.055, 0.05], [0.07, 0.13, 0.08, 0.075], [0.24, 0.17, 0.095, 0.085], [0.5, 0.15, 0.075, 0.07], [0.76, 0.085, 0.045, 0.045], [0.93, 0.03, 0.02, 0.018], [1, 0.004, 0.008, 0.006]]
  const parts = [loft(L, st)]
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler()
  const put = (geo, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) => { geo.applyMatrix4(m4.compose(V3(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), V3(sx, sy, sz))); parts.push(geo) }
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z)
  let sd = seed * 977; const r = () => { sd = (sd * 16807) % 2147483647; return (sd - 1) / 2147483646 }
  // 艦橋（段になった塔）と背びれ
  put(new THREE.BoxGeometry(1, 1, 1), -L * 0.16, L * 0.1, 0, L * 0.2, L * 0.05, L * 0.12)
  put(new THREE.BoxGeometry(1, 1, 1), -L * 0.17, L * 0.135, 0, L * 0.13, L * 0.05, L * 0.08)
  put(new THREE.BoxGeometry(1, 1, 1), -L * 0.18, L * 0.17, 0, L * 0.07, L * 0.045, L * 0.05)
  put(new THREE.ConeGeometry(L * 0.012, L * 0.1, 4), -L * 0.19, L * 0.23, 0, 1, 1, 1)
  for (const s of [-1, 1]) put(new THREE.BoxGeometry(1, 1, 1), -L * 0.28, L * 0.03, s * L * 0.2, L * 0.34, L * 0.012, L * 0.1, 0, s * 0.18, s * 0.05)
  // 上面の細かい出っ張り
  for (let i = 0; i < 70; i++) { const t = 0.05 + r() * 0.8, z = (r() - 0.5) * L * 0.2 * (1 - t * 0.6), sx = L * (0.01 + r() * 0.03), sy = L * (0.006 + r() * 0.022), sz = L * (0.008 + r() * 0.02); put(new THREE.BoxGeometry(1, 1, 1), (t - 0.5) * L, L * (0.07 - t * 0.035) + sy * 0.3, z, sx, sy, sz) }
  // 側面の砲塔と下の突起
  for (let i = 0; i < 14; i++) { const s = i % 2 ? 1 : -1, t = 0.12 + r() * 0.55; put(new THREE.CylinderGeometry(L * 0.008, L * 0.011, L * 0.014, 6), (t - 0.5) * L, L * 0.02, s * L * 0.15 * (1 - t * 0.5), 1, 1, 1) }
  const hull = mergeSimple(parts.map(p => p.index ? p.toNonIndexed() : p))
  hull.computeVertexNormals()
  const dark = new THREE.MeshStandardMaterial({ color: 0x1a1724, metalness: 0.55, roughness: 0.55, flatShading: true })
  g.add(new THREE.Mesh(hull, dark))
  // 光の点: 赤い航行灯・窓・紫のエンジン
  const lp = [], lc = []
  const pushL = (x, y, z, c) => { lp.push(x, y, z); lc.push(c[0], c[1], c[2]) }
  for (let i = 0; i < 46; i++) { const t = 0.06 + i * 0.019, w = 0.16 * (1 - Math.abs(t - 0.3) * 0.9) * L; pushL((t - 0.5) * L, -L * 0.03, (i % 2 ? 1 : -1) * w * 0.55, [1, 0.18, 0.28]) }
  for (let i = 0; i < 90; i++) { const t = 0.08 + r() * 0.7; pushL((t - 0.5) * L, L * (0.05 + r() * 0.06), (r() - 0.5) * L * 0.1, [1, 0.62, 0.35].map(v => v * (0.5 + r() * 0.5))) }
  for (const s of [-1, 1, 0]) for (let k = 0; k < 3; k++) pushL(-L * 0.5 - k * L * 0.004, s * L * 0.04, s * L * 0.05 + (s === 0 ? 0 : 0), [0.8, 0.3, 1])
  pushL(-L * 0.502, L * 0.02, 0, [1, 0.8, 1])
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); pg.setAttribute('color', new THREE.Float32BufferAttribute(lc, 3))
  const lights = new THREE.Points(pg, new THREE.PointsMaterial({ size: L * 0.014, map: shipSoft(), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, sizeAttenuation: true }))
  lights.frustumCulled = false; g.add(lights)
  // 紫のエンジンの大きなにじみ
  const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.Float32BufferAttribute([-L * 0.51, 0, 0, -L * 0.51, L * 0.035, L * 0.045, -L * 0.51, L * 0.035, -L * 0.045], 3))
  const glow = new THREE.Points(eg, new THREE.PointsMaterial({ size: L * 0.06, map: shipSoft(), color: new THREE.Color(1.2, 0.35, 1.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0.55 }))
  glow.frustumCulled = false; g.add(glow)
  // 船底の赤いにじみ
  const ug = new THREE.BufferGeometry(); ug.setAttribute('position', new THREE.Float32BufferAttribute([-L * 0.15, -L * 0.07, 0, L * 0.1, -L * 0.06, 0], 3))
  const under = new THREE.Points(ug, new THREE.PointsMaterial({ size: L * 0.28, map: shipSoft(), color: new THREE.Color(0.9, 0.12, 0.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0.28 }))
  under.frustumCulled = false; g.add(under)
  g.userData.len = L
  return g
}
let _ss = null
function shipSoft() { if (_ss) return _ss; _ss = canvasTex(64, 64, (g, w, h) => { const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h) }); return _ss }

function mergeSimple(geos) {
  const pos = [], nor = [], idx = []; let base = 0
  for (const g of geos) { const p = g.attributes.position, n = g.attributes.normal; for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)) } if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + base); else for (let i = 0; i < p.count; i++) idx.push(i + base); base += p.count }
  const m = new THREE.BufferGeometry(); m.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); m.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); m.setIndex(idx); return m
}


// ---------- 遠景の影（要塞・折れた塔）
function silhouettes(scene, mobile) {
  const parts = [], m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3()
  const put = (geo, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) => { geo.applyMatrix4(m4.compose(v.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), sc.set(sx, sy, sz))); parts.push(geo) }
  const box = () => new THREE.BoxGeometry(1, 1, 1)
  const spire = (x, z, w, h, ground) => { put(new THREE.CylinderGeometry(w * 0.45, w * 0.55, h, 6), x, ground + h / 2, z, 1, 1, 1); put(new THREE.ConeGeometry(w * 0.5, h * 0.35, 6), x, ground + h + h * 0.17, z, 1, 1, 1) }
  const fort = (cx, cz, k) => {
    const gy0 = groundY(cx, cz) - 4
    // 主塔: 段になった塊と胸壁
    let y = gy0, w = 70 * k, d = 46 * k
    for (let i = 0; i < 5; i++) { const h = (34 - i * 3) * k; put(box(), cx + (rnd() - 0.5) * 6 * k, y + h / 2, cz, w, h, d); y += h; w *= 0.78; d *= 0.8 }
    for (let i = 0; i < 9; i++) put(box(), cx + (i - 4) * 9 * k, y + 3 * k, cz, 4 * k, 7 * k, 4 * k)
    spire(cx, cz, 9 * k, 60 * k, y - 4 * k)
    // 左右の塔と壁
    for (const s of [-1, 1]) { const hx = cx + s * 78 * k; spire(hx, cz + 6 * k, 15 * k, 74 * k, gy0); spire(cx + s * 128 * k, cz - 10 * k, 11 * k, 46 * k, gy0)
      put(box(), cx + s * 103 * k, gy0 + 15 * k, cz, 52 * k, 30 * k, 12 * k); for (let i = 0; i < 6; i++) put(box(), cx + s * (80 + i * 9) * k, gy0 + 33 * k, cz, 4.5 * k, 6 * k, 6 * k) }
    // 折れた尖塔と瓦礫
    put(new THREE.ConeGeometry(5 * k, 30 * k, 5), cx + 26 * k, y + 14 * k, cz + 4 * k, 1, 1, 1, 0.5, 0, -0.9)
    for (let i = 0; i < 14; i++) put(box(), cx + (rnd() - 0.5) * 260 * k, gy0 + 2 * k, cz + (rnd() - 0.5) * 30 * k, (3 + rnd() * 9) * k, (2 + rnd() * 6) * k, (3 + rnd() * 7) * k, rnd(), rnd() * 3, rnd())
  }
  fort(0, -575, 1.7); fort(-300, -640, 1.15); fort(310, -610, 1.3)
  // 折れた高層ビルの影
  for (let i = 0; i < (mobile ? 16 : 24); i++) {
    const x = (rnd() - 0.5) * 760, z = -380 - rnd() * 140, w = 20 + rnd() * 26, h = 50 + rnd() * 110, gy0 = groundY(x, z) - 3
    put(box(), x, gy0 + h / 2, z, w, h, w * (0.6 + rnd() * 0.5), 0, rnd() * 1.5, (rnd() - 0.5) * 0.05)
    put(box(), x + (rnd() - 0.5) * w * 0.4, gy0 + h + 5, z, w * (0.3 + rnd() * 0.3), 6 + rnd() * 18, w * 0.4, (rnd() - 0.5) * 0.3, rnd(), (rnd() - 0.5) * 0.8)
  }
  const pos = [], idx = []; let base = 0
  for (const g of parts) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) pos.push(p.getX(i), p.getY(i), p.getZ(i)); if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + base); else for (let i = 0; i < p.count; i++) idx.push(i + base); base += p.count; g.dispose() }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx)
  const mat = new THREE.MeshBasicMaterial({ color: 0x0e0c14, fog: false })
  const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; scene.add(m)
  // 要塞のところどころに赤と橙の灯り
  const lp = []; for (const [cx, cz, k] of [[0, -575, 1.7], [-300, -640, 1.15], [310, -610, 1.3]]) for (let i = 0; i < 26; i++) lp.push(cx + (rnd() - 0.5) * 150 * k, groundY(cx, cz) + (4 + rnd() * 70) * k, cz + 25 * k)
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3))
  const lights = new THREE.Points(lg, new THREE.PointsMaterial({ size: 4.5, map: shipSoft(), color: new THREE.Color(1.6, 0.5, 0.22), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0.8 })); lights.frustumCulled = false; scene.add(lights)
  return { mesh: m, mat }
}

// ---------- 世界
export function createWorld(renderer, scene, camera, opts = {}) {
  const mobile = !!opts.mobile
  const W = { mood: 0, clear: 0, dark: 0, flashV: 0, time: 0, wind: 1 }
  const soft = softTex(), crack = crackTex()
  scene.fog = new THREE.FogExp2(0x3a3340, 0.0042)

  // ---- 空
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1800, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTime: { value: 0 }, uMood: { value: 0 }, uClear: { value: 0 }, uDark: { value: 0 }, uFlash: { value: 0 }, uSun: { value: new THREE.Vector3(0.26, 0.2, -0.94).normalize() }, uFog: { value: new THREE.Color(0x3a3340) } },
    vertexShader: `varying vec3 vD; void main(){ vD=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position.z=gl_Position.w*.9999; }`,
    fragmentShader: `varying vec3 vD; uniform float uTime,uMood,uClear,uDark,uFlash; uniform vec3 uSun,uFog;
      float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*n(p); p=p*2.03+vec2(1.7,9.2); a*=.5;} return s; }
      void main(){
        vec3 d=normalize(vD); float y=max(d.y,0.);
        vec3 zen=mix(vec3(.05,.045,.09), vec3(.16,.30,.58), uMood*.9); zen=mix(zen, vec3(.20,.42,.78), uClear);
        vec3 hor=mix(uFog*1.15, vec3(.62,.40,.28), uMood*.5); hor=mix(hor, vec3(.78,.80,.84), uClear*.85);
        vec3 col=mix(hor, zen, pow(y,.55));
        float sd=max(dot(d,normalize(uSun)),0.);
        vec3 sunc=mix(vec3(.9,.45,.3), vec3(1.,.86,.6), uMood);
        vec2 uv=d.xz/(d.y+.22)*.55+vec2(uTime*.006,uTime*.003);
        float cov=mix(.52,.70,uClear);
        float c=fbm(uv*1.4); float c2=fbm(uv*1.4+normalize(uSun.xz+1e-4)*.09);
        float dens=smoothstep(cov-.2, cov+.2, c);
        float lit=clamp((c-c2)*5.+.5,0.,1.);
        vec3 cdark=mix(vec3(.05,.045,.07), vec3(.35,.38,.45), uMood*.8); cdark=mix(cdark, vec3(.55,.60,.70), uClear);
        vec3 clit=mix(vec3(.30,.18,.20), vec3(1.,.82,.58), uMood*.8); clit=mix(clit, vec3(1.15,1.08,.98), uClear);
        vec3 cc=mix(cdark, clit, lit*(.4+.6*pow(sd,.7)));
        float horizonFade=smoothstep(.0,.22,d.y);
        col=mix(col, cc, dens*(1.-uClear*.55)*horizonFade);
        col+=sunc*pow(sd,32.)*(.5+uMood*1.8)*(1.-dens*.6*(1.-uClear))+sunc*pow(sd,6.)*.25*uMood;
        col*=mix(1.,.55,uDark);
        col+=vec3(.7,.8,1.)*uFlash*(.35+.65*dens);
        gl_FragColor=vec4(pow(max(col,vec3(0.)),vec3(2.2)),1.);
      }`,
  }))
  sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky)

  // ---- 光
  const hemi = new THREE.HemisphereLight(0x6f7c9a, 0x4a3a30, 0.7); scene.add(hemi)
  const sun = new THREE.DirectionalLight(0xffd7b0, 2); sun.position.set(40, 44, -120); scene.add(sun); scene.add(sun.target)
  sun.castShadow = !mobile
  sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048)
  const sc = sun.shadow.camera; sc.left = -16; sc.right = 16; sc.top = 16; sc.bottom = -16; sc.near = 10; sc.far = 400; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04
  const rim = new THREE.DirectionalLight(0x7a5ad0, 0.9); rim.position.set(-70, 40, -200); scene.add(rim)
  const fill = new THREE.DirectionalLight(0x7f9ad8, 0.5); scene.add(fill, fill.target)
  const flashL = new THREE.PointLight(0xaaccff, 0, 400, 1.2); scene.add(flashL)

  {
    const es = new THREE.Scene()
    const eg = new THREE.SphereGeometry(50, 32, 20); const col = []; const p = eg.attributes.position
    for (let i = 0; i < p.count; i++) { const y = p.getY(i) / 50; const c = new THREE.Color(); if (y > 0) { const hz = Math.pow(1 - y, 6); c.setRGB(lerp(0.07, 0.5, hz) + 0.04, lerp(0.09, 0.3, hz) + 0.03, lerp(0.16, 0.22, hz) + 0.05) } else c.setRGB(lerp(0.34, 0.04, Math.min(1, -y * 2.2)), lerp(0.26, 0.035, Math.min(1, -y * 2.2)), lerp(0.2, 0.03, Math.min(1, -y * 2.2))); col.push(c.r, c.g, c.b) }
    eg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    es.add(new THREE.Mesh(eg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })))
    const panel = (w, h, c, x, y, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(...c), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); es.add(m) }
    panel(22, 12, [9, 6.4, 4], 25, 26, -34)   // 逆光の太陽（敵側の空）
    panel(30, 5, [2.2, 2.0, 2.6], -30, 8, -38)
    panel(18, 14, [3.2, 2.4, 1.8], -30, 30, 36)   // 手前の暖かい面光源
    panel(10, 24, [1.0, 1.6, 3.4], 34, 14, 22)   // 冷たい縦の帯
    panel(8, 8, [2.6, 0.5, 1.6], -2, 6, -44)   // 敵の赤い光
    const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(es, 0.02).texture; scene.environmentIntensity = 0.7; pm.dispose()
  }

  // ---- 地面
  const gs = { x0: -520, x1: 520, z0: -640, z1: 440, nx: mobile ? 150 : 200, nz: mobile ? 170 : 230 }
  {
    const g = new THREE.PlaneGeometry(gs.x1 - gs.x0, gs.z1 - gs.z0, gs.nx, gs.nz); g.rotateX(-Math.PI / 2)
    const p = g.attributes.position, colors = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) + (gs.x0 + gs.x1) / 2, z = p.getZ(i) + (gs.z0 + gs.z1) / 2; p.setX(i, x); p.setZ(i, z); const y = groundY(x, z); p.setY(i, y)
      const n = fbm(x * 0.02, z * 0.02, 3), cr = Math.abs(fbm(x * 0.03 + 20, z * 0.03 + 11, 3) - 0.5), ck = 1 - sstep(0, 0.02, cr)
      const k = 0.55 + n * 0.55, dark = 1 - ck * 0.55
      colors[i * 3] = 0.34 * k * dark * 1.04; colors[i * 3 + 1] = 0.30 * k * dark; colors[i * 3 + 2] = 0.28 * k * dark
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3)); g.computeVertexNormals()
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 26, p.getZ(i) / 26)
    W.terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: groundTex(), roughness: 0.96, metalness: 0.0 })
    W.terrain = new THREE.Mesh(g, W.terrainMat); W.terrain.receiveShadow = true; scene.add(W.terrain)
  }

  // ---- 遠景の山
  W.ridges = []
  for (const [z, hgt, col, w] of [[-760, 150, 0x25222e, 2600], [-880, 230, 0x1d1b26, 3000], [-1000, 320, 0x17161f, 3400]]) {
    const n = 90, pos = [], idx = []
    for (let i = 0; i <= n; i++) { const x = (i / n - 0.5) * w; const top = hgt * (0.45 + 0.9 * fbm(i * 0.14 + z, 2, 4)); pos.push(x, -10, z, x, top, z) }
    for (let i = 0; i < n; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx)
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide, fog: false })); m.userData.k = 0.55 + (W.ridges.length * 0.13); scene.add(m); W.ridges.push(m)
  }
  for (const s of [-1, 1]) {
    const n = 60, pos = [], idx = []
    for (let i = 0; i <= n; i++) { const z = (i / n - 0.5) * 1800 - 100; const top = 140 * (0.5 + 0.9 * fbm(i * 0.17 + s * 9, 5, 4)); pos.push(s * 700, -10, z, s * 700, top, z) }
    for (let i = 0; i < n; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx)
    { const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x1f1d28, side: THREE.DoubleSide, fog: false })); m.userData.k = 0.6; scene.add(m); W.ridges.push(m) }
  }

  // ---- 岩
  {
    const geos = [0, 1, 2].map(k => { const g = new THREE.IcosahedronGeometry(1, 1); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const v = new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i)); const f = 0.7 + 0.6 * vnoise(v.x * 2 + k * 7, v.z * 2 + v.y); p.setXYZ(i, v.x * f, v.y * f * 0.8, v.z * f) } g.computeVertexNormals(); return g })
    const rm = new THREE.MeshStandardMaterial({ color: 0x4d4640, roughness: 0.95, metalness: 0, flatShading: true })
    for (let k = 0; k < 3; k++) {
      const n = mobile ? 40 : 60, im = new THREE.InstancedMesh(geos[k], rm, n), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler()
      for (let i = 0; i < n; i++) {
        const big = rnd() < 0.15, s = big ? 5 + rnd() * 7 : 0.8 + rnd() * 2.6
        let x = (rnd() - 0.5) * 760, z = -480 + rnd() * 820
        if (Math.abs(x) < 70 && z > -190 && z < 180) x += Math.sign(x || 1) * 80
        m.compose(new THREE.Vector3(x, groundY(x, z) + s * 0.1, z), q.setFromEuler(e.set(rnd() * 0.5, rnd() * 6.3, rnd() * 0.5)), new THREE.Vector3(s * (1 + rnd() * 0.5), s * (0.7 + rnd() * 0.6), s * (1 + rnd() * 0.4)))
        im.setMatrixAt(i, m)
      }
      scene.add(im)
    }
  }

  // ---- 崩れた建物
  W.fires = []
  {
    const wt = windowTex()
    const mat = new THREE.MeshStandardMaterial({ map: wt, color: 0x7d7b84, roughness: 0.92, metalness: 0.05, emissiveMap: wt, emissive: 0x2a1406, emissiveIntensity: 0.3 })
    const dmg = new THREE.MeshStandardMaterial({ color: 0x302e36, roughness: 0.9 })
    // 折れた高層ビル: 1〜2棟の柱状の塊。上端は折れてぎざぎざ、床の板と鉄骨が突き出す
    const beamM = new THREE.MeshStandardMaterial({ color: 0x1c1a20, roughness: 0.6, metalness: 0.7 })
    const slabM = new THREE.MeshStandardMaterial({ color: 0x45424a, roughness: 0.95 })
    const tower = (bw, hh, bd) => {
      const g = new THREE.BoxGeometry(bw, hh, bd, 5, Math.max(2, Math.round(hh / 9)), 5), p = g.attributes.position
      const k1 = rnd() * 9, k2 = rnd() * 9, slope = (rnd() - 0.5) * 0.9
      for (let v = 0; v < p.count; v++) {
        const x = p.getX(v), y = p.getY(v), z = p.getZ(v)
        if (y > hh / 2 - 0.01) { const cut = hh * (0.05 + 0.32 * vnoise(x * 0.35 + k1, z * 0.35 + k2)) + slope * x; p.setY(v, y - Math.max(0, cut)) }
        else if (y > -hh / 2 + 0.01) { const f = (y + hh / 2) / hh; p.setX(v, x + (vnoise(f * 6 + k1, z * 0.2) - 0.5) * 0.8 * f); p.setZ(v, z + (vnoise(f * 6 + k2, x * 0.2) - 0.5) * 0.8 * f) }
      }
      g.computeVertexNormals()
      const uvs = g.attributes.uv; for (let u = 0; u < uvs.count; u++) uvs.setXY(u, uvs.getX(u) * Math.max(1, bw / 7), uvs.getY(u) * Math.max(1, hh / 7))
      return g
    }
    const ruins = (x, z, w, h, d, ry) => {
      const grp = new THREE.Group()
      const n = rnd() < 0.45 ? 2 : 1
      for (let i = 0; i < n; i++) {
        const bw = w * (i ? 0.55 : 1), bd = d * (i ? 0.6 : 1), hh = h * (i ? 0.45 + rnd() * 0.3 : 1)
        const b = new THREE.Mesh(tower(bw, hh, bd), mat); b.position.set(i ? (rnd() < 0.5 ? -1 : 1) * (w * 0.5 + bw * 0.35) : 0, hh / 2, i ? (rnd() - 0.5) * d * 0.4 : 0); b.rotation.set((rnd() - 0.5) * 0.05, 0, (rnd() - 0.5) * 0.06); grp.add(b)
        // 折れ口から突き出す床の板と鉄骨
        const top = hh * 0.62
        for (let k = 0; k < 3; k++) { const s = new THREE.Mesh(new THREE.BoxGeometry(bw * (0.5 + rnd() * 0.5), 0.6, bd * (0.3 + rnd() * 0.4)), slabM); s.position.set(b.position.x + (rnd() - 0.5) * bw * 0.6, top + k * 4.5 + rnd() * 2, b.position.z + (rnd() < 0.5 ? -1 : 1) * bd * 0.45); s.rotation.set((rnd() - 0.5) * 0.5, rnd() * 0.4, (rnd() - 0.5) * 0.7); grp.add(s) }
        for (let k = 0; k < 7; k++) { const L = 3 + rnd() * 9, c = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, L, 4), beamM); c.position.set(b.position.x + (rnd() - 0.5) * bw * 0.9, top + rnd() * hh * 0.3 + L * 0.3, b.position.z + (rnd() - 0.5) * bd * 0.9); c.rotation.set((rnd() - 0.5) * 0.9, 0, (rnd() - 0.5) * 0.9); grp.add(c) }
      }
      grp.position.set(x, groundY(x, z) - 0.5, z); grp.rotation.y = ry; grp.rotation.z = (rnd() - 0.5) * 0.05; scene.add(grp); return grp
    }
    for (let i = 0; i < (mobile ? 26 : 40); i++) {
      let x = (rnd() < 0.5 ? -1 : 1) * (95 + rnd() * 240), z = -420 + rnd() * 700
      if (rnd() < 0.3) { x = (rnd() - 0.5) * 520; z = -300 - rnd() * 100 }
      const h = 24 + rnd() * 70; ruins(x, z, 18 + rnd() * 22, h, 18 + rnd() * 20, rnd() * 3)
      if (rnd() < 0.4) W.fires.push({ x, y: groundY(x, z) + h * 0.6, z, ph: rnd() * 10 })
    }
    // 遠くの要塞と折れた塔は、霧の中の影の形（窓の柄は付けない）
    W.silhouettes = silhouettes(scene, mobile)
    const bridge = new THREE.Group()
    const bm = new THREE.MeshStandardMaterial({ color: 0x4a4852, roughness: 0.85, metalness: 0.2 })
    for (const [x0, len, tilt] of [[-150, 120, -0.1], [150, 110, 0.12]]) { const deck = new THREE.Mesh(new THREE.BoxGeometry(len, 3, 22), bm); deck.position.set(x0 * 0.7 + (x0 < 0 ? -50 : 50), 14 + (x0 < 0 ? 4 : 6), -150); deck.rotation.z = tilt * (x0 < 0 ? 1 : -1); bridge.add(deck) }
    for (const x of [-180, -90, 90, 170]) { const pil = new THREE.Mesh(new THREE.CylinderGeometry(4, 5, 30, 8), bm); pil.position.set(x, 8, -150); pil.rotation.z = (rnd() - 0.5) * 0.3; bridge.add(pil) }
    scene.add(bridge)
    for (let i = 0; i < 18; i++) { const x = (rnd() - 0.5) * 420, z = -300 + rnd() * 520; if (Math.abs(x) < 60) continue; const c = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.2, 8 + rnd() * 14, 7), dmg); c.position.set(x, groundY(x, z) + 3, z); c.rotation.set((rnd() - 0.5) * 0.6, rnd() * 3, (rnd() - 0.5) * 0.6); scene.add(c) }
  }

  // ---- 敵の飛行艦と小型機
  W.ships = []
  for (const [x, y, z, L, spd, ph] of [[-20, 105, -250, 360, 1.6, 0], [-260, 150, -400, 260, 1.2, 2], [280, 130, -470, 300, 1.4, 4], [-90, 70, -330, 140, 2.2, 6]]) {
    const s = makeShip(L, ph + 1); s.position.set(x, y, z); s.rotation.y = -Math.PI / 2 + (x < -50 ? 0.62 : x > 50 ? -0.62 : 0.3); scene.add(s); W.ships.push({ o: s, x, y, z, spd, ph })
  }
  {
    const g = new THREE.ConeGeometry(2.4, 12, 4); g.rotateX(Math.PI / 2); g.scale(1.6, 0.4, 1)
    const im = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0x1b1722, metalness: 0.8, roughness: 0.4, emissive: 0x551028, emissiveIntensity: 1.2 }), 22); im.frustumCulled = false; scene.add(im)
    W.drones = { im, n: 22, data: Array.from({ length: 22 }, () => ({ r: 80 + rnd() * 240, a: rnd() * 6.3, y: 45 + rnd() * 90, s: (rnd() < 0.5 ? -1 : 1) * (0.05 + rnd() * 0.12), cz: -330 })) }
  }

  // ---- 遠景の敵の軍勢
  {
    const cap = new THREE.CylinderGeometry(0.45, 0.6, 1.5, 5); cap.translate(0, 0.9, 0)
    const head = new THREE.SphereGeometry(0.4, 5, 4); head.translate(0, 1.95, 0)
    const sp = new THREE.CylinderGeometry(0.04, 0.04, 2.6, 3); sp.translate(0.6, 1.5, 0)
    const merged = mergeSimple([cap, head, sp])
    const n = mobile ? 3500 : 6500
    const mat = new THREE.MeshStandardMaterial({ color: 0x1a1220, roughness: 0.7, metalness: 0.4, emissive: 0x2a0710, emissiveIntensity: 0.6 })
    mat.onBeforeCompile = sh => { W.hordeTime = sh.uniforms.uTime = { value: 0 }; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed.y += (sin(uTime*4.+float(gl_InstanceID)*1.9)*.5+.5)*.45*(position.y>.1?1.:0.);') }
    const im = new THREE.InstancedMesh(merged, mat, n), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler()
    for (let i = 0; i < n; i++) {
      const z = -228 - Math.pow(rnd(), 1.4) * 420, spread = 240 + (-z - 228) * 0.5; const x = (rnd() - 0.5) * 2 * spread
      const s = 1.0 + rnd() * 0.5 + (rnd() < 0.04 ? 2.4 : 0)
      m.compose(new THREE.Vector3(x, groundY(x, z), z), q.setFromEuler(e.set(0, Math.PI + (rnd() - 0.5) * 0.5, 0)), new THREE.Vector3(s, s, s)); im.setMatrixAt(i, m)
    }
    im.frustumCulled = false; scene.add(im); W.horde = im
  }

  // ---- 粒子
  W.dust = new Particles(mobile ? 1500 : 2600, false, soft); scene.add(W.dust.pts)
  W.glow = new Particles(mobile ? 1500 : 2600, true, soft); scene.add(W.glow.pts)
  W.smoke = new Particles(mobile ? 420 : 640, false, soft); scene.add(W.smoke.pts)

  // ---- 輪・柱・稲妻・地割れ・裂け目
  const discGeo = new THREE.PlaneGeometry(2, 2); discGeo.rotateX(-Math.PI / 2)
  const pillarGeo = new THREE.CylinderGeometry(1, 1, 1, 20, 1, true); pillarGeo.translate(0, 0.5, 0)
  const crackGeo = new THREE.PlaneGeometry(1, 1); crackGeo.rotateX(-Math.PI / 2)
  const portalGeo = new THREE.CircleGeometry(1, 48)
  const shared = new Set([discGeo, pillarGeo, crackGeo, portalGeo])
  const fxList = []
  const addMat = (color, op = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })
  const pillarMat = color => new THREE.ShaderMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, uniforms: { uC: { value: new THREE.Color(color) }, uA: { value: 1 } }, vertexShader: 'varying vec2 vU; varying vec3 vN; varying vec3 vP; void main(){ vU=uv; vN=normalMatrix*normal; vec4 mv=modelViewMatrix*vec4(position,1.); vP=mv.xyz; gl_Position=projectionMatrix*mv; }', fragmentShader: 'varying vec2 vU; varying vec3 vN; varying vec3 vP; uniform vec3 uC; uniform float uA; void main(){ float f=abs(dot(normalize(vN),normalize(-vP))); float a=pow(1.-vU.y,.7)*smoothstep(0.,.04,vU.y)*pow(f,1.6); gl_FragColor=vec4(uC*(1.3+(1.-vU.y)*1.6), a*uA); }' })
  function addFx(o, life, upd) { o.userData.fx = { life, max: life, upd }; scene.add(o); fxList.push(o) }
  const ringMat = color => new THREE.ShaderMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, uniforms: { uC: { value: new THREE.Color(color).multiplyScalar(1.7) }, uA: { value: 1 } },
    vertexShader: 'varying vec2 vU; void main(){ vU=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'varying vec2 vU; uniform vec3 uC; uniform float uA; void main(){ float r=length(vU); float edge=smoothstep(.9,.985,r)*(1.-smoothstep(.985,1.,r)); float trail=smoothstep(.45,.985,r)*(1.-smoothstep(.985,1.,r))*.07; gl_FragColor=vec4(uC*(edge+trail), 1.)*uA; }' })
  W.ring = (x, z, r, color = 0xaee6ff, life = 0.7, y = 0.5) => { const m = new THREE.Mesh(discGeo, ringMat(color)); m.position.set(x, y + groundY(x, z), z); life *= 0.75; addFx(m, life, (o, u) => { const s = r * (1 - Math.pow(1 - u, 3)) + 0.2; o.scale.set(s, 1, s); o.material.uniforms.uA.value = 0.85 * Math.pow(1 - u, 1.7) * Math.min(1, u * 14) }) }
  W.pillar = (x, z, color = 0xbfe9ff, h = 120, r = 2.2, life = 0.9, y = 0) => { const m = new THREE.Mesh(pillarGeo, pillarMat(color)); m.position.set(x, groundY(x, z) + y, z); addFx(m, life, (o, u) => { o.scale.set(r * (1.2 - u * 0.9), h * Math.min(1, u * 14 + 0.05), r * (1.2 - u * 0.9)); o.material.uniforms.uA.value = (1 - u) * (1 - u) * 1.3 }) }
  W.crack = (x, z, r = 7, color = 0xffd890, life = 2.2) => { const m = new THREE.Mesh(crackGeo, addMat(new THREE.Color(color).multiplyScalar(0.85), 1)); m.material.map = crack; m.position.set(x, groundY(x, z) + 0.12, z); m.rotation.y = rnd() * 6; addFx(m, life, (o, u) => { const s = r * (0.3 + 0.7 * Math.min(1, u * 6)); o.scale.set(s * 2, 1, s * 2); o.material.opacity = 0.6 * (1 - u) * (1 - u) * (u < 0.1 ? u * 10 : 1) }) }
  W.portal = (x, y, z, r = 4, color = 0xb070ff, life = 1.4, face = 0) => { const m = new THREE.Mesh(portalGeo, new THREE.ShaderMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, uniforms: { uC: { value: new THREE.Color(color) }, uT: { value: 0 }, uA: { value: 1 } }, vertexShader: 'varying vec2 vU; void main(){ vU=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec2 vU; uniform vec3 uC; uniform float uT,uA; void main(){ float r=length(vU); float a=atan(vU.y,vU.x); float sw=.5+.5*sin(a*6.+uT*9.-r*14.); float ring=smoothstep(1.,.86,r)*smoothstep(.55,.9,r); float core=smoothstep(.9,.0,r)*.35; gl_FragColor=vec4(uC*(1.2+sw*.8), (ring*(.6+.6*sw)+core)*uA); }' })); m.position.set(x, y, z); m.rotation.y = face; addFx(m, life, (o, u) => { const s = r * Math.min(1, u * 5) * (u > 0.8 ? 1 - (u - 0.8) * 5 : 1); o.scale.set(s, s * 1.5, s); o.material.uniforms.uT.value = u * life }) }
  W.bolt = (x, z, life = 0.32, h = 220, color = 0xe0f0ff) => {
    const pts = [new THREE.Vector3(x + (rnd() - 0.5) * 40, h, z + (rnd() - 0.5) * 40)]; const gy = groundY(x, z)
    const n = 12; for (let i = 1; i <= n; i++) { const t = i / n; pts.push(new THREE.Vector3(lerp(pts[0].x, x, t) + (rnd() - 0.5) * 16 * (1 - t) * (i < n ? 1 : 0), lerp(h, gy, t), lerp(pts[0].z, z, t) + (rnd() - 0.5) * 16 * (1 - t) * (i < n ? 1 : 0))) }
    const cam = camera.position, grp = new THREE.Group()
    const ribbon = (list, w) => { const pos = [], idx = []; list.forEach((p, i) => { const d = new THREE.Vector3().subVectors(cam, p).normalize(), tgt = new THREE.Vector3().subVectors(list[Math.min(list.length - 1, i + 1)], list[Math.max(0, i - 1)]).normalize(), side = new THREE.Vector3().crossVectors(d, tgt).normalize().multiplyScalar(w * (0.4 + 0.6 * (1 - i / list.length))); pos.push(p.x + side.x, p.y + side.y, p.z + side.z, p.x - side.x, p.y - side.y, p.z - side.z); if (i < list.length - 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) } }); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return new THREE.Mesh(g, addMat(color, 1)) }
    grp.add(ribbon(pts, 2.4)); grp.add(ribbon(pts, 0.8))
    for (let b = 0; b < 3; b++) { const k = 2 + Math.floor(rnd() * 6), list = [pts[k]]; for (let i = 1; i < 6; i++) list.push(new THREE.Vector3(list[i - 1].x + (rnd() - 0.3) * 30, list[i - 1].y - 14 - rnd() * 14, list[i - 1].z + (rnd() - 0.5) * 30)); grp.add(ribbon(list, 0.9)) }
    addFx(grp, life, (o, u) => { const f = u < 0.15 ? 1 : (Math.sin(u * 60) * 0.4 + 0.6) * (1 - u); o.traverse(c => { if (c.material) c.material.opacity = f }) })
    flashL.position.set(x, gy + 25, z); W.flash(0.55, 1.0)
  }
  W.flash = (a, light = 0) => { W.flashV = Math.max(W.flashV, a); if (light) W.flashLv = Math.max(W.flashLv || 0, light * 900) }

  // ---- 晴れた時に雲の切れ間から差し込む光の筋（勝利）
  {
    const rayMat = () => new THREE.ShaderMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, uniforms: { uA: { value: 0 }, uC: { value: new THREE.Color(1.0, 0.86, 0.62) } },
      vertexShader: 'varying vec2 vU; varying vec3 vN; varying vec3 vP; void main(){ vU=uv; vN=normalMatrix*normal; vec4 mv=modelViewMatrix*vec4(position,1.); vP=mv.xyz; gl_Position=projectionMatrix*mv; }',
      fragmentShader: 'varying vec2 vU; varying vec3 vN; varying vec3 vP; uniform vec3 uC; uniform float uA; void main(){ float f=abs(dot(normalize(vN),normalize(-vP))); float a=pow(f,2.2)*smoothstep(0.,.18,vU.y)*smoothstep(1.,.55,vU.y)*smoothstep(35.,90.,length(vP)); gl_FragColor=vec4(uC, a*uA); }' })
    W.rays = []
    const rg = new THREE.CylinderGeometry(1, 1, 1, 18, 1, true); rg.translate(0, 0.5, 0)
    for (let i = 0; i < 7; i++) { const m = new THREE.Mesh(rg, rayMat()); m.visible = false; m.frustumCulled = false; m.userData = { ox: (rnd() - 0.5) * 170, oz: -45 - rnd() * 140, r: 4 + rnd() * 9, ph: rnd() * 6 }; scene.add(m); W.rays.push(m) }
    W.rayC = new THREE.Vector3(0, 0, 0)
  }

  // ---- 敵の軍旗（遠くからでも「軍」に見えるように縦の印を立てる）
  {
    const n = mobile ? 70 : 120
    const pole = new THREE.CylinderGeometry(0.12, 0.12, 9, 4); pole.translate(0, 4.5, 0)
    const flag = new THREE.PlaneGeometry(2.6, 3.6, 4, 4); flag.translate(1.3, 6.9, 0)
    { const p = flag.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); if (y < 5.4) p.setY(i, y - (1 - Math.abs(x - 1.3) / 1.3) * 0.7) } }
    const g = mergeSimple([pole, flag])
    const mat = new THREE.MeshStandardMaterial({ color: 0x3a0812, roughness: 0.8, metalness: 0.1, emissive: 0x3a0610, emissiveIntensity: 0.8, side: THREE.DoubleSide })
    mat.onBeforeCompile = sh => { W.flagTime = sh.uniforms.uTime = { value: 0 }; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', '#include <begin_vertex>\n if (position.x > .2) { float k = position.x / 2.6; transformed.z += sin(uTime*3. + position.x*1.7 + float(gl_InstanceID)) * .45 * k; transformed.x -= k * k * .3; }') }
    const im = new THREE.InstancedMesh(g, mat, n), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler()
    for (let i = 0; i < n; i++) { const z = -150 - Math.pow(rnd(), 1.3) * 420, x = (rnd() - 0.5) * 2 * (150 + (-z - 150) * 0.55), sc = 1 + rnd() * 0.5 + (rnd() < 0.15 ? 0.8 : 0); m4.compose(new THREE.Vector3(x, groundY(x, z) - 0.3, z), q.setFromEuler(e.set(0, Math.PI * 0.5 + (rnd() - 0.5) * 0.6, 0)), new THREE.Vector3(sc, sc, sc)); im.setMatrixAt(i, m4) }
    im.frustumCulled = false; scene.add(im); W.flags = im
    // 敵陣の赤い目と松明の灯り
    const lp = []; for (let i = 0; i < (mobile ? 500 : 900); i++) { const z = -60 - Math.pow(rnd(), 1.2) * 520, x = (rnd() - 0.5) * 2 * (190 + Math.max(0, -z - 150) * 0.5); lp.push(x, groundY(x, z) + 1.6 + rnd() * 2.5, z) }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3))
    W.eyes = new THREE.Points(lg, new THREE.PointsMaterial({ size: 1.6, map: soft, color: new THREE.Color(2.2, 0.25, 0.3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: true, opacity: 0.9 })); W.eyes.frustumCulled = false; scene.add(W.eyes)
  }

  // ---- 味方の大軍（画面に出す兵の数を超えた分を、軽い人形で描く）
  {
    const MAX = mobile ? 4500 : 9000
    const parts = [], kinds = []
    const put = (geo, k, x, y, z, rx = 0) => { if (rx) geo.rotateX(rx); geo.translate(x, y, z); const g = geo.index ? geo.toNonIndexed() : geo; parts.push(g); kinds.push(k) }
    put(new THREE.CylinderGeometry(0.17, 0.11, 0.85, 6), 0, 0, 0.45, 0)          // 脚
    put(new THREE.CylinderGeometry(0.24, 0.17, 0.62, 6), 0, 0, 1.18, 0)          // 胴
    put(new THREE.BoxGeometry(0.62, 0.14, 0.3), 1, 0, 1.48, 0)                   // 肩当て
    put(new THREE.SphereGeometry(0.15, 6, 5), 1, 0, 1.7, 0)                      // 兜
    put(new THREE.BoxGeometry(0.13, 0.03, 0.02), 3, 0, 1.71, -0.14)              // 目の光
    put(new THREE.PlaneGeometry(0.55, 1.15, 1, 2), 2, 0, 0.92, 0.2)              // マント
    put(new THREE.BoxGeometry(0.035, 0.95, 0.035), 1, 0.32, 1.3, -0.1, 0)          // 武器
    const pos = [], nor = [], kk = []
    parts.forEach((g, i) => { const p = g.attributes.position; g.computeVertexNormals(); const n = g.attributes.normal; for (let v = 0; v < p.count; v++) { pos.push(p.getX(v), p.getY(v), p.getZ(v)); nor.push(n.getX(v), n.getY(v), n.getZ(v)); kk.push(kinds[i]) } })
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aK', new THREE.Float32BufferAttribute(kk, 1))
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.35, side: THREE.DoubleSide })
    const U = { uT: { value: 0 }, uRun: { value: 0 }, uAdv: { value: 0 }, uCheer: { value: 0 } }
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U)
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aK; varying float vK; varying float vId; uniform float uT, uRun, uAdv, uCheer;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vK = aK; float id = float(gl_InstanceID); vId = id;
          vec3 io = (instanceMatrix * vec4(0., 0., 0., 1.)).xyz; io.z -= uAdv; float nearCam = step(distance(io, cameraPosition), 22.);
          float ph = uT * (2.2 + 7.5 * uRun) + id * 1.37;
          transformed.y += abs(sin(ph)) * (.05 + .22 * uRun) * step(.2, position.y);
          transformed.z -= uRun * .35 * position.y / 1.8;
          if (aK > .5 && aK < 1.5 && position.x > .25) { transformed.y += uCheer * (.3 + .15 * sin(uT * 5. + id)); }
          if (aK > 1.5 && aK < 2.5) { float t = clamp((1.5 - position.y) / 1.15, 0., 1.); transformed.z += t * (.15 + .55 * uRun + .12 * sin(uT * 4. + id + t * 3.)); }
          transformed *= 1. - nearCam;`)
        .replace('#include <project_vertex>', 'vec4 mvPosition = vec4( transformed, 1.0 ); mvPosition = instanceMatrix * mvPosition; mvPosition.z -= uAdv; mvPosition = modelViewMatrix * mvPosition; gl_Position = projectionMatrix * mvPosition;')
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vK; varying float vId;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float hk = fract(sin(vId * 12.9898) * 43758.5453);
          if (vK > .5 && vK < 1.5) diffuseColor.rgb = mix(vec3(.75,.78,.84), vec3(.86,.68,.32), step(.7, hk));
          else if (vK > 1.5 && vK < 2.5) diffuseColor.rgb = mix(vec3(.55,.05,.06), vec3(.85,.35,.06), step(.6, hk)) * .8;
          else if (vK > 2.5) diffuseColor.rgb = vec3(.4,.9,1.);`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n if (vK > 2.5) totalEmissiveRadiance += vec3(.5,1.4,2.);')
    }
    const im = new THREE.InstancedMesh(g, mat, MAX); im.count = 0; im.frustumCulled = false
    const cols = [0x1b3a8a, 0xe6ebf3, 0x17402f, 0x8e2c2c, 0x1a1c24, 0x147a86, 0x3a2a7a, 0x2f62d0]
    const cc = new THREE.Color(); for (let i = 0; i < MAX; i++) im.setColorAt(i, cc.set(cols[(i * 7 + (i >> 3)) % cols.length]))
    scene.add(im)
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sv = new THREE.Vector3()
    W.army = { im, U, MAX, n: 0, prog: 1, depth: 0, half: 0,
      layout(mode, n, a = {}) {
        n = Math.max(0, Math.min(MAX, Math.round(n))); this.n = n
        if (mode === 'army') {
          const z0 = a.z0 ?? 120, half = Math.min(210, 30 + Math.sqrt(n) * 1.9), sp = 2.3, perRow = Math.max(4, Math.floor(half * 2 / sp))
          this.depth = Math.ceil(n / perRow) * 2.4; this.half = half
          for (let i = 0; i < n; i++) { const r = Math.floor(i / perRow), c = i % perRow; let x = -half + (c + 0.5) * sp + (rnd() - 0.5) * 1.1 + (r & 1 ? sp * 0.5 : 0); const reg = Math.floor((x + half) / 26); x += reg * 3 - half * 0.1; const z = z0 + r * 2.4 + (rnd() - 0.5) * 1.0; const sc = 0.92 + rnd() * 0.2 + (rnd() < 0.03 ? 0.7 : 0); m4.compose(v.set(x, groundY(x, z), z), q.setFromEuler(e.set(0, (rnd() - 0.5) * 0.3, 0)), sv.set(sc, sc, sc)); im.setMatrixAt(i, m4) }
        } else {
          const cx = a.x ?? 0, cz = a.z ?? 0
          for (let i = 0; i < n; i++) { const ang = rnd() * Math.PI * 2, rr = 30 + Math.sqrt(i) * 1.5 + rnd() * 4; const x = cx + Math.sin(ang) * rr, z = cz + Math.cos(ang) * rr; const sc = 0.92 + rnd() * 0.2; m4.compose(v.set(x, groundY(x, z), z), q.setFromEuler(e.set(0, Math.atan2(cx - x, cz - z) + Math.PI + (rnd() - 0.5) * 0.4, 0)), sv.set(sc, sc, sc)); im.setMatrixAt(i, m4) }
        }
        im.instanceMatrix.needsUpdate = true; this.set(1)
      },
      set(prog) { this.prog = prog; im.count = Math.floor(this.n * clamp(prog, 0, 1)) },
      hide() { this.depth = 0; this.n = 0; im.count = 0; U.uAdv.value = 0; U.uRun.value = 0; U.uCheer.value = 0 },
    }
  }

  // ---- 粒子の便利関数
  W.puff = (x, y, z, n = 6, size = 4, spd = 5, col = [0.42, 0.37, 0.32], a = 0.55) => { for (let i = 0; i < n; i++) { const ang = rnd() * 6.283, s = spd * (0.4 + rnd() * 0.8); W.dust.spawn(x + Math.cos(ang) * 0.5, y + 0.3, z + Math.sin(ang) * 0.5, Math.cos(ang) * s, 0.8 + rnd() * 2.2, Math.sin(ang) * s, 1.2 + rnd() * 1.2, size * (0.7 + rnd() * 0.7), col[0], col[1], col[2], a, 1.8, 1.6, -0.2) } }
  W.sparks = (x, y, z, n = 10, col = [0.7, 0.9, 1], spd = 9, size = 0.5) => { for (let i = 0; i < n; i++) { const ang = rnd() * 6.283, s = spd * (0.3 + rnd()), up = 2 + rnd() * spd * 0.6; W.glow.spawn(x, y, z, Math.cos(ang) * s, up, Math.sin(ang) * s, 0.5 + rnd() * 0.7, size * (0.5 + rnd()), col[0], col[1], col[2], 1, -0.5, 0.8, 14) } }
  W.flare = (x, y, z, size = 8, col = [1, 0.9, 0.7], life = 0.35) => { W.glow.spawn(x, y, z, 0, 0, 0, life, size, col[0], col[1], col[2], 1, 1.4, 0, 0) }

  // ---- ムード（絶望 0 → 希望 1 / 晴れ clear / 敗北の暗さ dark）
  const cFogA = new THREE.Color(0x242a38), cFogB = new THREE.Color(0x6e5848), cFogC = new THREE.Color(0x8d9aae), cDark = new THREE.Color(0x0b0a11)
  W.setMood = (mood, clear = 0, dark = 0) => { W.mood = mood; W.clear = clear; W.dark = dark }
  W.shadowAt = (x, z) => { sun.target.position.set(x, 0, z); sun.position.set(x + 36, 44, z - 110); fill.target.position.set(x, 2, z); fill.position.set(x - 40, 26, z + 70) }
  W.update = (dt, t) => {
    W.time = t; const m = W.mood, c = W.clear, d = W.dark
    W.flashV = Math.max(0, W.flashV - dt * 3.2)
    W.flashLv = Math.max(0, (W.flashLv || 0) - dt * 4000); flashL.intensity = W.flashLv
    const su = sky.material.uniforms; su.uTime.value = t; su.uMood.value = m; su.uClear.value = c; su.uDark.value = d; su.uFlash.value = W.flashV
    const fog = scene.fog; fog.color.copy(cFogA).lerp(cFogB, m * 0.8).lerp(cFogC, c * 0.85).multiplyScalar(1 - d * 0.5); su.uFog.value.copy(fog.color)
    fog.density = lerp(0.0036, 0.0026, c) * (1 + d * 0.25)
    sun.intensity = (lerp(0.9, 4.0, m) + c * 1.0) * (1 - d * 0.55) + W.flashV * 1.5
    fill.intensity = lerp(0.22, 0.6, m) * (1 - d * 0.4)
    sun.color.setRGB(1, lerp(0.72, 0.84, m) + c * 0.1, lerp(0.66, 0.6, m) + c * 0.28)
    hemi.intensity = lerp(0.5, 0.95, m) * (1 - d * 0.35) + W.flashV * 0.6 + c * 0.35; hemi.color.setRGB(0.44 + c * 0.1, 0.49 + c * 0.14, 0.6 + c * 0.25)
    rim.intensity = lerp(1.1, 0.55, m) * (1 - d * 0.3)
    scene.environmentIntensity = lerp(0.5, 0.95, m) * (1 - d * 0.4) + W.flashV * 0.3
    if (W.hordeTime) W.hordeTime.value = t
    if (W.flagTime) W.flagTime.value = t
    if (W.army) W.army.U.uT.value = t
    for (const r of W.rays) { const u = r.userData; r.visible = c > 0.02; if (!r.visible) continue; r.position.set(W.rayC.x + u.ox, W.rayC.y - 2, W.rayC.z + u.oz); r.rotation.set(-0.34, 0, 0.1); r.scale.set(u.r, 420, u.r); r.material.uniforms.uA.value = c * (0.3 + 0.1 * Math.sin(t * 0.7 + u.ph)) }
    for (const r of W.ridges) r.material.color.copy(cDark).lerp(fog.color, r.userData.k)
    if (W.silhouettes) W.silhouettes.mat.color.copy(cDark).lerp(fog.color, 0.4)
    for (const s of W.ships) { s.o.position.x = s.x + Math.sin(t * 0.05 * s.spd + s.ph) * 40; s.o.position.y = s.y + Math.sin(t * 0.2 + s.ph) * 2.5 + c * c * 420; s.o.position.z = s.z + Math.cos(t * 0.04 * s.spd + s.ph) * 14 - c * 260; s.o.rotation.x = Math.sin(t * 0.17 + s.ph) * 0.02 }
    const dr = W.drones, mm = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler()
    dr.data.forEach((o, i) => { o.a += o.s * dt; const x = Math.cos(o.a) * o.r, z = o.cz + Math.sin(o.a) * o.r * 0.4; mm.compose(new THREE.Vector3(x, o.y + Math.sin(t + i) * 3, z), q.setFromEuler(e.set(0, -o.a * Math.sign(o.s) + (o.s > 0 ? Math.PI : 0) + Math.PI / 2, 0)), new THREE.Vector3(1, 1, 1)); dr.im.setMatrixAt(i, mm) }); dr.im.instanceMatrix.needsUpdate = true
    for (const f of W.fires) { const fl = 0.7 + 0.3 * Math.sin(t * 9 + f.ph) * Math.sin(t * 5.3 + f.ph * 2); if (Math.random() < dt * 6) W.glow.spawn(f.x + (Math.random() - 0.5) * 6, f.y, f.z, 0, 3 + Math.random() * 3, 0, 1.2, 6 + Math.random() * 6, 1, 0.45 + 0.2 * fl, 0.12, 0.7, 0.5, 0.2, -1); if (Math.random() < dt * 3) W.smoke.spawn(f.x, f.y + 4, f.z, 3 * W.wind, 5 + Math.random() * 4, 0, 7, 14 + Math.random() * 10, 0.1, 0.09, 0.1, 0.55, 2.5, 0.05, -0.5) }
    const cp = camera.position, wd = W.wind
    const rate = dt * (mobile ? 60 : 110) * (0.6 + wd * 0.6)
    let nn = Math.floor(rate) + (Math.random() < rate % 1 ? 1 : 0)
    while (nn-- > 0) { const x = cp.x + (Math.random() - 0.5) * 80 - 20, z = cp.z - 10 - Math.random() * 90, y = groundY(x, z) + 0.3 + Math.random() * 6; W.dust.spawn(x, y, z, 10 + Math.random() * 14, (Math.random() - 0.3) * 0.8, (Math.random() - 0.5) * 3, 2.2 + Math.random() * 1.5, 0.6 + Math.random() * 2.2, 0.55, 0.47, 0.38, 0.4 * (0.6 + 0.4 * (1 - m)), 0.4, 0.2, 0) }
    // 低く漂う霧と火の粉
    { let k = dt * (mobile ? 3 : 5); let n2 = Math.floor(k) + (Math.random() < k % 1 ? 1 : 0)
      while (n2-- > 0) { const x = cp.x + (Math.random() - 0.5) * 200, z = cp.z - 15 - Math.random() * 170; W.smoke.spawn(x, groundY(x, z) + 1 + Math.random() * 3, z, 2.5 + Math.random() * 3 * wd, 0.05, (Math.random() - 0.5), 9, 26 + Math.random() * 26, 0.46 + 0.3 * m, 0.42 + 0.2 * m, 0.44, 0.15, 0.4, 0.1, 0) }
      k = dt * (mobile ? 10 : 22) * (0.5 + wd * 0.4); n2 = Math.floor(k) + (Math.random() < k % 1 ? 1 : 0)
      while (n2-- > 0) { const x = cp.x + (Math.random() - 0.5) * 60, z = cp.z - 4 - Math.random() * 50; W.glow.spawn(x, groundY(x, z) + 0.4 + Math.random() * 5, z, 5 + Math.random() * 8 * wd, 1.5 + Math.random() * 4, (Math.random() - 0.5) * 4, 2.5 + Math.random() * 2.5, 0.16 + Math.random() * 0.2, 2.2, 0.8 + Math.random() * 0.4, 0.22, 1, -0.3, 0.1, -0.2) } }
    W.dust.update(dt); W.glow.update(dt); W.smoke.update(dt)
    const px = renderer.domElement.height * 0.5 / Math.tan((camera.fov * Math.PI / 180) / 2)
    W.dust.mat.uniforms.uPx.value = W.glow.mat.uniforms.uPx.value = W.smoke.mat.uniforms.uPx.value = px
    for (let i = fxList.length - 1; i >= 0; i--) {
      const o = fxList[i], f = o.userData.fx; f.life -= dt; const u = 1 - f.life / f.max
      if (f.life <= 0) { scene.remove(o); o.traverse(c => { if (c.material && c.material.dispose) c.material.dispose(); if (c.geometry && !shared.has(c.geometry)) c.geometry.dispose() }); fxList.splice(i, 1); continue }
      f.upd(o, u)
    }
  }
  W.fxCount = () => fxList.length
  W.rnd = rnd
  W.Particles = Particles; W.soft = soft; W.groundY = groundY

  // ---- 敵の巨大戦艦（戦いの途中で雲から降りてくる）。位置は sim.ship から毎コマ入れる
  {
    const L = 560, g = makeShip(L, 42)
    // 船底の砲門: 撃つ前に赤く溜まる光
    const cp = [], N = 12
    for (let i = 0; i < N; i++) cp.push((i / (N - 1) - 0.5) * L * 0.62, -L * 0.05, (i % 2 ? 1 : -1) * L * 0.02)
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3))
    const cm = new THREE.PointsMaterial({ size: L * 0.05, map: shipSoft(), color: new THREE.Color(2.2, 0.25, 0.45), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0 })
    const cannons = new THREE.Points(cg, cm); cannons.frustumCulled = false; g.add(cannons)
    // 船体の下に落ちる影（地面に貼る暗い円）
    const sh = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthWrite: false }))
    sh.rotation.x = -Math.PI / 2; sh.renderOrder = 1; scene.add(sh)
    g.visible = false; scene.add(g)
    // 近くで見るので光の点は小さく、船体は空より少し明るい鋼色に（暗い空に溶けないように）
    g.traverse(o => { if (o.isMesh) { o.castShadow = false; o.material = new THREE.MeshStandardMaterial({ color: 0x5a5868, metalness: 0.65, roughness: 0.42, flatShading: true, emissive: 0x1a0c14, fog: false }) } if (o.isPoints && o !== cannons) { o.material.size *= 0.22; o.material.opacity *= 0.6 } })
    W.dread = { o: g, cannons, cm, shadow: sh, L, burn: 0 }
    W.dreadSet = (st, t) => {
      const D = W.dread, vis = st.st !== 'none' && st.y < 600
      D.o.visible = vis; sh.visible = vis
      if (!vis) return
      D.o.position.set(st.x + Math.sin(t * 0.3) * 0.6, st.y + Math.sin(t * 0.5) * 0.8, st.z)
      D.o.rotation.set(st.roll || 0, 0.38, -(st.pitch || 0), 'YXZ')
      cm.opacity = Math.min(1, (st.ch || 0) * 1.2) * (0.75 + 0.25 * Math.sin(t * 30)); cm.size = L * (0.008 + 0.022 * (st.ch || 0))
      const gh = groundY(st.x, st.z); sh.position.set(st.x, gh + 0.3, st.z + 10); sh.scale.set(L * 0.42, L * 0.12, 1); sh.material.opacity = st.st === 'wreck' ? 0 : clamp(0.42 - (st.y - gh) / 900, 0, 0.35)
    }
  }
  // ---- 光線: 始点から終点へ太い光の筒。core は白、縁は色
  const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true); beamGeo.translate(0, 0.5, 0); shared.add(beamGeo)
  const beamMat = color => new THREE.ShaderMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, uniforms: { uC: { value: new THREE.Color(color) }, uA: { value: 1 } }, vertexShader: 'varying vec3 vN; varying vec3 vP; varying float vY; void main(){ vY=uv.y; vN=normalMatrix*normal; vec4 mv=modelViewMatrix*vec4(position,1.); vP=mv.xyz; gl_Position=projectionMatrix*mv; }', fragmentShader: 'varying vec3 vN; varying vec3 vP; varying float vY; uniform vec3 uC; uniform float uA; void main(){ float f=abs(dot(normalize(vN),normalize(-vP))); float core=pow(f,5.); vec3 c=mix(uC*1.6,vec3(2.2,2.,2.),core); float a=(pow(f,1.4)*.9+core)*smoothstep(0.,.03,vY)*smoothstep(1.,.97,vY); gl_FragColor=vec4(c*a*uA,1.); }' })
  const up = new THREE.Vector3(0, 1, 0), dv = new THREE.Vector3()
  W.beam = (ox, oy, oz, tx, ty, tz, color = 0xff2e5a, r = 2.4, life = 0.55) => {
    const m = new THREE.Mesh(beamGeo, beamMat(color)); dv.set(tx - ox, ty - oy, tz - oz); const len = dv.length(); dv.normalize()
    m.position.set(ox, oy, oz); m.quaternion.setFromUnitVectors(up, dv)
    addFx(m, life, (o, u) => { const grow = Math.min(1, u * 9), w = r * (u < 0.15 ? 0.4 + u * 6 : 1.3 * (1 - u) + 0.15); o.scale.set(w, len * grow, w); o.material.uniforms.uA.value = (1 - u * u) * 1.2 })
  }
  // ---- 燃え続ける跡（砲撃・墜落の後）。煙の柱と火の粉
  W.burns = []
  W.burn = (x, z, size = 1, life = 14) => { if (W.burns.length > 22) W.burns.shift(); W.burns.push({ x, z, y: groundY(x, z), s: size, life, t: 0 }) }
  W.clearBurns = () => { W.burns.length = 0 }
  const upd0 = W.update
  W.update = (dt, t) => {
    upd0(dt, t)
    for (let i = W.burns.length - 1; i >= 0; i--) {
      const b = W.burns[i]; b.t += dt; if (b.t > b.life) { W.burns.splice(i, 1); continue }
      const k = 1 - b.t / b.life
      if (Math.random() < dt * 7 * b.s * k) W.smoke.spawn(b.x + (Math.random() - 0.5) * 3 * b.s, b.y + 1, b.z + (Math.random() - 0.5) * 3 * b.s, 1.5 + Math.random() * 2, 4 + Math.random() * 4, (Math.random() - 0.5) * 1.5, 5 + Math.random() * 3, 6 * b.s + Math.random() * 6, 0.13, 0.12, 0.12, 0.55 * k, 1.6, 0.15, 0)
      if (Math.random() < dt * 10 * b.s * k) W.glow.spawn(b.x + (Math.random() - 0.5) * 3 * b.s, b.y + 0.4, b.z + (Math.random() - 0.5) * 3 * b.s, (Math.random() - 0.5) * 2, 3 + Math.random() * 5, (Math.random() - 0.5) * 2, 0.7 + Math.random() * 0.6, 1.4 * b.s + Math.random() * 2, 1, 0.42, 0.12, 0.8 * k, -0.6, 0.3, 0)
    }
  }
  return W
}
