import Fastify from 'fastify'
import fastifyMultipart from '@fastify/multipart'
import fastifyStatic from '@fastify/static'
import { join } from 'path'
import { exportRouter } from './routes/export'
import { JobQueue } from './queue/jobQueue'
import { existsSync, realpathSync } from 'fs'
import os from 'os'
import open from 'open'

export const jobQueue = new JobQueue()

function getLocalIP(): string {
  const interfaces = os.networkInterfaces()
  for (const name of Object.keys(interfaces)) {
    const iface = interfaces[name]
    if (!iface) continue

    for (const alias of iface) {
      // Skip internal (127.0.0.1) and non-IPv4 addresses
      if (alias.family === 'IPv4' && !alias.internal) {
        return alias.address
      }
    }
  }
  return '127.0.0.1' // fallback to localhost
}

export async function startServer(
  port: number = 3000,
  returnInstance: boolean = false,
  openInBrowser: boolean = false,
): Promise<any> {
  // Use pretty logging only in development when pino-pretty is available
  const loggerConfig =
    process.env.NODE_ENV === 'development'
      ? {
          level: 'info',
          transport: {
            target: 'pino-pretty',
            options: {
              translateTime: 'HH:MM:ss Z',
              ignore: 'pid,hostname',
            },
          },
        }
      : { level: 'info' }

  const fastify = Fastify({
    logger: loggerConfig,
  })

  // Cross-origin API access only for the origins in LIAEX_CORS_ORIGIN (comma
  // separated, or `*`). The iframe-embed flow is same-origin and needs none;
  // open to every origin, any web page the user visits could export their
  // files through a local server.
  const corsOrigin = process.env.LIAEX_CORS_ORIGIN?.trim()
  if (corsOrigin) {
    const fastifyCors = (await import('@fastify/cors')).default
    await fastify.register(fastifyCors, {
      origin: corsOrigin === '*' ? true : corsOrigin.split(',').map((o) => o.trim()),
    })
  }

  // Allow this UI to be embedded in an <iframe> by the LiveEditor (or any other
  // host). We deliberately do NOT send X-Frame-Options, and set a permissive
  // frame-ancestors policy instead so framing works across origins.
  fastify.addHook('onSend', async (_request, reply, payload) => {
    reply.header('Content-Security-Policy', 'frame-ancestors *')
    return payload
  })

  // Register plugins
  await fastify.register(fastifyMultipart, {
    limits: {
      fileSize: 100 * 1024 * 1024, // 100MB
      // a course folder with its images; more is an attack on the inodes
      files: 1000,
      fields: 200,
    },
  })

  // Serve static files (HTML, CSS, JS)
  // Handle ASAR unpacked files for Electron builds
  let publicDir: string

  // Check if running from ASAR (Electron packaged app)
  if (__dirname.includes('app.asar')) {
    // Replace app.asar with app.asar.unpacked for unpacked files
    publicDir = __dirname.replace('app.asar', 'app.asar.unpacked') + '/public'
    console.log('Running from ASAR, using unpacked path:', publicDir)
  } else {
    // Not in ASAR - try multiple locations for Docker/standalone/development
    // Resolve symlinks so global npm installs find the right path
    const realDir = realpathSync(
      require.main?.filename || process.argv[1]
    )
    const packageDir = join(realDir, '..')

    const possibleDirs = [
      // Global npm install - relative to real binary location
      join(packageDir, 'server', 'public'),
      // Bundled production - relative to __dirname
      join(__dirname, 'public'),
      // Production Docker - relative to cwd
      join(process.cwd(), 'dist', 'server', 'public'),
      // Development
      join(process.cwd(), 'src', 'server', 'public'),
    ]

    publicDir = possibleDirs.find((dir) => existsSync(dir)) || possibleDirs[0]
  }

  console.log('Serving static files from:', publicDir)

  await fastify.register(fastifyStatic, {
    root: publicDir,
    prefix: '/',
  })

  // Register routes
  await fastify.register(exportRouter, { prefix: '/api' })

  // Graceful shutdown
  const shutdown = async () => {
    console.log('\nShutting down server...')
    await fastify.close()
    process.exit(0)
  }

  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)

  try {
    // Only this machine by default: the API has no login. LIAEX_HOST=0.0.0.0 (as in
    // the Docker image) opens it to the network.
    const host = process.env.LIAEX_HOST || 'localhost'
    await fastify.listen({ port, host })
    jobQueue.startSweeping()

    // Get the actual port (important when port is 0 for auto-assignment)
    const actualPort = (fastify.server.address() as any).port

    // Return the instance if requested (for Electron), otherwise just log
    if (returnInstance) {
      console.log(`Server started on http://localhost:${actualPort}`)
      return fastify
    }

    const localIP = host === 'localhost' ? 'localhost' : getLocalIP()

    console.log(`
╔═══════════════════════════════════════════════════════╗
║                                                       ║
║   🚀 LiaScript Export Server                          ║
║                                                       ║
║   📍 http://localhost:${actualPort}                            ║
║   📍 http://${localIP}:${actualPort}                         ║
║                                                       ║
║   Press Ctrl+C to stop the server                     ║
║                                                       ║
╚═══════════════════════════════════════════════════════╝
    `)

    if (openInBrowser) {
      open(`http://${localIP}:${actualPort}`)
    }
  } catch (err) {
    fastify.log.error(err)
    process.exit(1)
  }
}
