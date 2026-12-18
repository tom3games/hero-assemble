// 戦闘の計算。THREE に依存しない（node でも回せる）。見える個体 1 つが「重み w 人」を表す。
import { groundY } from './world.js?v=4'

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const lerp = (a, b, t) => a + (b - a) * t

// ---- 高さの表（毎コマ groundY を呼ばない）
const HX0 = -330, HZ0 = -340, HS = 2, HNX = 330, HNZ = 360
let HGRID = null
export function buildHeightCache() {
  if (HGRID) return
  HGRID = new Float32Array(HNX * HNZ)
  for (let j = 0; j < HNZ; j++) for (let i = 0; i < HNX; i++) HGRID[j * HNX + i] = groundY(HX0 + i * HS, HZ0 + j * HS)
}
export function gy(x, z) {
  if (!HGRID) return 0
  const fx = clamp((x - HX0) / HS, 0, HNX - 1.001), fz = clamp((z - HZ0) / HS, 0, HNZ - 1.001), i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j
  const a = HGRID[j * HNX + i], b = HGRID[j * HNX + i + 1], c = HGRID[(j + 1) * HNX + i], d = HGRID[(j + 1) * HNX + i + 1]
  return lerp(lerp(a, b, tx), lerp(c, d, tx), tz)
}

// ---- 種類の表
export const FT = {
  soldier: { hp: 130, dmg: 15, spd: 8.6, rng: 1.9, s: [1, 1, 1], atk: ['atkA', 'atkD', 'atkC'] },
  speed: { hp: 90, dmg: 14, spd: 11.5, rng: 1.8, s: [0.9, 1.03, 0.9], atk: ['atkD', 'atkB'] },
  heavy: { hp: 340, dmg: 22, spd: 6.8, rng: 2.2, s: [1.3, 1.1, 1.3], atk: ['atkC', 'atkB'] },
  flyer: { hp: 100, dmg: 13, spd: 12, rng: 2.2, s: [1, 1, 1], atk: ['atkA'], fly: true },
  energy: { hp: 130, dmg: 22, spd: 7.5, rng: 18, s: [1, 1, 1], atk: ['cast'], ranged: true },
  giant: { hp: 1100, dmg: 60, spd: 6.2, rng: 3.9, s: [2.1, 2.1, 2.1], atk: ['atkC'] },
  ranged: { hp: 90, dmg: 12, spd: 7.5, rng: 24, s: [1, 1, 1], atk: ['cast'], ranged: true },
  legend: { hp: 900, dmg: 48, spd: 9.5, rng: 2.7, s: [1.35, 1.35, 1.35], atk: ['atkC', 'atkA'] },
}
export const ET = {
  grunt: { hp: 110, dmg: 13, spd: 8.2, rng: 1.9, s: [1, 1, 1], atk: ['atkA', 'atkD'] },
  brute: { hp: 420, dmg: 24, spd: 6.5, rng: 2.3, s: [1.45, 1.3, 1.45], atk: ['atkC', 'atkB'] },
  titan: { hp: 1800, dmg: 70, spd: 5.5, rng: 4.6, s: [2.6, 2.6, 2.6], atk: ['atkC'] },
  wing: { hp: 100, dmg: 12, spd: 11, rng: 2.2, s: [1, 1, 1], atk: ['atkA'], fly: true },
  commander: { hp: 9000, dmg: 120, spd: 8, rng: 4.2, s: [4.3, 4.3, 4.3], atk: ['heavy', 'atkC'] },
}

// 魔法・特殊能力（味方だけ）: m 回分の攻撃をためて放つ
export const SPELL = { ranged: { kind: 'orbs', m: 4 }, energy: { kind: 'bolt', m: 4 }, legend: { kind: 'sweep', m: 4 }, heavy: { kind: 'disc', m: 3 } }
const SPELL_BUF = []
const GW = 80, GC = 8, GX0 = -320, GZ0 = -320
class Grid {
  constructor(n) { this.head = new Int32Array(GW * GW); this.next = new Int32Array(n) }
  build(units, team) {
    this.head.fill(-1)
    for (let i = 0; i < units.length; i++) { const u = units[i]; if (u.team !== team || u.st < 2 || u.st > 4) continue; const cx = clamp(((u.x - GX0) / GC) | 0, 0, GW - 1), cz = clamp(((u.z - GZ0) / GC) | 0, 0, GW - 1), c = cz * GW + cx; this.next[i] = this.head[c]; this.head[c] = i }
  }
}

