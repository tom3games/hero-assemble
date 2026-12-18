// 声の解析。録音・保存・送信はしない（この端末の中で数字にするだけ）。
// 流れ: Mic.open() → Mic.calibrate() で環境音 → Mic.listen() で発声開始〜終了を決める → analyse(frames, floorDb) で特徴量 → rosterOf(特徴量) で編成
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const lerp = (a, b, t) => a + (b - a) * t
const median = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] }
const quant = (a, q) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * q))] }
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0
const std = a => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) * (x - m)))) }

export const CFG = {
  onsetMs: 100, minVoicedMs: 120, silenceEndMs: 650, maxSec: 3, calibSec: 0.8, waitSec: 9,
  onDb: 9, offDb: 6, // 環境音の中央値より何 dB 上で「声」とするか
  // 人数の梯子: S(0..1) → log10(人数)
  ladder: [[0, 0], [0.1, 0.2], [0.2, 0.9], [0.35, 1.9], [0.5, 2.7], [0.65, 3.5], [0.8, 4.1], [0.9, 4.6], [0.97, 5.0], [1, 5.3]],
  // 招集人数の段階（原文16章）
  levels: [[0, 0], [1, 1], [2, 3], [4, 7], [8, 15], [16, 30], [31, 60], [61, 100], [101, 200], [201, 500], [501, 1000], [1001, 2500], [2501, 5000], [5001, 10000], [10001, 20000], [20001, 30000], [30001, 50000], [50001, 100000], [100001, Infinity]],
}
export function levelOf(n) { let lv = 0; for (let i = 0; i < CFG.levels.length; i++) if (n >= CFG.levels[i][0]) lv = i; return lv }

// ---- YIN（基本周波数）。buf は時間波形。2 サンプルずつ平均して軽くする
export function yin(buf, sr) {
  const N = buf.length >> 1, x = new Float32Array(N)
  for (let i = 0; i < N; i++) x[i] = (buf[2 * i] + buf[2 * i + 1]) * 0.5
  const fs = sr / 2, W = N >> 1, tauMin = Math.floor(fs / 500), tauMax = Math.min(W - 1, Math.floor(fs / 70))
  const d = new Float32Array(tauMax + 2)
  for (let tau = 1; tau <= tauMax; tau++) { let s = 0; for (let j = 0; j < W; j++) { const e = x[j] - x[j + tau]; s += e * e } d[tau] = s }
  let run = 0; const dn = new Float32Array(tauMax + 2); dn[0] = 1
  for (let tau = 1; tau <= tauMax; tau++) { run += d[tau]; dn[tau] = run > 0 ? d[tau] * tau / run : 1 }
  let tau = -1
  for (let t = tauMin; t <= tauMax - 1; t++) { if (dn[t] < 0.15) { while (t + 1 <= tauMax && dn[t + 1] < dn[t]) t++; tau = t; break } }
  if (tau < 0) { let mn = 1, mi = -1; for (let t = tauMin; t <= tauMax; t++) if (dn[t] < mn) { mn = dn[t]; mi = t } if (mn < 0.35) tau = mi }
  if (tau < 0) return { f0: 0, clarity: 0 }
  const a = dn[tau - 1] ?? dn[tau], b = dn[tau], c = dn[tau + 1] ?? dn[tau], den = a - 2 * b + c
  const ref = tau + (Math.abs(den) > 1e-9 ? 0.5 * (a - c) / den : 0)
  return { f0: fs / ref, clarity: clamp(1 - dn[tau], 0, 1) }
}

