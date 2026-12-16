import { EventEmitter } from 'events'
import { randomUUID } from 'crypto'
import { spawn } from 'child_process'
import * as path from 'path'
import * as fs from 'fs-extra'
import { tmpdir } from 'os'
import * as YAML from 'yaml'
import { removeDirectory } from '../utils/zipExtractor'
import { isKnownFormat, resolveFormat, toOptions, toCliArguments } from '../../export/options'

/**
 * Options that name a file on this machine. A job runs in its output folder,
 * so a path could never point at the upload, only at the server's own files:
 * from a request only a URL is taken.
 */
const PATH_OPTIONS = new Set([
  'android-icon',
  'android-keystore',
  'android-sdk',
  'desktop-icon',
  'docx-stylesheet',
  'epub-cover',
  'epub-stylesheet',
  'pdf-stylesheet',
  'rdf-template',
])

export interface ExportJob {
  id: string
  status: 'queued' | 'processing' | 'completed' | 'failed'
  source: {
    type: 'upload' | 'git'
    files?: any[]
    gitUrl?: string
    gitBranch?: string
    gitSubdir?: string
  }
  target: {
    preset?: string
    format?: string
  }
  options?: Record<string, any>
  createdAt: Date
  startedAt?: Date
  completedAt?: Date
  error?: string
  result?: any
  /** Its download was deleted after {@link EXPORT_TTL_MS}. */
  expired?: boolean
}

/** Where every job's output goes, one folder per job id. */
const EXPORTS_DIR = path.join(tmpdir(), 'liaex-exports')

/**
 * How long a finished export stays downloadable. People download right after
 * the status page says done; an hour also covers a retry or a second device.
 * EXPORT_TTL_MINUTES overrides it (fractions allowed, for tests).
 */
const EXPORT_TTL_MS =
  (Number(process.env.EXPORT_TTL_MINUTES) || 60) * 60_000

/**
 * Jobs that may wait at once; a full queue turns new exports away (503)
 * before their upload or clone. LIAEX_MAX_QUEUE overrides it.
 */
const MAX_QUEUE = Number(process.env.LIAEX_MAX_QUEUE) || 20

/** How often expired exports are looked for. */
const SWEEP_INTERVAL_MS = Math.min(10 * 60_000, EXPORT_TTL_MS)

export class JobQueue extends EventEmitter {
  private queue: ExportJob[] = []
  private currentJob: ExportJob | null = null
  private completedJobs: Map<string, ExportJob> = new Map()
  private isProcessing = false
  private maxCompletedJobs = 100 // Keep last 100 completed jobs
  private presetsConfig: any = null

  private sweeping: NodeJS.Timeout | null = null

  /**
   * Starts deleting expired exports, now and every {@link SWEEP_INTERVAL_MS}.
   * Called by the server only: the CLI imports this module too.
   *
   * The first sweep also catches folders from before a restart: jobs live
   * only in memory, so nobody can download those any more. Unref'd so it never
   * keeps a process alive that is otherwise done.
   */
  startSweeping(): void {
    if (this.sweeping) return

    this.sweeping = setInterval(() => this.sweep(), SWEEP_INTERVAL_MS)
    this.sweeping.unref()
    void this.sweep()
  }

  /**
   * Deletes exports older than {@link EXPORT_TTL_MS}. Goes by folder age, not
   * by our own job list, so orphans go too; a folder is only ever written by
   * one job, so another server sharing the machine loses nothing it could
   * still serve.
   */
  private async sweep(): Promise<void> {
    const cutoff = Date.now() - EXPORT_TTL_MS

    for (const job of this.completedJobs.values()) {
      if (!job.expired && job.status === 'completed' && job.completedAt!.getTime() < cutoff) {
        job.expired = true
        job.result = undefined
      }
    }

    let folders: string[]
    try {
      folders = await fs.readdir(EXPORTS_DIR)
    } catch {
      return // nothing exported yet
    }

    for (const id of folders) {
      if (id === this.currentJob?.id) continue

      const folder = path.join(EXPORTS_DIR, id)
      try {
        if ((await fs.stat(folder)).mtimeMs < cutoff) {
          await fs.remove(folder)
        }
      } catch (error) {
        console.warn(`Could not remove expired export ${folder}:`, error)
      }
    }
  }