export class Sim {
  constructor() {
    this.units = []; this.t = 0; this.mode = 'hold'; this.events = []; this.tick = 0
    this.gF = null; this.gE = null; this.acc = 0; this.battleT = 0
    this.stats = { aliveF: 0, aliveE: 0, remF: 0, remE: 0, totF: 0, totE: 0, killsF: 0, killsE: 0 }
    this.rs = 12345
    this.spellCD = 0; this.heroCD = 3; this.casting = 0
    this.ship = { st: 'none', x: 0, y: 360, z: -340, ch: 0, roll: 0, pitch: 0, hp: 1 }; this.sc = null
  }
  rnd() { this.rs = (this.rs * 16807) % 2147483647; return (this.rs - 1) / 2147483646 }
  mk(team, type, tbl) {
    const d = tbl[type]
    const u = {
      id: this.units.length, team, type, x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: team === 0 ? Math.PI : 0, tx: 0, tz: 0, hp: d.hp, hpMax: d.hp, w: 1, dmg: d.dmg, spd: d.spd, rng: d.rng, cd: this.rnd() * 0.6,
      st: 0, clip: 'idle', ft: this.rnd() * 10, sx: d.s[0], sy: d.s[1], sz: d.s[2], flags: 0, c1: 0, c2: 0, c3: 0, fly: d.fly ? 8 + this.rnd() * 10 : 0, pitch: 0, T: 0, kind: 'none', sxp: 0, szp: 0,
      tgt: -1, tgtT: this.rnd() * 0.5, deadT: 0, star: null, motion: 0, fade: 1, ranged: !!d.ranged, atk: d.atk, atkI: 0, appear: 0, hitFlash: 0, sp: 1, rim: 0.5, phase: this.rnd() * 6.28, isHero: false, spawnFx: false,
    }
    this.units.push(u); return u
  }
  reset() { this.sc = null; this.ship = { st: 'none', x: 0, y: 360, z: -340, ch: 0, roll: 0, pitch: 0, hp: 1 }; this.gF = this.gE = null; this.units.length = 0; this.t = 0; this.mode = 'hold'; this.events.length = 0; this.battleT = 0; this.tick = 0; this.spellCD = 0; this.heroCD = 3; this.casting = 0 }
  // 勝敗の計算用の集計
  recount() {
    const s = this.stats; s.aliveF = s.aliveE = 0; s.remF = s.remE = 0
    s.remFc = 0; const ws = this.wScale || 1
    for (const u of this.units) { if (u.st === 0 && u.team === 0 && u.T > this.t) { continue } if (u.st >= 5) continue; if (u.team === 0) { s.aliveF++; s.remFc += u.hp / u.hpMax * u.w; s.remF += u.hp / u.hpMax * u.w * ws } else { s.aliveE++; s.remE += u.hp / u.hpMax * u.w } }
  }
  strength() { let f = 0, e = 0; for (const u of this.units) { if (u.st === 6) continue; const v = u.hpMax * u.dmg * u.w; if (u.team === 0) f += v; else e += v } return { f, e } }
  emit(k, x, y, z, a, b, c, d) { if (this.events.length < 120) this.events.push({ k, x, y, z, a, b, c, d }) }

