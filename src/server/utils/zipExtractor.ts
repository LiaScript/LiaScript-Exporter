import fs, { createWriteStream } from 'fs'
import { readdir, stat, rm, realpath, unlink, mkdir } from 'fs/promises'
import { join, extname, sep, resolve, dirname } from 'path'
import { Transform } from 'stream'
import { pipeline } from 'stream/promises'
import unzipper from 'unzipper'
import git from 'isomorphic-git'
import http from 'isomorphic-git/http/node'

/** What a course ZIP may unpack to: a zip bomb stops here, not at a full disk. */
export const ZIP_LIMITS = { entries: 10_000, bytes: 500 * 1024 * 1024 }

function tooLarge(message: string): Error {
  return Object.assign(new Error(message), { statusCode: 413 })
}

/**
 * Extracts a ZIP file to a target directory. Counts the bytes actually
 * inflated, since the sizes in a ZIP's headers can lie, and skips entries
 * that would land outside `extractPath`.
 */
export async function extractZip(
  zipPath: string,
  extractPath: string,
  limits = ZIP_LIMITS,
): Promise<void> {
  const directory = await unzipper.Open.file(zipPath)
  if (directory.files.length > limits.entries) {
    throw tooLarge(`The ZIP holds more than ${limits.entries} files`)
  }

  const root = resolve(extractPath)
  let bytes = 0
  const count = () =>
    new Transform({
      transform(chunk, _encoding, done) {
        bytes += chunk.length
        if (bytes > limits.bytes) {
          done(tooLarge(`The ZIP unpacks to more than ${limits.bytes / 1024 / 1024} MB`))
        } else done(null, chunk)
      },
    })

  for (const entry of directory.files) {
    const target = resolve(root, entry.path)
    if (!target.startsWith(root + sep)) continue

    if (entry.type === 'Directory') {
      await mkdir(target, { recursive: true })
      continue
    }
    await mkdir(dirname(target), { recursive: true })
    await pipeline(entry.stream(), count(), createWriteStream(target))
  }
  await removeSymlinks(extractPath)
}

/**
 * The real path of `path` when it exists and stays inside `root`, else null.
 * Resolves `..` and symlinks, so neither can reach a file outside the upload
 * or clone.
 */
export async function resolveInside(
  root: string,
  path: string,
): Promise<string | null> {
  try {
    const [realRoot, real] = await Promise.all([realpath(root), realpath(path)])
    return real === realRoot || real.startsWith(realRoot + sep) ? real : null
  } catch {
    return null
  }
}

/**
 * Deletes every symlink below `dir`. Uploads and clones come from strangers,
 * and a link would let them export any file of the server.
 */
export async function removeSymlinks(dir: string): Promise<void> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true })
  for (const entry of entries) {
    if (entry.isSymbolicLink()) await unlink(join(entry.parentPath, entry.name))
  }
}

/**
 * Recursively finds all markdown files in a directory
 * @param dir Directory to search
 * @param files Array to collect found files (used internally for recursion)
 * @returns Array of markdown file paths
 */
async function findMarkdownFiles(
  dir: string,
  files: string[] = [],
): Promise<string[]> {
  const entries = await readdir(dir)

  for (const entry of entries) {
    const fullPath = join(dir, entry)
    const stats = await stat(fullPath)

    if (stats.isDirectory()) {
      // Skip common non-content directories
      if (
        !entry.startsWith('.') &&
        entry !== 'node_modules' &&
        entry !== 'dist' &&
        entry !== 'build'
      ) {
        await findMarkdownFiles(fullPath, files)
      }
    } else if (stats.isFile() && extname(entry).toLowerCase() === '.md') {
      files.push(fullPath)
    }
  }

  return files
}

/**
 * Finds the main markdown file in a directory
 * Priority:
 * 1. README.md (case insensitive)
 * 2. First markdown file found
 * @param dir Directory to search
 * @returns Path to the main markdown file or null if none found
 */
export async function findMainMarkdown(dir: string): Promise<string | null> {
  const markdownFiles = await findMarkdownFiles(dir)

  if (markdownFiles.length === 0) {
    return null
  }

  // Look for README.md (case insensitive)
  const readmeFile = markdownFiles.find((file) => {
    const filename = file.split('/').pop()?.toLowerCase()
    return filename === 'readme.md'
  })

  if (readmeFile) {
    return readmeFile
  }

  // Return first markdown file found
  return markdownFiles[0]
}

/**
 * Checks if a file is a ZIP file based on its extension
 * @param filename Filename to check
 * @returns true if the file is a ZIP file
 */
export function isZipFile(filename: string): boolean {
  return extname(filename).toLowerCase() === '.zip'
}

/**
 * Clones a Git repository to a target directory
 * @param gitUrl Git repository URL
 * @param cloneDir Directory where to clone the repository
 * @param branch Optional branch or tag to checkout (defaults to 'main')
 * @param subdir Optional subdirectory within the repo to use as root
 * @returns Path to the cloned directory (including subdir if specified)
 */
export async function cloneGitRepo(
  gitUrl: string,
  cloneDir: string,
  branch?: string,
  subdir?: string,
): Promise<string> {
  try {
    // Users may enter a scheme-less URL (e.g. "github.com/user/repo"); isomorphic-git
    // requires an explicit scheme, so default to https.
    if (!/^https?:\/\//i.test(gitUrl)) {
      gitUrl = `https://${gitUrl.replace(/^\/+/, '')}`
    }

    console.log(`Cloning git repository: ${gitUrl}${branch ? ` (branch: ${branch})` : ''}`)

    // Clone using isomorphic-git (pure JS) so no system `git` binary is required.
    await git.clone({
      fs,
      http,
      dir: cloneDir,
      url: gitUrl,
      ref: branch,
      singleBranch: true,
      depth: 1,
    })

    await removeSymlinks(cloneDir)

    if (!subdir) return cloneDir

    const finalPath = await resolveInside(cloneDir, join(cloneDir, subdir))
    if (!finalPath) {
      throw new Error(`Subdirectory '${subdir}' not found in cloned repository`)
    }

    return finalPath
  } catch (error: any) {
    console.error('Git clone failed:', error)
    throw new Error(`Failed to clone git repository: ${error.message}`)
  }
}

/**
 * Removes a directory and all its contents
 * @param dir Directory to remove
 */
export async function removeDirectory(dir: string): Promise<void> {
  try {
    await rm(dir, { recursive: true, force: true })
  } catch (error) {
    console.warn(`Failed to remove directory ${dir}:`, error)
  }
}
