// 人物の土台: 素体(glb)に鎧・兜・マント・武器を足し、頂点アニメ(VAT)に焼き込んで InstancedMesh で数千体出す。
// 近くの主役だけ SkinnedMesh（同じ見た目の材質）。
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const loader = new GLTFLoader()
const load = u => new Promise((ok, ng) => loader.load(u, ok, undefined, ng))

// 焼き込む動き: 名前 → [glb の動き名, コマ数, ループか]
export const CLIP_DEF = {
  idle: ['Idle_Loop', 10, true], run: ['Sprint_Loop', 12, true], walk: ['Walk_Loop', 12, true], stance: ['Sword_Idle', 10, true],
  atkA: ['Sword_Regular_A', 9, true], atkB: ['Punch_Cross', 12, true], atkC: ['Sword_Attack', 14, true], atkD: ['Sword_Regular_B', 10, true],
  cast: ['Spell_Simple_Shoot', 8, true], castIdle: ['Spell_Simple_Idle_Loop', 10, true], hit: ['Hit_Chest', 6, false],
  death: ['Death01', 16, false], land: ['Jump_Land', 12, false], fly: ['NinjaJump_Idle_Loop', 10, true], zwalk: ['Zombie_Walk_Fwd_Loop', 10, true],
  roll: ['Roll', 12, false], dash: ['Sword_Dash', 12, true],
}
export const CLIP_NAMES = Object.keys(CLIP_DEF)
// 主役（SkinnedMesh）だけが使う動き（群衆には焼かない）
export const STAR_CLIPS = { knock: ['Hit_Knockback', 0, false], heavy: ['Sword_Heavy_Combo', 0, true], getup: ['Idle_No_Loop', 0, false] }

// 部品の番号（表示ビット = 1<<(番号-1)）
export const PART = {
  helm1: 1, helm2: 2, helm3: 3, helm4: 4, sh1: 5, sh2: 6, sh3: 7, ch1: 8, ch2: 9, ch3: 10, belt: 11, cape: 12, capeL: 13, wings: 14,
  sword: 15, hammer: 16, shield: 17, staff: 18, axe: 19, spear: 20, greave: 21, jet: 22, heroHelm: 23,
}
export const bit = n => Math.pow(2, n - 1)
export const flagsOf = (...ns) => ns.reduce((a, n) => a + bit(n), 0)

const V3 = (x, y, z) => new THREE.Vector3(x, y, z)