  step(dt) {
    this.t += dt; this.tick++
    const U = this.units, n = U.length
    // 登場
    for (let i = 0; i < n; i++) {
      const u = U[i]
      if (u.st === 0 && u.team === 0 && this.t >= u.T && u.T >= 0) {
        u.st = u.kind === 'hill' || u.kind === 'fly' ? 3 : 2
        if (u.kind === 'hill' || u.kind === 'fly') { u.x = u.sxp; u.z = u.szp; u.vx = u.vz = 0; u.clip = u.kind === 'fly' ? 'fly' : 'run'; u.arrive = true; u.y = (u.fly ? u.fly + gy(u.x, u.z) : gy(u.x, u.z)) }
        else { u.x = u.tx; u.z = u.tz; u.y = gy(u.x, u.z); u.clip = u.kind === 'drop' ? 'land' : 'stance'; u.ft = 0; u.appear = 0 }
        this.emit('appear', u.x, u.y, u.z, u.id)
      }
    }
    if (this.mode === 'hold') {
      for (let i = 0; i < n; i++) { const u = U[i]; if (u.st < 2 || u.st > 4) continue; this.moveHold(u, dt) }
      return
    }
    // 突撃・戦闘
    if (this.tick % 5 === 0 || !this.gF) { if (!this.gF) { this.gF = new Grid(n); this.gE = new Grid(n) } this.gF.build(U, 0); this.gE.build(U, 1) }
    this.battleT += dt; this.spellCD -= dt; this.heroCD -= dt
    const tempo = 1 + Math.min(1.8, this.battleT * 0.1)
    for (let i = 0; i < n; i++) {
      const u = U[i]
      if (u.st === 5) { u.deadT += dt; if (u.fl) { u.x += u.fvx * dt; u.z += u.fvz * dt; u.y += u.fvy * dt; u.fvy -= 24 * dt; const g = gy(u.x, u.z); if (u.y <= g && u.fvy < 0) { u.y = g; u.fl = 0; this.emit('thud', u.x, u.y, u.z, u.sx) } } if (u.deadT > 6) { u.st = 6 } continue }
      if (u.st < 2 || u.st > 4) continue
      if (u.bump > 0) u.bump -= dt
      this.think(u, dt, tempo)
    }
    if (this.sc) this.runScript(dt)
    if (this.tick % 10 === 0) this.recount()
  }
  moveHold(u, dt) {
    // 位置は決まった枠へ。走ってくる者は着くまで走る
    if (u.arrive) {
      const dx = u.tx - u.x, dz = u.tz - u.z, d = Math.hypot(dx, dz)
      if (d < 0.8) { u.arrive = false; u.st = 2; u.clip = 'stance'; u.pitch = 0; u.y = gy(u.x, u.z) + (u.fly ? u.fly : 0); this.emit('arrive', u.x, u.y, u.z, u.id) }
      else { const sp = Math.min(d / dt * 0.5, u.spd * (u.fly ? 2.4 : 1.15)); u.x += dx / d * sp * dt; u.z += dz / d * sp * dt; u.yaw = Math.atan2(dx, dz); u.y = gy(u.x, u.z) + (u.fly ? lerp(u.fly + 12, u.fly, 1 - Math.min(1, d / 120)) : 0); u.pitch = u.fly ? 1.1 : 0; u.motion = 1; u.sp = 1.15 }
    } else { u.y = gy(u.x, u.z) + (u.fly || 0); u.motion = 0; u.sp = 1 }
  }
  nearest(u, grid, maxCells) {
    const cx = clamp(((u.x - GX0) / GC) | 0, 0, GW - 1), cz = clamp(((u.z - GZ0) / GC) | 0, 0, GW - 1)
    let best = -1, bd = 1e9; const U = this.units
    for (let r = 0; r <= maxCells; r++) {
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (r > 0 && Math.abs(dx) !== r && Math.abs(dz) !== r) continue
        const x = cx + dx, z = cz + dz; if (x < 0 || z < 0 || x >= GW || z >= GW) continue
        for (let j = grid.head[z * GW + x]; j >= 0; j = grid.next[j]) { const o = U[j]; if (o.st < 2 || o.st > 4) continue; const d = (o.x - u.x) * (o.x - u.x) + (o.z - u.z) * (o.z - u.z); if (d < bd) { bd = d; best = j } }
      }
      if (best >= 0 && r >= 1) break
    }
    return best
  }
  think(u, dt, tempo) {
    const U = this.units, enemyGrid = u.team === 0 ? this.gE : this.gF
    if (u.knockT > 0) { u.knockT -= dt; u.st = 3; u.motion = 0; u.vx = u.vz = 0; u.fighting = false; if (u.knockT <= 0) { u.clip = 'stance' } return }
    u.tgtT -= dt
    let tg = u.tgt >= 0 ? U[u.tgt] : null
    if (!tg || tg.st < 2 || tg.st > 4 || u.tgtT <= 0) {
      u.tgtT = 0.35 + this.rnd() * 0.4
      const j = this.nearest(u, enemyGrid, 6); u.tgt = j; tg = j >= 0 ? U[j] : null
    }
    let dx, dz, d
    if (tg) { dx = tg.x - u.x; dz = tg.z - u.z; d = Math.hypot(dx, dz) } else { dx = 0; dz = u.team === 0 ? -50 - u.z : 50 - u.z; d = 99; if (Math.abs(dz) < 3) { dz = 0 } }
    const reach = u.rng + (tg ? (tg.sx - 1) * 0.6 : 0) + (u.sx - 1) * 0.5
    const fightRange = reach
    if (tg && d <= fightRange) {
      // 攻撃
      u.st = 4; u.motion = 0; u.yaw = Math.atan2(dx, dz); u.sp = 1.1
      if (!u.fighting) { u.fighting = true; u.clip = u.atk[(u.atkI++) % u.atk.length]; u.ft = this.rnd() * 8 }
      u.cd -= dt
      if (this.sc && this.sc.c < 0) this.sc.c = this.battleT
      if (u.isCommander && u.cd <= 0) { u.cd = 2.1 + this.rnd() * 0.6; u.clip = u.atk[(u.atkI++) % u.atk.length]; this.slam(u, tempo); return }
      if (u.cd <= 0) {
        u.cd = (u.ranged ? 0.9 : 0.6) / (1 + 0.15 * (u.sp - 1)) * (0.8 + this.rnd() * 0.5)
        const mul = this.sc ? (u.team === 0 ? this.sc.mulF : this.sc.mulE) * (this.sc.done ? 1.7 : 1) : 1
        const k = tg.isCommander ? Math.min(1.2, u.w / tg.w) : u.w / tg.w, dmg = u.dmg * tempo * k * (u.power || 1) * mul * (0.7 + this.rnd() * 0.6)
        // 魔法: 数回分の攻撃をためて範囲に放つ（ためた分の合計だけ。強さは同じ）
        if (u.cast) { if (tg.isCommander || u.cast.left <= 0) { this.release(u, tg) } else { u.cast.bank += dmg; if (--u.cast.left <= 0) this.release(u, tg); return } }
        else if (u.team === 0 && !tg.isCommander && SPELL[u.type] && (u.isHero ? this.heroCD <= 0 : this.spellCD <= 0 && this.casting < 20 && this.rnd() < 0.3)) {
          const sp = SPELL[u.type]; u.cast = { kind: u.isHero ? 'sweep' : sp.kind, left: sp.m - 1, bank: dmg, m: sp.m }; this.casting++
          if (u.isHero) this.heroCD = 3.2; else this.spellCD = 0.22
          this.emit('cast', u.x, u.y, u.z, u.cast.kind, u.id, sp.m * u.cd); return
        }
        if (tg.isHero && tg.hp - dmg <= 0 && this.sc && !this.sc.done) { tg.hp = Math.max(1, tg.hp) } else tg.hp -= dmg
        tg.hitFlash = 0.15
        if (u.ranged) this.emit('shot', u.x, u.y + 1.6, u.z, tg.x, tg.z, u.type, tg.id)
        else if (this.rnd() < 0.3) this.emit('hit', (u.x + tg.x) / 2, (u.y + tg.y) / 2 + 1.2, (u.z + tg.z) / 2, u.sx > 1.8 ? 2 : 1)
        if (tg.hp <= 0 && tg.st < 5) { this.kill(tg, dx / (d || 1), dz / (d || 1), u.sx > 1.8 ? 7 : 3.2, u.sx > 1.8 ? 6 : 3.5); if (u.team === 0) this.stats.killsF += tg.w; else this.stats.killsE += tg.w; this.emit('die', tg.x, tg.y, tg.z, tg.sx > 1.8 ? 2 : 1, tg.team) }
      }
      u.y = gy(u.x, u.z) + (u.fly ? lerp(u.y - gy(u.x, u.z), 1.5, 0.05) : 0)
      return
    }
    // 走る
    u.fighting = false; u.st = 3; u.clip = u.fly ? 'fly' : 'run'; u.motion = 1; u.sp = 1.0 + 0.3 * (u.charge ?? 0.5)
    let spd = u.spd * (0.95 + 0.3 * (u.charge ?? 0.5))
    if (tg) { const m = Math.max(0.0001, d); dx /= m; dz /= m } else { const m = Math.hypot(dx, dz); if (m > 0.5) { dx /= m; dz /= m } else { dx = dz = 0 } }
    // 離れる力（同じ陣営どうし）
    let sx = 0, sz = 0
    if ((this.tick + u.id) % 3 === 0) {
      const g = u.team === 0 ? this.gF : this.gE, cx = clamp(((u.x - GX0) / GC) | 0, 0, GW - 1), cz = clamp(((u.z - GZ0) / GC) | 0, 0, GW - 1); let cnt = 0
      for (let ddz = -1; ddz <= 1 && cnt < 8; ddz++) for (let ddx = -1; ddx <= 1 && cnt < 8; ddx++) { const x = cx + ddx, z = cz + ddz; if (x < 0 || z < 0 || x >= GW || z >= GW) continue; for (let j = g.head[z * GW + x]; j >= 0 && cnt < 8; j = g.next[j]) { if (j === u.id) continue; const o = U[j], ex = u.x - o.x, ez = u.z - o.z, dd = ex * ex + ez * ez, rr = 1.3 * Math.max(u.sx, o.sx); if (dd < rr * rr && dd > 1e-4) { const m = Math.sqrt(dd); sx += ex / m * (rr - m); sz += ez / m * (rr - m); cnt++ } } }
      u.sepx = sx; u.sepz = sz
    }
    const tvx = dx * spd + (u.sepx || 0) * 2.2, tvz = dz * spd + (u.sepz || 0) * 2.2
    const k = 1 - Math.exp(-6 * dt)
    u.vx += (tvx - u.vx) * k; u.vz += (tvz - u.vz) * k
    u.x += u.vx * dt; u.z += u.vz * dt
    if (Math.abs(u.vx) + Math.abs(u.vz) > 0.5) u.yaw = Math.atan2(u.vx, u.vz)
    const base = gy(u.x, u.z)
    u.y = base + (u.fly ? lerp(u.y - base, 4.5 + (u.id % 5), 0.04) : 0); u.pitch = u.fly ? 1.05 : 0
  }

  castEnd(u) { if (u.cast) { u.cast = null; this.casting = Math.max(0, this.casting - 1) } }
  // ためた魔法を放つ。範囲の敵を体力の低い順に倒し、残りは削る。合計はためた分と同じ
  release(u, tg) {
    const c = u.cast; this.castEnd(u)
    const U = this.units, kind = c.kind
    let cx = tg.x, cz = tg.z, ex = cx, ez = cz, R = 4.5
    const dx = tg.x - u.x, dz = tg.z - u.z, dl = Math.hypot(dx, dz) || 1, fx = dx / dl, fz = dz / dl
    if (kind === 'sweep') { const L = 9; cx = tg.x - fz * L; cz = tg.z + fx * L; ex = tg.x + fz * L; ez = tg.z - fx * L; R = 2.6 }
    else if (kind === 'orbs') R = 5.5
    else if (kind === 'disc') R = 7
    const near = SPELL_BUF; near.length = 0
    const minX = Math.min(cx, ex) - R, maxX = Math.max(cx, ex) + R, minZ = Math.min(cz, ez) - R, maxZ = Math.max(cz, ez) + R
    const g = this.gE, i0 = clamp(((minX - GX0) / GC) | 0, 0, GW - 1), i1 = clamp(((maxX - GX0) / GC) | 0, 0, GW - 1), j0 = clamp(((minZ - GZ0) / GC) | 0, 0, GW - 1), j1 = clamp(((maxZ - GZ0) / GC) | 0, 0, GW - 1)
    const sx = ex - cx, sz = ez - cz, sl = sx * sx + sz * sz
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (let k = g.head[j * GW + i]; k >= 0; k = g.next[k]) {
      const o = U[k]; if (o.st < 2 || o.st > 4 || o.isCommander) continue
      const t = sl > 0 ? clamp(((o.x - cx) * sx + (o.z - cz) * sz) / sl, 0, 1) : 0, px = cx + sx * t, pz = cz + sz * t, d = Math.hypot(o.x - px, o.z - pz)
      if (d <= R && near.length < 14) near.push(o)
    }
    if (tg.st >= 2 && tg.st <= 4 && !tg.isCommander && !near.includes(tg)) near.push(tg)
    near.sort((a, b) => a.hp - b.hp)
    let bank = c.bank, hits = 0; const kills = []
    for (const o of near) {
      if (bank <= 0) break
      const take = Math.min(bank, o.hp + 0.01); bank -= take; o.hp -= take; o.hitFlash = 0.35; o.bump = 0.4; hits++
      if (o.hp <= 0 && o.st < 5) {
        const ox = o.x - (kind === 'sweep' ? u.x : cx), oz = o.z - (kind === 'sweep' ? u.z : cz), od = Math.hypot(ox, oz) || 1
        this.kill(o, ox / od, oz / od, 7 + this.rnd() * 6, 8 + this.rnd() * 7); o.hitFlash = 0.9; kills.push(o.id)
        this.stats.killsF += o.w; this.emit('die', o.x, o.y, o.z, o.sx > 1.8 ? 2 : 1, o.team)
      }
    }
    this.events.push({ k: 'spell', kind, x: cx, y: gy(cx, cz), z: cz, ex, ez, ey: gy(ex, ez), id: u.id, tid: tg.id, n: hits, R, kills })
  }
  // 倒す（飛ばす向き・強さつき）。数は stats に入れる
  kill(tg, nx, nz, sp, up) {
    if (tg.cast) this.castEnd(tg)
    tg.st = 5; tg.clip = 'death'; tg.ft = 0; tg.deadT = 0; tg.motion = 0; tg.fighting = false; tg.hp = 0
    if (sp > 0 && !tg.isCommander) { const k = 1 / Math.max(1, tg.sx * 0.8); tg.fl = 1; tg.fvx = nx * sp * k; tg.fvz = nz * sp * k; tg.fvy = up * k; tg.yaw = Math.atan2(-nx, -nz) }
    if (tg.team === 1) this.stats.killsF += tg.w; else this.stats.killsE += tg.w
    this.emit('die', tg.x, tg.y, tg.z, tg.sx > 1.8 ? 2 : 1, tg.team)
    if (tg.isCommander) this.bossDown(tg)
  }
  // ボスの叩きつけ: 周りの味方をまとめて吹き飛ばす
  slam(u, tempo) {
    const fx = u.x + Math.sin(u.yaw) * 3.2, fz = u.z + Math.cos(u.yaw) * 3.2, R = 7.5
    this.emit('slam', fx, gy(fx, fz), fz, R)
    for (const o of this.units) {
      if (o.team !== 0 || o.st < 2 || o.st > 4) continue
      const ex = o.x - fx, ez = o.z - fz, d = Math.hypot(ex, ez); if (d > R) continue
      const dmg = (u.dmg * 3.2 * tempo * Math.max(1, u.w / o.w)) * (1 - d / R * 0.5) * (this.sc ? this.sc.mulE : 1)
      if (o.isHero) { o.hp = Math.max(1, o.hp - dmg * 0.25); o.knockT = 0.9; o.clip = 'knock'; continue }
      o.hp -= dmg; o.hitFlash = 0.2
      if (o.hp <= 0) this.kill(o, ex / (d || 1), ez / (d || 1), 9 + this.rnd() * 6, 7 + this.rnd() * 5)
    }
  }
  bossDown(b) { if (this.sc) { this.sc.mulE *= 0.7; this.sc.bossDown = this.battleT } this.emit('bossDown', b.x, b.y, b.z) }

  // ---- 戦いの台本: 巨大戦艦が来て一斉砲撃 → 立て直し → 反撃（気迫しだい）
  // K: 気迫 0..1。c: 最初に刃が交わった時刻
  setupScript(o) {
    this.casting = 0; this.spellCD = 0; this.heroCD = 3; for (const u of this.units) u.cast = null
    const K = o.K ?? 0.5
    this.sc = { K, c: -1, flags: 0, mulF: 1, mulE: 1, success: null, q: [], vol: null, done: false, bossDown: -1, end: 99 }
    this.ship = { st: 'none', x: 0, y: 360, z: -340, ch: 0, roll: 0, pitch: 0, hp: 1, fall: 0 }
  }
  aliveVis(team) { let n = 0; for (const u of this.units) if (u.team === team && u.st >= 2 && u.st <= 4 && !u.isHero && !u.isCommander) n++; return n }
  runScript(dt) {
    const s = this.sc, sh = this.ship; if (s.c < 0) return
    const T = this.battleT - s.c
    const at = (bit, t) => { if (!(s.flags & bit) && T >= t) { s.flags |= bit; return true } return false }
    const HX = SHIP.x, HY = SHIP.y, HZ = SHIP.z
    if (at(1, SC.come)) { sh.st = 'come'; this.emit('shipCome', HX, HY, HZ) }
    if (sh.st === 'come') { const u = clamp((T - SC.come) / 3.4, 0, 1), e = 1 - Math.pow(1 - u, 3); sh.x = HX; sh.y = lerp(380, HY, e); sh.z = lerp(-380, HZ, e); sh.pitch = lerp(-0.12, 0, e); if (u >= 1) sh.st = 'hover' }
    if (at(2, SC.charge)) { sh.st = 'charge'; this.emit('shipCharge', sh.x, sh.y, sh.z) }
    if (sh.st === 'charge') sh.ch = Math.min(1, sh.ch + dt / (SC.volley - SC.charge))
    if (at(4, SC.volley)) this.volley(0.42 + 0.12 * clamp(Math.log10(Math.max(10, this.n || 10)) / 4.5, 0, 1), 12, 0)
    if (at(8, SC.rally)) { this.emit('rally', 0, 0, 0); for (const u of this.units) if (u.team === 0 && u.knockT > 0) u.knockT = Math.min(u.knockT, 0.3) }
    if (at(16, SC.counter)) {
      // 反撃が決まるか: 気迫が高いほど決まる（少しだけ揺らぎ）。伝説級がいれば少し有利
      const leg = this.units.some(u => u.team === 0 && u.type === 'legend' && !u.isHero && u.st >= 2 && u.st <= 4) ? 0.04 : 0
      const p = s.K + leg + (this.rnd() - 0.5) * 0.2
      s.success = p >= SC.kth
      this.emit(s.success ? 'counter' : 'counterFail', sh.x, sh.y, sh.z)
      sh.ch = 0; sh.st = 'hover'
    }
    if (s.success === true) {
      if (at(32, SC.boom)) { sh.st = 'fall'; this.emit('shipBoom', sh.x, sh.y, sh.z) }
      if (sh.st === 'fall') { const u = clamp((T - SC.boom) / (SC.crash - SC.boom), 0, 1); sh.fall = u; sh.y = lerp(HY, gy(0, -112) + 6, u * u); sh.z = lerp(HZ, -112, u); sh.roll = u * 0.5; sh.pitch = u * 0.22 }
      if (at(64, SC.crash)) { sh.st = 'wreck'; this.crash(); s.mulF = 1.05 + 0.55 * s.K; s.mulE *= 0.9; s.done = true; s.end = T + 0.1 }
    } else if (s.success === false) {
      if (at(32, SC.counter + 1.0)) { sh.st = 'charge'; sh.ch = 0; this.emit('shipCharge', sh.x, sh.y, sh.z) }
      if (sh.st === 'charge') sh.ch = Math.min(1, sh.ch + dt / 1.4)
      if (at(64, SC.counter + 2.4)) { this.volley(0.5, 12, 1); s.mulF = 0.75; s.done = true; s.end = T; s.next = T + 4.6 }
      // 撃ち落とせなかった戦艦は、味方がいる限り撃ち続ける
      if (s.next && T >= s.next && sh.st !== 'leave') {
        if (this.aliveVis(0) > 0 && T < SC.counter + 22) { sh.st = 'charge'; sh.ch = 0.3; this.emit('shipCharge', sh.x, sh.y, sh.z); s.q.push({ t: T + 1.0, fire: 1 }); s.next = T + 4.6 }
        else { sh.st = 'leave'; this.emit('shipLeave', sh.x, sh.y, sh.z) }
      }
      if (sh.st === 'leave') { sh.y += dt * 22; sh.z -= dt * 30 }
    }
    // 砲撃の列
    for (let i = s.q.length - 1; i >= 0; i--) if (T >= s.q[i].t) { const b = s.q[i]; s.q.splice(i, 1); if (b.fire) this.volley(0.4, 9, 2); else this.beam(b) }
  }
  volley(frac, nBeams, which) {
    const s = this.sc, T = this.battleT - s.c
    s.vol = { left: Math.round(this.aliveVis(0) * frac), which }
    this.ship.st = 'fire'; this.ship.ch = 1
    this.emit('volley', this.ship.x, this.ship.y, this.ship.z, which)
    for (let i = 0; i < nBeams; i++) s.q.push({ t: T + i * 0.13 + this.rnd() * 0.05, i, n: nBeams })
  }
  beam(b) {
    const s = this.sc, sh = this.ship, U = this.units
    // 狙い: 生きている味方の固まり（主人公の近くは最後の 1 発だけ）
    let tx = 0, tz = 60, best = -1, bestN = -1
    for (let k = 0; k < 10; k++) {
      const j = (this.rnd() * U.length) | 0, u = U[j]
      if (u.team !== 0 || u.st < 2 || u.st > 4 || u.fly) continue
      if (u.isHero && b.i !== b.n - 1) continue
      let c = 0; for (let m = 0; m < 40; m++) { const o = U[(this.rnd() * U.length) | 0]; if (o.team === 0 && o.st >= 2 && o.st <= 4 && Math.abs(o.x - u.x) < 9 && Math.abs(o.z - u.z) < 9) c++ }
      if (c > bestN) { bestN = c; best = j }
    }
    if (best >= 0) { tx = U[best].x + (this.rnd() - 0.5) * 3; tz = U[best].z + (this.rnd() - 0.5) * 3 } else { tx = (this.rnd() - 0.5) * 60; tz = 20 + this.rnd() * 40 }
    if (b.i === b.n - 1) { const h = U.find(u => u.isHero); if (h && h.st >= 2 && h.st <= 4) { tx = h.x + 4.5; tz = h.z - 2 } }
    const off = (b.i / Math.max(1, b.n - 1) - 0.5) * SHIP.L * 0.62, ox = sh.x + off * Math.cos(SHIP.yaw), oy = sh.y - SHIP.L * 0.05, oz = sh.z - off * Math.sin(SHIP.yaw)
    this.events.push({ k: 'beam', x: tx, y: gy(tx, tz), z: tz, ox, oy, oz, i: b.i, n: b.n })
    const R = 8.5
    for (const u of U) {
      if (u.team !== 0 || u.st < 2 || u.st > 4) continue
      const ex = u.x - tx, ez = u.z - tz, d = Math.hypot(ex, ez); if (d > R) continue
      if (u.isHero) { u.knockT = 2.4; u.clip = 'knock'; u.hp = Math.max(1, u.hp * 0.6); continue }
      if (s.vol.left <= 0 && d > 3) continue
      if (s.vol.left > 0 || d <= 3) { s.vol.left--; this.kill(u, ex / (d || 1), ez / (d || 1), 10 + this.rnd() * 10 * (1 - d / R), 9 + this.rnd() * 10) }
    }
  }
  crash() {
    const s = this.sc, U = this.units, cx = 0, cz = -70
    this.emit('shipCrash', cx, gy(cx, cz), cz)
    // 墜ちた所の近くから順に、生きている敵の 3〜5 割を巻き込む
    const list = U.filter(u => u.team === 1 && u.st >= 2 && u.st <= 4 && !u.isCommander).map(u => [u, Math.hypot((u.x - cx) * 0.55, u.z - cz)]).sort((a, b) => a[1] - b[1])
    const take = Math.round(list.length * (0.3 + 0.15 * s.K))
    for (let i = 0; i < take; i++) { const [u] = list[i], ex = u.x - cx, ez = u.z - cz, d = Math.hypot(ex, ez) || 1; this.kill(u, ex / d, ez / d, 14 + this.rnd() * 12, 10 + this.rnd() * 12) }
    const b = U.find(u => u.isCommander); if (b && b.st >= 2 && b.st <= 4) { b.hp *= 0.55; b.knockT = 1.6 }
  }
}
// 台本の時刻（最初に刃が交わってからの秒）
export const SC = { come: 4.6, charge: 7.4, volley: 8.6, rally: 10.8, counter: 11.8, boom: 12.9, crash: 14.8, kth: 0.55 }
export const SHIP = { x: 0, y: 108, z: -135, L: 560, yaw: 0.38 }

