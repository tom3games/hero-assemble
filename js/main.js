import * as THREE from 'three'
import { loadRig, makeCrowd, makeStar, flagsOf, PART } from './rig.js?v=3'
import { createWorld, groundY } from './world.js?v=4'
import { Sim, buildHeightCache, gy, buildFriendly, buildEnemy, layoutFriendly, planSpawns, battleOver, verdict, SHIP } from './sim.js?v=4'
import { createPost } from './post.js?v=3'
import { createMagic } from './magic.js?v=1'
import { Mic, analyse, rosterOf, framesFromTouch, CFG as VCFG, levelOf } from './voice.js?v=6'

const $ = id => document.getElementById(id)
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const lerp = (a, b, t) => a + (b - a) * t
const ease = t => t * t * (3 - 2 * t)
const easeIn = t => t * t * t
const easeOut = t => 1 - Math.pow(1 - t, 3)
const qs = new URLSearchParams(location.search)
const mobile = qs.has('mobile') ? qs.get('mobile') === '1' : /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (matchMedia('(pointer:coarse)').matches && innerWidth < 900)
const Q = { cap: mobile ? 800 : 1800, capE: mobile ? 1100 : 2600, nearCap: mobile ? 140 : 380, near2: mobile ? 30 * 30 : 42 * 42 }
const L = () => window.I18N[lang]
let lang = (qs.get('lang') || localStorage.getItem('ha_lang') || (/^ja/i.test(navigator.language) ? 'ja' : /^ko/i.test(navigator.language) ? 'ko' : 'en'))
if (!window.I18N[lang]) lang = 'en'

// ------------------------------------------------------------------ 描画の土台
const canvas = $('c')
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: 'high-performance', alpha: false })
let dpr = Math.min(devicePixelRatio || 1, mobile ? 1.5 : 2); const dprMax = dpr
renderer.setPixelRatio(dpr)
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05
renderer.shadowMap.enabled = !mobile; renderer.shadowMap.type = THREE.PCFShadowMap
renderer.info.autoReset = false
const post = createPost(renderer, { mobile }); post.enabled = qs.get('post') !== '0'
const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(55, 1, 0.3, 3200)
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); post.resize() }
addEventListener('resize', resize); resize()

// ------------------------------------------------------------------ 状態
const S = { phase: 'loading', pt: 0, t: 0, ts: 1, paused: false, silentMode: false, level: 0, lvS: 0, roster: null, F: null, result: null, shake: 0, interest: new THREE.Vector3(), interestW: 0, cuts: 0, shotT: 0, shot: 0, muted: false, firstRun: true, battleFocus: new THREE.Vector3(0, 0, 0), spawnFxN: 0, count: 0, listenEnded: false, soundN: {} }
let rig, W, MG, sim, crowdNear, crowdFar, hero = null, enemyInfo = null, friendInfo = null
const stars = []
const camPos = new THREE.Vector3(0, 3, 60), camLook = new THREE.Vector3(0, 2, 0); let camFov = 55
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3()

// ------------------------------------------------------------------ 色と姿
const C = x => new THREE.Color(x)
const PAL = {
  A: [C(0x1b3a8a), C(0xd9e0ea), C(0x66e0ff)], B: [C(0xe6ebf3), C(0x2f62d0), C(0x8ae8ff)], Cc: [C(0x17402f), C(0xc9a85c), C(0xb6ffcf)], D: [C(0x8e2c2c), C(0xcfd6e2), C(0xffc890)],
  E: [C(0x1a1c24), C(0xc59d44), C(0xffe08a)], F: [C(0x147a86), C(0xeef3f8), C(0x7affff)], G: [C(0x3a2a7a), C(0xb9bfd0), C(0xb99cff)],
  gold: [C(0xe4d6a8), C(0xdcae48), C(0xfff0b0)],
}
const EPAL = [[C(0x2a1535), C(0x2c2c36), C(0xff2e4e)], [C(0x1a1118), C(0x3a2a14), C(0xff4a2e)], [C(0x4a0f1a), C(0x24242c), C(0xc040ff)], [C(0x211628), C(0x38303a), C(0xff2e8a)]]
const FPAL_BY = { soldier: ['A', 'B', 'F', 'D'], speed: ['F', 'B', 'D'], heavy: ['Cc', 'E', 'A'], flyer: ['B', 'F', 'A'], energy: ['F', 'G', 'B'], giant: ['Cc', 'E', 'D'], ranged: ['G', 'A', 'Cc'], legend: ['gold', 'E', 'gold'] }
const pick = (arr, i) => arr[i % arr.length]
function dress(u) {
  const i = u.id, P = PART
  let f = [P.belt], pal
  if (u.team === 0) {
    pal = PAL[pick(FPAL_BY[u.type], i * 7 + (u.isHero ? 0 : 1))]
    switch (u.type) {
      case 'soldier': f.push(pick([P.helm1, P.helm2, P.helm4], i), pick([P.sh1, P.sh3, P.sh1], i >> 1), i % 5 === 0 ? P.ch2 : P.ch1, P.greave); if (i % 3) f.push(P.cape); f.push(pick([P.sword, P.shield, P.sword, 0], i >> 2)); break
      case 'speed': f.push(P.helm4, P.sh3, P.ch2, P.cape); if (i % 2) f.push(P.greave); break
      case 'heavy': f.push(P.helm1, P.sh2, P.ch1, P.greave, pick([P.hammer, P.shield], i)); break
      case 'flyer': f.push(pick([P.helm4, P.helm2], i), P.sh3, P.ch2, P.wings, P.jet); break
      case 'energy': f.push(P.helm2, P.sh1, P.ch2, P.staff, P.cape); break
      case 'giant': f.push(P.helm1, P.sh2, P.ch1, P.hammer, P.greave); break
      case 'ranged': f.push(pick([P.helm1, P.helm4], i), P.sh3, P.ch1, P.staff); break
      case 'legend': f.push(pick([P.helm2, P.helm4], i), pick([P.sh2, P.sh1], i >> 1), P.ch2, P.capeL, P.greave, pick([P.sword, P.staff], i)); break
    }
    if (u.isHero) { pal = PAL.A; f = [P.belt, P.heroHelm, P.sh1, P.ch2, P.capeL, P.sword, P.greave] }
  } else {
    pal = EPAL[i % EPAL.length]
    switch (u.type) {
      case 'grunt': f.push(P.helm3, pick([P.sh2, P.sh3], i), P.ch3, pick([P.axe, P.spear, P.axe, P.sword], i >> 1)); if (i % 4 === 0) f.push(P.cape); break
      case 'brute': f.push(P.helm3, P.sh2, P.ch3, P.greave, P.hammer); break
      case 'titan': f.push(P.helm3, P.sh2, P.ch3, P.greave, P.axe, P.capeL); break
      case 'wing': f.push(P.helm3, P.sh3, P.ch3, P.wings, P.jet); break
      case 'commander': f = [P.belt, P.helm3, P.sh2, P.ch3, P.capeL, P.axe, P.greave]; pal = [C(0x150d1c), C(0x3a3440), C(0xc23cff)]; break
    }
  }
  u.flags = flagsOf(...f.filter(Boolean)); u.pal = pal
  if (!u.isHero && !u.isCommander) { const j = ((i * 2654435761) >>> 0) / 4294967296; u.sx *= 0.94 + j * 0.12; u.sz *= 0.94 + j * 0.12; u.sy *= 0.94 + ((j * 7) % 1) * 0.12 }
}

// ------------------------------------------------------------------ 音
const SND = window.CFG_GAME.snd
function P(name, vol = 1, rate = 1, minGap = 0.03, o = {}) {
  const now = performance.now(), k = S.soundN
  if (!window.Snd || (k[name] && now - k[name] < minGap * 1000)) return
  k[name] = now; return Snd.play(name, { vol, rate, ...o })
}
function hush(on) { if (!Snd.ctx || !Snd.master) return; S.hushed = on; Snd.master.gain.cancelScheduledValues(Snd.ctx.currentTime); Snd.master.gain.setTargetAtTime(on || S.muted ? 0 : 0.9, Snd.ctx.currentTime, 0.015) }
function setMuted(m) { S.muted = m; Snd.setMute && Snd.setMute(m); document.getElementById('muteWave').style.opacity = m ? 0 : 1; try { localStorage.setItem('ha_mute', m ? '1' : '') } catch (e) {} }

// ------------------------------------------------------------------ 文字
function applyLang() {
  const t = L(); document.documentElement.lang = lang
  $('tJa').textContent = lang === 'en' ? t.sub : t.sub
  $('tTag').textContent = t.tag
  $('tMic').textContent = t.mic; $('bSilent').textContent = t.silent; $('priv').textContent = t.priv
  $('bLang').textContent = lang.toUpperCase()
  $('kH').textContent = t.heroes; $('kE').textContent = t.enemy
  $('bAgain').textContent = t.again
  $('prompt').textContent = S.silentMode ? t.hold : t.prompt; $('hint').textContent = S.silentMode ? t.holdHint : ''
  $('errSilent').textContent = t.silent; $('errRetry').textContent = t.retry
  $('calm').textContent = t.calm
  document.title = lang === 'ja' ? 'ヒーロー、アッセンブル！｜声でヒーローを集めて大軍と戦う3Dゲーム' : lang === 'ko' ? '히어로, 어셈블! | 목소리로 히어로를 모아 싸우는 3D 게임' : 'HEROES, ASSEMBLE! | Gather heroes with your voice (3D battle game)'
  if (S.result) fillResult()
}
$('bLang').onclick = () => { lang = lang === 'ja' ? 'en' : lang === 'en' ? 'ko' : 'ja'; try { localStorage.setItem('ha_lang', lang) } catch (e) {} applyLang() }
$('bMute').onclick = () => setMuted(!S.muted)
function show(id, on = true) { $(id).hidden = !on }
function setCap(txt) { const c = $('cap'); if (!txt) { c.classList.remove('on'); return } c.textContent = txt; c.classList.add('on') }

