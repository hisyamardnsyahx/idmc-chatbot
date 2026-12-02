import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { createServer } from 'node:http'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'

let backend, placeholder, configured
const contexts = [], profiles = [], received = [], errors = [], sessionRequests = []
let cancelled = 0
let sessionCounter = 0
const origin = 'https://ai-idmc.datains.id'
const sources = [{
  dashboard: 'Dashboard Koperasi',
  chart: 'Jumlah Koperasi',
  slice_id: '608',
  rows_covered: '1 of 1',
  data_as_of: '2026-10-06T04:36:00+00:00',
  possibly_outdated: false,
  relevance: 0.9,
  content: 'x',
}]
const answer = '**Data DIY**\n\n| Wilayah | Jumlah |\n| --- | --- |\n| DIY | 42 |\n\nSumber:\n- Dashboard Koperasi — Jumlah Koperasi (baris 1 of 1)'

function build(mode, endpoint) {
  const result = spawnSync(process.execPath, ['node_modules/wxt/bin/wxt.mjs', 'build', '--mode', mode], {
    cwd: resolve('.'), encoding: 'utf8', timeout: 120_000,
    env: { ...process.env, WXT_CHAT_API_URL: endpoint },
  })
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
  return resolve(`.output/chrome-mv3${mode === 'production' ? '' : '-test'}`)
}

async function launch(extension) {
  const profile = await mkdtemp(join(tmpdir(), 'idmc-extension-test-'))
  profiles.push(profile)
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium', headless: true, reducedMotion: 'reduce',
    viewport: { width: 1280, height: 900 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  })
  contexts.push(context)
  await context.route(`${origin}/**`, route => route.fulfill({ contentType: 'text/html', body:
    `<!doctype html><html><head><style>html{font-size:10px}body{margin:37px;background:#eef2f8;font-family:serif}
    button{background:lime!important;font-size:60px!important}</style></head><body>
    <h1>IDMC portal isolation fixture</h1><button id="portal-button" onclick="window.portalClicks=(window.portalClicks||0)+1">Portal</button>
    ${new URL(route.request().url()).pathname === '/frame' ? '' : '<iframe hidden src="/frame"></iframe>'}
    <script>window.portalKeys=0;document.addEventListener('keydown',()=>window.portalKeys++)</script></body></html>`,
  }))
  return context
}

async function portal(context, t) {
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    try {
      if (new URL(request.url()).pathname === '/api/sessions') sessionRequests.push(request.url())
    } catch { /* Ignore non-HTTP requests. */ }
  })
  t.after(() => page.close())
  await page.goto(`${origin}/`)
  await page.getByRole('button', { name: 'Buka chatbot' }).click()
  return page
}

beforeEach(() => {
  received.length = 0
  sessionCounter = 0
  sessionRequests.length = 0
})

async function waitFor(predicate) {
  for (let i = 0; i < 100; i++) { if (predicate()) return; await delay(20) }
  assert.fail('Expected asynchronous condition did not occur')
}

before(async () => {
  await mkdir('.output/qa', { recursive: true })
  backend = createServer(async (req, res) => {
    let bodyText = ''
    for await (const chunk of req) bodyText += chunk
    const body = JSON.parse(bodyText || '{}')
    received.push({ message: body.message, sessionId: body.session_id, method: req.method, cookie: req.headers.cookie })
    res.setHeader('Content-Type', 'application/json')
    if (body.message === 'status') { res.writeHead(503).end('{}'); return }
    if (body.message === 'expired' && body.session_id) {
      res.writeHead(404).end('{"detail":"session not found"}')
      return
    }
    if (body.message === 'slow') {
      const timer = setTimeout(() => res.end(JSON.stringify({
        session_id: body.session_id ?? `s${++sessionCounter}`,
        reply: answer,
        reply_format: 'markdown',
        sources,
      })), 1500)
      res.on('close', () => { clearTimeout(timer); if (!res.writableEnded) cancelled++ })
      return
    }
    res.end(JSON.stringify({
      session_id: body.session_id ?? `s${++sessionCounter}`,
      reply: answer,
      reply_format: 'markdown',
      sources,
    }))
  })
  await new Promise(resolve => backend.listen(0, '127.0.0.1', resolve))
  placeholder = await launch(build('production', ''))
  configured = await launch(build('test', `http://127.0.0.1:${backend.address().port}/chat`))
}, { timeout: 180_000 })