// ---- 編成から見える個体を作る
export const HERO_DMG = 2.5, HERO_HP = 1.4, NC0 = 800, NCP = 0.35
export function buildFriendly(sim, roster, cap, rnd, keepHero) {
  if (!keepHero) sim.reset()
  // 主役（1 人目）は声の有無にかかわらず立っている
  const hero = keepHero || sim.mk(0, 'legend', FT); hero.isHero = true; hero.w = 1; hero.hp = hero.hpMax = 1400; hero.dmg = 52; hero.st = 2; hero.x = 0; hero.z = 46; hero.y = gy(0, 46); hero.yaw = Math.PI; hero.T = -1; hero.tx = 0; hero.tz = 46; hero.clip = 'stance'; hero.power = 1; hero.charge = 0.8
  const n = roster.valid ? roster.n : 0
  const vis = Math.min(n, cap)
  // 戦いの重み: 800 人を超えた分は効きを弱める（人数だけで勝てないように）
  const nc = n <= NC0 ? n : NC0 * Math.pow(n / NC0, NCP)
  const w = vis > 0 ? nc / vis : 1
  const counts = {}; let sum = 0
  const mix = roster.mix || {}
  const order = ['legend', 'giant', 'heavy', 'flyer', 'energy', 'ranged', 'speed', 'soldier']
  const legendVis = Math.min(Math.round(roster.legends || 0), Math.min(24, Math.floor(vis * 0.06) + (vis >= 20 ? 1 : 0)))
  counts.legend = legendVis; sum += legendVis
  for (const k of order) { if (k === 'legend' || k === 'soldier') continue; const c = Math.round(vis * (mix[k] || 0)); const cc = k === 'giant' ? Math.min(c, Math.max(0, Math.floor(vis * 0.04))) : c; counts[k] = cc; sum += cc }
  counts.soldier = Math.max(0, vis - sum); if (counts.soldier + sum > vis) counts.soldier = 0
  // 1〜数人の時: 最初の1人が普通の兵だけにならないよう、少人数では種類を散らす
  if (vis > 0 && vis <= 8) { const pool = ['soldier', 'speed', 'heavy', 'flyer', 'energy', 'legend', 'ranged', 'giant']; for (const k of order) counts[k] = 0; for (let i = 0; i < vis; i++) counts[pool[(i + Math.floor((roster.f ? roster.f.high * 3 : 0))) % pool.length]]++; if (roster.elite > 1.3 && vis <= 3) { counts.legend++; counts.soldier = Math.max(0, counts.soldier - 1) } }
  const units = []
  for (const k of order) for (let i = 0; i < (counts[k] || 0); i++) { const u = sim.mk(0, k, FT); u.w = w; u.dmg *= HERO_DMG; u.hp = u.hpMax = u.hp * HERO_HP; u.power = roster.power; u.charge = roster.charge; if (roster.elite > 1.01 && vis <= 8) { u.hp = u.hpMax = u.hp * roster.elite * 1.3; u.dmg *= roster.elite } units.push(u) }
  hero.power = 1 + (roster.power - 1) * 0.3
  sim.vis = units.length; sim.n = n; sim.weight = w; sim.wScale = nc > 0 ? n / nc : 1; sim.K = roster.K ?? 0.5
  return { hero, units }
}

