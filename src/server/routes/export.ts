import { FastifyPluginAsync } from 'fastify'
import { jobQueue } from '../server'
import { writeFile, mkdir, readFile } from 'fs/promises'
import { join, basename, dirname } from 'path'
import { realpathSync } from 'fs'
import { randomUUID } from 'crypto'
import { tmpdir } from 'os'
import * as YAML from 'yaml'
import {
  extractZip,
  findMainMarkdown,
  isZipFile,
  cloneGitRepo,
  removeDirectory,
  resolveInside,
} from '../utils/zipExtractor'
import { parseGitUrl } from '../../gitUrl'

/** All files of one upload together, as the form tells the user. */
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024

/** An error the client caused, answered with `statusCode` instead of 500. */
function clientError(statusCode: number, message: string): Error {
  return Object.assign(new Error(message), { statusCode })
}

export const exportRouter: FastifyPluginAsync = async (fastify) => {
  /**
   * Clones `source.gitUrl` and records the main markdown file on `source`, for
   * multipart and JSON requests alike. Returns an error message for a 400, or
   * null on success.
   */
  async function cloneSource(source: any): Promise<string | null> {
    source.type = 'git'

    const fromUrl = parseGitUrl(String(source.gitUrl))
    source.gitUrl = fromUrl.url
    source.gitBranch ||= fromUrl.branch
    source.gitSubdir ||= fromUrl.subdir
    source.gitFile ||= fromUrl.file

    fastify.log.info(`Cloning git repository: ${source.gitUrl}`)

    const cloneDir = join(tmpdir(), 'liaex-git', randomUUID())
    await mkdir(cloneDir, { recursive: true })

    const error = await cloneInto(source, cloneDir)
    if (error) {
      // No job is created, so nothing else would remove the clone
      await removeDirectory(cloneDir)
    } else {
      source.cloneDir = cloneDir
    }
    return error
  }

  async function cloneInto(source: any, cloneDir: string): Promise<string | null> {
    try {
      const repoPath = await cloneGitRepo(
        source.gitUrl,
        cloneDir,
        source.gitBranch,
        source.gitSubdir,
      )

      fastify.log.info(`Git repository cloned to: ${repoPath}`)

      // Find main markdown file
      let mainMarkdown: string | null = null
      if (source.gitFile) {
        mainMarkdown = await resolveInside(cloneDir, join(repoPath, source.gitFile))
        if (!mainMarkdown) {
          return `Specified file not found in repository: ${source.gitFile}`
        }
      } else {
        mainMarkdown = await findMainMarkdown(repoPath)
        if (!mainMarkdown) {
          return 'No markdown file found in Git repository. Please include a README.md or any .md file.'
        }
      }

      fastify.log.info(`Found main markdown: ${mainMarkdown}`)

      source.mainFile = mainMarkdown
      source.repoPath = repoPath
      return null
    } catch (error: any) {
      fastify.log.error(`Failed to clone git repository: ${error.message}`)
      return `Failed to clone git repository: ${error.message}`
    }
  }

  // GET /api/presets - Get available presets configuration
  fastify.get('/presets', async (request, reply) => {
    try {
      let presetsPath: string = ''

      if (process.versions.electron) {
        // In Electron, check if we're in dev or production
        // In dev mode (ts-node), __dirname will be src/server/routes
        // In production, __dirname will be app.asar/dist
        const isDev = __dirname.includes('src/server')

        if (isDev) {
          // Development mode: use source file
          presetsPath = join(__dirname, '..', '..', 'presets.yaml')
        } else {
          // Production mode: use unpacked file
          const resourcesPath =
            (process as any).resourcesPath || join(__dirname, '../..')
          presetsPath = join(
            resourcesPath,
            'app.asar.unpacked',
            'dist',
            'presets.yaml',
          )
        }
      } else {
        // Standalone Node.js mode - try multiple locations
        // Parcel replaces __dirname with the *source* path at compile time,
        // so resolve the symlink of the running script to get the real dist/ dir.
        const scriptDir = dirname(realpathSync(process.argv[1]))
        const possiblePaths = [
          join(scriptDir, 'presets.yaml'), // npm global install: dist/presets.yaml
          join(process.cwd(), 'dist', 'presets.yaml'), // Docker / repo root
          join(process.cwd(), 'src', 'presets.yaml'), // Development
        ]

        for (const path of possiblePaths) {
          try {
            await readFile(path, 'utf-8')
            presetsPath = path
            break
          } catch {
            // Try next path
          }
        }

        if (!presetsPath) {
          presetsPath = possiblePaths[0]
        }
      }

      const presetsContent = await readFile(presetsPath, 'utf-8')
      const presets = YAML.parse(presetsContent)

      if (!presets || !presets.presets) {
        throw new Error('Invalid presets file structure')
      }

      return { presets: presets.presets }
    } catch (error) {
      console.error('Failed to load presets:', error)
      return reply
        .code(500)
        .send({ error: 'Failed to load presets configuration' })
    }
  })

  // POST /api/export - Create new export job
  fastify.post('/export', async (request, reply) => {
    let jobData: any = {
      source: {},
      target: {},
      options: {},
    }
    // Made before the parts are read, so before anyone knows a job will use it
    let uploadDir: string | undefined
    let queued = false

    if (jobQueue.isFull()) {
      return reply
        .code(503)
        .header('Retry-After', '60')
        .send({ error: 'The export queue is full, please try again in a few minutes' })
    }

    try {
      const data = await request.body

      // Check if it's multipart (file upload)
      if (request.isMultipart()) {
        const parts = request.parts()
        const files: any[] = []
        let uploadBytes = 0
        const uploadId = randomUUID()
        uploadDir = join(tmpdir(), 'liaex-uploads', uploadId)
        await mkdir(uploadDir, { recursive: true })

        for await (const part of parts) {
          if (part.type === 'file') {
            // Save file temporarily
            const filepath = join(uploadDir!, part.filename)
            const buffer = await part.toBuffer()
            uploadBytes += buffer.length
            if (uploadBytes > MAX_UPLOAD_BYTES) {
              throw clientError(413, 'The upload is larger than 100 MB')
            }
            await writeFile(filepath, new Uint8Array(buffer))

            files.push({
              filename: part.filename,
              path: filepath,
              mimetype: part.mimetype,
            })
          } else {
            // Handle form fields
            const fieldName = part.fieldname
            const value = (part as any).value

            if (fieldName === 'preset') {
              jobData.target.preset = value
            } else if (fieldName === 'format') {
              jobData.target.format = value
            } else if (fieldName === 'gitUrl') {
              jobData.source.gitUrl = value
            } else if (fieldName === 'gitBranch') {
              jobData.source.gitBranch = value
            } else if (fieldName === 'gitSubdir') {
              jobData.source.gitSubdir = value
            } else if (fieldName === 'gitFile') {
              jobData.source.gitFile = value
            } else if (fieldName.startsWith('option_')) {
              const optionName = fieldName.substring(7)
              jobData.options[optionName] = value
            }
          }
        }

        if (files.length > 0) {
          jobData.source.type = 'upload'
          jobData.source.files = files
          jobData.source.uploadDir = uploadDir

          // Check if any file is a ZIP - extract it
          const zipFile = files.find((f) => isZipFile(f.filename))
          if (zipFile) {
            fastify.log.info(`Extracting ZIP file: ${zipFile.filename}`)

            // Create extraction directory
            const extractDir = join(uploadDir, 'extracted')
            await mkdir(extractDir, { recursive: true })

            // Extract ZIP
            await extractZip(zipFile.path, extractDir)
            fastify.log.info(`ZIP extracted to: ${extractDir}`)

            // Find main markdown file
            const mainMarkdown = await findMainMarkdown(extractDir)
            if (!mainMarkdown) {
              return reply.code(400).send({
                error:
                  'No markdown file found in ZIP archive. Please include a README.md or any .md file.',
              })
            }

            fastify.log.info(`Found main markdown: ${mainMarkdown}`)

            // Update job data with extracted markdown
            jobData.source.mainFile = mainMarkdown
            jobData.source.extractedFrom = zipFile.filename
          }
        } else if (jobData.source.gitUrl) {
          const error = await cloneSource(jobData.source)
          if (error) return reply.code(400).send({ error })
        } else {
          return reply.code(400).send({
            error: 'No files uploaded and no git URL provided',
          })
        }
      } else {
        // JSON request
        const body = data as any

        if (body.gitUrl) {
          jobData.source.gitUrl = body.gitUrl
          jobData.source.gitBranch = body.gitBranch
          jobData.source.gitSubdir = body.gitSubdir
          jobData.source.gitFile = body.gitFile

          const error = await cloneSource(jobData.source)
          if (error) return reply.code(400).send({ error })
        } else {
          return reply.code(400).send({
            error: 'Invalid request format',
          })
        }

        jobData.target = body.target || {}
        jobData.options = body.options || {}
      }

      // Add job to queue
      const result = jobQueue.addJob(jobData)
      queued = true

      return reply.send(result)
    } catch (error: any) {
      // Limits of @fastify/multipart and our own carry a 4xx status
      const status = error.statusCode >= 400 && error.statusCode < 500 ? error.statusCode : 500
      if (status === 500) fastify.log.error(error)
      return reply.code(status).send({
        error: status === 500 ? 'Failed to create export job' : error.message,
        message: error.message,
      })
    } finally {
      // The job removes its own upload once it ends; one no job took over
      // (a rejected request, or a git import over multipart) goes now.
      if (uploadDir && !(queued && jobData.source.uploadDir === uploadDir)) {
        await removeDirectory(uploadDir)
      }
    }
  })

  // GET /api/job/:jobId - Get job status
  fastify.get('/job/:jobId', async (request, reply) => {
    const { jobId } = request.params as { jobId: string }

    const job = jobQueue.getJob(jobId)
    if (!job) {
      return reply.code(404).send({ error: 'Job not found' })
    }

    const queuePosition = jobQueue.getQueuePosition(jobId)

    return reply.send({
      job,
      queuePosition,
    })
  })

  // GET /api/queue - Get queue status
  fastify.get('/queue', async (request, reply) => {
    return reply.send(jobQueue.getQueueStatus())
  })

  // GET /api/download/:jobId - Download export result
  fastify.get('/download/:jobId', async (request, reply) => {
    const { jobId } = request.params as { jobId: string }

    const job = jobQueue.getJob(jobId)
    if (!job) {
      return reply.code(404).send({ error: 'Job not found' })
    }

    if (job.status !== 'completed') {
      return reply.code(400).send({ error: 'Job not completed yet' })
    }

    if (job.expired) {
      return reply
        .code(410)
        .send({ error: 'Export expired, please export again' })
    }

    if (!job.result || !job.result.outputPath) {
      return reply.code(404).send({ error: 'Export file not found' })
    }

    try {
      const fileBuffer = await readFile(job.result.outputPath)
      const filename = job.result.filename || basename(job.result.outputPath)

      // Determine MIME type based on file extension
      let mimeType = 'application/octet-stream'
      if (filename.endsWith('.zip')) {
        mimeType = 'application/zip'
      } else if (filename.endsWith('.pdf')) {
        mimeType = 'application/pdf'
      } else if (filename.endsWith('.apk')) {
        mimeType = 'application/vnd.android.package-archive'
      } else if (filename.endsWith('.epub')) {
        mimeType = 'application/epub+zip'
      } else if (filename.endsWith('.docx')) {
        mimeType =
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      } else if (filename.endsWith('.html')) {
        mimeType = 'text/html'
      } else if (filename.endsWith('.h5p')) {
        // an H5P package is a zip, platforms check the extension
        mimeType = 'application/zip'
      }

      reply.header('Content-Disposition', `attachment; filename="${filename}"`)
      reply.type(mimeType)
      return reply.send(fileBuffer)
    } catch (error: any) {
      fastify.log.error(error)
      return reply.code(500).send({
        error: 'Failed to download file',
        message: error.message,
      })
    }
  })
}