// ---- マイク
export const Mic = (() => {
  let stream = null, ctx = null, src = null, an = null, tbuf = null, fbuf = null, timer = 0
  let floorDb = -60, floorRms = 0.001
  const st = { err: '', db: -100, lastFrame: null, settings: null }
  async function open() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { st.err = 'none'; throw Object.assign(new Error('no getUserMedia'), { kind: 'none' }) }
    const AC = window.AudioContext || window.webkitAudioContext
    // iPhone: 通話用の音声処理（エコー消し）を使うと、マイクを閉じた後も BGM が極端に小さくなる。叫ぶ間はゲームの音を止めているので要らない（2026-12-18 本人「BGM が全く聞こえない」）
    if (stream) release()   // 先に閉じる（release は音の箱も閉じるので、作る前に）
    try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record' } catch (e) {}
    if (!ctx || ctx.state === 'closed') ctx = new AC()
    try { ctx.resume().catch(() => {}) } catch (e) {}
    const fail = e => { try { ctx.close().catch(() => {}) } catch (x) {} ctx = null; throw e }
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } }) }
    catch (e) {
      if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) { st.err = 'denied'; fail(Object.assign(e, { kind: 'denied' })) }
      if (e && (e.name === 'NotFoundError' || e.name === 'DevicesNotFoundError')) { st.err = 'none'; fail(Object.assign(e, { kind: 'none' })) }
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }) }
      catch (e2) { st.err = e2 && e2.name === 'NotAllowedError' ? 'denied' : 'none'; fail(Object.assign(e2, { kind: st.err })) }
    }
    try { const tr = stream.getAudioTracks()[0]; st.settings = tr && tr.getSettings ? tr.getSettings() : null; tr && tr.addEventListener('ended', () => { st.err = 'ended' }) } catch (e) {}
    if (ctx.state === 'suspended') { try { await ctx.resume() } catch (e) {} }
    src = ctx.createMediaStreamSource(stream)
    an = ctx.createAnalyser(); an.fftSize = 2048; an.smoothingTimeConstant = 0
    src.connect(an) // スピーカーにはつながない
    tbuf = new Float32Array(an.fftSize); fbuf = new Float32Array(an.frequencyBinCount)
    return true
  }
  function prime() { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; if (!ctx || ctx.state === 'closed') ctx = new AC(); try { ctx.resume().catch(() => {}) } catch (e) {} }
  function release() {
    clearInterval(timer); timer = 0
    if (stream) { stream.getTracks().forEach(t => { try { t.stop() } catch (e) {} }); stream = null }
    if (src) { try { src.disconnect() } catch (e) {} src = null }
    an = null
    // マイク用の音の箱も閉じ、iPhone に「再生だけ」に戻すと伝える（BGM の音量が戻る）
    if (ctx) { try { ctx.close().catch(() => {}) } catch (e) {} ctx = null }
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback' } catch (e) {}
  }
  const isOpen = () => !!stream && stream.getAudioTracks().some(t => t.readyState === 'live')
  function measure(withPitch) {
    an.getFloatTimeDomainData(tbuf)
    let s = 0, pk = 0; for (let i = 0; i < tbuf.length; i++) { const v = tbuf[i]; s += v * v; const a = v < 0 ? -v : v; if (a > pk) pk = a }
    const rms = Math.sqrt(s / tbuf.length), db = 20 * Math.log10(rms + 1e-9)
    let f0 = 0, clarity = 0, cent = 0
    if (withPitch) { const y = yin(tbuf, ctx.sampleRate); f0 = y.f0; clarity = y.clarity }
    an.getFloatFrequencyData(fbuf)
    const binHz = ctx.sampleRate / an.fftSize; let sw = 0, sp = 0
    for (let i = 2; i < fbuf.length; i++) { const p = Math.pow(10, fbuf[i] / 10); sw += p * i * binHz; sp += p }
    cent = sp > 0 ? sw / sp : 0
    return { rms, db, peak: pk, f0, clarity, cent }
  }
  // 環境音を測る（この間はゲームの音を鳴らさない）
  function calibrate(sec = CFG.calibSec) {
    return new Promise(ok => {
      if (!an) return ok(floorDb)
      const vals = [], rs = [], t0 = performance.now()
      const iv = setInterval(() => {
        const m = measure(false); vals.push(m.db); rs.push(m.rms)
        if (performance.now() - t0 > sec * 1000) { clearInterval(iv); floorDb = clamp(median(vals), -85, -25); floorRms = median(rs); ok(floorDb) }
      }, 20)
    })
  }
  // 発声を待ち、始まりと終わりを決めて frames を返す。ゲームの音は呼ぶ側で止めておく
  // onFrame(frame, phase) は毎コマ（見せ場の反応用）。戻りは { frames, floorDb, reason }
  function listen({ onFrame, signal } = {}) {
    return new Promise(done => {
      if (!an) return done({ frames: [], floorDb, reason: 'noMic' })
      const frames = [], pre = []; let phase = 'wait', onsetAcc = 0, lastVoiced = 0, t0 = 0, tw0 = performance.now(), last = performance.now(), tick = 0, startT = 0
      const onThr = floorDb + CFG.onDb, offThr = floorDb + CFG.offDb
      clearInterval(timer)
      const finish = reason => { clearInterval(timer); timer = 0; done({ frames, floorDb, reason }) }
      timer = setInterval(() => {
        if (!an) return finish('lost')
        const now = performance.now(), dt = (now - last) / 1000; last = now; tick++
        const m = measure(tick % 2 === 0 || phase === 'rec' && tick % 2 === 1 ? true : false)
        const fr = { t: 0, rms: m.rms, db: m.db, f0: m.f0, clarity: m.clarity, cent: m.cent, peak: m.peak, dt }
        st.db = m.db; st.lastFrame = fr
        if (signal && signal.aborted) return finish('abort')
        if (phase === 'wait') {
          pre.push(fr); if (pre.length > 8) pre.shift()
          if (m.db > onThr) onsetAcc += dt * 1000; else onsetAcc = 0
          onFrame && onFrame(fr, 'wait')
          if (onsetAcc >= CFG.onsetMs) { phase = 'rec'; startT = now - onsetAcc; for (const p of pre) frames.push(p); lastVoiced = now }
          else if ((now - tw0) / 1000 > CFG.waitSec) return finish('timeout')
        } else {
          frames.push(fr); onFrame && onFrame(fr, 'rec')
          if (m.db > offThr) lastVoiced = now
          if (now - lastVoiced > CFG.silenceEndMs || (now - startT) / 1000 >= CFG.maxSec) return finish('end')
        }
      }, 16)
    })
  }
  return { open, close: release, release, isOpen, calibrate, listen, prime, st, get floor() { return floorDb }, set floor(v) { floorDb = v }, get ctx() { return ctx } }
})()