export function buildEnemy(sim, E = 3000, cap = 2600, rnd) {
  const vis = Math.min(E, cap), w = E / vis
  const comp = { grunt: 0.86, brute: 0.095, wing: 0.035, titan: 0.01 }
  const cmd = sim.mk(1, 'commander', ET); cmd.w = 1; cmd.st = 2; cmd.x = 0; cmd.z = -118; cmd.y = gy(0, -118); cmd.isCommander = true; cmd.power = 1; cmd.charge = 0.3; cmd.hp = cmd.hpMax = 26000; cmd.z = -64; cmd.y = gy(0, -64)
  const list = []
  for (const k of ['titan', 'brute', 'wing', 'grunt']) { const c = k === 'grunt' ? vis - list.length : Math.round(vis * comp[k]); for (let i = 0; i < c; i++) { const u = sim.mk(1, k, ET); u.w = w; u.power = 1; u.charge = 0.5; list.push(u) } }
  // 並べる: 前列にブルート、奥に大型、中は兵。2 m 間隔で 100 m 幅
  const front = -46, sx = 2.25, sz = 2.35
  const rowW = Math.min(110, Math.max(20, Math.ceil(Math.sqrt(list.length * 1.8))))
  const ground = list.filter(u => !u.fly), air = list.filter(u => u.fly)
  const pr = { brute: 0, grunt: 1, titan: 2 }
  ground.sort((a, b) => (pr[a.type] - pr[b.type]) + (sim.rnd() - 0.5) * 0.9)
  ground.forEach((u, i) => {
    const row = Math.floor(i / rowW), col = i % rowW
    const x = (col - (rowW - 1) / 2) * sx + (sim.rnd() - 0.5) * 0.9 + ((row & 1) ? sx * 0.5 : 0)
    const z = front - row * sz - (sim.rnd() - 0.5) * 0.8
    u.tx = x; u.tz = z; u.x = x; u.z = z; u.y = gy(x, z); u.st = 2; u.T = -1; u.clip = 'stance'; u.ft = sim.rnd() * 10
    if (u.type === 'titan') { u.tx = x; u.tz = z - 6 }
  })
  air.forEach((u, i) => { u.x = (sim.rnd() - 0.5) * 200; u.z = -60 - sim.rnd() * 100; u.tx = u.x; u.tz = u.z; u.fly = 10 + sim.rnd() * 30; u.y = gy(u.x, u.z) + u.fly; u.st = 2; u.clip = 'fly'; u.pitch = 0.9; u.yaw = 0 })
  sim.enemyList = list; sim.cmd = cmd
  return { cmd, list }
}

