/*
 * The server exports courses from strangers: a git file, a subfolder or a
 * symlink in an upload must never reach a file of the server itself.
 */
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { isKnownFormat } from '../../src/export/options'
import { removeSymlinks, resolveInside } from '../../src/server/utils/zipExtractor'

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
