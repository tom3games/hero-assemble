import './mute-auto.mjs'
import { chromium } from 'playwright'
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'] })
const p = await (await b.newContext({ viewport: { width: 1200, height: 630 } })).newPage()
await p.goto('http://localhost:8431/?mobile=0&lang=en'); await p.waitForFunction(() => window.__haReady, null, { timeout: 120000 })
await p.evaluate(() => { const h = window.ha; h.pause(); h.S.silentMode = true; h.go('listen', 0); h.step(2); h.inject(46, 1.6); for (let i = 0; i < 400 && !(h.S.phase === 'charge' && h.S.pt > 2.6); i++) h.advance(0.1) })
await p.evaluate(() => { const h = window.ha; h.step(3); document.body.classList.remove('cine'); for (const id of ['vForce', 'cap', 'assemble', 'vig']) { const e = document.getElementById(id); if (e) e.hidden = true; if (id === 'cap') e.style.display = 'none' } })
await p.evaluate(() => { const d = document.createElement('div'); d.id = 'ogt'; d.innerHTML = '<div id="logo" style="position:absolute;left:60px;top:150px;text-align:left;transform:skewX(-7deg)"><div class="l1" style="font-size:120px">HEROES,</div><span class="slash" style="margin:6px 0 10px;width:460px"></span><div class="l2" style="font-size:150px">ASSEMBLE!</div></div><div style="position:absolute;left:0;top:0;right:0;bottom:0;background:linear-gradient(90deg,rgba(0,0,0,.72) 0,rgba(0,0,0,.1) 62%,transparent)"></div>'; d.style.cssText = 'position:fixed;inset:0;z-index:50'; document.body.appendChild(d); const lg = d.querySelector('#logo'); d.appendChild(lg) })
await p.screenshot({ path: './og.png' })
await b.close()