// ------------------------------------------------------------------ 兵の描画
const NUM = { f: 0 }
const tmpM = new THREE.Matrix4(), pv = new THREE.Matrix4()
function clipInfo(name) { return crowdNear.info[name] }
const FPS = {}
function fpsOf(name) { if (FPS[name]) return FPS[name]; const ci = clipInfo(name), v = ci.len / ci.dur; FPS[name] = v; return v }
function pushUnit(u, crowd, dist) {
  const ci = crowd.info[u.clip] || crowd.info.idle
  let ft = u.ft
  if (!ci.loop) ft = Math.min(ft, ci.len - 1.001)
  let y = u.y, sx = u.sx, sy = u.sy, sz = u.sz
  if (u.kind === 'ground' && u.appear < 1) y -= (1 - ease(u.appear)) * 2.6 * u.sy
  if (u.kind === 'portal' && u.appear < 1) { const k = 0.2 + 0.8 * easeOut(u.appear); sx *= k; sy *= k; sz *= k }
  if (u.st === 5 && u.deadT > 3.5) { y -= (u.deadT - 3.5) * 0.45 }
  if (u.bump > 0) y += Math.sin(u.bump / 0.4 * Math.PI) * 0.8
  const c = u.pal, rim = u.hitFlash > 0 ? 2.2 : u.rim
  crowd.push(u.x, y, u.z, u.yaw, sx, sy, sz, u.flags, u.clip, ft, u.pitch, c[0], c[1], c[2], u.motion, 1, rim)
}
function updateUnitAnim(u, dt) {
  const name = u.clip, ci = crowdNear.info[name]; if (!ci) return
  u.ft += dt * fpsOf(name) * u.sp * (u.team === 1 && u.st === 3 ? 1.15 : 1)
  if (u.hitFlash > 0) u.hitFlash -= dt
  if (u.appear < 1) u.appear = Math.min(1, u.appear + dt / (u.kind === 'ground' ? 0.7 : u.kind === 'portal' ? 0.45 : 0.01))
}
function renderCrowd(dt) {
  pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  const e = pv.elements
  crowdNear.begin(); crowdFar.begin()
  const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z
  let nn = 0
  for (const u of sim.units) {
    if (u.st === 0 || u.st === 6) continue
    if (u.star) { continue }
    // 視界の外は出さない
    const x = u.x, y = u.y + 1.2 * u.sy, z = u.z
    const w = e[3] * x + e[7] * y + e[11] * z + e[15]
    const r = 3 * u.sy + 2
    if (w < -r) continue
    const px = e[0] * x + e[4] * y + e[8] * z + e[12], py = e[1] * x + e[5] * y + e[9] * z + e[13]
    if (w > 0 && (Math.abs(px) > w * 1.25 + r * 2 || Math.abs(py) > w * 1.35 + r * 2)) continue
    const dx = x - cx, dy = y - cy, dz = z - cz, d2 = dx * dx + dy * dy + dz * dz
    if (d2 < Q.near2 * (u.sx > 1.8 ? 3 : 1) && nn < Q.nearCap) { nn++; pushUnit(u, crowdNear, d2) } else pushUnit(u, crowdFar, d2)
  }
  crowdNear.end(); crowdFar.end()
  S.nearN = crowdNear.n; S.farN = crowdFar.n
}

// ------------------------------------------------------------------ 主役（SkinnedMesh）
function giveStar(u) {
  if (u.star || stars.length >= 11) return
  const st = makeStar(rig, { flags: u.flags, c1: u.pal[0], c2: u.pal[1], c3: u.pal[2] })
  st.U.uMood.value = 0.6; st.U.uRimK.value = u.isCommander ? -0.5 : u.isHero ? 0.0 : 0.5
  st.root.visible = false; scene.add(st.root); u.star = st; stars.push(st); st.u = u
  st.play(u.clip === 'land' ? 'land' : u.clip, 0.01)
}
function updateStar(st, dt, t) {
  const u = st.u
  const show = u.st !== 0 && u.st !== 6
  st.root.visible = show
  if (!show) return
  let y = u.y, k = 1
  if (u.kind === 'ground' && u.appear < 1) y -= (1 - ease(u.appear)) * 2.6 * u.sy
  if (u.kind === 'portal' && u.appear < 1) k = 0.2 + 0.8 * easeOut(u.appear)
  st.root.position.set(u.x, y, u.z); st.root.rotation.set(u.pitch, u.yaw, 0, 'YXZ'); st.root.scale.set(u.sx * k, u.sy * k, u.sz * k)
  const once = u.clip === 'death' || u.clip === 'land' || u.clip === 'hit' || u.clip === 'knock'
  if (st.name !== u.clip || st.once !== once) { st.play(u.clip, u.clip === 'knock' ? 0.06 : 0.14, u.sp, once); st.once = once }
  else if (st.cur) st.cur.timeScale = u.sp * (st.cur.loop === THREE.LoopOnce ? 1 : 1)
  st.U.uMotion.value = Math.min(1.6, u.motion + Math.max(0, W.wind - 0.5) * 0.28); st.U.uMood.value = (u.starMood ?? 0.6) + (u.hitFlash > 0 ? 1.5 : 0)
  st.update(dt, t)
}

// ------------------------------------------------------------------ 登場の演出
const later = []
function after(sec, fn) { later.push({ t: S.t + sec, fn }) }
function addShake(a) { S.shake = Math.max(S.shake, a) }
function spawnFx(ev) {
  const ids = ev.ids, n = Math.min(ids.length, ev.big ? 16 : 1)
  const tempo = clamp(1 + S.spawnFxN * 0.04, 1, 1.7)
  S.spawnFxN++
  const baseX = ev.x, baseZ = ev.z
  for (let i = 0; i < n; i++) {
    const u = sim.units[ids[i]], x = ev.big ? u.tx + (W.rnd() - 0.5) * 10 : u.tx, z = ev.big ? u.tz + (W.rnd() - 0.5) * 10 : u.tz, y = gy(x, z)
    const col = u.type === 'legend' ? 0xffe08a : u.type === 'energy' ? 0x9af0ff : 0xbfe9ff
    switch (ev.kind) {
      case 'drop':
        W.pillar(x, z, col, 160, 0.9, 0.35, 0)
        after(0.22, () => { W.ring(x, z, 9 + 4 * u.sx, 0xcfeeff, 0.6); W.puff(x, y, z, 7, 5, 6); W.sparks(x, y + 0.4, z, 12); W.flare(x, y + 1, z, 12, [0.8, 0.95, 1], 0.3); if (ev.big) addShake(0.12); else addShake(0.45 + 0.1 * u.sx); P('hit', 0.9, tempo, 0.025); P('kick', 0.7, tempo * 0.95, 0.05); P('stone', 0.5, 1, 0.05) })
        P('whoosh', 0.35, 1.3 + tempo * 0.2, 0.08)
        break
      case 'lightning':
        after(0, () => { W.bolt(x, z, 0.32); W.ring(x, z, 14, 0xe6f4ff, 0.55); W.puff(x, y, z, 6, 5, 7); W.sparks(x, y + 0.5, z, 16, [0.8, 0.9, 1], 12); addShake(0.5); P('thunder', 0.9, 1.1 + 0.1 * (i % 3), 0.12); P('hit', 0.9, tempo * 1.1, 0.025); P('kick', 0.6, 1.1, 0.05) })
        break
      case 'portal':
        { const ph = new THREE.Vector3(x, y + 1.7 * u.sy, z + 1.4); W.portal(ph.x, ph.y, ph.z, 2.4 * u.sy, 0xb27cff, 1.0, 0); after(0.5, () => { W.ring(x, z, 8, 0xd2b0ff, 0.5); W.sparks(x, y + 1, z, 14, [0.8, 0.6, 1], 8); W.flare(x, y + 1.6, z, 10, [0.8, 0.6, 1], 0.3); addShake(0.28); P('hit', 0.8, tempo * 0.9, 0.025); P('swish', 0.8, 1, 0.03) }); P('whoosh', 0.3, 0.9, 0.1) }
        break
      case 'ground':
        W.crack(x, z, 5 + 2.5 * u.sx, 0xffc66a, 2.4)
        after(0.18, () => { W.puff(x, y, z, 9, 6 + u.sx, 5); W.sparks(x, y + 0.3, z, 10, [1, 0.7, 0.3], 8, 0.6); W.ring(x, z, 8 + 4 * u.sx, 0xffd99a, 0.7); addShake(0.55 + 0.2 * u.sx); P('boom', 0.8, 0.9, 0.1); P('stone', 0.9, 0.8, 0.05); P('sub', 0.7, 1, 0.3) })
        break
      case 'pillar':
        W.pillar(x, z, 0xffdf90, 300, 3.8, 1.5, 0); W.crack(x, z, 9, 0xffe49a, 2.4)
        after(0.12, () => { W.ring(x, z, 20, 0xffe9b0, 0.9); W.ring(x, z, 11, 0xffffff, 0.55); W.puff(x, y, z, 10, 8, 8, [0.6, 0.55, 0.45]); W.sparks(x, y + 1, z, 24, [1, 0.9, 0.55], 14, 0.8); W.flash(0.18); addShake(0.8); P('boomBig', 0.85, 1, 0.15); P('sub', 0.8, 1, 0.3) })
        break
      case 'hill':
        if (i < 6) { W.puff(u.sxp, gy(u.sxp, u.szp), u.szp, 5, 9, 8, [0.5, 0.45, 0.38], 0.45); W.sparks(u.sxp, gy(u.sxp, u.szp) + 1, u.szp, 6, [0.7, 0.9, 1], 8) }
        break
      case 'fly':
        if (i < 3) { P('whoosh', 0.7, 0.9 + 0.2 * i, 0.12) }
        break
    }
  }
  if (ev.big > 5) { W.flash(0.07); addShake(0.18); P('swish', 0.7, 0.9, 0.05); if (ev.kind !== 'fly') P('hit', 0.7, tempo * 0.9, 0.03); if (ev.kind === 'drop' || ev.kind === 'hill') P('kick', 0.5, 0.8, 0.08) }
  S.interest.set(baseX, 2, baseZ); S.interestW = 1
}
function popArrive(u) { if (!u.fly) { W.puff(u.x, u.y, u.z, 2, 3, 3); P('stone', 0.15, 1 + W.rnd() * 0.3, 0.06) } }

// ------------------------------------------------------------------ 場面づくり
function newScene() {
  for (const st of stars) { scene.remove(st.root) } stars.length = 0
  sim.reset()
  friendInfo = buildFriendly(sim, { valid: false, n: 0 }, Q.cap)
  hero = friendInfo.hero
  enemyInfo = buildEnemy(sim, 3000, Q.capE)
  for (const u of sim.units) dress(u)
  giveStar(hero); giveStar(enemyInfo.cmd)
  enemyInfo.cmd.starMood = 0.9
  hero.clip = 'stance'; enemyInfo.cmd.clip = 'idle'
  W.setMood(0, 0, 0); S.interestW = 0; W.army.hide(); S.armyAdv = 0
  later.length = 0; S.spawnFxN = 0; S.planI = 0; sim.spawnPlan = []; sim.spawnEnd = 0
}
function assembleFriends(roster) {
  const fi = buildFriendly(sim, roster, Q.cap, undefined, hero)
  for (const u of fi.units) dress(u)
  layoutFriendly(sim, hero, fi.units, W.rnd)
  planSpawns(sim, hero, fi.units, clamp(0.8 + 1.35 * Math.log10(fi.units.length + 1) * 1.6, 1.5, 7))
  const first = fi.units.filter(u => u.T < 3.2).sort((a, b) => a.T - b.T).slice(0, 7)
  for (const u of first) giveStar(u)
  for (const u of fi.units) { u.st = 0; u.rim = 0.7 }
  for (const u of sim.units) if (u.team === 1) u.rim = 0.2
  sim.t = 0; sim.mode = 'hold'; S.planI = 0
  // 画面に出す兵の数を超えた分は、後ろの大軍として軽い人形で描く
  let zMax = 60; for (const u of fi.units) if (!u.fly) zMax = Math.max(zMax, u.tz)
  S.armyZ0 = zMax + 3; S.armyN = Math.max(0, roster.n - fi.units.length)
  W.army.layout('army', S.armyN, { z0: S.armyZ0 }); W.army.set(0)
  return fi
}

