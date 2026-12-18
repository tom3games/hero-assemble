import './mute-auto.mjs'
import { chromium, webkit } from 'playwright'
import { spawn } from 'node:child_process'
const ROOT = new URL('.', import.meta.url).pathname, PORT = 8432
const server = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) } })
await new Promise(r => setTimeout(r, 600))
const URL0 = `http://localhost:${PORT}/?mobile=1&lang=ja`
const fails = []; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) fails.push(m) }
const NOISE = /GPU stall|GL Driver|ReadPixels|Autofill|font|fonts\.g|ERR_INTERNET|ERR_NAME|Failed to load resource/i
async function boot(browser, vp, extra = '') {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: true }); const p = await ctx.newPage(); const errs = []
  p.on('console', m => { if (m.type() === 'error' && !NOISE.test(m.text())) errs.push(m.text().slice(0, 200)) }); p.on('pageerror', e => errs.push('PAGEERR ' + e.message.slice(0, 300)))
  await p.goto(URL0 + extra, { waitUntil: 'domcontentloaded', timeout: 60000 }); await p.waitForFunction(() => window.__haReady, null, { timeout: 120000 })
  await p.evaluate(() => window.ha.pause()); return { p, errs, ctx }
}
const fit = p => p.evaluate(() => {
  const r = []; const W = innerWidth, H = innerHeight
  for (const el of document.querySelectorAll('.view:not([hidden]) button, .view:not([hidden]) #logo, .view:not([hidden]) #priv, .view:not([hidden]) #rBot, .view:not([hidden]) #rVerdict, .view:not([hidden]) #rNum')) { const b = el.getBoundingClientRect(); if (b.width === 0) continue; if (b.left < -1 || b.right > W + 1 || b.top < -1 || b.bottom > H + 1) r.push((el.id || el.className) + ':' + [b.left, b.top, b.right, b.bottom].map(Math.round)) }
  const sw = document.documentElement.scrollWidth > W + 1 || document.documentElement.scrollHeight > H + 1
  return { out: r, scroll: sw }
})
const SIZES = [[390, 844], [375, 667], [360, 640], [430, 932], [768, 1024], [1280, 720]]
const chr = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'] })
// 1. 6 つの画面サイズで 1 画面に収まる（タイトル・結果・声の画面）
for (const [w, h] of SIZES) {
  const { p, errs, ctx } = await boot(chr, { width: w, height: h })
  await p.evaluate(() => window.ha.step(2)); let f = await fit(p); ok(!f.out.length && !f.scroll, `title ${w}x${h} 収まる ${JSON.stringify(f)}`)
  await p.evaluate(() => { const h = window.ha; h.S.silentMode = true; h.go('listen', 0); h.step(2) }); f = await fit(p); ok(!f.out.length && !f.scroll, `listen ${w}x${h} 収まる ${JSON.stringify(f)}`)
  await p.evaluate(() => { window.ha.S.level = 0; window.ha.inject(40, 1.4); window.ha.go('result'); window.ha.step(2) }); await p.waitForTimeout(1100); f = await fit(p); ok(!f.out.length && !f.scroll, `result ${w}x${h} 収まる ${JSON.stringify(f)}`)
  ok(errs.length === 0, `console error 0 (${w}x${h}) ${errs.join('|')}`)
  await ctx.close()
}
// 2. 声の強さ 小/普通/大/無音 → 人数の段階が変わる（数値）
const rows = []
for (const [name, db, sec] of [['小', 14, 0.7], ['普通', 30, 1.0], ['大', 46, 1.6], ['無音', 0, 0.6]]) {
  const { p, errs, ctx } = await boot(chr, { width: 390, height: 844 })
  await p.evaluate(() => { window.ha.S.silentMode = true; window.ha.go('listen', 0); window.ha.step(2) })
  const r = await p.evaluate(([d, s]) => { const ro = window.ha.inject(d, s); return { phase: window.ha.S.phase, n: ro && ro.n, level: ro && ro.level } }, [db, sec])
  rows.push({ name, ...r }); ok(errs.length === 0, `console error 0 (声 ${name}) ${errs.join('|')}`)
  await ctx.close()
}
console.table(rows)
const g = n => rows.find(r => r.name === n)
ok(g('無音').phase === 'listen' && !g('無音').n, '無音は始まらず聞き直し')
// 2026-12-18 から: 落ち着いて言い切る声が一番。怒鳴っても普通を超えない（本人「本物みたいにやったら全然負ける」）
ok(g('小').level < g('普通').level && g('大').level <= g('普通').level, `段階が 小(${g('小').level}) < 普通(${g('普通').level}) ≥ 大(${g('大').level})`)
// 3. マイクの許可はスタートで出ず、叫ぶ直前（listen）に出る
{
  const ctx = await chr.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true }); const p = await ctx.newPage(); const errs = []
  p.on('pageerror', e => errs.push(e.message))
  await p.addInitScript(() => { window.__gum = []; const md = navigator.mediaDevices || {}; md.getUserMedia = async () => { window.__gum.push(window.ha ? window.ha.S.phase : 'boot'); const ac = new AudioContext(); const o = ac.createOscillator(); const d = ac.createMediaStreamDestination(); o.connect(d); o.start(); return d.stream } })
  await p.goto(URL0, { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.__haReady, null, { timeout: 120000 })
  await p.evaluate(() => { window.ha.pause(); window.ha.step(2) }); await p.click('#bMic')
  await p.waitForTimeout(400); const a = await p.evaluate(() => [window.__gum.slice(), window.ha.S.phase])
  ok(a[0].length === 0 && a[1] === 'intro', `スタートを押した時はマイクの許可を出さない ${JSON.stringify(a)}`)
  await p.evaluate(() => window.ha.advance(7.3)); await p.waitForTimeout(1500)
  const b = await p.evaluate(() => [window.__gum.slice(), window.ha.S.phase, document.getElementById('vListen').classList.contains('wait')])
  ok(b[0].length === 1 && b[0][0] === 'listen' && b[1] === 'listen', `叫ぶ直前（listen）で初めてマイクの許可 ${JSON.stringify(b)}`)
  ok(!b[2], `環境音を測った後に「叫べ」が出る ${JSON.stringify(b)}`)
  ok(errs.length === 0, `console error 0 (マイク) ${errs.join('|')}`)
  await ctx.close()
}
// 4. 叫んでいる最中・戦いの最中は人数の数字が画面に無い。結果にだけ「集まったヒーロー ◯人」
{
  const { p, errs, ctx } = await boot(chr, { width: 390, height: 844 })
  const digitsOnScreen = () => [...document.querySelectorAll('body *')].filter(e => { if (e.children.length || !/\d/.test(e.textContent)) return false; const r = e.getBoundingClientRect(); if (!r.width || !r.height) return false; let n = e; while (n && n !== document.body) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0 || n.hidden) return false; n = n.parentElement } return true }).map(e => (e.id || e.className) + ':' + e.textContent.slice(0, 12))
  const seen = await p.evaluate(async f => {
    const dig = new Function('return (' + f + ')()'); const h = window.ha; const out = {}
    h.S.silentMode = false; h.go('listen', 0); h.step(2); out.listen = dig()
    h.S.silentMode = true; h.inject(34, 1.2)
    for (let i = 0; i < 2400 && h.S.phase !== 'result'; i++) { h.advance(1 / 30); const ph = h.S.phase; if (['spawn', 'reveal', 'standoff', 'charge', 'clash', 'battle', 'ending'].includes(ph) && i % 15 === 0) { h.step(1); const d = dig(); if (d.length) out[ph] = d } }
    h.step(2); out.result = dig(); out.label = document.getElementById('rLabel').textContent
    return out
  }, digitsOnScreen.toString())
  const play = Object.entries(seen).filter(([k]) => !['result', 'label'].includes(k) && seen[k].length)
  ok(play.length === 0, `叫ぶ・戦いの最中に数字なし ${JSON.stringify(play).slice(0, 300)}`)
  ok(seen.label === '集まったヒーロー' && seen.result.some(t => t.startsWith('rN')), `結果に「集まったヒーロー ◯人」 ${JSON.stringify(seen.result)}`)
  ok(errs.length === 0, `console error 0 (数字) ${errs.join('|')}`)
  await ctx.close()
}
// 5. 釣り合い（ゲームと同じ sim を node で）: 声量だけ最大では勝てない・上手い叫びは勝てる・何もしない／ただの大声で負ける回が出る
{
  const { rateOf } = await import('./tools/fight.mjs')
  const R = {}; for (const k of ['good', 'loudOnly', 'loudLong', 'weak', 'normal']) R[k] = rateOf(k, 8, 7)
  console.table(Object.values(R).map(o => ({ style: o.style, win: `${o.win}/${o.valid}`, n: o.n_med, K: o.K_med })))
  ok(R.loudOnly.rate <= 0.125 && R.loudLong.rate <= 0.125, `声量だけ最大では勝てない (loudOnly ${R.loudOnly.win}/${R.loudOnly.valid}, loudLong ${R.loudLong.win}/${R.loudLong.valid})`)
  ok(R.good.rate >= 0.75, `上手い叫びは勝てる (good ${R.good.win}/${R.good.valid})`)
  ok(R.weak.rate === 0 && R.normal.win < R.normal.valid, `何もしない・ふつうでは負ける回が出る (weak ${R.weak.win}/${R.weak.valid}, normal ${R.normal.win}/${R.normal.valid})`)
}
// 6. 結果のカード（3枚・矢印・スワイプ・カードの外・高さが増えない）
for (const [w, h] of [[375, 553], [402, 690], [390, 844]]) {
  const { p, errs, ctx } = await boot(chr, { width: w, height: h })
  await p.evaluate(() => { window.__ev = []; window.gtag = (a, b, c) => window.__ev.push([a, b, c.n, c.game]) })
  await p.evaluate(() => { const h = window.ha; h.S.silentMode = true; h.go('listen', 0); h.step(2); h.inject(40, 1.4); h.go('result'); h.step(2) }); await p.waitForTimeout(1500)
  const geo = () => p.evaluate(() => { const g = id => document.getElementById(id).getBoundingClientRect(); return { carB: g('rCarW').bottom, btn: g('bAgain').top, tr: document.getElementById('rTrack').style.transform, cw: g('rCar').width, dotsB: g('rDots').bottom } })
  const g0 = await geo()
  ok(g0.dotsB <= g0.btn + 1, `カード ${w}x${h} 点がボタンに重ならない ${JSON.stringify(g0)}`)
  const base = { 553: [86, 386], 690: [120, 518], 844: [189, 672] }[h]  // カード導入前（HEAD）の rLv 下端とボタン上端
  ok(g0.carB <= base[0] + 1 && g0.btn <= base[1] + 1, `カード ${w}x${h} 結果の塊の下端とボタンが前より下がっていない ${g0.carB.toFixed(0)}<=${base[0]} ${g0.btn.toFixed(0)}<=${base[1]}`)
  const idx = () => p.evaluate(() => [...document.querySelectorAll('#rDots i')].findIndex(d => d.classList.contains('on')))
  ok(await idx() === 0, `カード ${w}x${h} 最初は1枚目`)
  await p.click('#rNext'); await p.waitForTimeout(350); const a1 = await idx()
  await p.click('#rNext'); await p.waitForTimeout(350); const a2 = await idx()
  await p.click('#rNext'); await p.waitForTimeout(350); const a3 = await idx()
  ok(a1 === 1 && a2 === 2 && a3 === 0, `カード ${w}x${h} 矢印で3枚回る ${a1},${a2},${a3}`)
  const swipe = async (y, dx) => { const r = await p.evaluate(() => { const b = document.getElementById('rCar').getBoundingClientRect(); return [b.left, b.top, b.width, b.height] }); const cx = r[0] + r[2] / 2, cy = y ?? r[1] + r[3] / 2
    await p.evaluate(([x, y, dx]) => { const t = document.elementFromPoint(x, y); const mk = (type, X) => t.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, clientX: X, clientY: y, pointerType: 'touch', isPrimary: true })); mk('pointerdown', x); for (let i = 1; i <= 6; i++) mk('pointermove', x + dx * i / 6); mk('pointerup', x + dx) }, [cx, cy, dx]); await p.waitForTimeout(350) }
  await swipe(null, -120); ok(await idx() === 1, `カード ${w}x${h} 左スワイプで次へ`)
  await swipe(null, 120); ok(await idx() === 0, `カード ${w}x${h} 右スワイプで戻る`)
  await swipe(h - 6, -120); ok(await idx() === 0, `カード ${w}x${h} カードの外では変わらない`)
  const ev = await p.evaluate(() => window.__ev); ok(ev.length >= 5 && ev[0][1] === 'result_slide' && ev[0][2] === 2 && ev[0][3] === 'hero-assemble', `カード ${w}x${h} result_slide が飛ぶ ${JSON.stringify(ev.slice(0, 2))}`)
  await p.click('#rNext'); await p.waitForTimeout(300); await p.click('#bAgain'); await p.waitForTimeout(300)
  await p.evaluate(() => { const h = window.ha; h.S.silentMode = true; h.go('listen', 0); h.step(2); h.inject(40, 1.4); h.go('result'); h.step(2) }); await p.waitForTimeout(400)
  ok(await idx() === 0, `カード ${w}x${h} もう一回で1枚目に戻る`)
  ok(errs.length === 0, `console error 0 (カード ${w}x${h}) ${errs.join('|')}`)
  await ctx.close()
}
await chr.close()
// 3. WebKit（iOS Safari と同じエンジン）
try {
  const wk = await webkit.launch(); const { p, errs, ctx } = await boot(wk, { width: 390, height: 844 })
  await p.evaluate(() => window.ha.step(3)); const f = await fit(p); ok(!f.out.length && !f.scroll, `WebKit title 収まる ${JSON.stringify(f)}`)
  const r = await p.evaluate(() => { const h = window.ha; h.S.silentMode = true; h.go('listen', 0); h.step(2); const ro = h.inject(40, 1.4); for (let i = 0; i < 200 && h.S.phase !== 'result'; i++) h.advance(0.5, 1 / 15); return [ro.n, h.S.phase, h.S.result && h.S.result.win, h.sim.ship.st] })
  ok(r[1] === 'result', `WebKit 通し ${JSON.stringify(r)}`); ok(errs.length === 0, `WebKit console error 0 ${errs.join('|')}`)
  await wk.close()
} catch (e) { ok(false, 'WebKit 起動失敗 ' + e.message.slice(0, 200)) }
server.kill()
console.log(fails.length ? `\n${fails.length} 件 FAIL` : '\n全部 OK'); process.exit(fails.length ? 1 : 0)