// ---- 味方の並び（枠）
export function layoutFriendly(sim, hero, units, rnd) {
  const N = units.length
  const prio = { giant: 0, heavy: 1, legend: 1.5, soldier: 2, speed: 2.4, energy: 3.2, ranged: 4 }
  const gnd = units.filter(u => !u.fly), air = units.filter(u => u.fly)
  gnd.sort((a, b) => (prio[a.type] - prio[b.type]) + (sim.rnd() - 0.5) * 0.7)
  const sx = 2.5, sz = 2.7
  const rowW = N <= 24 ? 6 : Math.min(80, Math.max(8, Math.ceil(Math.sqrt(gnd.length * 1.9))))
  const slots = []
  const rows = Math.ceil(gnd.length / rowW)
  for (let r = 0; r < rows; r++) for (let c = 0; c < rowW; c++) slots.push({ r, c, ax: Math.abs(c - (rowW - 1) / 2) })
  slots.sort((a, b) => a.r - b.r || a.ax - b.ax)
  gnd.forEach((u, i) => {
    const s = slots[i], x = (s.c - (rowW - 1) / 2) * sx + (sim.rnd() - 0.5) * 0.8 + ((s.r & 1) ? sx * 0.5 : 0), z = 52 + s.r * sz + (sim.rnd() - 0.5) * 0.8 + (N <= 24 ? 0 : 0)
    u.tx = x; u.tz = z
    if (N <= 24) { const a = (i / Math.max(1, N)) * 2.4 - 1.2; u.tx = Math.sin(a) * (7 + (i % 3) * 3); u.tz = 50 + Math.cos(a) * 4 + (i % 3) * 3.2 + (i > 1 ? 2 : 0) }
  })
  air.forEach((u, i) => { u.tx = (sim.rnd() - 0.5) * Math.min(150, 20 + air.length * 3); u.tz = 56 + sim.rnd() * Math.min(60, 10 + air.length * 1.2); u.fly = 7 + sim.rnd() * 15 })
}

