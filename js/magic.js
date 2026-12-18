// 魔法・特殊能力の見た目（味方だけ）。sim の 'cast' 'shot' 'spell' を受けて描く。
// 全部使い回しの部品（毎回 new しない）。数の上限つき。強さには関わらない（強さは sim.js の release）。
import * as THREE from 'three'

const COL = { orbs: [1, 0.52, 0.1], bolt: [0.3, 0.68, 1], sweep: [0.35, 0.78, 1], disc: [1, 0.78, 0.28] }
const lerp = (a, b, t) => a + (b - a) * t

export function createMagic(scene, W, camera, { mobile }) {
  const groundY = W.groundY
  const rnd = Math.random
  const M = { on: true }
  // ---- 粒（光の弾・尾・燃えかす）
  const P = new W.Particles(mobile ? 900 : 1600, true, W.soft); scene.add(P.pts)
  const spark = (x, y, z, n, c, spd = 8, size = 0.5) => { for (let i = 0; i < n; i++) { const a = rnd() * 6.283, s = spd * (0.3 + rnd()); P.spawn(x, y, z, Math.cos(a) * s, 1.5 + rnd() * spd * 0.6, Math.sin(a) * s, 0.35 + rnd() * 0.5, size * (0.6 + rnd()), c[0], c[1], c[2], 1, -0.5, 1.2, 12) } }
  const flare = (x, y, z, size, c, life = 0.25) => P.spawn(x, y, z, 0, 0, 0, life, size, c[0], c[1], c[2], 1, 1.2, 0, 0)

  // ---- 魔法陣（縦: 手の前 / 横: 足元）
  const circGeo = new THREE.PlaneGeometry(2, 2)
  const circFS = `varying vec2 vU; uniform vec3 uC; uniform float uT,uA,uK;
    float ln(float d,float w){ return smoothstep(w,0.,abs(d)); }
    float sq(vec2 p,float s){ return max(abs(p.x),abs(p.y))-s; }
    void main(){
      float r=length(vU); if(r>1.) discard;
      float a=atan(vU.y,vU.x);
      float c=ln(r-.96,.025)+ln(r-.86,.014)*.8+ln(r-.56,.012)*.7+ln(r-.3,.01)*.5;
      c+=step(.87,r)*step(r,.95)*smoothstep(.55,1.,sin((a+uT*.9)*28.))*.75;
      float ra=fract((a-uT*.45)*7./6.2832);
      c+=step(.6,r)*step(r,.8)*step(.18,ra)*step(ra,.7)*smoothstep(.2,1.,sin(r*90.+floor(ra*5.)*2.))*.5;
      float ca=cos(uT*.6),sa=sin(uT*.6); vec2 p=mat2(ca,-sa,sa,ca)*vU; vec2 q=mat2(.7071,-.7071,.7071,.7071)*p;
      c+=(ln(sq(p,.62),.012)+ln(sq(q,.62),.012))*step(r,.9)*.8;
      c+=exp(-r*r*9.)*.55*uK;
      gl_FragColor=vec4(uC*c*uA*(.75+uK*.6),1.);
    }`
  const circVS = 'varying vec2 vU; void main(){ vU=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }'
  const circs = []
  for (let i = 0; i < (mobile ? 18 : 30); i++) {
    const m = new THREE.Mesh(circGeo, new THREE.ShaderMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, uniforms: { uC: { value: new THREE.Color() }, uT: { value: 0 }, uA: { value: 0 }, uK: { value: 0 } }, vertexShader: circVS, fragmentShader: circFS }))
    m.visible = false; m.frustumCulled = false; scene.add(m); circs.push({ m, on: false })
  }
  const getCirc = () => circs.find(c => !c.on)

  // ---- 光線（光線のなぎ払い・細い光線）
  const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true); beamGeo.translate(0, 0.5, 0)
  const beamFS = 'varying vec3 vN; varying vec3 vP; varying float vY; uniform vec3 uC; uniform float uA; void main(){ float f=abs(dot(normalize(vN),normalize(-vP))); float core=pow(f,5.); vec3 c=mix(uC*1.6,vec3(2.2,2.1,2.),core); float a=(pow(f,1.4)*.9+core)*smoothstep(0.,.04,vY)*smoothstep(1.,.96,vY); gl_FragColor=vec4(c*a*uA,1.); }'
  const beamVS = 'varying vec3 vN; varying vec3 vP; varying float vY; void main(){ vY=uv.y; vN=normalMatrix*normal; vec4 mv=modelViewMatrix*vec4(position,1.); vP=mv.xyz; gl_Position=projectionMatrix*mv; }'
  const beams = []
  for (let i = 0; i < (mobile ? 14 : 24); i++) {
    const m = new THREE.Mesh(beamGeo, new THREE.ShaderMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, uniforms: { uC: { value: new THREE.Color() }, uA: { value: 0 } }, vertexShader: beamVS, fragmentShader: beamFS }))
    m.visible = false; m.frustumCulled = false; scene.add(m); beams.push({ m, on: false })
  }
  const UP = new THREE.Vector3(0, 1, 0), dv = new THREE.Vector3()
  const aimBeam = (b, ox, oy, oz, tx, ty, tz, r) => { dv.set(tx - ox, ty - oy, tz - oz); const len = dv.length() || 0.01; dv.multiplyScalar(1 / len); b.m.position.set(ox, oy, oz); b.m.quaternion.setFromUnitVectors(UP, dv); b.m.scale.set(r, len, r) }

  // ---- 雷（空から落ちる。帯の頂点を書き換えて使い回す）
  const NB = 20, NBR = 6
  const bolts = []
  for (let i = 0; i < (mobile ? 4 : 6); i++) {
    const pos = new Float32Array((NB * 4 + NBR * 4) * 3), idx = [] // 太い帯＋細い芯＋枝2本
    const strip = (start, n) => { for (let k = 0; k < n - 1; k++) { const a = start + k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) } }
    let o = 0; strip(o, NB); o += NB * 2; strip(o, NB); o += NB * 2; strip(o, NBR); o += NBR * 2; strip(o, NBR)
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setIndex(idx)
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 1.25, 1.9), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })
    const m = new THREE.Mesh(g, mat); m.visible = false; m.frustumCulled = false; scene.add(m); bolts.push({ m, pos, on: false, t: 0, life: 0 })
  }
  const pts = Array.from({ length: NB }, () => new THREE.Vector3()), br = Array.from({ length: NBR }, () => new THREE.Vector3())
  const tv = new THREE.Vector3(), sd = new THREE.Vector3(), cd = new THREE.Vector3()
  function writeRibbon(arr, off, list, n, w) {
    const cam = camera.position
    for (let i = 0; i < n; i++) {
      const p = list[i]; cd.subVectors(cam, p).normalize(); tv.subVectors(list[Math.min(n - 1, i + 1)], list[Math.max(0, i - 1)]).normalize()
      sd.crossVectors(cd, tv).normalize().multiplyScalar(w * (0.35 + 0.65 * (1 - i / n)))
      const k = (off + i * 2) * 3
      arr[k] = p.x + sd.x; arr[k + 1] = p.y + sd.y; arr[k + 2] = p.z + sd.z; arr[k + 3] = p.x - sd.x; arr[k + 4] = p.y - sd.y; arr[k + 5] = p.z - sd.z
    }
  }
  function fireBolt(x, z) {
    const b = bolts.find(b => !b.on); if (!b) return false
    const gy = groundY(x, z), h = 90
    pts[0].set(x + (rnd() - 0.5) * 18, gy + h, z + (rnd() - 0.5) * 18)
    for (let i = 1; i < NB; i++) { const t = i / (NB - 1), j = i < NB - 1 ? 1 : 0; pts[i].set(lerp(pts[0].x, x, t) + (rnd() - 0.5) * 16 * Math.sqrt(1 - t) * j, lerp(pts[0].y, gy, t), lerp(pts[0].z, z, t) + (rnd() - 0.5) * 16 * Math.sqrt(1 - t) * j) }
    writeRibbon(b.pos, 0, pts, NB, 0.9); writeRibbon(b.pos, NB * 2, pts, NB, 0.28)
    for (let k = 0; k < 2; k++) { br[0].copy(pts[3 + k * 3]); for (let i = 1; i < NBR; i++) br[i].set(br[i - 1].x + (rnd() - 0.4) * 9, br[i - 1].y - 5 - rnd() * 6, br[i - 1].z + (rnd() - 0.5) * 9); writeRibbon(b.pos, NB * 4 + k * NBR * 2, br, NBR, 0.3) }
    b.m.geometry.attributes.position.needsUpdate = true
    b.on = true; b.t = 0; b.life = 0.34; b.m.visible = true
    M.lastBolt = [x, z]
    return true
  }

  // ---- 光の円盤（投げて敵の間を跳ね、戻る）
  const discGeo = new THREE.CylinderGeometry(0.75, 0.75, 0.14, 28)
  const discs = []
  for (let i = 0; i < (mobile ? 3 : 5); i++) {
    const m = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.7, 0.8), transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))
    m.visible = false; scene.add(m); discs.push({ m, on: false, path: [], t: 0, seg: 0 })
  }

  // ---- 飛んでいく光の弾（ホーミング）
  const orbs = []
  const MAXO = mobile ? 46 : 90
  function orb(x, y, z, tu, tx, ty, tz, col, spd = 55, size = 1.6, delay = 0, boom = 0) {
    if (orbs.length >= MAXO) return
    orbs.push({ x, y, z, tu, tx, ty, tz, col, spd, size, d: delay, boom, age: 0, sx: x, sy: y, sz: z, arc: 1 + rnd() * 2.5 })
  }
  // ---- 魔法で倒れた敵の燃えかす
  const embers = []
  const queue = [] // 遅らせる処理

  const live = []
  const U0 = () => M.units || []
  const casterOf = id => { const u = U0()[id]; return u && u.st >= 2 && u.st <= 4 ? u : null }
  const handPos = (u, out) => { const s = u.sy || 1; out.x = u.x + Math.sin(u.yaw) * 0.9 * s; out.y = u.y + 1.45 * s; out.z = u.z + Math.cos(u.yaw) * 0.9 * s; return out }
  const hp = { x: 0, y: 0, z: 0 }

  // 溜め: 魔法陣を出し、放つまで育てる
  M.cast = e => {
    const u = casterOf(e.b); if (!u) return
    const kind = e.a, col = COL[kind] || COL.orbs, dur = Math.max(0.8, Math.min(6, e.c || 3))
    const c = getCirc(); if (!c) return
    if (u.isHero) { c.on = true; c.u = u; c.kind = kind; c.t = 0; c.dur = dur; c.rel = -1; c.flat = true; c.size = 3.0; c.m.material.uniforms.uC.value.setRGB(col[0], col[1], col[2]); c.m.visible = true; live.push(c); return }
    c.on = true; c.u = u; c.kind = kind; c.t = 0; c.dur = dur; c.rel = -1; c.flat = kind === 'bolt'; c.size = u.isHero ? 1.5 : kind === 'bolt' ? 3.2 : 1.9
    c.m.material.uniforms.uC.value.setRGB(col[0], col[1], col[2]); c.m.visible = true; live.push(c)
    if (kind === 'sweep') { const g = getCirc(); if (g) { g.on = true; g.u = u; g.kind = kind; g.t = 0; g.dur = dur; g.rel = -1; g.flat = true; g.size = 3.4; g.m.material.uniforms.uC.value.setRGB(col[0], col[1], col[2]); g.m.visible = true; live.push(g) } }
  }
  const releaseCirc = id => { for (const c of live) if (c.u && c.u.id === id && c.rel < 0) { c.rel = 0 } }

  // 普通の射撃
  M.shot = e => {
    const U = U0(), tu = U[e.d], ty = tu ? tu.y + 1.2 * (tu.sy || 1) : groundY(e.a, e.b) + 1.2
    if (e.c === 'energy') {
      const b = beams.find(b => !b.on)
      if (b) { b.on = true; b.t = 0; b.life = 0.16; b.r = 0.16; b.m.material.uniforms.uC.value.setRGB(0.4, 0.85, 1); aimBeam(b, e.x, e.y, e.z, e.a, ty, e.b, b.r); b.m.visible = true; b.kind = 'laser'; flare(e.a, ty, e.b, 3.2, [0.5, 0.9, 1], 0.18); if (rnd() < 0.5) spark(e.a, ty, e.b, 3, [0.5, 0.9, 1], 6, 0.35); return }
    }
    flare(e.x, e.y, e.z, 2.4, COL.orbs, 0.18)
    orb(e.x, e.y, e.z, tu, e.a, ty, e.b, COL.orbs, 55, 1.9)
  }

  // 放つ
  M.spell = e => {
    const U = U0(), u = U[e.id], col = COL[e.kind] || COL.orbs
    releaseCirc(e.id)
    if (e.kills) for (const id of e.kills) { const d = U[id]; if (d && embers.length < (mobile ? 30 : 60)) embers.push({ u: d, t: 0 }) }
    if (!u) return
    handPos(u, hp)
    if (e.kind === 'bolt') {
      if (fireBolt(e.x, e.z)) { W.ring(e.x, e.z, e.R * 2.2, 0xbfe6ff, 0.55); W.crack(e.x, e.z, e.R * 1.3, 0x9fdcff, 1.6); W.flash(0.06) }
      flare(e.x, e.y + 2, e.z, 26, [0.6, 0.85, 1], 0.32); spark(e.x, e.y + 0.6, e.z, 22, [0.65, 0.9, 1], 14, 0.6)
      W.puff(e.x, e.y, e.z, 5, 5, 7, [0.32, 0.3, 0.33], 0.5)
      queue.push({ t: 0.08, f: () => { if (fireBolt(e.x + (rnd() - 0.5) * 4, e.z + (rnd() - 0.5) * 4)) flare(e.x, e.y + 1, e.z, 16, [0.7, 0.9, 1], 0.2) } })
    } else if (e.kind === 'orbs') {
      for (let i = 0; i < 7; i++) { const a = rnd() * 6.283, r = rnd() * e.R * 0.7, tx = e.x + Math.cos(a) * r, tz = e.z + Math.sin(a) * r; orb(hp.x, hp.y, hp.z, null, tx, groundY(tx, tz) + 1, tz, col, 40 + rnd() * 12, 2.8, i * 0.06, 1) }
      flare(hp.x, hp.y, hp.z, 9, col, 0.35)
    } else if (e.kind === 'sweep') {
      const b = beams.find(b => !b.on); if (!b) return
      b.on = true; b.t = 0; b.life = 0.7; b.kind = 'sweep'; b.u = u; b.o = [hp.x, hp.y, hp.z]; b.r = u.isHero ? 1.05 : 0.7; b.a = [e.x, e.z]; b.b = [e.ex, e.ez]; b.m.material.uniforms.uC.value.setRGB(col[0], col[1], col[2]); b.m.visible = true
      aimBeam(b, hp.x, hp.y, hp.z, e.x, e.y + 0.6, e.z, b.r)
      flare(hp.x, hp.y, hp.z, u.isHero ? 14 : 9, [0.7, 0.95, 1], 0.5)
      if (u.isHero) W.flash(0.05)
    } else if (e.kind === 'disc') {
      const d = discs.find(d => !d.on); if (!d) return
      const path = d.path; path.length = 0; path.push([hp.x, hp.y, hp.z])
      for (let i = 0; i < 3; i++) { const a = rnd() * 6.283, r = (i === 0 ? 0 : 0.4 + rnd() * 0.6) * e.R, x = e.x + Math.cos(a) * r, z = e.z + Math.sin(a) * r; path.push([x, groundY(x, z) + 1.3, z]) }
      path.push([hp.x, hp.y, hp.z]); d.on = true; d.t = 0; d.seg = 0; d.u = u; d.m.visible = true; d.m.position.set(hp.x, hp.y, hp.z); d.hit = 0
    }
  }
  // 魔法で倒れた敵: しばらく光の粉を引いて飛ぶ

  M.clear = () => {
    for (const c of circs) { c.on = false; c.m.visible = false } for (const b of beams) { b.on = false; b.m.visible = false } for (const b of bolts) { b.on = false; b.m.visible = false } for (const d of discs) { d.on = false; d.m.visible = false }
    live.length = 0; orbs.length = 0; embers.length = 0; queue.length = 0
  }

  M.update = (dt, t, units) => {
    M.units = units
    P.mat.uniforms.uPx.value = W.glow.mat.uniforms.uPx.value
    for (let i = queue.length - 1; i >= 0; i--) { const q = queue[i]; q.t -= dt; if (q.t <= 0) { queue.splice(i, 1); q.f() } }
    // 魔法陣
    for (let i = live.length - 1; i >= 0; i--) {
      const c = live[i], u = c.u, m = c.m, U = m.material.uniforms
      c.t += dt
      const dead = !u || u.st >= 5
      if (dead && c.rel < 0) c.rel = 0
      let a, k
      if (c.rel >= 0) { c.rel += dt; const r = c.rel / 0.35; a = Math.max(0, 1 - r) * 1.6; k = 1.4 * (1 - r); if (r >= 1) { c.on = false; m.visible = false; live.splice(i, 1); continue } }
      else { const g = Math.min(1, c.t / c.dur); a = Math.min(1, c.t * 4) * (0.7 + 0.3 * g); k = g * g; if (c.t > c.dur + 2.5) c.rel = 0 }
      const grow = (c.rel >= 0 ? 1 + c.rel * 0.8 : 0.45 + 0.55 * Math.min(1, c.t / Math.min(0.5, c.dur))) * c.size
      if (u) {
        if (c.flat) { m.position.set(u.x, groundY(u.x, u.z) + 0.08, u.z); m.rotation.set(-Math.PI / 2, 0, t * 0.4); m.scale.set(grow * 1.3, grow * 1.3, 1) }
        else { handPos(u, hp); m.position.set(hp.x, hp.y, hp.z); m.rotation.set(0, u.yaw, 0); m.scale.set(grow, grow, 1) }
      }
      if (!c.flat) { const cp = camera.position, dd = Math.hypot(m.position.x - cp.x, m.position.y - cp.y, m.position.z - cp.z); a *= Math.min(1, Math.max(0, (dd - 4) / 8)) }
      U.uT.value = t + c.u.id; U.uA.value = a; U.uK.value = k
      if (!dead && c.rel < 0 && rnd() < dt * (c.flat ? 10 : 6)) { const ang = rnd() * 6.283, r = grow * (c.flat ? 1.2 : 0.9); P.spawn(m.position.x + Math.cos(ang) * r, m.position.y + (c.flat ? 0.1 : Math.sin(ang) * r), m.position.z + (c.flat ? Math.sin(ang) * r : 0), 0, c.flat ? 2.5 : 0.5, 0, 0.6, 0.45, U.uC.value.r, U.uC.value.g, U.uC.value.b, 1, -0.5, 0.5, 0) }
    }
    // 光線
    for (const b of beams) {
      if (!b.on) continue
      b.t += dt; const u = b.t / b.life
      if (u >= 1) { b.on = false; b.m.visible = false; continue }
      if (b.kind === 'sweep') {
        const o = b.u; if (o && o.st < 5) { handPos(o, hp); b.o[0] = hp.x; b.o[1] = hp.y; b.o[2] = hp.z }
        const s = Math.min(1, u * 1.25), tx = lerp(b.a[0], b.b[0], s), tz = lerp(b.a[1], b.b[1], s), ty = groundY(tx, tz) + 0.5
        aimBeam(b, b.o[0], b.o[1], b.o[2], tx, ty, tz, b.r * (u < 0.1 ? u * 10 : 1 - 0.6 * u))
        b.m.material.uniforms.uA.value = 1.3 * (1 - u * u)
        if (rnd() < 0.9) { spark(tx, ty, tz, 2, [0.6, 0.9, 1], 9, 0.55); P.spawn(tx, ty, tz, 0, 1.2, 0, 0.5, 2.6, 0.6, 0.9, 1, 0.9, 0.4, 0, 0) }
        if (rnd() < dt * 14) W.puff(tx, ty - 0.5, tz, 1, 3, 3, [0.3, 0.3, 0.33], 0.45)
      } else { b.m.material.uniforms.uA.value = 1.2 * (1 - u) }
    }
    // 雷
    for (const b of bolts) {
      if (!b.on) continue
      b.t += dt; const u = b.t / b.life
      if (u >= 1) { b.on = false; b.m.visible = false; continue }
      b.m.material.opacity = u < 0.15 ? 1 : (Math.sin(u * 55) * 0.4 + 0.6) * (1 - u)
    }
    // 光の円盤
    for (const d of discs) {
      if (!d.on) continue
      d.t += dt * 2.6 / Math.max(0.6, segLen(d) / 14)
      if (d.t >= 1) { d.t = 0; d.seg++; if (d.seg >= d.path.length - 1) { d.on = false; d.m.visible = false; continue } const p = d.path[d.seg]; spark(p[0], p[1], p[2], 8, COL.disc, 9, 0.5); flare(p[0], p[1], p[2], 7, COL.disc, 0.22); if (d.seg < d.path.length - 1) W.puff(p[0], p[1] - 1, p[2], 1, 3, 3) }
      const a = d.path[d.seg], b2 = d.path[d.seg + 1], s = d.t
      d.m.position.set(lerp(a[0], b2[0], s), lerp(a[1], b2[1], s) + Math.sin(s * Math.PI) * 0.8, lerp(a[2], b2[2], s)); d.m.rotation.set(0.25, d.m.rotation.y + dt * 30, 0)
      P.spawn(d.m.position.x, d.m.position.y, d.m.position.z, 0, 0, 0, 0.22, 1.4, 1, 0.8, 0.4, 0.8, -0.5, 0, 0)
    }
    // 光の弾
    for (let i = orbs.length - 1; i >= 0; i--) {
      const o = orbs[i]
      if (o.d > 0) { o.d -= dt; continue }
      if (o.tu && o.tu.st >= 2 && o.tu.st <= 5) { o.tx = o.tu.x; o.tz = o.tu.z; o.ty = o.tu.y + 1.2 * (o.tu.sy || 1) }
      o.age += dt
      const dx = o.tx - o.sx, dy = o.ty - o.sy, dz = o.tz - o.sz, L = Math.hypot(dx, dy, dz) || 0.01, s = Math.min(1, o.age * o.spd / L)
      const px = o.x, py = o.y, pz = o.z
      o.x = o.sx + dx * s; o.z = o.sz + dz * s; o.y = o.sy + dy * s + Math.sin(s * Math.PI) * o.arc * Math.min(1, L / 12)
      P.spawn(o.x, o.y, o.z, 0, 0, 0, 0.06, o.size, o.col[0], o.col[1], o.col[2], 1, 0, 0, 0)
      P.spawn((o.x + px) / 2, (o.y + py) / 2, (o.z + pz) / 2, 0, 0, 0, 0.22, o.size * 0.6, o.col[0], o.col[1] * 0.9, o.col[2] * 0.8, 0.8, -0.7, 0, 0)
      if (s >= 1) {
        orbs.splice(i, 1)
        if (o.boom) { flare(o.x, o.y, o.z, 8, o.col, 0.28); spark(o.x, o.y, o.z, 9, o.col, 10, 0.55); if (rnd() < 0.4) W.ring(o.x, o.z, 5, 0xffb060, 0.4) } else { flare(o.x, o.y, o.z, 3.2, o.col, 0.15); if (rnd() < 0.5) spark(o.x, o.y, o.z, 3, o.col, 6, 0.35) }
      }
    }
    // 燃えかす
    for (let i = embers.length - 1; i >= 0; i--) {
      const e = embers[i]; e.t += dt
      if (e.t > 1.3 || e.u.st === 6) { embers.splice(i, 1); continue }
      if (rnd() < 0.7) { const u = e.u, k = 1 - e.t / 1.3; P.spawn(u.x + (rnd() - 0.5) * 0.8, u.y + 0.6 + rnd() * 1.2, u.z + (rnd() - 0.5) * 0.8, (rnd() - 0.5) * 1.5, 1.5 + rnd() * 2, (rnd() - 0.5) * 1.5, 0.5 + rnd() * 0.4, 0.6 + rnd() * 0.6, 1, 0.55 + 0.4 * k, 0.3 + 0.6 * k, 0.9 * k, -0.4, 0.6, -1) }
    }
    P.update(dt)
  }
  function segLen(d) { const a = d.path[d.seg], b = d.path[d.seg + 1]; return b ? Math.hypot(b[0] - a[0], b[2] - a[2]) : 1 }
  M.discPos = () => { const d = discs.find(d => d.on); return d ? [d.m.position.x, d.m.position.z] : [0, 0] }
  M.count = () => ({ orbs: orbs.length, circ: live.length, beams: beams.filter(b => b.on).length, bolts: bolts.filter(b => b.on).length, discs: discs.filter(d => d.on).length, embers: embers.length })
  return M
}