// ------------------------------------------------------------------ カメラ
const camDesired = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 55 }
function setCam(px, py, pz, lx, ly, lz, fov) { camDesired.pos.set(px, py, pz); camDesired.look.set(lx, ly, lz); camDesired.fov = fov }
function heroP() { return hero ? tmp2.set(hero.x, hero.y, hero.z) : tmp2.set(0, 0, 46) }
let camSnap = true
function cutCam() { camSnap = true }
function applyCam(dt) {
  const k = camSnap ? 1 : 1 - Math.exp(-(S.camK || 9) * dt)
  camPos.lerp(camDesired.pos, k); camLook.lerp(camDesired.look, k); camFov = lerp(camFov, camDesired.fov, camSnap ? 1 : 1 - Math.exp(-5 * dt)); camSnap = false
  const sh = S.shake * S.shake
  camera.position.copy(camPos)
  if (sh > 0.0004) camera.position.add(tmp.set((Math.random() - 0.5) * sh * 1.8, (Math.random() - 0.5) * sh * 1.4, (Math.random() - 0.5) * sh * 1.2))
  camera.lookAt(camLook)
  if (sh > 0.0004) camera.rotateZ((Math.random() - 0.5) * sh * 0.05)
  if (Math.abs(camera.fov - camFov) > 0.01) { camera.fov = camFov; camera.updateProjectionMatrix() }
  camera.updateMatrixWorld(true)
}
function fightCentroid() {
  let x = 0, z = 0, n = 0
  for (const u of sim.units) if (u.team === 0 && u.st === 4) { x += u.x; z += u.z; n++ }
  if (n < 4) { for (const u of sim.units) if (u.team === 0 && (u.st === 3 || u.st === 2) && !u.fly) { x += u.x; z += u.z; n++ } }
  return n ? S.battleFocus.set(x / n, gy(x / n, z / n), z / n) : S.battleFocus.set(0, 0, 0)
}
function frontZ(team) { let m = team === 0 ? 1e9 : -1e9, c = 0; for (const u of sim.units) { if (u.team !== team || u.st < 2 || u.st > 4 || u.fly) continue; if (team === 0) m = Math.min(m, u.z); else m = Math.max(m, u.z); c++ } return c ? m : (team === 0 ? 40 : -40) }

function cameraFor(phase, t, dt) {
  const H = hero ? heroP().clone() : new THREE.Vector3(0, 0, 46)
  const Hy = H.y
  const cm = enemyInfo ? enemyInfo.cmd : { x: 0, y: 0, z: -118 }
  S.camK = 9
  if (S.camOv) { setCam(...S.camOv); S.camK = 60; return }
  switch (phase) {
    case 'title': {
      const a = Math.sin(t * 0.13) * 0.5, por = camera.aspect < 0.85
      if (por) setCam(a * 0.4, Hy + 1.6 + Math.sin(t * 0.3) * 0.05, H.z + 8.6, a * 0.5, Hy + 4.4, H.z - 50, 49)
      else setCam(a * 0.5, Hy + 1.45 + Math.sin(t * 0.3) * 0.05, H.z + 7.4, a * 0.6, Hy + 3.5, H.z - 60, 46)
      S.camK = 3
      break
    }
    case 'intro': {
      // 5 つの絵コンテ（原文10章）。t は秒
      if (t < 1.5) { const u = t / 1.5; setCam(lerp(-28, -6, u), lerp(112, 74, u), lerp(38, -52, u), 0, 0, -128, 64); S.camK = 30 }
      else if (t < 2.5) { const u = (t - 1.5) / 1; setCam(cm.x + lerp(4.5, 2.2, u), cm.y + lerp(1.6, 2.4, u), cm.z + lerp(14.5, 12, u), cm.x, cm.y + lerp(4.4, 5.6, ease(u)), cm.z, 46); S.camK = 30 }
      else if (t < 4) { const u = (t - 2.5) / 1.5; setCam(-1.2 - u * 0.2, Hy + lerp(0.32, 1.9, ease(u)), H.z + lerp(2.1, 3.2, u), 0.1, Hy + lerp(0.25, 1.7, ease(u)), H.z - 1.2, 52); S.camK = 30 }
      else if (t < 5.5) { const u = (t - 4) / 1.5; setCam(lerp(1.4, 0.6, u), Hy + lerp(2.6, 2.1, u), H.z + lerp(7.5, 5.2, u), 0, Hy + 3.6, H.z - 80, 54); S.camK = 30 }
      else { const u = clamp((t - 5.5) / 1.5, 0, 1); setCam(lerp(2.5, 0.3, ease(u)), Hy + 1.75, H.z + lerp(-0.1, 0.95, ease(u)), lerp(0, 0, u), Hy + 1.72, lerp(H.z - 0.5, H.z - 30, ease(u)), lerp(38, 56, ease(u))); S.camK = 30 }
      break
    }
    case 'listen': {
      const lv = S.lvS
      setCam(1.1, Hy + 1.35, H.z + 4.3 - 0.8 * lv, -0.5, Hy + 2.2 + lv * 1.2, H.z - 30, 56 - 8 * lv + (lv > 0.92 ? 16 : 0)); S.camK = 6
      break
    }
    case 'after': setCam(1.1, Hy + 1.35, H.z + 4.3, -0.5, Hy + 2.2, H.z - 30, 54); S.camK = 3; break
    case 'spawn': {
      const Ts = Math.max(1.6, sim.spawnEnd), p = clamp(t / Ts, 0, 1), pe = ease(p)
      const R = lerp(9, 34, pe), h = lerp(2.0, 12, Math.pow(p, 0.8)), th = lerp(0.3, -1.4, pe), cz = H.z + lerp(0, 14, pe)
      const bx = H.x + Math.sin(th) * R, bz = cz + Math.cos(th) * R
      let lx = H.x + Math.sin(th) * R * 0.5, ly = Hy + 2.2 + 2 * p, lz = H.z + lerp(-4, 16, pe)
      if (S.interestW > 0) { const w = Math.min(0.1, S.interestW * 0.1); lx = lerp(lx, S.interest.x, w); lz = lerp(lz, S.interest.z, w); S.interestW = Math.max(0, S.interestW - dt * 1.6) }
      setCam(bx, Hy + h, bz, lx, ly, lz, lerp(56, 62, p)); S.camK = 5 + 4 * p
      break
    }
    case 'reveal': {
      const u = clamp(t / 2.4, 0, 1), eu = easeIn(u) * 0.45 + ease(u) * 0.55
      // 大軍が大きいほど後ろへ高く引いて、手前に味方の海・奥に敵軍が入る全貌にする
      const dep = W.army.n ? W.army.depth : 0, ez = Math.max(H.z + 44, (S.armyZ0 || H.z) + dep * 0.8 + 30), ey = clamp(60 + dep * 0.2, 60, 110)
      setCam(lerp(-33, -24, eu), lerp(12, dep ? ey : 96, eu), lerp(H.z + 16, dep ? ez : H.z + 44, eu), 0, lerp(Hy + 4, dep ? 0 : 4, eu), lerp(H.z - 4, dep ? -24 : -14, eu), lerp(60, dep ? 64 : 72, u)); S.camK = 14
      break
    }
    case 'standoff': {
      const u = clamp(t / 2.6, 0, 1)
      setCam(lerp(-46, -38, u), lerp(20, 15, u), lerp(112, 98, u), 0, 6.5, lerp(-30, -34, u), 56); S.camK = 3.5
      break
    }
    case 'charge': {
      const fz = frontZ(0), u = clamp(t / 4.5, 0, 1)
      setCam(lerp(-5, 5, u), lerp(1.0, 1.55, u), fz - lerp(6, 9, u), lerp(-1, 1, u), lerp(2.4, 3.0, u), fz + 26, lerp(72, 82, u)); S.camK = 3.2
      addShake(0.1 + 0.25 * u)
      break
    }
    case 'clash': {
      const c = S.clashPos || tmp2.set(0, 1, 2)
      const u = clamp(t / 1.7, 0, 1)
      setCam(c.x - 20 + u * 4, c.y + 2.3, c.z + 22 - u * 4, c.x, c.y + 2.6, c.z - 2, lerp(54, 66, u)); S.camK = 10
      break
    }
    case 'battle': {
      const c = fightCentroid(), SH = sim.ship
      if (cueOn()) {
        const k = S.cue.k, tc = S.t - S.cue.t0, Hh = hero.st < 5 ? H : c
        S.camK = 6
        if (k === 'shipCome') { const u = ease(clamp(tc / 1.8, 0, 1)); setCam(c.x + 7, c.y + 1.7, c.z + 17, lerp(c.x, SH.x, u), lerp(c.y + 3, SH.y - 12, u), lerp(c.z - 10, SH.z, u), lerp(56, 66, u)); S.camK = 4 }
        else if (k === 'charge') { setCam(c.x - 14, c.y + 2.2, c.z + 26, SH.x, SH.y - 18, SH.z, 56); S.camK = 30 }
        else if (k === 'volley') { const por = camera.aspect < 0.85; setCam(c.x - 62 + tc * 3, c.y + 16, c.z + 70, c.x - 4, c.y + 36, c.z - 50, por ? 70 : 52); S.camK = 30 }
        else if (k === 'rally') { setCam(Hh.x - 3, Hh.y + 4.6, Hh.z + 7.5 + tc * 0.6, Hh.x + 0.3, Hh.y + 0.8, Hh.z - 6, 50); S.camK = 30 }
        else if (k === 'counter') { setCam(Hh.x + 1.5, Hh.y + 1.4, Hh.z + 5.5 + tc * 1.2, SH.x, SH.y - 24, SH.z, 62); S.camK = 30 }
        else if (k === 'fall' || k === 'crash') { const por = camera.aspect < 0.85; setCam(c.x + 60 - tc * 4, c.y + 22, c.z + 80, SH.x * 0.5, Math.max(12, SH.y * 0.5), lerp(SH.z, -112, 0.5), por ? 66 : 52); S.camK = k === 'crash' ? 30 : 8 }
        else if (k === 'magic') { const sd = Hh.x > c.x ? 1 : -1; setCam(Hh.x - 4 * sd, Hh.y + 5.2, Hh.z + 8.5 + tc * 0.6, Hh.x + 1.5 * sd, Hh.y + 0.6, Hh.z - 9, 58); S.camK = 30 }
        else if (k === 'bossDown') { const b = enemyInfo.cmd; setCam(b.x + 11, b.y + 3, b.z + 13, b.x, b.y + 2, b.z, 50); S.camK = 30 }
        if (k === 'volley' || k === 'crash') addShake(0.12)
        break
      }
      const name = SHOTS[S.shot] || 'wide', a = t * 0.12
      if (name === 'wide') setCam(c.x + Math.sin(a) * 60, c.y + 30 + Math.sin(t * 0.4) * 3, c.z + Math.cos(a) * 60, c.x, c.y + 2, c.z, 54)
      else if (name === 'hero') { const hh = hero.st >= 2 && hero.st <= 4 ? hero : null; const f = hh ? tmp.set(hh.x, hh.y, hh.z) : c; setCam(f.x + 5.5, f.y + 3.0, f.z + 9.5, f.x - 1, f.y + 1.4, f.z - 4, 50) }
      else if (name === 'melee') { const fz = frontZ(0); setCam(c.x + 10 * Math.cos(t * 0.3), c.y + 1.5, fz + 5, c.x - 3, c.y + 1.7, fz - 8, 40) }
      else if (name === 'boss') { const b = enemyInfo.cmd, by = gy(b.x, b.z); setCam(b.x + 8 + Math.sin(t * 0.3) * 2, by + 1.4, b.z + 12, b.x, by + 6.5, b.z, 52) }
      else if (name === 'side') setCam(c.x - 44, c.y + 4.2, c.z + 6 - S.shotT * 1.5, c.x, c.y + 2.4, c.z, 50)
      else setCam(c.x + 14 + Math.sin(t) * 2, c.y + 2.4, c.z + 15, c.x, c.y + 2.2, c.z - 1, 58)
      S.camK = name === 'wide' ? 3 : 4
      addShake(0.05)
      break
    }
    case 'ending': {
      const u = clamp(t / 3.4, 0, 1), c = hero && hero.st < 5 ? tmp.set(hero.x, hero.y, hero.z) : fightCentroid()
      if (S.result && S.result.win) { const a = 0.4 + u * 1.2; setCam(c.x + Math.sin(a) * 13, c.y + lerp(3, 8, u), c.z + Math.cos(a) * 13, c.x, c.y + lerp(2.4, 8, u), c.z, lerp(52, 60, u)); S.camK = 2.5 }
      else { setCam(c.x - 6, c.y + lerp(2, 5, u), c.z + lerp(10, 24, u), c.x, c.y + 1.5, c.z - 6, 52); S.camK = 2 }
      break
    }
    case 'result': {
      const c = hero && hero.st < 5 ? tmp.set(hero.x, hero.y, hero.z) : fightCentroid(); const a = 1.6 + t * 0.07
      // 勝ち: 主人公の背中越しに太陽の方を見る逆光。前に囲む味方の影、空から差し込む光の筋
      if (S.result && S.result.win) { const b = Math.sin(t * 0.05) * 0.35; setCam(c.x + 0.8 + b * 1.2, c.y + 2.4, c.z + 6.5, c.x - 0.2, c.y - 0.8, c.z - 24, 52) }
      else setCam(c.x - 6, c.y + 5, c.z + 24, c.x, c.y + 1.5, c.z - 6, 52)
      S.camK = 1.5
      break
    }
  }
}