// ---- 特徴量（原文12章の項目）
export function analyse(frames, floorDb) {
  const thr = floorDb + CFG.offDb
  // 終了判定用の無音（後ろ）は捨てる
  let last = frames.length - 1; while (last >= 0 && frames[last].db <= thr) last--
  let first = 0; while (first < frames.length && frames[first].db <= thr) first++
  const fr = last >= first ? frames.slice(first, last + 1) : []
  const F = { valid: false, n: fr.length }
  if (!fr.length) return F
  let tAcc = 0; for (const f of fr) { f.t = tAcc; tAcc += f.dt || 0.016 }
  const dur = tAcc
  const voiced = fr.filter(f => f.db > thr)
  const voicedDur = voiced.reduce((a, f) => a + (f.dt || 0.016), 0)
  if (voicedDur * 1000 < CFG.minVoicedMs) return F
  const over = voiced.map(f => f.db - floorDb)
  const rmsArr = voiced.map(f => f.rms)
  const meanOver = mean(over), q90 = quant(over, 0.9), peakOver = Math.max(...over)
  const pf = voiced.filter(f => f.f0 > 0 && f.clarity > 0.5)
  const f0s = pf.map(f => f.f0)
  const medF0 = f0s.length >= 3 ? median(f0s) : 0
  const semis = medF0 ? f0s.map(f => 12 * Math.log2(f / medF0)) : []
  const pitchStd = std(semis), pitchRatio = voiced.length ? pf.length / voiced.length : 0
  const cvDb = meanOver > 0 ? std(over) / meanOver : 0
  // 立ち上がり
  const peakR = Math.max(...rmsArr), meanR0 = mean(rmsArr); let tAtt = dur
  // 立ち上がり: 出だしから声の平均の強さに届くまでの時間（最後に山が来る叫びでも測れる）
  for (const f of fr) if (f.rms >= meanR0 * 0.8) { tAtt = f.t; break }
  // 最後の勢い: 終わり 25% の区間
  const tailFr = voiced.slice(Math.floor(voiced.length * 0.75)), tailR = mean(tailFr.map(f => f.rms))
  const meanR = mean(rmsArr)
  // 発声のリズム: 滑らかにした音量の山の数と間隔のそろい
  const sm = []; const k = 2   // 速く言う「アッ・セン・ブル」の短い切れ目も拍に数える（4 だと 50ms の切れ目が均されて消えた。2026-12-18）
  for (let i = 0; i < fr.length; i++) { let s = 0, c = 0; for (let j = Math.max(0, i - k); j <= Math.min(fr.length - 1, i + k); j++) { s += fr[j].rms; c++ } sm.push(s / c) }
  const pk = []; for (let i = 2; i < sm.length - 2; i++) if (sm[i] > sm[i - 2] && sm[i] >= sm[i + 2] && sm[i] > peakR * 0.4 && (!pk.length || fr[i].t - fr[pk[pk.length - 1]].t > 0.12)) pk.push(i)
  // はっきりした谷で区切れた山だけを拍に数える（ゆらぎの小さな山は前の山にまとめる）
  for (let i = pk.length - 1; i >= 1; i--) { let lo = Infinity; for (let j = pk[i - 1]; j <= pk[i]; j++) lo = Math.min(lo, sm[j]); if (lo > 0.62 * Math.min(sm[pk[i]], sm[pk[i - 1]])) { if (sm[pk[i]] > sm[pk[i - 1]]) pk[i - 1] = pk[i]; pk.splice(i, 1) } }
  const gaps = []; for (let i = 1; i < pk.length; i++) gaps.push(fr[pk[i]].t - fr[pk[i - 1]].t)
  const regular = gaps.length >= 2 ? clamp(1 - std(gaps) / (mean(gaps) + 1e-6), 0, 1) : 0.4
  // 発声中の無音区間
  const silentFrames = fr.filter(f => f.db <= thr).length
  const gapRatio = silentFrames / fr.length
  const cent = mean(voiced.filter(f => f.cent > 0).map(f => f.cent))
  const clarity = pf.length ? mean(pf.map(f => f.clarity)) : 0.3
  Object.assign(F, {
    valid: true, dur, voicedDur, meanOver, q90, peakOver, medF0, pitchStd, pitchRatio, cvDb, tAtt, tail: meanR > 0 ? clamp(tailR / (peakR + 1e-9), 0, 1) : 0, sylls: pk.length, regular, gapRatio, cent, clarity,
    floorDb,
  })
  // 0..1 へ正規化
  const loudDb = 0.6 * meanOver + 0.4 * q90
  F.n01 = {
    vol: clamp((loudDb - 8) / 40, 0, 1),
    dur: clamp((Math.min(voicedDur, 1.3) - 0.15) / 2.2, 0, 1),   // 1.3秒より長く伸ばしても増えない（2026-12-18）
    power: clamp(((q90 + peakOver) * 0.5 - 12) / 36, 0, 1),
    finish: clamp(F.tail * 1.15 - 0.1, 0, 1) * clamp(F.n01 ? 1 : 1, 0, 1),
    stab: clamp(1 - (0.9 * cvDb + 0.8 * gapRatio + 0.05 * pitchStd), 0, 1),
    attack: clamp(1 - (tAtt - 0.04) / 0.3, 0, 1),
    infl: clamp(pitchStd / 4.5, 0, 1) * clamp(pitchRatio * 1.5, 0, 1),
    rhythm: clamp(Math.min(pk.length, 4) / 4 * (0.5 + 0.5 * regular), 0, 1),
    high: medF0 ? clamp(Math.log2(medF0 / 80) / Math.log2(420 / 80), 0, 1) : 0.5,
    bright: clamp(((cent || 1200) - 500) / 2200, 0, 1),
    clarity: clamp(clarity, 0, 1),
  }
  const n = F.n01
  n.low = 1 - n.high
  // 時間切れまで伸ばした声は、切れた所が「最後の勢い」に見えるので数えない（2026-12-18 本人「長い間声出してたらめっちゃ集まる」）
  if (voicedDur >= CFG.maxSec - 0.3) { n.finish *= 0.25; n.vol *= 0.72 }
  // 長さのちょうど良さ: 短すぎ・長すぎは弱い（「アッセンブル！」1 回分が一番）
  const vd = voicedDur
  n.durFit = vd < 0.3 ? 0 : vd < 0.85 ? (vd - 0.3) / 0.55 : vd <= 1.8 ? 1 : clamp(1 - (vd - 1.8) / 2, 0.4, 1)  // 長く伸ばすほど得、にしない（2026-12-18）
  // 声の大きさのちょうど良さ: 映画のキャプテンは小さめの声で言い切る（2026-12-18 本人「本物みたいにやったら全然負ける」）
  // 床から 16〜30dB が一番。怒鳴るほど下がる（0.35 まで）。小さすぎると 0
  n.volFit = loudDb < 8 ? 0 : loudDb < 16 ? (loudDb - 8) / 8 : loudDb <= 30 ? 1 : clamp(1 - 0.65 * (loudDb - 30) / 20, 0.35, 1)
  // 語尾: 下がって言い切るのが本物。上ずって張り上げるほど弱い
  let endFall = 0
  if (pf.length >= 8 && medF0) { const cut = Math.floor(pf.length * 0.7), hd = pf.slice(0, cut).map(f => f.f0), tl = pf.slice(cut).map(f => f.f0); endFall = 12 * Math.log2(median(tl) / median(hd)) }
  F.endFall = endFall
  n.settle = endFall <= 0.5 ? 1 : clamp(1 - (endFall - 0.5) / 5, 0.2, 1)
  // 落ち着き: 声に芯がある（息やノイズでない）・金切り声でない・語尾が下がる
  n.calm = clamp(0.45 * n.settle + 0.30 * (1 - n.bright) + 0.25 * n.stab, 0, 1)
  // 張り → 芯: 声らしさで見る（明るさ＝怒鳴りを得にしない）
  n.tension = clamp(0.6 * n.clarity + 0.4 * clamp(pitchRatio * 1.4, 0, 1), 0, 1)
  // 間合い: 「アッ・セン・ブル」と区切れているか（3〜4 拍で一番）
  n.beat = clamp((pk.length <= 1 ? 0.15 : pk.length === 2 ? 0.55 : pk.length <= 5 ? 1 : 0.7) * (0.55 + 0.45 * regular), 0, 1)
  // 気迫（声の大きさを入れない）: 最後の勢い・間合い・張り・長さ・立ち上がり・抑揚・安定
  F.K = clamp(0.20 * n.beat + 0.18 * n.tension + 0.16 * n.calm + 0.14 * n.durFit + 0.12 * n.volFit + 0.10 * n.finish + 0.05 * n.attack + 0.05 * n.stab, 0, 1)
  // 人数: 大きさは「ちょうど良さ」で数える（怒鳴っても増えない）。気迫が乗るほど増える
  const Kc = clamp((F.K - 0.55) / 0.35, 0, 1)   // 気迫が並より上の分だけ人数に効く
  F.S = clamp(0.30 * n.volFit + 0.05 * n.dur + 0.65 * Kc, 0, 1)
  // 結果の「あなたの叫び」用: 毎コマの声の大きさ（床からの dB）を 40 本に間引いた物と、長さ（秒）
  F.secs = dur; F.env = []
  for (let b = 0, N = 40; b < N; b++) { const i0 = Math.floor(b * fr.length / N), i1 = Math.max(i0 + 1, Math.floor((b + 1) * fr.length / N)); let m = 0; for (let i = i0; i < i1 && i < fr.length; i++) m = Math.max(m, fr[i].db - floorDb); F.env.push(clamp(m / 45, 0, 1)) }
  return F
}

