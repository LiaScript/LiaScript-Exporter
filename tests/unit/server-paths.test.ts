/*
 * The server exports courses from strangers: a git file, a subfolder or a
 * symlink in an upload must never reach a file of the server itself.
 */
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { isKnownFormat } from '../../src/export/options'
import { strToU8, zipSync } from 'fflate'
import { extractZip, removeSymlinks, resolveInside } from '../../src/server/utils/zipExtractor'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'liaex-paths-'))
fs.mkdirSync(path.join(root, 'sub'))
fs.writeFileSync(path.join(root, 'sub', 'README.md'), '# ok')
fs.symlinkSync('/etc/hostname', path.join(root, 'sub', 'link.md'))

afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

describe('resolveInside', () => {
  it('takes a file inside the root', async () => {
    expect(await resolveInside(root, path.join(root, 'sub/README.md'))).toBe(
      fs.realpathSync(path.join(root, 'sub/README.md')),
    )
  })

  it('refuses .. and absolute paths that leave the root', async () => {
    expect(await resolveInside(path.join(root, 'sub'), path.join(root, 'sub/../../'))).toBeNull()
    expect(await resolveInside(root, path.join(root, '../../../../etc/hostname'))).toBeNull()
  })

  it('refuses a symlink that points outside', async () => {
    expect(await resolveInside(root, path.join(root, 'sub/link.md'))).toBeNull()
  })

  it('refuses a file that does not exist', async () => {
    expect(await resolveInside(root, path.join(root, 'missing.md'))).toBeNull()
  })
})

describe('removeSymlinks', () => {
  it('deletes links and keeps files', async () => {
    await removeSymlinks(root)
    expect(fs.existsSync(path.join(root, 'sub/link.md'))).toBe(false)
    expect(fs.existsSync(path.join(root, 'sub/README.md'))).toBe(true)
  })
})

describe('isKnownFormat', () => {
  it('takes the formats of the UI', () => {
    for (const format of ['scorm1.2', 'SCORM2004', 'web', 'pdf', 'epub', 'fulljson', 'h5p']) {
      expect(isKnownFormat(format)).toBe(true)
    }
  })

  it('refuses unknown names and object keys', () => {
    for (const format of ['project', 'foo', 'constructor', '__proto__', 'toString']) {
      expect(isKnownFormat(format)).toBe(false)
    }
  })
})

describe('extractZip', () => {
  const zipOf = (files: Record<string, Uint8Array>) => {
    const file = path.join(root, `${Math.random().toString(36).slice(2)}.zip`)
    fs.writeFileSync(file, zipSync(files))
    return file
  }
  const target = () => fs.mkdtempSync(path.join(root, 'x-'))

  it('unpacks a course', async () => {
    const dir = target()
    await extractZip(zipOf({ 'README.md': strToU8('# ok'), 'img/a.png': new Uint8Array(10) }), dir)
    expect(fs.readFileSync(path.join(dir, 'README.md'), 'utf8')).toBe('# ok')
    expect(fs.statSync(path.join(dir, 'img/a.png')).size).toBe(10)
  })

  it('stops a zip bomb at the inflated bytes', async () => {
    // 1 MB of zeros compresses to about 1 KB
    const bomb = zipOf({ 'zeros.md': new Uint8Array(1024 * 1024) })
    expect(fs.statSync(bomb).size).toBeLessThan(10_000)
    await expect(extractZip(bomb, target(), { entries: 10, bytes: 100_000 })).rejects.toMatchObject({
      statusCode: 413,
    })
  })

  it('refuses too many entries', async () => {
    const many = zipOf({ 'a.md': strToU8('a'), 'b.md': strToU8('b'), 'c.md': strToU8('c') })
    await expect(extractZip(many, target(), { entries: 2, bytes: 1000 })).rejects.toMatchObject({
      statusCode: 413,
    })
  })

  it('skips entries that would land outside', async () => {
    const dir = target()
    await extractZip(zipOf({ '../escaped.md': strToU8('x'), 'README.md': strToU8('# ok') }), dir)
    expect(fs.existsSync(path.join(dir, '..', 'escaped.md'))).toBe(false)
    expect(fs.existsSync(path.join(dir, 'README.md'))).toBe(true)
  })
})