// ------------------------------------------------------------------ 声の反応（原文14章）
function listenFx(dt, lv) {
  const H = heroP(), t = S.t
  hero.starMood = 0.6 + lv * 1.4
  W.wind = 1 + lv * 2.4
  S.lvAcc = (S.lvAcc || 0) + dt
  if (lv > 0.04 && S.lvAcc > 0.09) { S.lvAcc = 0; const a = W.rnd() * 6.28, r = 2 + W.rnd() * (6 + lv * 26); W.glow.spawn(H.x + Math.cos(a) * r, gy(H.x, H.z) + 0.1, H.z + Math.sin(a) * r, 0, 0.5 + lv * 2, 0, 0.9, 0.5 + lv * 0.8, 0.5, 0.85, 1, 0.8, 0, 1, 0) }
  if (lv > 0.22) { S.rippleT = (S.rippleT || 0) - dt; if (S.rippleT <= 0) { S.rippleT = lerp(0.5, 0.16, lv); W.ring(H.x, H.z, 10 + lv * 70, 0x9be7ff, 0.9 + lv * 0.5) } }
  if (lv > 0.22) { S.dustT = (S.dustT || 0) - dt; if (S.dustT <= 0) { S.dustT = 0.12; const a = W.rnd() * 6.28, r = 3 + W.rnd() * 14; W.dust.spawn(H.x + Math.cos(a) * r, gy(H.x, H.z) + 0.2, H.z + Math.sin(a) * r, 0, 2 + lv * 5, 0, 0.8, 0.5 + W.rnd(), 0.6, 0.55, 0.5, 0.7, 0.5, 0.5, 4) } }
  if (lv > 0.5) { addShake(0.1 + 0.25 * lv); if (Math.random() < dt * (3 + lv * 6)) { const a = W.rnd() * 6.28, r = 6 + W.rnd() * 60; W.crack(H.x + Math.cos(a) * r, H.z + Math.sin(a) * r * 0.7 - 6, 3 + lv * 5, 0x9be7ff, 1.2) } }
  if (lv > 0.72) { S.boltT = (S.boltT || 0) - dt; if (S.boltT <= 0) { S.boltT = lerp(1.0, 0.45, lv); const x = (W.rnd() - 0.5) * 180, z = H.z - 40 - W.rnd() * 120; W.bolt(x, z, 0.3); P('thunder', 0.7, 0.9 + W.rnd() * 0.3, 0.2) } if (Math.random() < dt * 12) W.glow.spawn(H.x + (Math.random() - 0.5) * 16, gy(H.x, H.z) + 1 + Math.random() * 3, H.z + (Math.random() - 0.5) * 16, 0, 3 + Math.random() * 3, 0, 1.2, 0.8, 0.8, 0.95, 1, 1, 0, 0.8, 0) }
  if (lv > 0.72) { for (const u of sim.units) if (u.team === 1 && u.id % 9 === 0) u.rim = 1.6 }
  if (lv > 0.93) { S.maxT = (S.maxT || 0) - dt; if (S.maxT <= 0) { S.maxT = 0.7; W.ring(H.x, H.z, 160, 0xffffff, 1.4); W.flash(0.3); addShake(0.9) } }
  W.setMood(lv * 0.28, 0, 0)
}

// ------------------------------------------------------------------ 進行
function setPhase(p) {
  S.phase = p; S.pt = 0
  if (p !== 'intro') setCap('')
  if (p !== 'listen') $('assemble').classList.remove('on')
  document.body.classList.toggle('cine', ['intro', 'listen', 'after', 'spawn', 'reveal', 'standoff', 'charge', 'clash', 'battle', 'ending'].includes(p))
  show('vTitle', p === 'title'); show('vListen', p === 'listen'); show('vForce', false); show('vResult', p === 'result') // 叫んでいる間・戦いの間は人数を出さない（結果にだけ出す）
  cutCam()
  if (p === 'title') { hero.clip = 'idle'; hero.motion = 0.55; W.setMood(0, 0, 0) }
  if (p === 'intro') { setCap(''); hero.clip = 'idle'; enemyInfo.cmd.clip = 'idle'; S.introFired = 0; Snd.loop('wind', SND_URL.wind, 0.35, 1.2); Snd.loop('crowd', SND_URL.crowd, 0.12, 2); Snd.loop('bgm', SND_URL.bgmTitle, 0.42, 2.5) }
  if (p === 'listen') Snd.loop('bgm', null, null, 0.4)   // 叫ぶ間は曲を止める（マイクに入れない）
  if (p === 'listen') { onListenStart() }
  if (p === 'after') { hush(false); Snd.loop('bgm', SND_URL.bgm, 0.45, 2.5); P('sub', 1, 0.8, 0.1); hero.clip = 'stance'; W.wind = 0.6 }
  if (p === 'spawn') { sim.t = 0; sim.mode = 'hold'; S.interestW = 0; W.setMood(0.22, 0, 0); W.wind = 1 }
  if (p === 'reveal') { S.revealCount = 0; updateForce(true) }
  if (p === 'standoff') { P('horn', 0.8, 1, 0.5); P('thunder', 0.6, 0.8, 0.3); P('taiko', 0.9, 1, 0.3); hushLoops() }
  if (p === 'charge') { sim.mode = 'charge'; sim.battleT = 0; sim.setupScript({ K: S.roster ? S.roster.K : 0.5 }); S.cue = null; S.moodT = 0.5; W.clearBurns(); MG.clear(); for (const u of sim.units) { if (u.st === 2 || u.st === 3) { u.sp = 1.2 } } P('horn', 0.9, 1.15, 0.3); P('taiko', 1, 1.0, 0.1); Snd.loop('crowd', SND_URL.crowd, 0.4, 2.5); bgmVol(0.78, 1.2); W.setMood(0.5, 0, 0) }
  if (p === 'clash') { S.ts = 0.3; P('boomBig', 1, 1, 0.1); P('boom', 1, 0.8, 0.1); P('metal', 1, 0.8, 0.02); W.flash(0.55); addShake(1.2); S.clashPos = fightCentroid().clone(); W.ring(S.clashPos.x, S.clashPos.z, 80, 0xffffff, 1.1); W.ring(S.clashPos.x, S.clashPos.z, 40, 0xffd9a0, 0.8); W.puff(S.clashPos.x, S.clashPos.y, S.clashPos.z, 16, 14, 12); W.sparks(S.clashPos.x, S.clashPos.y + 1, S.clashPos.z, 40, [1, 0.8, 0.5], 22, 0.9) }
  if (p === 'battle') { S.shot = 2; S.shotI = 2; S.shotT = 0; S.moodT = W.mood }
  if (p === 'ending') { decideResult() }
  if (p === 'result') { fillResult(); Snd.loop('bgm', null, null, 2.5) }
}
const SND_URL = window.CFG_GAME.loops
function armyMarch(dt) {
  const A = W.army; if (!A.n) return
  const stop = Math.max(0, S.armyZ0 - (fightCentroid().z + 42))
  const adv = Math.min(stop, S.armyAdv + dt * 7.5); const moving = adv < stop - 0.05 ? 1 : 0
  S.armyAdv = adv; A.U.uAdv.value = adv; A.U.uRun.value = lerp(A.U.uRun.value, moving ? 1 : 0.15, 1 - Math.exp(-dt * 4))
  if (S.phase === 'battle' && S.roster && S.roster.n > 0) { sim.recount(); A.set(clamp(sim.stats.remF / S.roster.n, 0, 1)) }
}
function bgmVol(v, sec) { const l = Snd.loops.bgm; if (!l) return; l.vol = v; if (!l.g || !Snd.ctx) return; const t = Snd.ctx.currentTime; l.g.gain.cancelScheduledValues(t); l.g.gain.setValueAtTime(l.g.gain.value, t); l.g.gain.linearRampToValueAtTime(v, t + sec) }
// 魔法の音（連発しても重ならないよう間をあける）
function spellSnd(e) {
  if (e.kind === 'bolt') { P('thunder', 0.55, 1.1 + Math.random() * 0.2, 0.7); P('boom', 0.5, 0.9, 0.25) }
  else if (e.kind === 'sweep') { P('whoosh', 0.75, 1.25, 0.5); P('sub', 0.55, 1.2, 0.6) }
  else if (e.kind === 'disc') P('swish', 0.7, 0.8, 0.3)
  else P('swish', 0.45, 1.6, 0.2)
}
function hushLoops() { Snd.loop('crowd', SND_URL.crowd, 0.2, 1.5) }