// ---- 人数へ（段階つき・指数的）。rand は 0..1 を返す関数（再現できるよう seed を使う）
export function countOf(S, rand) {
  if (S < 0.04) return 0
  const L = CFG.ladder; let lg = 0
  for (let i = 1; i < L.length; i++) if (S <= L[i][0]) { const a = L[i - 1], b = L[i]; lg = lerp(a[1], b[1], (S - a[0]) / (b[0] - a[0])); break }
  const jitter = 1 + (rand() * 2 - 1) * (0.05 + 0.1 * rand())
  return Math.max(1, Math.round(Math.pow(10, lg) * jitter))
}

export function mulberry(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }

export const TYPES = ['soldier', 'speed', 'heavy', 'flyer', 'energy', 'giant', 'ranged', 'legend']

// ---- 編成（原文15章）。低い声にも高い声にも強みがある
export function rosterOf(F, seedExtra = 0) {
  if (!F.valid) return { n: 0, level: 0, S: 0, valid: false }
  const q = F.n01
  const seed = Math.floor((F.S * 1e5 + q.stab * 777 + q.infl * 313 + (F.medF0 || 0) * 3 + seedExtra) * 13) + 1
  const rand = mulberry(seed)
  let n = countOf(F.S, rand)
  // 少数精鋭: 声量は小さくても声の質（安定・抑揚・明瞭）が高いと、人数を減らして1人ずつを強くする
  const quality = 0.5 * (F.K ?? 0.5) + 0.2 * q.stab + 0.15 * q.infl + 0.15 * q.clarity
  const elite = n < 60 ? 1 + 5 * clamp(quality - 0.5, 0, 0.5) * (1 - F.S) * 2 : 1
  const low = q.low, high = q.high
  const w = { soldier: 0.36, speed: 0.12 + 0.30 * high * q.clarity, heavy: 0.12 + 0.30 * low * q.stab, flyer: 0.06 + 0.26 * high * (0.4 + 0.6 * q.bright), energy: 0.05 + 0.18 * high * q.clarity + 0.08 * q.infl, giant: 0.015 + 0.075 * low * q.power, ranged: 0.07 + 0.10 * q.finish }
  const legendRate = clamp(0.006 + 0.035 * Math.pow(0.25 * q.volFit + 0.2 * q.stab + 0.2 * q.infl + 0.2 * q.power + 0.15 * q.rhythm, 2.2) * 4, 0, 0.03)
  const tot = Object.values(w).reduce((a, b) => a + b, 0)
  const mix = {}; for (const k in w) mix[k] = w[k] / tot * (1 - legendRate)
  mix.legend = legendRate
  const legends = n >= 1 ? Math.max(n >= 20 ? 1 : 0, Math.round(n * legendRate + (n >= 8 && q.rhythm > 0.6 ? 1 : 0))) : 0
  const K = F.K ?? 0.5
  // 1 人ずつの強さは気迫で決まる（声量では上がらない）
  const power = (0.4 + 1.2 * K) * elite
  const morale = clamp(0.35 + 0.65 * (0.5 * q.finish + 0.3 * q.volFit + 0.2 * q.stab), 0, 1)
  const cohesion = clamp(0.3 + 0.7 * q.stab, 0, 1)
  const charge = clamp(0.35 + 0.65 * (0.55 * q.attack + 0.45 * q.finish), 0, 1)
  const radius = 0.5 + 0.5 * clamp(q.dur, 0, 1)
  // 声の型（ゲームの中の架空の評価）
  const tag = low > 0.62 && q.stab > 0.45 ? 'deep' : high > 0.62 && q.clarity > 0.4 ? 'sharp' : q.infl > 0.5 ? 'wave' : q.vol > 0.75 ? 'roar' : q.stab > 0.7 ? 'steady' : 'plain'
  return { valid: true, n, level: levelOf(n), S: F.S, K, mix, legends, elite, power, morale, cohesion, charge, radius, tag, quality, f: q }
}

