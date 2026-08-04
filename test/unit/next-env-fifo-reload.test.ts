import { execFileSync, spawn, type ChildProcess } from 'child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'

let loadEnvConfig: typeof import('../../packages/next-env').loadEnvConfig

const silent = { info() {}, error() {} }

beforeEach(() => {
  jest.isolateModules(() => {
    ;({ loadEnvConfig } = require('../../packages/next-env'))
  })
})

describe('loadEnvConfig with a FIFO-mounted .env', () => {
  let dir: string
  let writer: ChildProcess | undefined

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'next-env-fifo-'))
    delete process.env.SECRET
    delete process.env.__NEXT_PROCESSED_ENV
  })

  afterEach(() => {
    writer?.kill()
    writer = undefined
    delete process.env.SECRET
    delete process.env.__NEXT_PROCESSED_ENV
    rmSync(dir, { recursive: true, force: true })
  })

  it('keeps previously-loaded env when a forced reload reads a drained FIFO', () => {
    // FIFOs are POSIX-only.
    if (process.platform === 'win32') return

    const fifo = path.join(dir, '.env')
    execFileSync('mkfifo', [fifo])

    // A writer that serves the secret once. The redirect blocks until a
    // reader opens the pipe, so the first loadEnvConfig read self-synchronises.
    writer = spawn('sh', [
      '-c',
      `printf 'SECRET=from-secret-manager\\n' > "${fifo}"`,
    ])

    loadEnvConfig(dir, true, silent)
    expect(process.env.SECRET).toBe('from-secret-manager')

    // On a forced reload the FIFO is drained. Open a writer before the read
    // so the reload's read pairs with it and returns EOF (empty content).
    writer = spawn('sh', ['-c', `: > "${fifo}"`])

    loadEnvConfig(dir, true, silent, true)
    expect(process.env.SECRET).toBe('from-secret-manager')
  }, 20000)

  it('clears env vars when a regular .env file is emptied', () => {
    writeFileSync(path.join(dir, '.env'), 'SECRET=from-file')

    loadEnvConfig(dir, true, silent)
    expect(process.env.SECRET).toBe('from-file')

    writeFileSync(path.join(dir, '.env'), '')
    loadEnvConfig(dir, true, silent, true)
    expect(process.env.SECRET).toBeUndefined()
  })
})
