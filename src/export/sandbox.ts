/**
 * Chrome renders a course with web security off and file access on, and
 * LiaScript runs the course's own scripts. That is fine for your own course on
 * the CLI. The export server runs courses from strangers and sets
 * LIAEX_INPUT_ROOT to the job's upload or clone (see jobQueue): then a page
 * may read files only from the course and the exporter's assets, and reach no
 * address of the server's own network (cloud metadata, internal services).
 */
import * as dns from 'dns'
import * as fs from 'fs'
import * as net from 'net'
import * as path from 'path'
import type { Page } from 'puppeteer'

const PRIVATE = new net.BlockList()
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['224.0.0.0', 3],
] as const) {
  PRIVATE.addSubnet(address, prefix, 'ipv4')
}
for (const [address, prefix] of [
  ['::', 127],
  ['fc00::', 7],
  ['fe80::', 10],
] as const) {
  // IPv4-mapped addresses (::ffff:a.b.c.d) are checked against the IPv4 rules
  PRIVATE.addSubnet(address, prefix, 'ipv6')
}

/** The folders a job may read from, or null outside the export server. */
function allowedRoots(assetRoot: string, extra: string[] = []): string[] | null {
  const input = process.env.LIAEX_INPUT_ROOT
  if (!input) return null

  return [input, assetRoot, ...extra].map((root) => fs.realpathSync(root))
}

function inside(roots: string[], file: string): boolean {
  const resolved = path.resolve(file)
  return roots.some((root) => resolved === root || resolved.startsWith(root + path.sep))
}

function fileOf(url: string): string {
  return decodeURIComponent(new URL(url).pathname)
}

export function isPrivateAddress(address: string): boolean {
  return PRIVATE.check(address, net.isIPv6(address) ? 'ipv6' : 'ipv4')
}

/** Aborts every request of `page` that leaves the course, the assets or the internet. */
export async function guardPage(page: Page, assetRoot: string): Promise<void> {
  const roots = allowedRoots(assetRoot)
  if (!roots) return

  // shortcut: one lookup per host and job, a host that later resolves
  // elsewhere (DNS rebinding) is not caught; a per-job network namespace would
  const hosts = new Map<string, Promise<boolean>>()
  const isPublic = (host: string) => {
    if (!hosts.has(host)) {
      hosts.set(
        host,
        net.isIP(host)
          ? Promise.resolve(!isPrivateAddress(host))
          : dns.promises
              .lookup(host, { all: true })
              .then((addresses) => addresses.every((a) => !isPrivateAddress(a.address)))
              .catch(() => false),
      )
    }
    return hosts.get(host)!
  }

  await page.setRequestInterception(true)
  page.on('request', async (request) => {
    if (request.isInterceptResolutionHandled()) return

    const url = request.url()
    let allowed = false
    try {
      const { protocol, hostname } = new URL(url)
      if (protocol === 'file:') allowed = inside(roots, fileOf(url))
      else if (protocol === 'http:' || protocol === 'https:') {
        allowed = await isPublic(hostname.replace(/^\[|\]$/g, ''))
      } else allowed = ['data:', 'blob:', 'about:'].includes(protocol)
    } catch {
      allowed = false
    }

    if (allowed) return request.continue()
    console.warn('blocked:', url.slice(0, 200))
    return request.abort('accessdenied')
  })
}

/** True when the export server runs and `file` lies outside the course and the assets. */
export function isForeignFile(file: string, assetRoot: string): boolean {
  const roots = allowedRoots(assetRoot)
  return !!roots && !inside(roots, file)
}

/**
 * Drops `file://` references outside the course and the assets from `html`:
 * the epub and docx libraries read those files from disk themselves, whatever
 * Chrome was allowed to load.
 */
export function dropForeignFiles(html: string, assetRoot: string): string {
  const roots = allowedRoots(assetRoot)
  if (!roots) return html

  return html.replace(
    /\b(src|href|poster|data|xlink:href)=(["'])file:\/\/([^"']*)\2/gi,
    (match, attribute: string, quote: string, rest: string) => {
      try {
        return inside(roots, fileOf('file://' + rest)) ? match : `${attribute}=${quote}${quote}`
      } catch {
        return `${attribute}=${quote}${quote}`
      }
    },
  )
}