after(async () => {
  for (const context of contexts) await context.close()
  backend?.closeAllConnections()
  await new Promise(resolve => backend ? backend.close(resolve) : resolve())
  for (const profile of profiles) {
    assert.equal(dirname(resolve(profile)), resolve(tmpdir()))
    assert.ok(basename(profile).startsWith('idmc-extension-test-'))
    await rm(profile, { recursive: true, force: true, maxRetries: 3 })
  }
  assert.deepEqual(errors, [], 'Browser page errors')
})

test('production manifest restricts injection and grants no API host for the placeholder', async () => {
  const manifest = JSON.parse(await readFile('.output/chrome-mv3/manifest.json', 'utf8'))
  assert.equal(manifest.manifest_version, 3)
  assert.deepEqual(manifest.content_scripts[0].matches, [`${origin}/*`])
  assert.equal(manifest.content_scripts[0].all_frames, false)
  assert.deepEqual(manifest.host_permissions ?? [], [])
  assert.ok(manifest.background.service_worker)
  assert.ok(manifest.icons['128'])
})

test('Shadow DOM isolates styles, preserves portal input, and keeps keyboard focus', async t => {
  const page = await portal(placeholder, t)
  await page.evaluate(() => document.fonts.ready)
  assert.deepEqual(await page.getByRole('dialog').evaluate(panel => ({
    width: panel.getBoundingClientRect().width, height: panel.getBoundingClientRect().height,
    fontSize: getComputedStyle(panel).fontSize, bodyMargin: getComputedStyle(document.body).margin,
  })), { width: 380, height: 600, fontSize: '16px', bodyMargin: '37px' })
  await page.locator('#portal-button').click()
  assert.equal(await page.evaluate(() => window.portalClicks), 1)
  assert.equal(await page.getByRole('button', { name: 'Riwayat chat', exact: true }).count(), 0)
  await page.getByRole('textbox', { name: 'Tulis pesan' }).fill('draft')
  await page.screenshot({ path: '.output/qa/extension-desktop.png' })
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Buka chatbot' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Buka chatbot' }).evaluate(button => button === button.getRootNode().activeElement), true)
  assert.equal(await page.evaluate(() => window.portalKeys), 0)
  assert.deepEqual(sessionRequests, [])
})

test('placeholder displays unavailable without calling the backend', async t => {
  const page = await portal(placeholder, t)
  const count = received.length
  await page.getByRole('textbox', { name: 'Tulis pesan' }).fill('Data penduduk DIY')
  await page.getByRole('textbox', { name: 'Tulis pesan' }).press('Enter')
  await page.getByRole('alert').filter({ hasText: 'Layanan chatbot belum tersedia.' }).waitFor()
  assert.equal(received.length, count)
})

test('configured worker sends the session-aware contract and renders sources', async t => {
  const page = await portal(configured, t)
  const input = page.getByRole('textbox', { name: 'Tulis pesan' })
  await input.fill('Data penduduk DIY')
  await input.press('Enter')
  await page.getByRole('cell', { name: '42', exact: true }).waitFor()
  assert.deepEqual(received[0], { message: 'Data penduduk DIY', sessionId: undefined, method: 'POST', cookie: undefined })
  assert.equal(await input.evaluate(element => element === element.getRootNode().activeElement), true)
  assert.equal(await page.getByText('Sumber', { exact: true }).count(), 1)
  await page.getByText('Dashboard Koperasi — Jumlah Koperasi', { exact: true }).waitFor()
  assert.equal(await page.getByText('Sumber:', { exact: true }).count(), 0)
  await page.screenshot({ path: '.output/qa/extension-conversation.png' })

  await input.fill('second')
  await input.press('Enter')
  await page.getByRole('cell', { name: '42', exact: true }).nth(1).waitFor()
  assert.equal(received.at(-1).sessionId, 's1')
})

test('expired session retries once without a session id and renders the reply', async t => {
  const page = await portal(configured, t)
  const input = page.getByRole('textbox', { name: 'Tulis pesan' })
  await input.fill('first')
  await input.press('Enter')
  await page.getByRole('cell', { name: '42', exact: true }).waitFor()
  assert.equal(received[0].sessionId, undefined)

  await input.fill('expired')
  await input.press('Enter')
  await waitFor(() => received.filter(request => request.message === 'expired').length === 2)
  const expiredRequests = received.filter(request => request.message === 'expired')
  assert.equal(expiredRequests[0].sessionId, 's1')
  assert.equal(expiredRequests[1].sessionId, undefined)
  await page.getByRole('cell', { name: '42', exact: true }).nth(1).waitFor()
})