// ---- 登場の計画（時刻・出方）
export function planSpawns(sim, hero, units, dur = 7) {
  const N = units.length
  const evs = []
  const kindsFirst = ['drop', 'lightning', 'portal', 'ground', 'drop', 'drop', 'lightning', 'portal', 'ground', 'drop']
  const rest = units.slice()
  // 最初の数人: 種類を変えて見せる。普通の兵・速い・重いを先頭へ
  const want = ['soldier', 'speed', 'heavy', 'energy', 'flyer', 'ranged']
  const first = []
  for (const k of want) { const i = rest.findIndex(u => u.type === k); if (i >= 0) first.push(rest.splice(i, 1)[0]) }
  while (first.length < 3 && rest.length) first.push(rest.shift())
  const indiv = first.concat(rest.splice(0, Math.max(0, Math.min(rest.length, 14 - first.length))))
  let t = 0.6
  indiv.forEach((u, k) => {
    u.T = t
    let kind = kindsFirst[k % kindsFirst.length]
    if (u.fly && k > 2) kind = 'fly'
    if (u.type === 'legend') kind = 'pillar'
    if (u.type === 'giant') kind = 'ground'
    u.kind = kind
    if (kind === 'fly') { u.sxp = u.tx + (sim.rnd() - 0.5) * 60; u.szp = 330; u.T = t - 0.1 }
    evs.push({ t: u.T, kind, ids: [u.id], x: u.tx, z: u.tz })
    t += Math.max(0.07, 0.62 * Math.pow(0.82, k))
  })
  // 大量の部隊（登場は 2 つ目の段階から加速）
  const R = rest.length
  if (R > 0) {
    const tEnd = Math.max(t + 0.8, 0.6 + dur)
    // 特別な登場: 伝説・巨大・飛行は固有の出方。あとは丘と空から
    const sp = { pillar: [], ground: [], fly: [], hill: [], drop: [] }
    for (const u of rest) { if (u.type === 'legend') sp.pillar.push(u); else if (u.type === 'giant') sp.ground.push(u); else if (u.fly) sp.fly.push(u); else (sim.rnd() < 0.6 ? sp.hill : sp.drop).push(u) }
    const batches = []
    const mkBatch = (kind, arr) => { let i = 0, sz = kind === 'pillar' || kind === 'ground' ? 1 : Math.max(2, Math.round(arr.length * 0.015)); while (i < arr.length) { const take = Math.min(arr.length - i, sz); batches.push({ kind, list: arr.slice(i, i + take) }); i += take; if (kind !== 'pillar' && kind !== 'ground') sz = Math.ceil(sz * 1.5) } }
    for (const k of ['hill', 'drop', 'fly', 'ground', 'pillar']) mkBatch(k, sp[k])
    // 時刻: 加速（間隔が短くなる）。種類ごとに混ぜる
    batches.sort((a, b) => sim.rnd() - 0.5)
    const B = batches.length
    batches.forEach((b, j) => {
      const u01 = Math.pow((j + 0.5) / B, 0.62)
      const bt = t + (tEnd - t) * u01
      // 巨大・伝説は後半に寄せる
      const bt2 = b.kind === 'pillar' || b.kind === 'ground' ? t + (tEnd - t) * (0.5 + 0.5 * u01) : bt
      const lead = b.kind === 'hill' ? 2.4 : b.kind === 'fly' ? 1.8 : 0
      let cx = 0, cz = 0
      b.list.forEach((u, i) => {
        u.kind = b.kind; u.T = Math.max(0.6, bt2 - lead) + i * 0.012
        if (b.kind === 'hill') { u.sxp = u.tx * 1.4 + (sim.rnd() - 0.5) * 40; u.szp = 240 + sim.rnd() * 60 }
        if (b.kind === 'fly') { u.sxp = u.tx + (sim.rnd() - 0.5) * 120; u.szp = 330 + sim.rnd() * 60 }
        cx += u.tx; cz += u.tz
      })
      evs.push({ t: bt2, kind: b.kind, ids: b.list.map(u => u.id), x: cx / b.list.length, z: cz / b.list.length, big: b.list.length })
    })
  }
  evs.sort((a, b) => a.t - b.t)
  sim.spawnPlan = evs
  sim.spawnEnd = Math.max(...units.map(u => u.T + (u.kind === 'hill' || u.kind === 'fly' ? 2.8 : 0.4)), 1.4)
  return evs
}