  addJob(jobData: Omit<ExportJob, 'id' | 'status' | 'createdAt'>): {
    jobId: string
    queuePosition: number
  } {
    const job: ExportJob = {
      ...jobData,
      id: randomUUID(),
      status: 'queued',
      createdAt: new Date(),
    }

    this.queue.push(job)
    const queuePosition = this.queue.length + (this.currentJob ? 1 : 0)

    this.emit('job-added', job)

    // Start processing if not already processing
    if (!this.isProcessing) {
      this.processNext()
    }

    return {
      jobId: job.id,
      queuePosition,
    }
  }

  isFull(): boolean {
    return this.queue.length >= MAX_QUEUE
  }

  getJob(jobId: string): ExportJob | undefined {
    if (this.currentJob?.id === jobId) {
      return this.currentJob
    }
    const queuedJob = this.queue.find((job) => job.id === jobId)
    if (queuedJob) {
      return queuedJob
    }
    return this.completedJobs.get(jobId)
  }

  getQueuePosition(jobId: string): number {
    if (this.currentJob?.id === jobId) {
      return 0
    }
    const index = this.queue.findIndex((job) => job.id === jobId)
    return index >= 0 ? index + 1 : -1
  }

  private async processNext() {
    if (this.isProcessing || this.queue.length === 0) {
      return
    }

    this.isProcessing = true
    this.currentJob = this.queue.shift()!
    this.currentJob.status = 'processing'
    this.currentJob.startedAt = new Date()

    this.emit('job-started', this.currentJob)

    try {
      // Simulate export process
      await this.performExport(this.currentJob)

      this.currentJob.status = 'completed'
      this.currentJob.completedAt = new Date()
      this.emit('job-completed', this.currentJob)
    } catch (error: any) {
      this.currentJob.status = 'failed'
      this.currentJob.error = error.message
      this.currentJob.completedAt = new Date()
      this.emit('job-failed', this.currentJob)

      // Whatever a failed export left there can never be downloaded.
      await removeDirectory(path.join(EXPORTS_DIR, this.currentJob.id))
    } finally {
      // Store completed job
      if (this.currentJob) {
        // The input is no longer needed, however the export ended.
        const source = this.currentJob.source as any
        if (source.type === 'git' && source.cloneDir) await removeDirectory(source.cloneDir)
        if (source.type === 'upload' && source.uploadDir) await removeDirectory(source.uploadDir)

        this.completedJobs.set(this.currentJob.id, this.currentJob)

        // Cleanup old completed jobs if limit exceeded; their download goes
        // with them, since nothing could reach it any more.
        if (this.completedJobs.size > this.maxCompletedJobs) {
          const firstKey = this.completedJobs.keys().next().value
          if (firstKey) {
            this.completedJobs.delete(firstKey)
            await removeDirectory(path.join(EXPORTS_DIR, firstKey))
          }
        }
      }

      this.currentJob = null
      this.isProcessing = false

      // Process next job in queue
      if (this.queue.length > 0) {
        setImmediate(() => this.processNext())
      }
    }
  }

  private async loadPresets(): Promise<void> {
    if (this.presetsConfig) {
      return // Already loaded
    }

    try {
      // Find presets.yaml relative to the dist directory
      // The file is in src/ and gets copied to dist/ during build
      const distPath = path.join(__dirname, '..', '..', 'dist')
      let presetsPath = path.join(distPath, 'presets.yaml')

      // Fallback: try relative to the current working directory
      try {
        await fs.readFile(presetsPath, 'utf-8')
      } catch {
        presetsPath = path.join(process.cwd(), 'dist', 'presets.yaml')
      }

      const presetsContent = await fs.readFile(presetsPath, 'utf-8')
      this.presetsConfig = YAML.parse(presetsContent)
      console.log('Loaded presets configuration')
    } catch (error) {
      console.error('Failed to load presets:', error)
      this.presetsConfig = { presets: [] }
    }
  }