// ---- 声を出さずに遊ぶ: 長押しの強さを声のコマ列にして、同じ解析に通す
// holdSec: 押していた秒数 / x01: 指の横位置（0 左=低い声、1 右=高い声）の平均 / finish: 離す直前の勢い 0..1
export function framesFromTouch(samples, floorDb = -60, rand = Math.random) {
  // samples: 毎コマの { dt, down, x }。押している間は声が立ち上がり、離すと消える。
  // 区切って押す＝「アッ・セン・ブル」の拍、最後を長く押す＝最後の勢い、指を動かす＝抑揚
  const out = []; let t = 0, env = 0, total = 0
  for (const s of samples) {
    const dt = s.dt || 0.016
    if (s.down) { total += dt; const L = 0.5 + 0.5 * (1 - Math.exp(-total / 1.3)); env += (L - env) * (1 - Math.exp(-dt / 0.07)) }
    else env *= Math.exp(-dt / 0.045)
    const x = clamp(s.x ?? 0.5, 0, 1), over = env > 0.04 ? 4 + 42 * env + (rand() - 0.5) * 1.6 : (rand() - 0.5) * 1.2
    const db = floorDb + over, f0 = 95 * Math.pow(2, x * 2.0)
    out.push({ t, dt, db, rms: Math.pow(10, db / 20), peak: Math.pow(10, db / 20) * 1.3, f0: env > 0.1 ? f0 * (1 + (rand() - 0.5) * 0.02) : 0, clarity: env > 0.1 ? 0.85 : 0, cent: 600 + 1500 * x })
    t += dt
  }
  return out
}
export function framesFromHold(holdSec, x01, floorDb = -60, rand = Math.random) {
  const out = [], dt = 0.016, T = clamp(holdSec, 0.15, CFG.maxSec)
  const f0 = 95 * Math.pow(2, clamp(x01, 0, 1) * 2.0)
  for (let t = 0; t < T; t += dt) {
    const c = 1 - Math.exp(-t / 1.15)
    const over = 8 + 38 * Math.pow(c, 0.9) + (rand() - 0.5) * 2.4
    const db = floorDb + over
    out.push({ t, dt, db, rms: Math.pow(10, db / 20), peak: Math.pow(10, db / 20) * 1.3, f0: f0 * (1 + (rand() - 0.5) * 0.02), clarity: 0.85, cent: 600 + 1500 * clamp(x01, 0, 1) })
  }
  return out
}