// ---- 決着の判定（ゲームと釣り合いの試験で同じ物を使う）。bt: 戦いが始まってからの秒
export function battleOver(sim, bt) {
  sim.recount(); const st = sim.stats, sc = sim.sc, hero = sim.units.find(u => u.isHero)
  const hAlive = hero && hero.st < 5 ? 1 : 0, fAlive = st.remFc + hAlive, fMax = Math.max(1, (sim.n || 0) / (sim.wScale || 1))
  const fGone = fAlive < 0.04 * fMax + (fMax < 5 ? 0.3 : 0), eGone = st.remE < 0.04 * 3000
  const T = sc && sc.c >= 0 ? sim.battleT - sc.c : -1
  if (fGone && (!sc || T < SC.come - 0.5)) return true // 戦艦が来る前に全滅
  if (sc && !sc.done) return bt > 44
  if ((fGone || eGone) && T > sc.end + 1.5) return true
  return bt > 40 || (sc && T > sc.end + 16)
}
export function verdict(sim) {
  sim.recount(); const st = sim.stats, hero = sim.units.find(u => u.isHero), h = hero && hero.st < 5 ? 1 : 0
  const remFc = st.remFc + h
  return { win: remFc > 0 && (st.aliveE === 0 || remFc > st.remE), remF: st.remF + h, remFc, remE: st.remE }
}