  private async performExport(job: ExportJob): Promise<void> {
    return new Promise(async (resolve, reject) => {
      try {
        // Load presets if needed
        await this.loadPresets()

        // Determine input file
        let inputFile: string
        if (
          job.source.type === 'upload' &&
          job.source.files &&
          job.source.files.length > 0
        ) {
          // Check if we have a main file from ZIP extraction
          if ((job.source as any).mainFile) {
            inputFile = (job.source as any).mainFile
            console.log(`Using main markdown from ZIP: ${inputFile}`)
          } else {
            // Use the first markdown file or fallback to first file
            const readmeFile = job.source.files.find(
              (f) =>
                f.filename === 'README.md' ||
                f.filename.toLowerCase().endsWith('.md'),
            )
            inputFile = readmeFile ? readmeFile.path : job.source.files[0].path
          }
        } else if (job.source.type === 'git' && job.source.gitUrl) {
          // Use main file from cloned git repository
          if ((job.source as any).mainFile) {
            inputFile = (job.source as any).mainFile
            console.log(`Using main markdown from Git: ${inputFile}`)
          } else {
            throw new Error('No main file found in Git repository')
          }
        } else {
          throw new Error('No valid input source')
        }

        // Determine format and options based on preset or format
        let format: string
        let presetOptions: Record<string, any> = {}

        if (job.target.preset) {
          // Find the preset configuration
          const preset = this.presetsConfig.presets?.find(
            (p: any) => p.id === job.target.preset,
          )

          if (preset) {
            format = preset.format || 'scorm2004'
            presetOptions = preset.options || {}
            console.log(
              `Using preset '${job.target.preset}' with format '${format}' and options:`,
              presetOptions,
            )
          } else {
            console.warn(
              `Preset '${job.target.preset}' not found, using default format`,
            )
            format = 'scorm2004'
          }
        } else {
          format = resolveFormat(job.target.format || 'web', job.options)
        }

        // An unknown format has no option prefixes and would pass every
        // option, --input and --output included, on to the CLI
        if (!isKnownFormat(format)) {
          throw new Error(`Unknown export format: ${format}`)
        }

        // Create output directory
        const outputDir = path.join(EXPORTS_DIR, job.id)
        await fs.ensureDir(outputDir)

        const outputFile = path.join(outputDir, 'export')

        // Convert merged options to proper types and build CLI arguments
        const args: string[] = [
          '--input',
          inputFile,
          '--format',
          format,
          '--output',
          outputFile,
        ]

        // Option names and per-format filtering live in ../../export/options
        // so the browser applies exactly the same rules — see that module.
        const options = toOptions(format, presetOptions, job.options || {})
        for (const key of PATH_OPTIONS) {
          if (key in options && !/^https?:\/\//i.test(String(options[key]))) {
            delete options[key]
          }
        }
        args.push(...toCliArguments(options))

        // Run export in separate process using the CLI
        let cliPath: string
        if (process.versions.electron) {
          // In Electron, check if we're in dev or production
          const isDev = (__dirname.includes('src/server') || __dirname.includes('src\\server')) && 
                        !__dirname.includes('app.asar')
          
          if (isDev) {
            // Development mode: use built CLI from dist
            cliPath = path.join(process.cwd(), 'dist', 'index.js')
          } else {
            // Production mode: running from ASAR
            // Find the resources directory and build path to unpacked dist/index.js
            let basePath = __dirname.replace(/app\.asar([/\\]|$)/, 'app.asar.unpacked$1')
            const resourcesIndex = basePath.indexOf('resources')
            
            if (resourcesIndex >= 0) {
              const resourcesPath = basePath.substring(0, resourcesIndex + 'resources'.length)
              cliPath = path.join(resourcesPath, 'app.asar.unpacked', 'dist', 'index.js')
            } else {
              // Fallback: find unpacked directory
              const parts = basePath.split(path.sep)
              const unpackedIndex = parts.indexOf('app.asar.unpacked')
              const unpackedPath = unpackedIndex >= 0 
                ? parts.slice(0, unpackedIndex + 1).join(path.sep)
                : basePath
              cliPath = path.join(unpackedPath, 'dist', 'index.js')
            }
          }
        } else {
          // Standalone Node.js server
          cliPath = process.argv[1]
        }
        
        // Use process.execPath instead of 'node'
        // In Electron, this points to the electron binary which includes Node.js
        // In standalone Node.js, this points to the node binary
        const nodePath = process.execPath
        
        console.log(
          `Starting export process for job ${
            job.id
          }: ${nodePath} ${cliPath} ${args.join(' ')}`,
        )

        const exportProcess = spawn(nodePath, [cliPath, ...args], {
          stdio: ['ignore', 'pipe', 'pipe'],
          detached: false,
          cwd: outputDir, // Set working directory to output directory
          env: {
            ...process.env,
            // Enable ELECTRON_RUN_AS_NODE so Electron runs the script as Node.js
            ELECTRON_RUN_AS_NODE: '1',
            // Local imports of the course must stay inside its upload or clone
            LIAEX_INPUT_ROOT: (job.source as any).cloneDir || (job.source as any).uploadDir || '',
          }
        })

        let stdout = ''
        let stderr = ''

        exportProcess.stdout?.on('data', (data) => {
          stdout += data.toString()
          console.log(`[Job ${job.id}] ${data.toString().trim()}`)
        })

        exportProcess.stderr?.on('data', (data) => {
          stderr += data.toString()
          console.error(`[Job ${job.id}] ${data.toString().trim()}`)
        })

        exportProcess.on('error', (error) => {
          console.error(`Export process error for job ${job.id}:`, error)
          reject(error)
        })

        exportProcess.on('close', async (code) => {
          if (code !== 0) {
            reject(
              new Error(
                `Export process exited with code ${code}. stderr: ${stderr}`,
              ),
            )
            return
          }

          try {
            // Give the export process a moment to finish writing files
            await new Promise((resolveTimeout) =>
              setTimeout(resolveTimeout, 1000),
            )

            // Find the generated output file
            console.log(`Looking for output files in: ${outputDir}`)
            const files = await fs.readdir(outputDir)
            console.log(`Files in output directory: ${files.join(', ')}`)

            // Look for any output file with the expected extensions
            // (the exporter may create filenames based on course title/version)
            const outputFileName = files.find(
              (f) =>
                f.endsWith('.zip') ||
                f.endsWith('.html') ||
                f.endsWith('.pdf') ||
                f.endsWith('.epub') ||
                f.endsWith('.docx') ||
                f.endsWith('.json') ||
                f.endsWith('.jsonld') ||
                f.endsWith('.nq') ||
                f.endsWith('.apk') ||
                f.endsWith('.exe') ||
                f.endsWith('.h5p'),
            )

            if (!outputFileName) {
              throw new Error(
                `Export completed but no output file was generated. Found files: ${files.join(
                  ', ',
                )} in directory: ${outputDir}`,
              )
            }

            const outputPath = path.join(outputDir, outputFileName)

            // Store result
            job.result = {
              outputPath: outputPath,
              filename: outputFileName,
            }

            console.log(`Export completed: ${job.id} -> ${outputPath}`)

            resolve()
          } catch (error) {
            reject(error)
          }
        })
      } catch (error) {
        console.error(`Export failed for job ${job.id}:`, error)
        reject(error)
      }
    })
  }

  /** Counts only: a job id is all it takes to download someone's export. */
  getQueueStatus() {
    return {
      queueLength: this.queue.length,
      processing: this.currentJob !== null,
    }
  }
}
