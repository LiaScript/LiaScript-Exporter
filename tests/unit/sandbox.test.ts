/*
 * What Chrome and the epub/docx libraries may read while the export server
 * renders a course from a stranger.
 */
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { dropForeignFiles, isForeignFile, isPrivateAddress } from '../../src/export/sandbox'

const course = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'liaex-sandbox-')))
const assets = path.resolve(__dirname, '../../src')

afterEach(() => delete process.env.LIAEX_INPUT_ROOT)

describe('isPrivateAddress', () => {
  it('blocks loopback, private, link-local and metadata addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']) {
      expect(isPrivateAddress(ip), ip).toBe(true)
    }
  })

  it('lets public addresses through', () => {
    for (const ip of ['140.82.112.3', '8.8.8.8', '2606:4700::1111']) {
      expect(isPrivateAddress(ip), ip).toBe(false)
    }
  })
})

describe('outside the export server', () => {
  it('changes nothing', () => {
    const html = '<img src="file:///etc/hostname">'
    expect(dropForeignFiles(html, assets)).toBe(html)
    expect(isForeignFile('/etc/hostname', assets)).toBe(false)
  })
})

describe('inside the export server', () => {
  it('keeps the course and the assets, drops the rest', () => {
    process.env.LIAEX_INPUT_ROOT = course
    const html = [
      `<img src="file://${course}/img/a.png">`,
      `<img src="file://${assets}/x.svg">`,
      '<img src="file:///etc/hostname">',
      `<a href='file://${course}/../../etc/passwd'>x</a>`,
      '<img src="https://example.org/a.png">',
    ].join('')

    expect(dropForeignFiles(html, assets)).toBe(
      [
        `<img src="file://${course}/img/a.png">`,
        `<img src="file://${assets}/x.svg">`,
        '<img src="">',
        "<a href=''>x</a>",
        '<img src="https://example.org/a.png">',
      ].join(''),
    )
    expect(isForeignFile('/etc/hostname', assets)).toBe(true)
    expect(isForeignFile(path.join(course, 'logo.png'), assets)).toBe(false)
  })
})