async function startGame(silent) {
  S.silentMode = silent
  if (!Snd.ctx) Snd.init(); else Snd.init()
  Snd.def(Object.assign({ bgmPre: SND_URL.bgm, bgmTitlePre: SND_URL.bgmTitle }, SND)); Snd.load && Snd.load()   // BGM は叫んだ直後に鳴らすので先に読んでおく
  // マイクの許可はここでは出さない（叫ぶ直前に出す）。音の箱だけ、押した指で起こしておく
  if (!silent) Mic.prime()
  applyLang()
  setPhase('intro')
}
function showErr(key) { $('errTxt').textContent = L()[key]; show('err', true) }
$('bMic').onclick = () => startGame(false)
$('bSilent').onclick = () => startGame(true)
$('errSilent').onclick = () => { show('err', false); startGame(true) }
$('errRetry').onclick = () => { show('err', false); if (S.phase === 'title' || S.phase === 'loading') startGame(false); else beginListen() }

// ---- 声を聞く
let holdState = null
function onListenStart() {
  S.lvS = 0; S.level = 0; S.listenEnded = false; show('hold', S.silentMode); show('holdRing', S.silentMode); show('micWrap', !S.silentMode)
  applyLang(); setCap('')
  hero.clip = 'castIdle'
  $('ringV').style.strokeDashoffset = 377
  if (S.silentMode) flashAssemble()
  beginListen()
}
function flashAssemble() { $('assemble').classList.add('on'); clearTimeout(S.asmT); S.asmT = setTimeout(() => $('assemble').classList.remove('on'), 1300) }
function newHold() { return { down: false, t: 0, x: 0.5, samples: [], started: false, done: false, upT: 0, env: 0, total: 0 } }
async function beginListen() {
  hush(true)
  if (S.silentMode) { holdState = newHold(); return }
  const v = $('vListen')
  if (!Mic.isOpen()) {
    // ここで初めてマイクの許可を出す（叫ぶ直前）。許可の後に環境音を測ってから「叫べ」を出す
    v.classList.add('wait'); setCap(L().micAsk); S.micAskedAt = S.phase
    try { await Mic.open() } catch (e) { setCap(''); hush(false); showErr(e && e.kind === 'denied' ? 'errDenied' : 'errNone'); return }
    setCap(L().calm); await Mic.calibrate(0.6); setCap('')
  }
  if (S.phase !== 'listen') { Mic.release(); return }
  v.classList.remove('wait'); flashAssemble()
  const res = await Mic.listen({ onFrame: (fr, ph) => { const o = fr.db - Mic.floor; S.level = ph === 'rec' || o > VCFG.onDb ? clamp((o - 6) / 38, 0, 1) : 0 } })
  S.level = 0
  const F = analyse(res.frames, res.floorDb)
  if (F.valid) Mic.release()
  finishListen(F)
}
function finishListen(F) {
  if (S.phase !== 'listen') return
  if (!F.valid) { hush(false); show('err', false); setCap(L().errSilent); setTimeout(() => setCap(''), 2200); S.level = 0; if (S.silentMode) { holdState = newHold() } else beginListen(); hush(true); return }
  S.F = F
  const roster = rosterOf(F, S.runN = (S.runN || 0) + 1)
  S.roster = roster
  const fi = assembleFriends(roster)
  S.friendCount = roster.n
  setPhase('after')
}
// 押して叫ぶ（声を出さない遊び方）
const hold = $('hold')
function holdXOf(e) { const r = hold.getBoundingClientRect(), cx = (e.clientX ?? 0); return clamp(0.5 + (cx - (r.left + r.width / 2)) / (innerWidth * 0.42), 0, 1) }
hold.addEventListener('pointerdown', e => { if (!holdState || holdState.done) return; hold.setPointerCapture(e.pointerId); holdState.down = true; holdState.started = true; holdState.x = holdXOf(e); hold.classList.add('down'); e.preventDefault() })
hold.addEventListener('pointermove', e => { if (holdState && holdState.down) holdState.x = holdXOf(e) })
const holdUp = e => { if (!holdState || !holdState.down) return; holdState.down = false; holdState.upT = holdState.t; hold.classList.remove('down') }
hold.addEventListener('pointerup', holdUp); hold.addEventListener('pointercancel', holdUp)
function endHold() {
  if (!holdState || holdState.done) return; holdState.done = true
  const frames = framesFromTouch(holdState.samples, -60, W.rnd)
  holdState = null; S.level = 0
  finishListen(analyse(frames, -60))
}
function updateListen(dt) {
  if (S.silentMode && holdState && holdState.started && !holdState.done) {
    // 押す・離すを毎コマ記録（区切って押す＝拍、最後を長く＝最後の勢い）
    const h = holdState; h.t += dt; h.samples.push({ dt, down: h.down, x: h.x })
    if (h.down) { h.total += dt; const Lv = 0.5 + 0.5 * (1 - Math.exp(-h.total / 1.3)); h.env += (Lv - h.env) * (1 - Math.exp(-dt / 0.07)) } else h.env *= Math.exp(-dt / 0.045)
    S.level = clamp(h.env, 0, 1)
    $('holdV').style.strokeDashoffset = 540 * (1 - clamp(h.t / VCFG.maxSec, 0, 1))
    if ((!h.down && h.t - h.upT > 0.7) || h.t >= VCFG.maxSec + 0.4) { h.down = false; hold.classList.remove('down'); endHold() }
  } else if (S.silentMode) { S.level = lerp(S.level, 0, 1 - Math.exp(-8 * dt)); $('holdV').style.strokeDashoffset = 540 }
  S.lvS = lerp(S.lvS, S.level, 1 - Math.exp(-(S.level > S.lvS ? 14 : 5) * dt))
  $('ringV').style.strokeDashoffset = 377 * (1 - S.lvS)
  listenFx(dt, S.lvS)
}

// ---- 戦力表示
function fmt(n) { return Math.round(n).toLocaleString(lang === 'ja' ? 'ja-JP' : lang === 'ko' ? 'ko-KR' : 'en-US') }
function updateForce(init) {
  const st = sim.stats
  if (init) { S.totF = Math.max(1, S.roster ? S.roster.n : 0) + 0; S.totE = 3000 }
  const rF = S.roster ? S.roster.n : 0
  const R = S.phase === 'ending' && S.result ? S.result : null
  const aliveF = R ? Math.round(R.remF) : sim.mode === 'hold' ? rF : Math.max(0, Math.round(st.remF + (hero.st < 5 ? 1 : 0)))
  const aliveE = R ? Math.round(R.remE) : sim.mode === 'hold' ? 3000 : Math.max(0, Math.round(st.remE))
  const shownF = S.phase === 'reveal' ? Math.round(rF * easeOut(clamp(S.pt / 1.6, 0, 1))) : aliveF
  $('nH').textContent = fmt(shownF); $('nE').textContent = fmt(aliveE)
  $('bH').style.width = (clamp(aliveF / Math.max(1, rF), 0, 1) * 100) + '%'; $('bE').style.width = (clamp(aliveE / 3000, 0, 1) * 100) + '%'
}