test('pending requests preserve drafts and prevent duplicate sends', async t => {
  const page = await portal(configured, t)
  const count = received.length
  const input = page.getByRole('textbox', { name: 'Tulis pesan' })
  await input.fill('slow')
  await input.press('Enter')
  await page.getByRole('status').waitFor()
  await waitFor(() => received.length > count)
  await input.fill('next draft')
  await input.press('Enter')
  assert.equal(await page.getByRole('button', { name: 'Kirim pesan' }).isDisabled(), true)
  assert.equal(received.length, count + 1)
  await page.getByRole('cell', { name: '42', exact: true }).waitFor()
  assert.equal(await input.inputValue(), 'next draft')
})

test('closing cancels the fetch and reopening starts fresh', async t => {
  const page = await portal(configured, t)
  const count = received.length, previousCancelled = cancelled
  await page.getByRole('textbox', { name: 'Tulis pesan' }).fill('slow')
  await page.getByRole('textbox', { name: 'Tulis pesan' }).press('Enter')
  await waitFor(() => received.length > count)
  await page.getByRole('button', { name: 'Tutup chatbot' }).click()
  await waitFor(() => cancelled > previousCancelled)
  await page.getByRole('button', { name: 'Buka chatbot' }).click()
  assert.equal(await page.getByRole('log').count(), 0)
})

test('backend failures end loading and show the existing error state', async t => {
  const page = await portal(configured, t)
  await page.getByRole('textbox', { name: 'Tulis pesan' }).fill('status')
  await page.getByRole('textbox', { name: 'Tulis pesan' }).press('Enter')
  await page.getByRole('alert').filter({ hasText: 'Maaf, terjadi kesalahan' }).waitFor()
  assert.equal(await page.getByRole('status').count(), 0)
})

test('overlay fits narrow, portrait and landscape viewports', async t => {
  const page = await portal(placeholder, t)
  for (const [width, height] of [[390, 844], [320, 568], [844, 390]]) {
    await page.setViewportSize({ width, height })
    const box = await page.getByRole('dialog').boundingBox()
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: '.output/qa/extension-mobile.png' })
})

test('phones get a full-screen panel with page scroll lock; tablets a fluid window; desktop is unchanged', async t => {
  const page = await portal(placeholder, t)
  const panel = page.getByRole('dialog')
  const bodyOverflow = () => page.evaluate(() => document.body.style.overflow)
  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.5, `${actual} is not ${expected}`)
  assert.equal(await bodyOverflow(), '')
  const awaitHiddenOverflow = async () => {
    let overflow = ''
    for (let i = 0; i < 100 && overflow !== 'hidden'; i++) {
      await delay(20)
      overflow = await bodyOverflow()
    }
    assert.equal(overflow, 'hidden')
  }
  for (const [width, height] of [[390, 844], [320, 568], [639, 700]]) {
    await page.setViewportSize({ width, height })
    const box = await panel.boundingBox()
    near(box.x, 0); near(box.y, 0); near(box.width, width); near(box.height, height)
    assert.equal(await panel.evaluate(element => getComputedStyle(element).borderRadius), '0px')
    await awaitHiddenOverflow()
  }
  for (const [width, height, expectedHeight] of [[640, 800, 560], [1023, 600, 560], [1280, 800, 600]]) {
    await page.setViewportSize({ width, height })
    const box = await panel.boundingBox()
    near(box.width, 380); near(box.height, expectedHeight)
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height)
    assert.equal(await bodyOverflow(), '')
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await awaitHiddenOverflow()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Buka chatbot' }).waitFor()
  assert.equal(await bodyOverflow(), '')
})

test('other origins and portal iframes do not receive the chatbot', async t => {
  const page = await portal(placeholder, t)
  assert.equal(await page.frameLocator('iframe').locator('idmc-chatbot-extension').count(), 0)
  await placeholder.route('https://example.org/**', route => route.fulfill({ contentType: 'text/html', body: '<h1>Other site</h1>' }))
  await page.goto('https://example.org/extension-test', { waitUntil: 'networkidle' })
  assert.equal(await page.locator('idmc-chatbot-extension').count(), 0)
})
