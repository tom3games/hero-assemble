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
// 2. 声の強さ 小/普通/大/無音 → 人数の段階と勝敗が変わる（数値）
const rows = []
for (const [name, db, sec] of [['小', 14, 0.7], ['普通', 30, 1.0], ['大', 46, 1.6], ['無音', 0, 0.6]]) {
  const { p, errs, ctx } = await boot(chr, { width: 390, height: 844 })
  await p.evaluate(() => { window.ha.S.silentMode = true; window.ha.go('listen', 0); window.ha.step(2) })
  const r = await p.evaluate(([d, s]) => { const h = window.ha; const ro = h.inject(d, s); const ph = h.S.phase; let n = 0; const o = { phase: ph, n: ro && ro.n, level: ro && ro.level }; if (ph !== 'listen') { for (let i = 0; i < 160 && h.S.phase !== 'result'; i++) h.advance(0.5, 1 / 15); o.win = h.S.result && h.S.result.win; o.end = h.S.phase; o.remF = h.S.result && Math.round(h.S.result.remF); o.remE = h.S.result && Math.round(h.S.result.remE) } return o }, [db, sec])
  rows.push({ name, ...r }); ok(errs.length === 0, `console error 0 (声 ${name}) ${errs.join('|')}`)
  await ctx.close()
}
console.table(rows)
const g = n => rows.find(r => r.name === n)
ok(g('無音').phase === 'listen' && !g('無音').n, '無音は始まらず聞き直し')
ok(g('小').level < g('普通').level && g('普通').level < g('大').level, `段階が 小(${g('小').level}) < 普通(${g('普通').level}) < 大(${g('大').level})`)
ok(g('小').win === false && g('大').win === true, `小は負け・大は勝ち (小 ${g('小').win} / 大 ${g('大').win})`)
await chr.close()
// 3. WebKit（iOS Safari と同じエンジン）
try {
  const wk = await webkit.launch(); const { p, errs, ctx } = await boot(wk, { width: 390, height: 844 })
  await p.evaluate(() => window.ha.step(3)); const f = await fit(p); ok(!f.out.length && !f.scroll, `WebKit title 収まる ${JSON.stringify(f)}`)
  const r = await p.evaluate(() => { const h = window.ha; h.S.silentMode = true; h.go('listen', 0); h.step(2); const ro = h.inject(40, 1.4); for (let i = 0; i < 160 && h.S.phase !== 'result'; i++) h.advance(0.5, 1 / 15); return [ro.n, h.S.phase, h.S.result && h.S.result.win] })
  ok(r[1] === 'result', `WebKit 通し ${JSON.stringify(r)}`); ok(errs.length === 0, `WebKit console error 0 ${errs.join('|')}`)
  await wk.close()
} catch (e) { ok(false, 'WebKit 起動失敗 ' + e.message.slice(0, 200)) }
server.kill()
console.log(fails.length ? `\n${fails.length} 件 FAIL` : '\n全部 OK'); process.exit(fails.length ? 1 : 0)