// ---- 決着・結果
function decideResult() {
  sim.recount()
  const st = sim.stats, rF = S.roster ? S.roster.n : 0
  const remF = st.remF + (hero.st < 5 ? 1 : 0), remE = st.remE
  const V = verdict(sim)
  S.result = { win: V.win, n: rF, remF, remE, level: S.roster ? S.roster.level : 0, tag: S.roster ? S.roster.tag : 'plain', env: S.F && S.F.env || [], secs: S.F && S.F.secs || 0, counter: sim.sc ? sim.sc.success : null, tip: tipOf(S.F) }
  const win2 = S.result.win
  W.army.U.uAdv.value = 0; W.army.U.uRun.value = 0; S.armyAdv = 0
  // 勝った時は主人公を前線に立たせて終わる（倒れていても見た目だけ戻す。勝敗の数には入れない）
  if (win2 && hero.st >= 5) { const c = fightCentroid(); hero.x = c.x; hero.z = c.z + 4; hero.y = gy(hero.x, hero.z); hero.st = 2; hero.hp = Math.max(1, hero.hp); hero.yaw = Math.PI; hero.motion = 0; hero.sp = 1; hero.pitch = 0 }
  // 勝った時は主人公の周りを空ける（カメラ側の兵は画面の外へ、巨大型は奥へ）
  if (win2) for (const u of sim.units) { if (u.team !== 0 || u === hero || u.st < 2 || u.st > 4 || u.fly) continue
    let dx = u.x - hero.x, dz = u.z - hero.z, d = Math.hypot(dx, dz) || 0.01; const R = u.sx > 1.8 ? 18 : dz > -2 ? (Math.abs(dx) < 9 ? 14 : 7) : 6
    if (d < R) { u.x = hero.x + dx / d * R; u.z = hero.z + dz / d * R; u.y = gy(u.x, u.z) } }
  if (win2) { let near = 0; for (const u of sim.units) if (u.team === 0 && u.st >= 2 && u.st <= 4) near++
    W.army.layout('victory', Math.min(W.army.MAX, Math.max(0, remF - near), 60 + remF * 0.5), { x: hero.x, z: hero.z }); W.army.U.uCheer.value = 1; W.rayC.set(hero.x, hero.y, hero.z) }
  else W.army.hide()
  bgmVol(0.12, 1.2)   // 勝ち負けのジングルを聞かせる
  if (win2) { W.setMood(1, 0.0, 0); P('cheer', 1, 1, 0.5); P('win', 0.9, 1, 0.5); Snd.loop('crowd', SND_URL.crowd, 0.1, 2) }
  else { W.setMood(0.05, 0, 1); P('ooh', 1, 0.9, 0.5); P('lose', 0.9, 1, 0.5); Snd.loop('crowd', SND_URL.crowd, 0.05, 2) }
  for (const u of sim.units) { if (u.team === 0 && u.st >= 2 && u.st <= 4) { u.st = 2; u.clip = win2 ? 'castIdle' : 'idle'; u.motion = 0; u.sp = 1 } if (u.team === 1 && u.st >= 2 && u.st <= 4) { if (win2) { u.st = 5; u.clip = 'death'; u.ft = Math.random() * 2; u.deadT = -Math.random() * 1.5; u.motion = 0; u.fighting = false } else { u.st = 2; u.clip = 'idle'; u.motion = 0 } } }
  sim.mode = 'hold'
}
function fillResult() {
  const R = S.result; if (!R) return
  const t = L()
  $('rVerdict').className = R.win ? 'win' : 'lose'; $('rVerdict').textContent = R.win ? (lang === 'ja' ? 'VICTORY' : t.win) : (lang === 'ja' ? 'DEFEAT' : t.lose)
  $('rJa').textContent = lang === 'ja' ? (R.win ? '勝利' : '敗北') : ''
  $('rUnit').textContent = t.nUnit ? t.nUnit : t.heroes
  $('rTag').textContent = R.n > 0 ? t.tags[R.tag] : t.zero
  $('rLv').textContent = R.n > 0 ? `${t.lv} ${R.level}` : ''
  $('rLabel').textContent = t.rLabel
  // 負けた時だけ次のコツを1行（反撃が決まらなかった→声の質、決まったのに負けた→声量）
  const tips = S.silentMode ? t.tipsHold : t.tips
  $('rTip').textContent = R.win || R.n === 0 ? '' : R.counter === false ? tips[R.tip || 'finish'] : tips.louder
  if (!S.rCounted) { S.rCounted = true; carGo(0, true); countUp($('rN'), R.n, 900); setTimeout(carNudge, 1150) } else $('rN').textContent = fmt(R.n)
  drawCards()
}
// ---- 結果のカード（1: 人数 / 2: あなたの叫び / 3: 戦況）。横スワイプと左右の矢印でめくる
let carI = 0
function carGo(i, silent) {
  carI = (i + 3) % 3; const tr = $('rTrack'); tr.classList.remove('drag'); tr.style.transform = `translateX(${-carI * 100}%)`
  document.querySelectorAll('#rDots i').forEach((d, k) => d.classList.toggle('on', k === carI))
  if (!silent && typeof window.gtag === 'function') gtag('event', 'result_slide', { n: carI + 1, game: 'hero-assemble' })
}
function carNudge() { if (S.phase !== 'result' || carI !== 0 || carDrag) return; const tr = $('rTrack'); tr.style.transform = 'translateX(-9%)'; setTimeout(() => { if (carI === 0 && !carDrag) tr.style.transform = 'translateX(0)' }, 260) }
let carDrag = null
$('rPrev').onclick = () => carGo(carI - 1); $('rNext').onclick = () => carGo(carI + 1)
{ const car = $('rCar')
  car.addEventListener('pointerdown', e => { carDrag = { x: e.clientX, y: e.clientY, dx: 0, id: e.pointerId, on: false } })
  car.addEventListener('pointermove', e => { const d = carDrag; if (!d || e.pointerId !== d.id) return; const dx = e.clientX - d.x
    if (!d.on) { if (Math.abs(dx) < 8) return; if (Math.abs(e.clientY - d.y) > Math.abs(dx)) { carDrag = null; return }; d.on = true; try { car.setPointerCapture(e.pointerId) } catch (er) {} $('rTrack').classList.add('drag') }
    d.dx = dx; const w = car.clientWidth || 1; $('rTrack').style.transform = `translateX(${(-carI * 100 + dx / w * 100)}%)` })
  const up = e => { const d = carDrag; carDrag = null; if (!d || !d.on) return; const w = car.clientWidth || 1
    if (Math.abs(d.dx) > Math.min(50, w * 0.15)) carGo(carI + (d.dx < 0 ? 1 : -1)); else carGo(carI, true) }
  car.addEventListener('pointerup', up); car.addEventListener('pointercancel', up) }
