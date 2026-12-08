import { spawn } from 'node:child_process'
import { scryptSync } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const webPort = process.env.EVOLT_TEST_WEB_PORT ?? '5179'
const apiPort = process.env.EVOLT_TEST_API_PORT ?? '8083'
const smtpPort = process.env.EVOLT_TEST_SMTP_PORT ?? '8091'
export const frontend = `http://127.0.0.1:${webPort}`
const backend = `http://127.0.0.1:${apiPort}`

export default async function setupServers() {
  const workspace = mkdtempSync(join(tmpdir(), 'evolt-browser-'))
  const mailbox = join(workspace, 'mailbox')
  process.env.EVOLT_TEST_MAILBOX = mailbox
  const python = process.env.EVOLT_PYTHON ?? 'python'
  const backendCwd = fileURLToPath(new URL('../../backend', import.meta.url))
  const smtp = spawn(python, ['tests/smtp_capture.py', '--port', smtpPort, '--mailbox', mailbox], {
    cwd: backendCwd, windowsHide: true, stdio: 'inherit',
  })
  const salt = Buffer.from('playwright-test-only')
  const hash = scryptSync('evolt-playwright-fixture', salt, 64, { N: 2 ** 16, r: 8, p: 2, maxmem: 128 * 1024 * 1024 })
  const api = spawn(python, [
    '-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', apiPort, '--ws-max-size', '4096', '--log-level', 'warning',
  ], {
    cwd: backendCwd,
    windowsHide: true,
    stdio: 'inherit',
    env: {
      ...process.env,
      DATABASE_URL: `sqlite:///${join(workspace, 'browser.sqlite3').replaceAll('\\', '/')}`,
      EVOLT_ORIGINS: frontend,
      EVOLT_PUBLIC_URL: frontend,
      EVOLT_SMTP_HOST: '127.0.0.1',
      EVOLT_SMTP_PORT: smtpPort,
      EVOLT_SMTP_MODE: 'plain',
      EVOLT_SMTP_USERNAME: '',
      EVOLT_SMTP_PASSWORD: '',
      EVOLT_SECURE_COOKIES: '0',
      EVOLT_OPERATOR_PASSWORD_HASH: `${salt.toString('hex')}:${hash.toString('hex')}`,
      EVOLT_TICK_SECONDS: '0',
    },
  })
  const web = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', webPort, '--strictPort'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    windowsHide: true,
    stdio: 'inherit',
    env: { ...process.env, EVOLT_API_TARGET: backend, VITE_TILE_URL: '' },
  })
  const stop = () => { web.kill(); api.kill(); smtp.kill() }
  let failure: Error | undefined
  for (const server of [api, web, smtp]) server.on('error', error => { failure = error })

  try {
    for (let attempt = 0; attempt < 45; attempt += 1) {
      if (failure) throw failure
      if ([api, web, smtp].some(server => server.exitCode !== null)) throw new Error('A test server exited before becoming ready.')
      try {
        const results = await Promise.all([frontend, `${backend}/api/v1/health`].map(url => fetch(url, { signal: AbortSignal.timeout(500) })))
        if (results.every(response => response.ok)) return stop
      } catch { /* A server may still be starting. */ }
      await setTimeout(350)
    }
    throw new Error('Timed out waiting for the test servers.')
  } catch (error) {
    stop()
    throw error
  }
}