// ---------------------------------------------------------------- 形の部品づくり
function buildData(body, detail) {
  // body: { scene, mesh }。戻り: 結合した頂点配列
  const mesh = body.mesh, g0 = mesh.geometry, skel = mesh.skeleton
  const names = skel.bones.map(b => b.name), bi = n => names.indexOf(n)
  mesh.updateMatrixWorld(true)
  const bindInv = mesh.bindMatrixInverse
  const bonePos = n => { const m = new THREE.Matrix4().copy(skel.boneInverses[bi(n)]).invert(); const p = V3(0, 0, 0).applyMatrix4(m); return p.applyMatrix4(bindInv) }
  const P = {}
  for (const n of ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r', 'hand_l', 'hand_r', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'foot_l', 'foot_r', 'ball_l', 'ball_r', 'neck_01', 'Head', 'clavicle_l', 'clavicle_r']) P[n] = bonePos(n)
  // 向き: 左手方向・前方
  const left = P.upperarm_l.clone().sub(P.upperarm_r); left.y = 0; left.normalize()
  const up = V3(0, 1, 0)
  let fwd = new THREE.Vector3().crossVectors(left, up).normalize()
  const ballFwd = P.ball_l.clone().sub(P.foot_l); ballFwd.y = 0
  if (ballFwd.lengthSq() > 1e-6 && fwd.dot(ballFwd) < 0) { left.negate(); fwd.negate() }
  const basis = new THREE.Matrix4().makeBasis(left, up, fwd)
  const pos0 = g0.attributes.position
  let minY = 1e9, maxY = -1e9
  for (let i = 0; i < pos0.count; i++) { minY = Math.min(minY, pos0.getY(i)); maxY = Math.max(maxY, pos0.getY(i)) }
  const H = maxY - minY, sc = H / 1.8
  // 頭の中心と大きさ（頭・首の骨に付く頂点の範囲）
  const sw = g0.attributes.skinWeight, si = g0.attributes.skinIndex
  const dom = new Int16Array(pos0.count)
  for (let i = 0; i < pos0.count; i++) { let b = 0, bw = -1; for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; b = si.getComponent(i, k) } } dom[i] = b }
  const hb = bi('Head'); let hmin = V3(1e9, 1e9, 1e9), hmax = V3(-1e9, -1e9, -1e9)
  for (let i = 0; i < pos0.count; i++) if (dom[i] === hb) { const x = pos0.getX(i), y = pos0.getY(i), z = pos0.getZ(i); hmin.min(V3(x, y, z)); hmax.max(V3(x, y, z)) }
  const headC = hmin.clone().add(hmax).multiplyScalar(0.5)
  const headR = Math.max(hmax.x - hmin.x, hmax.z - hmin.z) * 0.5
  // 出力配列
  const pos = [], nor = [], sIdx = [], sWt = [], idx = [], part = [], reg = [], flex = []
  let vbase = 0
  // 体の頂点
  const regionOf = (i) => {
    const bn = names[dom[i]] || ''
    if (/hand|index|middle|pinky|ring|thumb|lowerarm/.test(bn)) return 1
    if (/foot|ball/.test(bn)) return 1
    if (/calf/.test(bn) && pos0.getY(i) - minY < 0.28 * H) return 1
    if (/Head/.test(bn)) return 4
    if (/neck/.test(bn)) return 5
    return 0
  }
  for (let i = 0; i < pos0.count; i++) {
    pos.push(pos0.getX(i), pos0.getY(i), pos0.getZ(i)); const n0 = g0.attributes.normal; nor.push(n0.getX(i), n0.getY(i), n0.getZ(i))
    sIdx.push(si.getComponent(i, 0), si.getComponent(i, 1), si.getComponent(i, 2), si.getComponent(i, 3))
    sWt.push(sw.getComponent(i, 0), sw.getComponent(i, 1), sw.getComponent(i, 2), sw.getComponent(i, 3))
    part.push(0); reg.push(regionOf(i)); flex.push(0)
  }
  const ix0 = g0.index
  for (let i = 0; i < ix0.count; i++) idx.push(ix0.getX(i))
  vbase = pos0.count
  // 部品を足す: geo は正準座標（x=左, y=上, z=前, 単位 m・身長1.8基準）
  const tmpM = new THREE.Matrix4(), tmpN = new THREE.Matrix3()
  const LOW2 = new Set([1, 2, 3, 4, 5, 8, 12, 13, 15, 23])
  function add(geo, o) {
    if (detail === 0 && !LOW2.has(o.part)) { geo.dispose(); return }
    if (detail === 1 && o.part === 21 && o.pos && o.pos[1] < -0.1) { geo.dispose(); return }
    const bone = o.bone, anchor = o.at ? o.at.clone() : P[bone].clone()
    const m = new THREE.Matrix4().makeTranslation(anchor.x, anchor.y, anchor.z).multiply(basis)
    m.multiply(new THREE.Matrix4().makeScale(sc, sc, sc))
    const loc = new THREE.Matrix4().compose(V3(...(o.pos || [0, 0, 0])), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(o.rot || [0, 0, 0]))), V3(...(o.scl || [1, 1, 1])))
    m.multiply(loc)
    tmpN.getNormalMatrix(m)
    const g = geo.index ? geo : geo
    const p = g.attributes.position, n = g.attributes.normal
    const v = V3(0, 0, 0), nn = V3(0, 0, 0)
    const bidx = bi(bone)
    for (let i = 0; i < p.count; i++) {
      v.set(p.getX(i), p.getY(i), p.getZ(i)).applyMatrix4(m)
      nn.set(n.getX(i), n.getY(i), n.getZ(i)).applyMatrix3(tmpN).normalize()
      pos.push(v.x, v.y, v.z); nor.push(nn.x, nn.y, nn.z)
      sIdx.push(bidx, 0, 0, 0); sWt.push(1, 0, 0, 0)
      part.push(o.part); reg.push(o.reg); flex.push(o.flex ? o.flex(p.getX(i), p.getY(i), p.getZ(i)) : 0)
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + vbase)
    else for (let i = 0; i < p.count; i++) idx.push(i + vbase)
    vbase += p.count
    geo.dispose()
  }
  const seg = (a, b, c) => detail >= 2 ? a : detail === 1 ? b : c
  const sph = (r, ws, hs) => new THREE.SphereGeometry(r, seg(ws, Math.max(6, (ws * 0.55) | 0), 5), seg(hs, Math.max(4, (hs * 0.55) | 0), 3))
  const box = (x, y, z) => new THREE.BoxGeometry(x, y, z)
  const cone = (r, h, s) => new THREE.ConeGeometry(r, h, seg(s, Math.max(4, s >> 1), 4))
  const cyl = (rt, rb, h, s) => new THREE.CylinderGeometry(rt, rb, h, seg(s, Math.max(5, s >> 1), 4))
  const tor = (r, t) => new THREE.TorusGeometry(r, t, seg(8, 5, 4), seg(24, 12, 7))
  const hc = headC.clone()
  const headTop = hc.y + headR * 0.95
  const hAt = { at: hc, bone: 'Head' }
  // ---- 兜
  const helmBase = (sx = 1.14, sy = 1.12, sz = 1.16, part_ = 1) => add(sph(headR / sc * 1, 20, 14), { ...hAt, pos: [0, 0.012, 0], scl: [sx, sy, sz], part: part_, reg: 1 })
  const visor = (part_, w = 0.8, h = 0.2) => { add(box(headR / sc * w * 2, headR / sc * h * 2, headR / sc * 0.55), { ...hAt, pos: [0, 0.01, headR / sc * 0.78], rot: [0.05, 0, 0], part: part_, reg: 2 }) }
  const hr = headR / sc
  // helm1: 視界スリットの全面兜 + あご
  helmBase(1.16, 1.14, 1.2, 1); visor(1, 0.74, 0.17)
  if (detail > 0) add(box(hr * 1.45, hr * 0.55, hr * 0.9), { ...hAt, pos: [0, -hr * 0.62, hr * 0.5], part: 1, reg: 1 })
  // helm2: 頭頂のフィン
  helmBase(1.15, 1.12, 1.18, 2); visor(2, 0.8, 0.2)
  add(cone(hr * 0.5, hr * 1.5, 4), { ...hAt, pos: [0, hr * 1.1, -hr * 0.1], rot: [-0.5, 0, 0], scl: [0.35, 1, 1.5], part: 2, reg: 1 })
  // helm3: 敵の角と赤い目
  helmBase(1.12, 1.16, 1.18, 3)
  add(box(hr * 1.5, hr * 0.14, hr * 0.5), { ...hAt, pos: [0, 0.015, hr * 0.92], part: 3, reg: 2 })
  for (const s of [-1, 1]) add(cone(hr * 0.26, hr * 1.5, 6), { ...hAt, pos: [s * hr * 0.78, hr * 0.78, 0], rot: [-0.25, 0, -s * 0.85], part: 3, reg: 5 })
  // helm4: 側面の翼
  helmBase(1.14, 1.12, 1.16, 4); visor(4, 0.78, 0.18)
  for (const s of [-1, 1]) { add(cone(hr * 0.2, hr * 2.0, 4), { ...hAt, pos: [s * hr * 1.0, hr * 0.28, -hr * 0.35], rot: [-1.2, 0, -s * 0.7], scl: [0.5, 1, 1.6], part: 4, reg: 6 }) }
  // heroHelm: 主人公だけの兜（丸い玉に見えないよう、縦長の殻に鶏冠と首当てを付ける）
  add(sph(hr, 20, 14), { ...hAt, pos: [0, hr * 0.06, -hr * 0.02], scl: [1.04, 1.16, 1.12], part: 23, reg: 8 })
  add(box(hr * 0.13, hr * 0.5, hr * 2.05), { ...hAt, pos: [0, hr * 1.08, -hr * 0.12], rot: [0.12, 0, 0], part: 23, reg: 6 })
  add(new THREE.CylinderGeometry(hr * 0.98, hr * 1.28, hr * 0.62, seg(16, 10, 6), 1, true, Math.PI * 0.5, Math.PI), { ...hAt, pos: [0, -hr * 0.62, -hr * 0.1], part: 23, reg: 1 })
  add(box(hr * 1.36, hr * 0.13, hr * 0.32), { ...hAt, pos: [0, hr * 0.1, hr * 0.94], rot: [0.06, 0, 0], part: 23, reg: 2 })
  add(box(hr * 0.17, hr * 0.62, hr * 0.26), { ...hAt, pos: [0, -hr * 0.28, hr * 1.0], part: 23, reg: 5 })
  for (const s of [-1, 1]) {
    add(box(hr * 0.3, hr * 0.85, hr * 0.9), { ...hAt, pos: [s * hr * 0.86, -hr * 0.28, hr * 0.45], rot: [0.1, -s * 0.35, s * 0.1], part: 23, reg: 8 })
    add(cone(hr * 0.16, hr * 1.25, 4), { ...hAt, pos: [s * hr * 1.0, hr * 0.42, -hr * 0.3], rot: [-1.25, 0, -s * 0.55], scl: [0.45, 1, 1.5], part: 23, reg: 6 })
  }
  // ---- 肩
  for (const s of [-1, 1]) {
    const b = s > 0 ? 'upperarm_l' : 'upperarm_r', ps = [s * 0.0, 0.07, 0]
    const cap = r => new THREE.SphereGeometry(r, seg(16, 9, 6), seg(6, 4, 3), 0, Math.PI * 2, 0, Math.PI * 0.42)
    add(cap(0.13), { bone: b, pos: [s * 0.03, 0.035, 0], rot: [0, 0, -s * 0.32], scl: [1.3, 0.75, 1.22], part: 5, reg: 8 })
    add(cap(0.125), { bone: b, pos: [s * 0.075, -0.015, 0], rot: [0, 0, -s * 0.62], scl: [1.2, 0.7, 1.15], part: 5, reg: 1 })
    add(tor(0.118, 0.012), { bone: b, pos: [s * 0.055, 0.038, 0], rot: [Math.PI / 2, 0, -s * 0.32], scl: [1.3, 1.22, 1], part: 5, reg: 6 })
    add(cap(0.13), { bone: b, pos: [s * 0.03, 0.04, 0], rot: [0, 0, -s * 0.3], scl: [1.35, 0.8, 1.25], part: 6, reg: 5 })
    add(cap(0.125), { bone: b, pos: [s * 0.08, -0.01, 0], rot: [0, 0, -s * 0.65], scl: [1.25, 0.75, 1.2], part: 6, reg: 5 })
    for (let k = 0; k < 3; k++) add(cone(0.032, 0.17, 5), { bone: b, pos: [s * (0.06 + k * 0.03), 0.13 + (k === 1 ? 0.03 : 0), (k - 1) * 0.07], rot: [(k - 1) * 0.35, 0, -s * (0.85 - k * 0.15)], part: 6, reg: 2 })
    add(box(0.2, 0.05, 0.19), { bone: b, pos: [s * 0.03, 0.095, 0], rot: [0, 0, -s * 0.3], part: 7, reg: 1 })
    add(box(0.17, 0.045, 0.16), { bone: b, pos: [s * 0.075, 0.065, 0], rot: [0, 0, -s * 0.6], part: 7, reg: 6 })
  }
  // ---- 胸
  const spine = P.spine_03.clone()
  add(sph(0.2, 18, 12), { bone: 'spine_03', pos: [0, -0.02, 0.07], scl: [1.2, 1.0, 0.7], part: 8, reg: 1 })
  add(cyl(0.05, 0.05, 0.02, 14), { bone: 'spine_03', pos: [0, 0.02, 0.185], rot: [Math.PI / 2, 0, 0], part: 8, reg: 2 })
  add(box(0.34, 0.07, 0.2), { bone: 'spine_03', pos: [0, 0.16, 0.0], part: 8, reg: 1 })
  add(cyl(0.085, 0.085, 0.03, 18), { bone: 'spine_03', pos: [0, 0.02, 0.19], rot: [Math.PI / 2, 0, 0], part: 9, reg: 2 })
  add(tor(0.105, 0.018), { bone: 'spine_03', pos: [0, 0.02, 0.2], part: 9, reg: 6 })
  add(sph(0.19, 16, 10), { bone: 'spine_03', pos: [0, -0.02, 0.06], scl: [1.18, 1.0, 0.72], part: 9, reg: 5 })
  add(sph(0.2, 16, 10), { bone: 'spine_03', pos: [0, -0.02, 0.07], scl: [1.2, 1.0, 0.72], part: 10, reg: 5 })
  for (let k = 0; k < 3; k++) add(box(0.3 - k * 0.04, 0.022, 0.05), { bone: 'spine_03', pos: [0, 0.09 - k * 0.075, 0.16], part: 10, reg: 2 })
  add(cone(0.05, 0.22, 5), { bone: 'spine_03', pos: [0, 0.22, 0.08], rot: [0.2, 0, 0], part: 10, reg: 5 })
  // ---- 腰
  add(box(0.34, 0.075, 0.23), { bone: 'pelvis', pos: [0, 0.07, 0.015], part: 11, reg: 6 })
  add(box(0.1, 0.19, 0.03), { bone: 'pelvis', pos: [0, -0.06, 0.125], rot: [0.05, 0, 0], part: 11, reg: 1 })
  add(box(0.12, 0.2, 0.03), { bone: 'pelvis', pos: [0, -0.06, -0.125], rot: [-0.05, 0, 0], part: 11, reg: 1 })
  for (const s of [-1, 1]) add(box(0.09, 0.17, 0.15), { bone: s > 0 ? 'thigh_l' : 'thigh_r', pos: [s * 0.05, -0.01, 0.01], rot: [0, 0, -s * 0.1], part: 11, reg: 1 })
  // ---- すね当て
  for (const s of [-1, 1]) {
    add(sph(0.065, 10, 8), { bone: s > 0 ? 'calf_l' : 'calf_r', pos: [0, 0.01, 0.045], scl: [1, 1.2, 0.9], part: 21, reg: 1 })
    add(box(0.085, 0.26, 0.05), { bone: s > 0 ? 'calf_l' : 'calf_r', pos: [0, -0.15, 0.06], part: 21, reg: 1 })
  }
  // ---- マント（胸の骨に固定、布のなびきは頂点シェーダ）
  const capeG = (w, h, wsg, hsg) => {
    const g = new THREE.PlaneGeometry(w, h, wsg, hsg); const p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), t = Math.max(0, (h / 2 - y) / h), fw = 0.56 + 0.44 * Math.pow(t, 0.65), xn = x / (w * 0.5)
      const nx = xn * fw, tail = (1 - Math.abs(xn)) * 0.07 * h * Math.pow(Math.max(0, t - 0.75) / 0.25, 1.5)
      const fold = (0.5 + 0.5 * Math.cos(xn * Math.PI * 3.2)) * 0.05 * (0.15 + 0.85 * t)
      p.setXYZ(i, nx * w * 0.5, y - tail, Math.pow(nx, 2) * 0.13 * (1 - 0.55 * t) - 0.03 - t * 0.05 - fold)
    }
    g.computeVertexNormals(); return g
  }
  const capeFlex = (w, h) => (x, y) => { const t = Math.max(0, Math.min(1, (h / 2 - y) / h)); const k = Math.round((Math.max(-1, Math.min(1, x / (w * 0.5))) * 0.5 + 0.5) * 20); return Math.min(0.999, t) + 2 * k }
  {
    const g = capeG(0.66, 1.08, seg(10, 6, 4), seg(18, 11, 8))
    add(g, { bone: 'spine_03', pos: [0, -0.5, -0.14], part: 12, reg: 7, flex: capeFlex(0.66, 1.08) })
    const g2 = capeG(0.8, 1.16, seg(14, 8, 4), seg(22, 13, 9))
    add(g2, { bone: 'spine_03', pos: [0, -0.555, -0.15], part: 13, reg: 7, flex: capeFlex(0.8, 1.16) })
    add(box(0.52, 0.035, 0.05), { bone: 'spine_03', pos: [0, 0.2, -0.13], part: 12, reg: 6 })
    add(box(0.62, 0.04, 0.06), { bone: 'spine_03', pos: [0, 0.2, -0.13], part: 13, reg: 6 })
  }
  // ---- エネルギーの翼 / ジェット
  for (const s of [-1, 1]) {
    for (let k = 0; k < 4; k++) add(cone(0.035, 0.75 - k * 0.1, 4), { bone: 'spine_03', pos: [s * (0.16 + k * 0.1), 0.13 - k * 0.07, -0.18], rot: [-0.4 - k * 0.1, 0, -s * (1.1 + k * 0.12)], scl: [1, 1, 0.35], part: 14, reg: 2 })
    add(cyl(0.05, 0.065, 0.22, 8), { bone: 'spine_03', pos: [s * 0.1, -0.05, -0.2], part: 22, reg: 5 })
    add(cone(0.05, 0.14, 8), { bone: 'spine_03', pos: [s * 0.1, -0.22, -0.2], rot: [Math.PI, 0, 0], part: 22, reg: 2 })
  }
  // ---- 武器（右手）。手の骨の向きに依存しないよう、世界の正準軸で置く
  // 手の骨は構え（T字）では腕の向き=横。実際の動き(idle/walk/run/atk)で刃が前上を向くよう、骨に対して -z 軸（やや上）へ倒して固定する
  const WQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.33, 0, 0))
  const wadd = (geo, o) => { const p = V3(...(o.pos || [0, 0, 0])).applyQuaternion(WQ); const q = WQ.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...(o.rot || [0, 0, 0])))); const e = new THREE.Euler().setFromQuaternion(q); add(geo, { ...o, pos: [p.x, p.y, p.z], rot: [e.x, e.y, e.z] }) }
  const hr_ = 'hand_r'
  wadd(box(0.04, 0.95, 0.012), { bone: hr_, pos: [0.0, 0.04, 0.02], rot: [0, 0, 0], part: 15, reg: 5 })
  wadd(box(0.012, 0.95, 0.036), { bone: hr_, pos: [0.0, 0.04, 0.02], part: 15, reg: 2 })
  wadd(box(0.17, 0.03, 0.04), { bone: hr_, pos: [0, -0.44, 0.02], part: 15, reg: 6 })
  wadd(cyl(0.035, 0.035, 0.7, 6), { bone: hr_, pos: [0, 0.15, 0.02], part: 16, reg: 5 })
  wadd(box(0.26, 0.2, 0.2), { bone: hr_, pos: [0, 0.55, 0.02], part: 16, reg: 1 })
  wadd(box(0.27, 0.05, 0.21), { bone: hr_, pos: [0, 0.55, 0.02], part: 16, reg: 2 })
  wadd(cyl(0.02, 0.02, 1.5, 6), { bone: hr_, pos: [0, 0.3, 0.02], part: 18, reg: 5 })
  wadd(sph(0.08, 12, 8), { bone: hr_, pos: [0, 1.1, 0.02], part: 18, reg: 2 })
  wadd(tor(0.1, 0.015), { bone: hr_, pos: [0, 1.1, 0.02], part: 18, reg: 6 })
  wadd(cyl(0.025, 0.025, 1.0, 6), { bone: hr_, pos: [0, 0.2, 0.02], part: 19, reg: 5 })
  wadd(box(0.3, 0.2, 0.025), { bone: hr_, pos: [0.14, 0.62, 0.02], rot: [0, 0, 0.15], part: 19, reg: 5 })
  wadd(box(0.04, 0.2, 0.03), { bone: hr_, pos: [0.3, 0.62, 0.02], part: 19, reg: 2 })
  wadd(cyl(0.02, 0.02, 1.6, 6), { bone: hr_, pos: [0, 0.3, 0.02], part: 20, reg: 5 })
  wadd(cone(0.05, 0.3, 4), { bone: hr_, pos: [0, 1.25, 0.02], part: 20, reg: 2 })
  // ---- 盾（左前腕）
  add(cyl(0.3, 0.3, 0.035, seg(24, 14, 8)), { bone: 'lowerarm_l', pos: [0.06, 0, 0.1], rot: [Math.PI / 2, 0, 0.2], scl: [0.75, 1, 1], part: 17, reg: 1 })
  add(cyl(0.12, 0.12, 0.045, seg(18, 10, 6)), { bone: 'lowerarm_l', pos: [0.06, 0, 0.115], rot: [Math.PI / 2, 0, 0.2], part: 17, reg: 2 })
  // ---- 体の法線を滑らかに保つ（そのまま）
  const out = {
    pos: new Float32Array(pos), nor: new Float32Array(nor), sIdx: new Uint16Array(sIdx), sWt: new Float32Array(sWt), idx: new Uint32Array(idx),
    part: new Float32Array(part), reg: new Float32Array(reg), flex: new Float32Array(flex), H, minY, sc, fwd, left, basis,
    count: vbase, pc: (() => { const c = {}; for (const x of part) c[x] = (c[x] || 0) + 1; return c })(),
  }
  return out
}