function drawCards() {
  const R = S.result; if (!R) return; const t = L()
  $('rYT').textContent = t.rYell; $('rWT').textContent = t.rWar
  $('rYS').textContent = R.n > 0 ? `${(R.secs || 0).toFixed(1)}${t.sec}  ${t.tags[R.tag]}` : t.zero
  const c = $('rYC'), dpr = Math.min(2, window.devicePixelRatio || 1), w = c.clientWidth, h = c.clientHeight
  if (w && h) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h)
    const env = R.env && R.env.length ? R.env : new Array(40).fill(0), N = env.length, gap = 2, bw = Math.max(1, (w - gap * (N - 1)) / N), mid = h / 2
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#d6f6ff'); gr.addColorStop(1, '#4ac4ff'); g.fillStyle = gr
    for (let i = 0; i < N; i++) { const bh = Math.max(2, env[i] * h); g.fillRect(i * (bw + gap), mid - bh / 2, bw, bh) } }
  const mx = Math.max(1, R.remF, R.remE), F = Math.round(R.remF), E = Math.round(R.remE), ns = 'http://www.w3.org/2000/svg', sv = $('rWS')
  sv.setAttribute('viewBox', '0 0 300 56'); sv.setAttribute('preserveAspectRatio', 'xMidYMid meet'); sv.textContent = ''
  const add = (tag, a, txt) => { const e = document.createElementNS(ns, tag); for (const k in a) e.setAttribute(k, a[k]); if (txt != null) e.textContent = txt; sv.appendChild(e) }
  ;[[t.heroes, F, 'url(#gH)', 4], [t.enemy, E, 'url(#gE)', 32]].forEach(([nm, v, fill, y]) => {
    add('text', { x: 0, y: y + 15, fill: '#cfe6ff', 'font-size': 13, 'font-weight': 700, 'font-family': 'inherit', 'textLength': Math.min(86, nm.length * 14), 'lengthAdjust': 'spacingAndGlyphs' }, nm)
    add('rect', { x: 92, y, width: 142, height: 20, fill: 'rgba(255,255,255,.14)' })
    add('rect', { x: 92, y, width: v > 0 ? Math.max(3, 142 * v / mx) : 0, height: 20, fill })
    add('text', { x: 300, y: y + 16, 'text-anchor': 'end', fill: '#fff', 'font-size': 15, 'font-weight': 700, 'font-family': 'inherit' }, fmt(v)) })
  const df = document.createElementNS(ns, 'defs'); df.innerHTML = '<linearGradient id="gH"><stop offset="0" stop-color="#4ac4ff"/><stop offset="1" stop-color="#d6f6ff"/></linearGradient><linearGradient id="gE"><stop offset="0" stop-color="#ff3a55"/><stop offset="1" stop-color="#ffc0cc"/></linearGradient>'; sv.prepend(df)
  sv.setAttribute('aria-label', `${t.heroes} ${fmt(F)} / ${t.enemy} ${fmt(E)}`)
}
window.addEventListener('resize', () => { if (S.phase === 'result') drawCards() })
carGo(0, true)
function countUp(el, n, ms) { const t0 = performance.now(); const f = () => { const u = clamp((performance.now() - t0) / ms, 0, 1); el.textContent = fmt(n * easeOut(u)); if (u < 1) requestAnimationFrame(f) }; f() }
$('bAgain').onclick = () => { if (!S.silentMode) Mic.prime(); carGo(0, true); S.rCounted = false; S.result = null; retry() }
$('bShare').onclick = () => { const n = S.result ? S.result.n : 0; const text = L().share(fmt(n)).replace(/\n(#[^\n]*)$/, '\n' + ({ ja: '作', ko: '제작' }[lang] || 'by') + ' @ktomo_dev\n$1'); window.open('https://twitter.com/intent/tweet?text=' + encodeURIComponent(text) + '&url=' + encodeURIComponent('https://tom3games.com/play/hero-assemble/'), '_blank') }
function retry() {
  newScene(); S.phase = 'retry'
  Snd.loop('bgm', null, null, 0.8)
  Snd.loop('wind', SND_URL.wind, 0.35, 1); Snd.loop('crowd', SND_URL.crowd, 0.12, 2)
  S.ts = 1; setPhase('intro'); S.introFired = 0; S.pt = 5.4
}

// 走る足元の砂埃（カメラに近い兵から無作為に）
function kickDust(dt) {
  const n = Math.min(mobile ? 10 : 18, Math.round(dt * 30 * (mobile ? 6 : 12))), un = sim.units, cz = camera.position.z, cx = camera.position.x
  for (let k = 0, tries = 0; k < n && tries < n * 6; tries++) {
    const u = un[(Math.random() * un.length) | 0]
    if (u.st !== 3 || u.fly || Math.abs(u.z - cz) > 60 || Math.abs(u.x - cx) > 55) continue
    k++; const sx = u.team === 0 ? -1 : 1
    W.dust.spawn(u.x + (Math.random() - 0.5) * 0.6, gy(u.x, u.z) + 0.15, u.z, (Math.random() - 0.5) * 2 + 3, 0.6 + Math.random() * 1.4, -sx * (2 + Math.random() * 3), 1.1 + Math.random() * 0.9, 1.3 + Math.random() * 1.6, 0.55, 0.47, 0.38, 0.5, 1.6, 1.1, -0.2)
  }
}
// ------------------------------------------------------------------ 時間の進み
const timeline = {
  intro(dt) {
    const t = S.pt
    // 絵コンテに合わせた音・字幕（原文10章）
    if (t > 0.05 && !(S.introFired & 1)) { S.introFired |= 1; P('sub', 1, 0.8, 0.5); P('taiko', 0.8, 0.7, 0.5); P('horn', 0.5, 0.6, 0.5) }
    if (t > 1.5 && !(S.introFired & 2)) { S.introFired |= 2; P('thunder', 0.7, 0.8, 0.5); W.bolt(-60, -150, 0.3); enemyInfo.cmd.clip = 'idle' }
    if (t > 2.5 && !(S.introFired & 4)) { S.introFired |= 4; hero.clip = 'walk'; hero.sp = 0.8; hero.motion = 0.3; P('stone', 0.5, 1, 0.2) }
    if (t > 3.3 && !(S.introFired & 8)) { S.introFired |= 8; hero.clip = 'stance'; hero.motion = 0; hero.sp = 1 }
    if (t > 5.5 && !(S.introFired & 16)) { S.introFired |= 16; hero.clip = 'castIdle'; hero.sp = 0.7; Snd.loop('crowd', SND_URL.crowd, 0.03, 1.5); Snd.loop('wind', SND_URL.wind, 0.15, 1.5); setTimeout(() => { if (S.phase === 'intro') setCap(L().hero) }, 500) }
    if (t > 6.9) { setCap(''); setPhase('listen') }
  },
  listen(dt) { updateListen(dt) },
  after(dt) {
    const H = heroP()
    if (S.pt < 0.5 && Math.random() < dt * 14) W.glow.spawn(H.x + (Math.random() - 0.5) * 3, gy(H.x, H.z) + 0.1, H.z + (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 40, 0, (Math.random() - 0.5) * 40, 0.6, 0.6, 0.6, 0.95, 1, 1, 0, 3, 0)
    if (S.pt < 0.6 && Math.random() < dt * 8) W.dust.spawn(H.x + (Math.random() - 0.5) * 8, gy(H.x, H.z) + 0.1, H.z - 1 - Math.random() * 8, 0, 1.5, 0, 0.7, 0.4, 0.6, 0.55, 0.5, 0.7, 0.5, 0.5, 3)
    hero.starMood = lerp(hero.starMood ?? 1, 0.9, dt)
    if (S.pt > 0.65) setPhase('spawn')
  },
  spawn(dt) {
    // 登場の計画を時刻どおりに実行
    const plan = sim.spawnPlan
    while (S.planI < plan.length && plan[S.planI].t <= sim.t + 0.001) { spawnFx(plan[S.planI]); S.planI++ }
    for (const e of sim.events) { if (e.k === 'arrive') { const u = sim.units[e.a]; popArrive(u) } }
    sim.events.length = 0
    // 飛んでくる・走ってくる者の筋
    for (const u of sim.units) { if (u.team === 0 && u.arrive && u.st === 3 && Math.random() < dt * (u.fly ? 14 : 3)) { if (u.fly) W.glow.spawn(u.x, u.y + 1.2, u.z, 0, 0, 14, 0.7, 1.6, 0.5, 0.85, 1, 0.9, -0.4, 0.4, 0); else W.dust.spawn(u.x, u.y + 0.2, u.z, 0, 1, 2, 0.9, 1.6, 0.55, 0.5, 0.45, 0.4, 1, 0.5, 0) } }
    hero.starMood = 0.8 + 0.6 * Math.max(0, 1 - sim.t / 2)
    W.setMood(lerp(0.22, 0.72, clamp(sim.t / Math.max(2, sim.spawnEnd), 0, 1)), 0, 0)
    W.army.set(Math.pow(clamp((sim.t / Math.max(1.5, sim.spawnEnd) - 0.3) / 0.65, 0, 1), 0.8))
    W.wind = 1.4
    if (sim.t > sim.spawnEnd + 0.35) setPhase('reveal')
  },
  reveal(dt) { W.army.set(1); S.revealT = (S.revealT || 0) + dt; updateForce(); if (S.pt > 2.4) setPhase('standoff') },
  standoff(dt) { updateForce(); W.setMood(0.62 + 0.1 * ease(clamp(S.pt / 2.5, 0, 1)), 0, 0); if (S.pt > 2.5) setPhase('charge') },
  charge(dt) {
    updateForce(); kickDust(dt); armyMarch(dt)
    // 最初の衝突を見つける
    let n = 0; for (const u of sim.units) if (u.team === 0 && u.st === 4) n++
    if ((n >= 6 && S.pt > 1.2) || S.pt > 8) setPhase('clash')
  },
  clash(dt) {
    armyMarch(dt); updateForce(); const u = S.pt / 1.7
    S.ts = u < 0.35 ? 0.3 : lerp(0.3, 1, ease(clamp((u - 0.35) / 0.65, 0, 1)))
    if (S.pt > 1.7) { S.ts = 1; setPhase('battle') }
  },
  battle(dt) {
    updateForce(); kickDust(dt); armyMarch(dt)
    S.shotT += dt; if (!cueOn() && S.shotT > 2.8) { S.shotT = 0; S.shot = nextShot(); cutCam(); S.cuts++ }
    W.mood = lerp(W.mood, S.moodT ?? W.mood, 1 - Math.exp(-dt * 1.4))
    // 決着（釣り合いの試験と同じ判定）
    if (S.pt > 3 && battleOver(sim, sim.battleT)) setPhase('ending')
  },
  ending(dt) { updateForce(); if (S.result && S.result.win) { W.clear = lerp(W.clear, 1, 1 - Math.exp(-dt * 0.9)); if (!S.beam) { S.beam = true; W.pillar(hero.x, hero.z, 0xffe6a8, 400, 9, 3.4, 0) } } if (S.pt > 3.4) { S.beam = false; setPhase('result') } },
  result(dt) { if (S.result && S.result.win) W.clear = lerp(W.clear, 1, 1 - Math.exp(-dt * 0.6)) },
  title(dt) {
    S.bT = (S.bT || 4) - dt
    if (S.bT <= 0) { S.bT = 5 + Math.random() * 5; const x = (Math.random() - 0.5) * 240, z = -130 - Math.random() * 140; W.bolt(x, z, 0.28); P('thunder', 0.3, 0.8 + Math.random() * 0.3, 1) }
  },
}

// ------------------------------------------------------------------ 戦艦・ボスの見せ場（sim の台本の出来事を絵と音に）
function cue(k, d) { S.cue = { k, t0: S.t, d } }
function cueOn() { return S.cue && S.t - S.cue.t0 < S.cue.d }
const SHOTS = ['wide', 'hero', 'melee', 'boss', 'side', 'close']
function nextShot() {
  // 同じ絵が続かないよう順に回す。ボスが倒れていたらボスの絵は飛ばす
  for (let k = 0; k < 6; k++) { S.shotI = ((S.shotI || 0) + 1) % SHOTS.length; const n = SHOTS[S.shotI]; if (n === 'boss' && !(enemyInfo.cmd.st >= 2 && enemyInfo.cmd.st <= 4)) continue; if (n === 'hero' && hero.st >= 5) continue; return S.shotI }
  return 0
}
function hullPt(i, n) { const sh = sim.ship, off = (i / Math.max(1, n - 1) - 0.5) * SHIP.L * 0.62; return tmp.set(sh.x + off * Math.cos(SHIP.yaw), sh.y - SHIP.L * 0.03 + (Math.random() - 0.5) * 10, sh.z - off * Math.sin(SHIP.yaw) + (Math.random() - 0.5) * 16) }
function scriptFx(e) {
  const sh = sim.ship
  switch (e.k) {
    case 'shipCome': cue('shipCome', 3.4); S.moodT = 0.12; P('sub', 1, 0.55, 0.3); P('horn', 1, 0.55, 0.3); P('thunder', 0.8, 0.6, 0.2); W.flash(0.25); Snd.loop('crowd', SND_URL.crowd, 0.15, 1.5); for (let i = 0; i < 3; i++) after(0.4 + i * 0.7, () => W.bolt((Math.random() - 0.5) * 200, -120 - Math.random() * 80, 0.3)); break
    case 'shipCharge': if (!cueOn() || S.cue.k !== 'shipCome') cue('charge', 1.25); P('sub', 0.9, 0.7, 0.3); P('whoosh', 0.8, 0.45, 0.2); break
    case 'volley': cue('volley', e.a === 2 ? 1.8 : 2.6); P('horn', 0.6, 0.5, 0.3); break
    case 'beam': {
      W.beam(e.ox, e.oy, e.oz, e.x, e.y, e.z, 0xff2e5a, 2.6, 0.6); W.flare(e.ox, e.oy, e.oz, 34, [1, 0.3, 0.45], 0.4)
      after(0.05, () => { W.ring(e.x, e.z, 26, 0xff6a5a, 0.8); W.ring(e.x, e.z, 12, 0xffffff, 0.5); W.puff(e.x, e.y, e.z, 12, 9, 11, [0.22, 0.18, 0.17], 0.7); W.sparks(e.x, e.y + 0.5, e.z, 26, [1, 0.5, 0.25], 20, 0.9); W.crack(e.x, e.z, 10, 0xff5a3a, 3); W.flare(e.x, e.y + 2, e.z, 28, [1, 0.55, 0.35], 0.35); W.burn(e.x, e.z, 1.3, 16); W.flash(0.22); addShake(0.75); P(e.i % 2 ? 'boomBig' : 'boom', 1, 0.8 + Math.random() * 0.3, 0.05); if (e.i % 3 === 0) P('thunder', 0.7, 1.2, 0.1) })
      if (e.i === 0) { S.ts = 0.5; after(0.5, () => { if (S.phase === 'battle' || S.phase === 'clash') S.ts = 1 }) }
      break
    }
    case 'rally': cue('rally', 1.3); S.moodT = 0.2; P('taiko', 0.8, 0.7, 0.3); hero.starMood = 1.6; break
    case 'counter': case 'counterFail': {
      const ok = e.k === 'counter'; cue('counter', ok ? 1.3 : 1.2); hero.clip = 'cast'; hero.sp = 1.3
      P('horn', 1, 1.1, 0.3); if (ok) { P('cheer', 0.9, 1, 0.3); Snd.loop('crowd', SND_URL.crowd, 0.5, 1) }
      // 味方の飛び道具・伝説級・主人公から青い光線が戦艦へ（決まらない時は数が少なく弾かれる）
      const shooters = [hero]; for (const u of sim.units) if (u.team === 0 && u.st >= 2 && u.st <= 4 && (u.ranged || u.type === 'legend' || u.fly)) { shooters.push(u); if (shooters.length > (ok ? 26 : 8)) break }
      shooters.forEach((u, i) => after(0.15 + i * (ok ? 0.04 : 0.09), () => { if (u.st >= 5) return; const hp = hullPt(i % 9, 9); W.beam(u.x, u.y + 1.6 * u.sy, u.z, hp.x, hp.y, hp.z, ok ? 0x6ad8ff : 0x7a9ad0, ok ? (u.isHero ? 2.2 : 0.9) : 0.6, 0.45); W.flare(u.x, u.y + 1.6, u.z, 6, [0.6, 0.9, 1], 0.3); if (ok) W.flare(hp.x, hp.y, hp.z, 30, [1, 0.7, 0.4], 0.4); else W.flare(hp.x, hp.y, hp.z, 16, [0.8, 0.3, 1], 0.3); if (i % 4 === 0) P(ok ? 'swish' : 'metal', 0.6, 1.2, 0.05) }))
      if (!ok) after(0.9, () => { S.moodT = 0.05; P('ooh', 0.7, 0.8, 0.3) })
      break
    }
    case 'shipBoom': {
      cue('fall', 2.2); S.ts = 0.6; after(0.9, () => { if (S.phase === 'battle') S.ts = 1 })
      for (let i = 0; i < 9; i++) after(i * 0.16, () => { const hp = hullPt(Math.floor(Math.random() * 12), 12); W.flare(hp.x, hp.y + 10, hp.z, 60 + Math.random() * 40, [1, 0.6, 0.3], 0.6); W.sparks(hp.x, hp.y, hp.z, 20, [1, 0.6, 0.3], 30, 1.4); P(i % 2 ? 'boomBig' : 'boom', 1, 0.6 + Math.random() * 0.2, 0.05); addShake(0.4) })
      W.flash(0.5); S.moodT = 0.5; break
    }
    case 'shipCrash': {
      cue('crash', 2.0); S.ts = 0.45; after(0.8, () => { if (S.phase === 'battle') S.ts = 1 })
      W.ring(e.x, e.z, 170, 0xffd0a0, 1.4); W.ring(e.x, e.z, 80, 0xffffff, 0.9); W.flash(0.9); addShake(1.2)
      for (let i = 0; i < 14; i++) { const x = e.x + (Math.random() - 0.5) * 300, z = e.z + (Math.random() - 0.5) * 50; W.puff(x, gy(x, z), z, 8, 16, 18, [0.3, 0.25, 0.22], 0.75); W.burn(x, z, 2.2, 30) }
      W.sparks(e.x, e.y + 5, e.z, 60, [1, 0.6, 0.3], 40, 1.6); P('boomBig', 1, 0.6, 0.05); after(0.15, () => P('boomBig', 1, 0.8, 0.05)); P('sub', 1, 0.6, 0.2); after(0.6, () => { P('cheer', 1, 1, 0.3); Snd.loop('crowd', SND_URL.crowd, 0.6, 1) })
      S.moodT = 0.85; break
    }
    case 'shipLeave': P('horn', 0.8, 0.45, 0.3); break
    case 'slam': W.ring(e.x, e.z, e.a * 2.2, 0xff8a6a, 0.6); W.puff(e.x, e.y, e.z, 10, 7, 9, [0.4, 0.34, 0.3], 0.65); W.crack(e.x, e.z, e.a, 0xff7a4a, 1.6); W.sparks(e.x, e.y + 0.5, e.z, 16, [1, 0.6, 0.35], 14, 0.6); addShake(0.5); P('boom', 0.9, 0.7, 0.1); P('stone', 0.8, 0.7, 0.1); break
    case 'bossDown': cue('bossDown', 1.6); W.flash(0.4); addShake(0.9); W.puff(e.x, e.y, e.z, 16, 12, 10); W.ring(e.x, e.z, 40, 0xffe0b0, 0.9); P('boomBig', 1, 0.7, 0.1); P('cheer', 0.8, 1.1, 0.3); break
  }
}
function tipOf(F) {
  // 負けた時の次のコツ（一番弱かった所を1つだけ）
  if (!F || !F.n01) return ''
  const q = F.n01, c = [['finish', q.finish], ['beat', q.beat], ['tension', q.tension], ['durFit', q.durFit]].sort((a, b) => a[1] - b[1])
  return c[0][0]
}

// ------------------------------------------------------------------ ループ
let last = performance.now(), simAcc = 0, fpsEMA = 16, frameN = 0, gt = 0
function update(dt, render = true) {
  S.pt += dt; S.t += dt; gt += dt
  const sdt = dt
  // 遅延実行
  for (let i = later.length - 1; i >= 0; i--) if (S.t >= later[i].t) { const f = later[i].fn; later.splice(i, 1); f() }
  // 時間
  const ph = S.phase
  if (timeline[ph]) timeline[ph](dt)
  S.shake = Math.max(0, S.shake - dt * 2.4); if (S.shake > 1.2) S.shake = 1.2
  // 戦闘の計算
  if (sim && (ph === 'spawn' || ph === 'reveal' || ph === 'standoff' || ph === 'charge' || ph === 'clash' || ph === 'battle' || ph === 'ending')) {
    simAcc += dt; let n = 0
    while (simAcc >= 1 / 30 && n < 4) { simAcc -= 1 / 30; sim.step(1 / 30); n++ ; handleEvents() }
    if (n === 4) simAcc = 0
  }
  if (sim) for (const u of sim.units) { if (u.st !== 0 && u.st !== 6) updateUnitAnim(u, sdt) }
  if (sim && render) {
    for (const st of stars) updateStar(st, sdt, gt)
  }
  cameraFor(S.phase, S.pt, dt)
  applyCam(dt)
  W.shadowAt(hero ? hero.x : 0, hero ? hero.z : 46)
  if (sim) { W.dreadSet(sim.ship, gt); if (sim.ship.st === 'fall' && Math.random() < 0.8) { const hp = hullPt(Math.floor(Math.random() * 12), 12); W.smoke.spawn(hp.x, hp.y + 8, hp.z, (Math.random() - 0.5) * 4, 6, 4, 4, 30 + Math.random() * 20, 0.12, 0.1, 0.1, 0.6, 1.2, 0.1, 0); W.glow.spawn(hp.x, hp.y + 6, hp.z, 0, 3, 0, 0.6, 26, 1, 0.5, 0.2, 0.9, 0.6, 0.2, 0) } }
  W.update(dt, gt)
  if (MG) MG.update(dt, gt, sim ? sim.units : null)
  crowdNear.mat.userData.U.uTime.value = gt; crowdFar.mat.userData.U.uTime.value = gt
  const mood = 0.55 + W.mood * 0.6; crowdNear.mat.userData.U.uMood.value = crowdFar.mat.userData.U.uMood.value = mood
  if (render) { renderCrowd(dt); renderer.info.reset(); post.render(scene, camera, gt, W) }
  // 画面効果
  const fl = clamp(W.flashV * 0.9, 0, 0.85); $('flash').style.opacity = fl.toFixed(3)
}
let hitSnd = 0
function handleEvents() {
  const ev = sim.events
  for (const e of ev) {
    if (e.k === 'hit') { if (hitSnd++ % 4 === 0) { const d = Math.hypot(e.x - camera.position.x, e.z - camera.position.z); const v = clamp(1 - d / 110, 0.05, 0.9); P(Math.random() < 0.5 ? 'metal' : 'thwack', v * 0.7, 1, 0.04) } if (Math.random() < 0.5) W.sparks(e.x, e.y, e.z, 4, [1, 0.85, 0.55], 7, 0.35) }
    else if (e.k === 'die') { if (Math.random() < 0.35) W.puff(e.x, e.y + 0.5, e.z, 2, e.a > 1 ? 7 : 3, 3); if (e.a > 1) { addShake(0.45); P('boom', 0.9, 0.8, 0.1) } }
    else if (e.k === 'cast') MG.cast(e)
    else if (e.k === 'spell') { MG.spell(e); spellSnd(e); if (S.phase === 'battle' && !cueOn() && sim.units[e.id] && sim.units[e.id].isHero) cue('magic', 1.7) }
    else if (e.k === 'shot' && e.c) MG.shot(e)
    else if (e.k === 'shot') { const dx = e.a - e.x, dz = e.b - e.z, d = Math.hypot(dx, dz) || 1, sp = 70; const col = e.z < 0 ? [1, 0.3, 0.5] : [0.6, 0.95, 1]; W.glow.spawn(e.x, e.y, e.z, dx / d * sp, 0, dz / d * sp, Math.min(0.6, d / sp), 1.6, col[0], col[1], col[2], 1, -0.3, 0, 0) }
    else if (e.k === 'thud') { if (Math.random() < 0.5) W.puff(e.x, e.y, e.z, 2, 2.5 * (e.a || 1), 2.5) }
    else scriptFx(e)
  }
  if (S.phase === 'spawn') { for (const e of ev) if (e.k === 'arrive') popArrive(sim.units[e.a]) }
  ev.length = 0
}
function frame(now) {
  requestAnimationFrame(frame)
  let dt = Math.min(0.05, (now - last) / 1000); last = now
  if (S.paused) return
  fpsEMA = lerp(fpsEMA, dt * 1000, 0.05); frameN++
  // 動的解像度: 30fps を割ったら下げる
  if (frameN % 45 === 0) { if (fpsEMA > 36 && dpr <= 0.7 && post.bloom) post.bloom = false; if (fpsEMA > 36 && dpr > 0.7) { dpr = Math.max(0.7, dpr - 0.1); renderer.setPixelRatio(dpr); resize() } else if (fpsEMA < 22 && dpr < dprMax) { dpr = Math.min(dprMax, dpr + 0.1); renderer.setPixelRatio(dpr); resize() } }
  update(dt * S.ts)
}

// ------------------------------------------------------------------ 起動
async function boot() {
  const bar = document.querySelector('#ldBar i')
  const prog = v => { bar.style.width = (v * 100).toFixed(0) + '%' }
  prog(0.05)
  W = createWorld(renderer, scene, camera, { mobile })
  MG = createMagic(scene, W, camera, { mobile }); window.__mg = MG
  prog(0.25); await new Promise(r => setTimeout(r, 0))
  buildHeightCache()
  prog(0.35); await new Promise(r => setTimeout(r, 0))
  rig = await loadRig(v => prog(0.35 + v * 0.5))
  crowdNear = makeCrowd(rig, 'lo', Q.nearCap + 8); crowdFar = makeCrowd(rig, 'lo2', 4800)
  scene.add(crowdNear.mesh, crowdFar.mesh)
  sim = new Sim()
  newScene()
  window.Snd && Snd.def(SND)
  applyLang()
  prog(1)
  // 最初のコマを描いてから幕を開ける
  gt = 0; update(0.016)
  await new Promise(r => setTimeout(r, 100))
  setPhase('title')
  $('loading').style.transition = 'opacity .6s'; $('loading').style.opacity = 0; setTimeout(() => { $('loading').hidden = true }, 700)
  requestAnimationFrame(frame)
  window.__haReady = true
}

// ------------------------------------------------------------------ 検査用の窓口
window.ha = {
  S, THREE, get sim() { return sim }, get W() { return W }, camera, renderer, scene, stars,
  cam(a) { S.camOv = a || null; cutCam() },
  post,
  pause() { S.paused = true }, resume() { S.paused = false; last = performance.now() },
  step(n = 1, dt = 1 / 30) { for (let i = 0; i < n; i++) update(dt, i === n - 1) },
  go(p, t = 0) { setPhase(p); S.pt = t },
  stats() { return { phase: S.phase, pt: +S.pt.toFixed(2), near: S.nearN, far: S.farN, units: sim.units.length, alive: sim.stats, fx: W.fxCount(), n: S.roster && S.roster.n, level: S.roster && S.roster.level, win: S.result && S.result.win, calls: renderer.info.render.calls, tris: renderer.info.render.triangles, fps: +(1000 / fpsEMA).toFixed(1), dpr } },
  // 声を数値で入れる: overDb は環境音より何 dB 大きいか、sec は長さ
  inject(overDb, sec = 1.2, floor = -60) {
    const fr = []
    for (let t = 0; t < sec; t += 0.016) { const env = Math.min(1, t / 0.08) * Math.min(1, (sec - t) / 0.25 + 0.3), db = floor + overDb * env + Math.sin(t * 40); fr.push({ t, dt: 0.016, db, rms: Math.pow(10, db / 20), peak: Math.pow(10, db / 20) * 1.4, f0: 140 + 10 * Math.sin(t * 7), clarity: 0.8, cent: 1100 }) }
    if (S.phase !== 'listen') { setPhase('listen') }
    finishListen(analyse(fr, floor))
    return S.roster
  },
  injectFrames(fr, floor = -60) { if (S.phase !== 'listen') { setPhase('listen') } finishListen(analyse(fr, floor)); return S.roster },
  // 計算だけを早送り（描かない）
  advance(sec, dt = 1 / 30) { for (let t = 0; t < sec; t += dt) update(dt, false) },
  analyse, rosterOf,
}
window.__mic = Mic
window.__haJs = true
boot().catch(e => { console.error(e); const d = document.createElement('div'); d.style.cssText = 'position:fixed;inset:auto 8px 8px;z-index:99;background:#fff;color:#b00;font:12px monospace;padding:8px;white-space:pre-wrap'; d.textContent = 'boot: ' + (e && e.stack || e); document.body.appendChild(d) })