function toGeometry(d) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(d.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(d.nor, 3))
  g.setAttribute('skinIndex', new THREE.BufferAttribute(d.sIdx, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(d.sWt, 4))
  g.setAttribute('aPart', new THREE.BufferAttribute(d.part, 1)); g.setAttribute('aReg', new THREE.BufferAttribute(d.reg, 1)); g.setAttribute('aFlex', new THREE.BufferAttribute(d.flex, 1))
  g.setIndex(new THREE.BufferAttribute(d.idx, 1))
  return g
}

// ---------------------------------------------------------------- 焼き込み
function bake(body, d, clipsByName) {
  const mesh = body.mesh, skel = mesh.skeleton
  const mixer = new THREE.AnimationMixer(body.scene)
  const V = d.count
  // 先に総コマ数
  let F = 0; const info = {}
  for (const k of CLIP_NAMES) { const [an, n, loop] = CLIP_DEF[k]; info[k] = { start: F, len: n, loop, dur: clipsByName[an].duration }; F += n }
  const W = 1024, rows = Math.ceil(F * V / W)
  const dataP = new Uint16Array(W * rows * 4), dataN = new Uint16Array(W * rows * 4)
  const HF = THREE.DataUtils.toHalfFloat
  const scl = 1.8 / d.H
  const ang = Math.atan2(d.fwd.x, d.fwd.z), ca = Math.cos(-ang), sa = Math.sin(-ang)
  const bind = mesh.bindMatrix, bindInv = mesh.bindMatrixInverse
  const C = skel.bones.map(() => new THREE.Matrix4()), CA = skel.bones.map(() => new Float32Array(16)), tmp = new THREE.Matrix4()
  let feetY = null
  for (const k of CLIP_NAMES) {
    const [an] = CLIP_DEF[k], clip = clipsByName[an], inf = info[k]
    mixer.stopAllAction(); mixer.uncacheRoot(body.scene)
    const act = mixer.clipAction(clip, body.scene); act.play()
    for (let f = 0; f < inf.len; f++) {
      const t = inf.loop ? clip.duration * f / inf.len : clip.duration * f / Math.max(1, inf.len - 1)
      mixer.setTime(t)
      body.scene.updateMatrixWorld(true); skel.update()
      for (let i = 0; i < C.length; i++) { tmp.fromArray(skel.boneMatrices, i * 16); C[i].copy(bindInv).multiply(tmp).multiply(bind); C[i].toArray(CA[i]) }
      const frame = inf.start + f
      for (let v = 0; v < V; v++) {
        let px = 0, py = 0, pz = 0, nx = 0, ny = 0, nz = 0
        const x = d.pos[v * 3], y = d.pos[v * 3 + 1], z = d.pos[v * 3 + 2], ax = d.nor[v * 3], ay = d.nor[v * 3 + 1], az = d.nor[v * 3 + 2]
        for (let kk = 0; kk < 4; kk++) {
          const w = d.sWt[v * 4 + kk]; if (w <= 0) continue
          const e = CA[d.sIdx[v * 4 + kk]]
          px += w * (e[0] * x + e[4] * y + e[8] * z + e[12]); py += w * (e[1] * x + e[5] * y + e[9] * z + e[13]); pz += w * (e[2] * x + e[6] * y + e[10] * z + e[14])
          nx += w * (e[0] * ax + e[4] * ay + e[8] * az); ny += w * (e[1] * ax + e[5] * ay + e[9] * az); nz += w * (e[2] * ax + e[6] * ay + e[10] * az)
        }
        const nl = Math.hypot(nx, ny, nz) || 1
        if (feetY === null) feetY = d.minY
        let X = px * ca + pz * sa, Z = -px * sa + pz * ca
        let NX = nx / nl * ca + nz / nl * sa, NZ = -nx / nl * sa + nz / nl * ca
        const o = (frame * V + v) * 4
        dataP[o] = HF(X * scl); dataP[o + 1] = HF((py - feetY) * scl); dataP[o + 2] = HF(Z * scl); dataP[o + 3] = HF(1)
        dataN[o] = HF(NX); dataN[o + 1] = HF(ny / nl); dataN[o + 2] = HF(NZ); dataN[o + 3] = HF(1)
      }
    }
  }
  mixer.stopAllAction()
  const mk = data => { const t = new THREE.DataTexture(data, W, rows, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return t }
  return { texP: mk(dataP), texN: mk(dataN), W, V, F, clips: info, ang, scl }
}

// ---------------------------------------------------------------- 材質（VAT 版と Skinned 版で共通の塗り）
const GLSL_COMMON_V = `
attribute float aPart; attribute float aReg; attribute float aFlex;
varying vec3 vC1; varying vec3 vC2; varying vec3 vC3; varying float vReg; varying float vWy; varying float vRim; varying float vFl; varying float vWv;
`
const GLSL_COMMON_F = `
varying vec3 vC1; varying vec3 vC2; varying vec3 vC3; varying float vReg; varying float vWy; varying float vRim; varying float vFl; varying float vWv;
uniform float uMood;
`
export function heroMaterial({ vat = false, tex = null, uniforms = {} } = {}) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.4, side: THREE.DoubleSide })
  const U = {
    uC1: { value: new THREE.Color(0x203a8a) }, uC2: { value: new THREE.Color(0xc9d3e0) }, uC3: { value: new THREE.Color(0x66ddff) }, uFlags: { value: 0 }, uTime: { value: 0 }, uMotion: { value: 0 }, uScale: { value: new THREE.Vector3(1, 1, 1) },
    uMood: { value: 0 }, uRim: { value: 0.5 }, uRimK: { value: 0.5 }, uFwd: { value: new THREE.Vector3(0, 0, 1) }, uLeft: { value: new THREE.Vector3(1, 0, 0) }, uSc: { value: 1 },
    uVatP: { value: tex ? tex.texP : null }, uVatN: { value: tex ? tex.texN : null }, uVatW: { value: tex ? tex.W : 1 }, uVatV: { value: tex ? tex.V : 1 },
    ...uniforms,
  }
  m.userData.U = U
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U)
    let vs = sh.vertexShader, fs = sh.fragmentShader
    const head = vat ? `
      attribute vec4 iPos; attribute vec4 iScl; attribute vec4 iAnim; attribute vec4 iC1; attribute vec4 iC2; attribute vec4 iC3;
      uniform sampler2D uVatP; uniform sampler2D uVatN; uniform float uVatW; uniform float uVatV; uniform float uTime;
      vec3 vatP(float fr, float vid){ float idx = fr*uVatV + vid; return texelFetch(uVatP, ivec2(int(mod(idx,uVatW)), int(floor(idx/uVatW))), 0).xyz; }
      vec3 vatN(float fr, float vid){ float idx = fr*uVatV + vid; return texelFetch(uVatN, ivec2(int(mod(idx,uVatW)), int(floor(idx/uVatW))), 0).xyz; }
    ` : `uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3; uniform float uRimK; uniform float uFlags; uniform float uTime; uniform float uMotion; uniform vec3 uScale; uniform vec3 uFwd; uniform vec3 uLeft; uniform float uSc;`
    vs = vs.replace('#include <common>', '#include <common>\n' + GLSL_COMMON_V + head + `
    `)
    if (vat) {
      vs = vs.replace('#include <beginnormal_vertex>', `
        float fcur = iAnim.z, flen = iAnim.y;
        float fa = floor(fcur), fr = fcur - fa;
        float f0 = iAnim.x + mod(fa, flen), f1 = iAnim.x + mod(fa + 1., flen);
        float vid = float(gl_VertexID);
        vec3 nA = vatN(f0, vid), nB = vatN(f1, vid);
        vec3 objectNormal = normalize(mix(nA, nB, fr));
        float cyN = cos(iPos.w), syN = sin(iPos.w);
        objectNormal = vec3(cyN*objectNormal.x + syN*objectNormal.z, objectNormal.y, -syN*objectNormal.x + cyN*objectNormal.z);
      `)
      vs = vs.replace('#include <begin_vertex>', `
        vec3 pA = vatP(f0, vid), pB = vatP(f1, vid);
        vec3 pp = mix(pA, pB, fr);
        float partVis = (aPart < .5) ? 1. : step(.5, mod(floor(iScl.w / exp2(aPart - 1.) + .001), 2.));
        float mot = iC1.w;
        float tt = uTime * (3.0 + 4.0*mot) + iPos.x * .37 + iPos.z * .23;
        float fk = floor(aFlex * .5 + .001); float fT = aFlex - 2. * fk; float xs = fk / 10. - 1.;
        float ph = tt * 1.25 - fT * 5.5 + xs * 2.2;
        pp.z -= fT * fT * (0.08 + 0.36*mot) + (sin(ph) * .5 + .5) * .075 * fT * (0.5 + mot * 1.3) + sin(ph * 1.9 + xs * 3.) * .03 * fT * (0.3 + mot);
        pp.x += sin(tt * .8 + fT * 4.5) * .045 * fT * (0.3 + mot) + xs * fT * .05 * (0.3 + mot);
        pp.y += fT * fT * 0.09 * mot;
        pp *= iScl.xyz;
        float pc = cos(iAnim.w), ps = sin(iAnim.w);
        float py0 = pp.y - 0.95*iScl.y;
        pp.y = py0 * pc - pp.z * ps + 0.95*iScl.y; pp.z = py0 * ps + pp.z * pc;
        float cy = cos(iPos.w), sy = sin(iPos.w);
        pp = vec3(cy*pp.x + sy*pp.z, pp.y, -sy*pp.x + cy*pp.z);
        vec3 transformed = pp * partVis + iPos.xyz;
        vC1 = iC1.rgb; vC2 = iC2.rgb; vC3 = iC3.rgb; vReg = aReg; vWy = pp.y / iScl.y; vRim = iC3.w; vFl = fT; vWv = sin(ph) * .5 + sin(xs * 9. + fT * 2.5 + tt * .35) * .6;
      `)
    } else {
      vs = vs.replace('#include <begin_vertex>', `
        vec3 transformed = vec3(position);
        float partVis_ = (aPart < .5) ? 1. : step(.5, mod(floor(uFlags / exp2(aPart - 1.) + .001), 2.));
        float tt = uTime * (3.0 + 4.0*uMotion);
        float fk = floor(aFlex * .5 + .001); float fT = aFlex - 2. * fk; float xs = fk / 10. - 1.;
        float ph = tt * 1.25 - fT * 5.5 + xs * 2.2;
        transformed -= uFwd * (fT * fT * (0.08 + 0.36*uMotion) + (sin(ph) * .5 + .5) * .075 * fT * (0.5 + uMotion * 1.3) + sin(ph * 1.9 + xs * 3.) * .03 * fT * (0.3 + uMotion)) * uSc;
        transformed += uLeft * (sin(tt * .8 + fT * 4.5) * .04 * fT * (0.3 + uMotion) + xs * fT * .05 * (0.3 + uMotion)) * uSc;
        vC1 = uC1; vC2 = uC2; vC3 = uC3; vReg = aReg; vWy = position.y; vRim = uRimK; vFl = fT; vWv = sin(ph) * .5 + sin(xs * 9. + fT * 2.5 + tt * .35) * .6;
      `)
      vs = vs.replace('#include <skinning_vertex>', `#include <skinning_vertex>\n if (partVis_ < .5) transformed = vec3(0.0);`)
    }
    fs = fs.replace('#include <common>', '#include <common>\n' + GLSL_COMMON_F)
    fs = fs.replace('vec4 diffuseColor = vec4( diffuse, opacity );', `
      float rg = floor(vReg + .5);
      vec3 base = vC1; float rgh = .6, met = .22, glow = 0.; vec3 glowC = vec3(0.);
      if (rg > .5 && rg < 1.5) { base = vC2 * .92; rgh = .3; met = .94; }
      else if (rg > 1.5 && rg < 2.5) { base = vC3 * .35; glow = 1.; rgh = .4; met = 0.; }
      else if (rg > 2.5 && rg < 3.5) { base = mix(vC1, vC2, .18) * .9; rgh = .8; met = 0.; }
      else if (rg > 3.5 && rg < 4.5) { base = vec3(.78,.58,.48); rgh = .6; met = 0.; }
      else if (rg > 4.5 && rg < 5.5) { base = vec3(.07,.075,.09); rgh = .45; met = .7; }
      else if (rg > 5.5 && rg < 6.5) { base = vec3(1.0,.78,.36); rgh = .28; met = 1.; }
      else if (rg > 7.5) { base = vC1 * 1.15 + .02; rgh = .3; met = .55; }
      else if (rg > 6.5 && rg < 7.5) {
        // マント: 味方は暖色（深い赤・橙・象牙）、敵は黒紫。先に行くほど縁取りが明るい
        rgh = .72; met = 0.;
        if (vC3.g > .2) { base = mix(vec3(.62,.04,.05), vec3(.95,.34,.05), pow(fract(vC1.g*13.7+vC1.b*5.3), 2.2)); if (vC1.b > .15 && vC1.r < .05) base = vec3(.66,.03,.07); if (vC1.r > .6) base = vec3(.82,.42,.1); base = mix(base, base * vec3(.45,.3,.3), smoothstep(.9,1.,vFl)); }
        else { base = mix(vC1, vec3(.13,.02,.09), .55); base = mix(base, vec3(.5,.06,.25), smoothstep(.96,.995,vFl)); }
        base *= (0.78 + .4 * vWv * smoothstep(.04,.4,vFl)) * mix(.6, 1., smoothstep(0.,.35,vFl)); glowC = base * .14;
      }
      if (rg < 6.5) base *= mix(.62, 1.0, smoothstep(-.1, .6, vWy));
      vec4 diffuseColor = vec4( base, opacity );
    `)
    fs = fs.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = rgh;')
    fs = fs.replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor = met;')
    fs = fs.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += vC3 * glow * 2.6 + glowC;
      { vec3 vd = normalize(vViewPosition); float fr_ = pow(1.0 - clamp(dot(normalize(normal), vd), 0., 1.), 2.6); totalEmissiveRadiance += vC3 * fr_ * max(0., 0.28 + 0.5*vRim) * (0.45 + 0.7*uMood) * (rg < .5 ? .45 : 1.); }`)
    sh.vertexShader = vs; sh.fragmentShader = fs
  }
  m.customProgramCacheKey = () => 'hero' + (vat ? 'V' : 'S')
  return m
}

// ---------------------------------------------------------------- 読み込み
export async function loadRig(onProg = () => {}) {
  const files = ['body_mid', 'body_lo', 'body_lo2', 'anim']
  let done = 0
  const gl = {}
  await Promise.all(files.map(async f => { gl[f] = await load(`assets/${f}.glb`); onProg(++done / (files.length + 1)) }))
  const clipsByName = {}
  for (const c of gl.anim.animations) clipsByName[c.name] = c
  const pick = k => { let mesh = null; gl[k].scene.traverse(o => { if (o.isSkinnedMesh) mesh = o }); return { scene: gl[k].scene, mesh } }
  const bodies = { mid: pick('body_mid'), lo: pick('body_lo'), lo2: pick('body_lo2') }
  const out = { clips: clipsByName, bodies, vat: {}, geo: {} }
  for (const k of ['lo', 'lo2']) {
    const d = buildData(bodies[k], k === 'lo' ? 1 : 0)
    out.vat[k] = bake(bodies[k], d, clipsByName)
    out.geo[k] = d
    await new Promise(r => setTimeout(r, 0))
  }
  // 主役用 SkinnedMesh の元データ
  const dm = buildData(bodies.mid, 2)
  out.skinData = dm
  onProg(1)
  return out
}

// ---------------------------------------------------------------- 数千体を出す入れ物
export function makeCrowd(rig, lod, capacity, opts = {}) {
  const d = rig.geo[lod], tex = rig.vat[lod]
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(d.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(d.nor, 3))
  g.setAttribute('aPart', new THREE.BufferAttribute(d.part, 1)); g.setAttribute('aReg', new THREE.BufferAttribute(d.reg, 1)); g.setAttribute('aFlex', new THREE.BufferAttribute(d.flex, 1))
  g.setIndex(new THREE.BufferAttribute(d.idx, 1))
  const mk = n => { const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4); a.setUsage(THREE.DynamicDrawUsage); return a }
  const A = { iPos: mk(), iScl: mk(), iAnim: mk(), iC1: mk(), iC2: mk(), iC3: mk() }
  for (const k in A) g.setAttribute(k, A[k])
  g.instanceCount = 0
  const mat = heroMaterial({ vat: true, tex })
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false
  const info = tex.clips
  return {
    mesh, A, mat, info, cap: capacity, n: 0, tex,
    begin() { this.n = 0 },
    // x,y,z,yaw / スケール3 + 表示ビット / 動き名・コマ位置・ピッチ / 色
    push(x, y, z, yaw, sx, sy, sz, flags, clip, ft, pitch, c1, c2, c3, motion, fade, rim) {
      const i = this.n; if (i >= capacity) return false
      const ci = info[clip]
      A.iPos.array.set([x, y, z, yaw], i * 4); A.iScl.array.set([sx, sy, sz, flags], i * 4)
      A.iAnim.array.set([ci.start, ci.len, ft, pitch], i * 4)
      A.iC1.array.set([c1.r, c1.g, c1.b, motion], i * 4); A.iC2.array.set([c2.r, c2.g, c2.b, fade], i * 4); A.iC3.array.set([c3.r, c3.g, c3.b, rim], i * 4)
      this.n++; return true
    },
    end() { g.instanceCount = this.n; for (const k in A) { A[k].clearUpdateRanges && A[k].clearUpdateRanges(); A[k].addUpdateRange(0, this.n * 4); A[k].needsUpdate = true } },
  }
}

// ---------------------------------------------------------------- 近くの主役: SkinnedMesh + AnimationMixer
import { clone as skClone } from 'three/addons/utils/SkeletonUtils.js'
export function makeStar(rig, o = {}) {
  const d = rig.skinData
  if (!rig._skGeo) rig._skGeo = toGeometry(d)
  const sc = skClone(rig.bodies.mid.scene)
  let sm = null; sc.traverse(x => { if (x.isSkinnedMesh) sm = x })
  const mat = heroMaterial({ vat: false }), U = mat.userData.U
  U.uC1.value.set(o.c1 ?? 0x203a8a); U.uC2.value.set(o.c2 ?? 0xc9d3e0); U.uC3.value.set(o.c3 ?? 0x66ddff); U.uFlags.value = o.flags ?? 0
  U.uFwd.value.copy(d.fwd); U.uLeft.value.copy(d.left); U.uSc.value = d.sc
  sm.geometry = rig._skGeo; sm.material = mat; sm.frustumCulled = false; sm.castShadow = true
  const scl = 1.8 / d.H
  const wrap = new THREE.Group(); wrap.add(sc); sc.scale.setScalar(scl); sc.position.y = -d.minY * scl; sc.rotation.y = -Math.atan2(d.fwd.x, d.fwd.z)
  const root = new THREE.Group(); root.add(wrap)
  const mixer = new THREE.AnimationMixer(sc)
  const acts = {}
  const api = {
    root, mesh: sm, mat, U, mixer, acts, cur: null,
    play(name, fade = 0.15, speed = 1, once = false) {
      const [an, , loop] = CLIP_DEF[name] || STAR_CLIPS[name] || CLIP_DEF.idle
      const a = acts[name] || (acts[name] = mixer.clipAction(rig.clips[an], sc))
      a.setLoop(once || !loop ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = true; a.timeScale = speed
      if (api.cur === a) return a
      a.reset(); a.enabled = true; a.setEffectiveWeight(1); a.play()
      if (api.cur) api.cur.crossFadeTo(a, fade, false)
      api.cur = a; api.name = name; return a
    },
    update(dt, t) { mixer.update(dt); U.uTime.value = t },
  }
  return api
}
