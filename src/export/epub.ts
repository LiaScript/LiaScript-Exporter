import * as helper from './helper'
import { markFields } from './pdf-form-marks'
import { formScripts, Spec } from './form-scripts'
import { runtimeScript } from './epub-form-runtime'
import * as COLOR from '../colorize'
import * as path from 'path'
import puppeteer, { Browser, Page } from 'puppeteer'
import { dropForeignFiles, guardPage, isForeignFile } from './sandbox'
import * as fs from 'fs'
import { tmpdir } from 'os'
import { createRequire } from 'module'
import { pathToFileURL } from 'url'

// Default EPUB generation settings
const DEFAULT_TIMEOUT_MS = 15000 // 15 seconds
const DEFAULT_EPUB_VERSION = 3
const DEFAULT_LANG = 'en'
const DEFAULT_TOC_TITLE = 'Table Of Contents'
const DEFAULT_APPEND_CHAPTER_TITLES = true
const DEFAULT_HIDE_TOC = false

/**
 * Displays help information about EPUB export options and settings.
 */
export function help() {
  console.log('')
  console.log(COLOR.heading('EPUB settings:'), '\n')

  COLOR.info(
    'EPUB export generates e-books from your LiaScript course using Puppeteer to render the content and the @lesjoursfr/html-to-epub library to create the EPUB file. This allows for high-quality e-books compatible with most e-readers.',
  )

  console.log(
    '\nLearn more: https://www.npmjs.com/package/@lesjoursfr/html-to-epub \n',
  )

  console.log(COLOR.heading('Required settings:'), '\n')
  COLOR.command(
    null,
    '--epub-title',
    '              Title of the book (required)',
  )
  COLOR.command(
    null,
    '--epub-author',
    '             Author name(s), semicolon-separated for multiple authors',
  )

  console.log('')
  console.log(COLOR.heading('Optional settings:'), '\n')

  COLOR.command(null, '--epub-publisher', '          Publisher name')
  COLOR.command(
    null,
    '--epub-cover',
    '              Path to cover image (absolute path or URL)',
  )
  COLOR.command(null, '--epub-description', '        Book description')
  COLOR.command(
    null,
    '--epub-language',
    `           Language code in 2 letters (default: ${DEFAULT_LANG})`,
  )
  COLOR.command(
    null,
    '--epub-version',
    `            EPUB version: 2 or 3 (default: ${DEFAULT_EPUB_VERSION})`,
  )
  COLOR.command(
    null,
    '--epub-stylesheet',
    '        Path to custom CSS file for styling',
  )
  COLOR.command(
    null,
    '--epub-theme',
    '              LiaScript theme: default, turquoise, blue, red, yellow',
  )
  COLOR.command(
    null,
    '--epub-toc-title',
    `         Title for table of contents (default: "${DEFAULT_TOC_TITLE}")`,
  )
  COLOR.command(
    null,
    '--epub-hide-toc',
    '           Hide table of contents in the generated EPUB (default: false)',
  )
  COLOR.command(
    null,
    '--epub-form',
    '               Quizzes as a form in readers with JavaScript (Apple Books, Thorium)',
  )
  COLOR.command(
    null,
    '--epub-timeout',
    `            Additional wait time for rendering in ms (default: none)`,
  )
  COLOR.command(
    null,
    '--epub-fonts',
    '             Comma-separated paths to custom font files to embed',
  )
  COLOR.command(
    null,
    '--epub-chapter-title',
    '     Custom title for the main chapter (default: course title)',
  )
  COLOR.command(
    null,
    '--epub-preview',
    '           Open preview browser for debugging (default: false)',
  )
}

/**
 * Configuration options for EPUB export.
 */
export interface EpubExportArguments {
  input: string
  output: string

  // Required EPUB settings
  'epub-title': string
  'epub-author'?: string

  // Optional EPUB settings
  'epub-publisher'?: string
  'epub-cover'?: string
  'epub-description'?: string
  'epub-language'?: string
  'epub-version'?: 2 | 3
  'epub-stylesheet'?: string
  'epub-theme'?: string
  'epub-toc-title'?: string
  'epub-hide-toc'?: boolean
  'epub-timeout'?: number
  'epub-fonts'?: string
  'epub-chapter-title'?: string
  'epub-preview'?: boolean
  'epub-form'?: boolean
}

export const format = 'epub'

const COVER_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
}

/**
 * html-to-epub downloads the cover and the images left as URLs with axios.
 * index.ts sets a global XMLHttpRequest for Elm, so axios picks its XHR
 * adapter also in Node and returns strings instead of streams: a cover is
 * written as UTF-8 text ("unsupported file type: undefined") and a failed
 * image download crashes ("err.response.data.destroy is not a function").
 * This sets the Node http adapter on the axios module the library imports,
 * resolved from the library's folder as its `import 'axios'` is.
 */
async function useHttpAdapterInEpubLibrary(): Promise<void> {
  try {
    const library = createRequire(path.join(helper.dirname(), 'index.js')).resolve(
      '@lesjoursfr/html-to-epub/package.json',
    )
    const manifest = createRequire(library).resolve('axios/package.json')
    // the ESM entry of axios ("exports" → "." → "default"), not the CommonJS build
    const entry = pathToFileURL(path.join(path.dirname(manifest), 'index.js')).href
    const axios = (
      await (new Function('m', 'return import(m)') as (m: string) => Promise<any>)(entry)
    ).default
    axios.defaults.adapter = 'http'
    // Wikimedia answers `axios/…` (and no agent at all) with 403
    axios.defaults.headers.common['User-Agent'] =
      'LiaScript-Exporter (https://github.com/LiaScript/LiaScript-Exporter)'
  } catch (e: any) {
    console.warn(`ePub: could not set the http adapter for axios (${e.message})`)
  }
}

/**
 * html-to-epub names a chapter file after the slug of its title unless it gets
 * a `filename`. Titles are the full heading text, and a heading with a macro
 * (e.g. JSXGraph code) gave names far beyond the 255-byte limit: ENAMETOOLONG.
 */
export function withChapterFiles<T extends { title: string; data: string }>(
  chapters: T[],
): Array<T & { filename: string }> {
  return chapters.map((chapter, i) => ({ ...chapter, filename: `chapter_${i + 1}.xhtml` }))
}

/**
 * Downloads an http(s) cover into `dir` and returns the file, local paths pass
 * through. html-to-epub takes the cover's type from the URL's extension and
 * stops the export for URLs without one (`…/avatar?id=1`); here it comes from
 * the content type. A cover that cannot be loaded is left out, as before.
 */
export async function localCover(
  cover: string,
  dir: string,
  fetch: typeof globalThis.fetch = helper.fetch,
): Promise<string | undefined> {
  if (!/^(https?:)?\/\//i.test(cover)) return cover

  const url = cover.startsWith('//') ? 'https:' + cover : cover
  try {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`HTTP ${response.status}`)

    const type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    const extension =
      COVER_EXTENSIONS[type] ||
      path.extname(new URL(url).pathname).slice(1).toLowerCase().replace('jpeg', 'jpg') ||
      'jpg'

    const file = path.join(dir, `cover.${extension}`)
    fs.writeFileSync(file, Buffer.from(await response.arrayBuffer()))
    return file
  } catch (e: any) {
    console.warn(`Cover image left out, it could not be loaded: ${url} (${e.message})`)
    return undefined
  }
}

/**
 * Exports a LiaScript course to EPUB format using Puppeteer and @lesjoursfr/html-to-epub.
 *
 * This function launches a headless Chrome browser, loads the LiaScript content,
 * applies any custom styling or themes, extracts the rendered HTML DOM,
 * and generates an EPUB file.
 *
 * @param argument - Configuration options for the EPUB export
 * @throws {Error} If browser launch fails, page navigation fails, or EPUB generation fails
 *
 * @example
 * ```typescript
 * await exporter({
 *   input: './course.md',
 *   output: './output/book',
 *   'epub-title': 'My Course',
 *   'epub-author': 'John Doe',
 *   'epub-language': 'en'
 * })
 * ```
 */
export async function exporter(argument: EpubExportArguments, json: any) {
  const dirname = helper.dirname()

  let url = `file://${dirname}/assets/pdf/index.html?`
  if (helper.isURL(argument.input)) {
    url += argument.input
  } else {
    url += 'file://' + path.resolve(argument.input)
  }

  let browser: Browser | null = null
  let page: Page | null = null

  try {
    // Configure browser launch options
    const launchOptions: any = {
      pipe: true,
      args: [
        '--no-sandbox',
        '--disable-web-security',
        '--disable-features=IsolateOrigins',
        '--disable-site-isolation-trials',
        '--unhandled-rejections=strict',
        '--disable-features=BlockInsecurePrivateNetworkRequests',
        '--allow-file-access-from-files',
        '--enable-local-file-accesses',
        '--enable-features=ExperimentalJavaScript',
      ],
      headless: !argument['epub-preview'],
    }

    // Use custom executable path if provided, otherwise use Chrome channel
    if (process.env.PUPPETEER_EXECUTABLE_PATH) {
      launchOptions.executablePath = process.env.PUPPETEER_EXECUTABLE_PATH
    } else {
      launchOptions.channel = 'chrome'
    }

    try {
      browser = await puppeteer.launch(launchOptions)
    } catch (launchError) {
      throw new Error(
        `Failed to launch browser for EPUB generation. Make sure Chrome is installed. ${launchError}`,
      )
    }

    page = await browser.newPage()
    await guardPage(page, dirname)
    console.log(
      'Loading course content... This may take a while for large courses.',
    )

    page.on('dialog', async (dialog) => {
      await dialog.accept()
    })

    // Set up render done listener BEFORE navigating to catch the signal
    let renderDoneResolve: () => void
    const renderDonePromise = new Promise<void>((resolve) => {
      renderDoneResolve = resolve
    })

    page.on('console', (msg) => {
      if (msg.text().startsWith('__RENDER_DONE__')) {
        renderDoneResolve()
      }
    })

    await page.setExtraHTTPHeaders({
      referer: 'https://liascript.github.io/',
    })
    // Wait for page to load completely
    // Using 'networkidle2' ensures all network requests are complete
    // Timeout set to 0 (unlimited) to handle large courses
    await page.goto(url, {
      waitUntil: 'networkidle2',
      timeout: DEFAULT_TIMEOUT_MS,
    })

    argument['epub-title'] = argument['epub-title'] || json.lia.str_title
    let logo = json.lia.definition.logo
    if (logo && !helper.isURL(logo)) {
      // Resolve relative logo paths (e.g. 'assets/images/logo.png') against
      // the course, since the epub library treats non-'http' cover values as
      // local filesystem paths relative to cwd and would otherwise fail with
      // ENOENT.
      logo = helper.isURL(argument.input)
        ? new URL(logo, argument.input).href
        : path.resolve(path.dirname(argument.input), logo)
    }
    argument['epub-cover'] = argument['epub-cover'] || logo
    argument['epub-author'] = argument['epub-author'] || json.lia.definition.author
    argument['epub-language'] = argument['epub-language'] || json.lia.definition.language
    // `definition.comment` holds the parsed inline elements, `lia.comment` the text
    argument['epub-description'] = argument['epub-description'] || json.lia.comment

    if (argument['epub-stylesheet']) {
      // Relative to where the exporter was called from, like every other path
      const href = path.resolve(argument['epub-stylesheet'])
      try {
        await page.evaluate(async (href) => {
          const link = document.createElement('link')
          link.rel = 'stylesheet'
          link.href = href
          const promise = new Promise((resolve, reject) => {
            link.onload = resolve
            link.onerror = reject
          })
          document.head.appendChild(link)
          await promise
        }, href)
      } catch (e) {
        throw new Error(
          `Failed to load custom stylesheet from '${argument['epub-stylesheet']}': ${e}`,
        )
      }
    }

    if (argument['epub-theme']) {
      try {
        await page.evaluate(async (theme) => {
          document.documentElement.classList.remove('lia-theme-default')
          document.documentElement.classList.add('lia-theme-' + theme)
        }, argument['epub-theme'])
      } catch (e) {
        throw new Error(
          `Failed to apply theme '${argument['epub-theme']}': ${e}`,
        )
      }
    }

    if (!argument['epub-preview']) {
      // Wait for LiaScript to signal rendering is complete
      await renderDonePromise

      if (argument['epub-timeout']) {
        await helper.sleep(argument['epub-timeout'])
      }

      await toEPUB(argument, page, dirname, json)
    } else {
      console.log('Preview mode enabled - browser will remain open')
    }
  } catch (e) {
    const error = e as Error
    console.error('EPUB export failed:', error.message)
    throw new Error(`Failed to export EPUB: ${error.message}`)
  } finally {
    if (argument['epub-preview']) {
      console.log('Browser kept open for preview. Close manually when done.')
    } else {
      if (page) {
        try {
          await page.close()
        } catch (closeError) {
          console.error('Failed to close page:', closeError)
        }
      }
      if (browser) {
        try {
          await browser.close()
        } catch (closeError) {
          console.error('Failed to close browser:', closeError)
        }
      }
    }
  }
}

/**
 * Generates an EPUB file from a Puppeteer page.
 *
 * Extracts the rendered HTML DOM, processes images and resources,
 * and creates an EPUB file using @lesjoursfr/html-to-epub.
 *
 * @param argument - EPUB export configuration options
 * @param page - Puppeteer page instance containing the rendered content
 * @param dirname - Base directory path
 * @throws {Error} If EPUB generation fails or HTML extraction fails
 */
async function toEPUB(
  argument: EpubExportArguments,
  page: Page,
  dirname: string,
  json?: any,
) {
  try {
    console.log('Converting SVG diagrams to PNG images...')
    const svgImages = await screenshotTaggedElements(
      page,
      'figure.lia-figure',
      'data-svg-index',
      'SVG diagram',
      `return !!el.querySelector('.lia-figure__media svg')`,
    )
    console.log(`Converted ${svgImages.size} SVG diagrams to PNG`)

    console.log('Extracting syntax-highlighted code blocks...')
    const highlightedBlocks = await extractHighlightedCode(page)
    console.log(`Extracted ${highlightedBlocks.size} highlighted code block(s)`)

    console.log('Screenshotting ABC music notation blocks...')
    const abcImages = await screenshotAbcBlocks(page)
    console.log(`Captured ${abcImages.size} ABC notation block(s)`)

    console.log('Screenshotting standalone ABC music notation blocks...')
    const standaloneAbcImages = await screenshotStandaloneAbcBlocks(page)
    console.log(
      `Captured ${standaloneAbcImages.size} standalone ABC notation block(s)`,
    )

    console.log('Screenshotting embedded media (Spotify, SoundCloud, etc.)...')
    const embedImages = await screenshotTaggedElements(
      page,
      'lia-embed',
      'data-embed-index',
      'embed',
    )
    console.log(`Captured ${embedImages.size} embed cover(s)`)

    console.log('Extracting ECharts diagrams...')
    const chartImages = await extractChartSvgs(page)
    console.log(`Extracted ${chartImages.size} chart(s)`)

    console.log('Extracting math formulas...')
    const formulaHtml = await extractFormulaHtml(page)
    console.log(`Extracted ${formulaHtml.size} formula(s)`)

    // Hide formula accessibility/MathML content inside SVG foreignObjects before screenshotting
    await page.evaluate(() => {
      document
        .querySelectorAll('svg foreignObject lia-formula')
        .forEach((formula) => {
          formula.childNodes.forEach((child) => {
            if (child.nodeType === Node.ELEMENT_NODE) {
              ;(child as HTMLElement).style.display = 'none'
            }
          })
          const shadow = formula.shadowRoot
          if (shadow) {
            shadow.querySelectorAll('.katex-mathml').forEach((mathml) => {
              ;(mathml as HTMLElement).style.display = 'none'
            })
          }
        })
    })

    console.log('Screenshotting inline SVGs (foreignObject, interactive)...')
    const inlineSvgImages = await screenshotTaggedElements(
      page,
      'svg',
      'data-inline-svg-index',
      'inline SVG',
      // Only content SVGs with viewBox, not inside containers already handled
      `if (!el.hasAttribute('viewBox')) return false;
       const skip = el.closest('.lia-figure, .lia-code, lia-chart, lia-abcjs, lia-embed');
       if (skip) return false;
       // Skip tiny decorative SVGs (icons, spinners, etc.)
       const rect = el.getBoundingClientRect();
       if (rect.width < 50 || rect.height < 50) return false;
       return true;`,
    )
    console.log(`Captured ${inlineSvgImages.size} inline SVG(s)`)

    const toEntries = (map: Map<number, string>) =>
      Array.from(map.entries()) as [number, string][]
    const payload = {
      svgImages: toEntries(svgImages),
      codeBlocks: toEntries(highlightedBlocks),
      abcImages: toEntries(abcImages),
      standaloneAbcImages: toEntries(standaloneAbcImages),
      embedImages: toEntries(embedImages),
      chartImages: toEntries(chartImages),
      formulas: toEntries(formulaHtml),
      inlineSvgImages: toEntries(inlineSvgImages),
    }
    if (argument['epub-form']) {
      // the fields keep their marks for the book's runtime, which turns the
      // worksheet back into the form; the quiz boxes carry their scripts
      const specs = (await page.evaluate(
        `(function () { var specs = (${markFields})(${JSON.stringify(json?.meta ?? null)}, 'data'); (${helper.quizPaper})(document.body); return specs })()`,
      )) as Spec[]
      await page.evaluate((scripts) => {
        document.querySelectorAll('.liaex-quiz').forEach((box) => {
          const spec = JSON.parse(box.getAttribute('data-liaex') || '{}')
          const found = scripts.find((s: any) => s.spot.feedback === spec.name)
          if (!found) return
          spec.scripts = { check: found.check, resolve: found.resolve }
          // the scripts have < and &, which the ePub library leaves raw in attributes
          box.setAttribute(
            'data-liaex',
            JSON.stringify(spec).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026'),
          )
        })
      }, formScripts(specs) as any)
    } else {
      await page.evaluate(`(${helper.quizPaper})(document.body)`)
    }

    const chapters = await page.evaluate((data) => {
      const {
        svgImages: svgImagesData,
        codeBlocks,
        abcImages: abcImagesData,
        standaloneAbcImages: standaloneAbcImagesData,
        embedImages: embedImagesData,
        chartImages: chartImagesData,
        formulas: formulasData,
        inlineSvgImages: inlineSvgImagesData,
      } = data

      // A clone loses a canvas' pixels: read them from the live page first.
      // Blank (overlay) and tainted canvases get no entry and are dropped.
      const canvasImagesData: [number, string][] = []
      document.querySelectorAll('canvas').forEach((canvas, index) => {
        canvas.setAttribute('data-canvas-index', String(index))
        const blank = document.createElement('canvas')
        blank.width = canvas.width
        blank.height = canvas.height
        try {
          const url = canvas.toDataURL('image/png')
          if (url !== blank.toDataURL('image/png')) canvasImagesData.push([index, url])
        } catch (e) {}
      })

      const bodyClone = document.body.cloneNode(true) as HTMLElement

      // Remove problematic link tags
      bodyClone
        .querySelectorAll(
          'link[rel="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"], ' +
            'link[rel="manifest"], link[rel="preconnect"], link[rel="dns-prefetch"], ' +
            'link[rel="preload"], link[rel="stylesheet"]',
        )
        .forEach((link: any) => link.remove())

      // Remove the copy-to-clipboard button from code blocks
      bodyClone
        .querySelectorAll('.lia-code__copy, .lia-code__copy--inverted')
        .forEach((btn: Element) => btn.remove())

      // Remove run/version control toolbar
      bodyClone
        .querySelectorAll('.lia-code-control')
        .forEach((ctrl: Element) => ctrl.remove())

      // Helper: replace tagged elements with their pre-captured images
      const replaceWithImage = (
        selector: string,
        dataAttr: string,
        images: [number, string][],
        options: {
          alt: string | ((el: Element) => string)
          wrapInFigure?: boolean // true → wrap <img> in a new <figure>
          reuseAsContainer?: boolean // true → clear element innerHTML and append <img> inside it
          imgStyle?: string | ((el: Element) => string)
          figureStyle?: string
        },
      ) => {
        const defaultImgStyle =
          'max-width: 100%; height: auto; display: block; margin: 0 auto;'
        bodyClone.querySelectorAll(selector).forEach((el: Element) => {
          try {
            const idx = parseInt(el.getAttribute(dataAttr) || '-1')
            const entry = images.find((item: any) => item[0] === idx)
            if (!entry || !entry[1]) {
              el.remove()
              return
            }

            const img = document.createElement('img')
            img.src = entry[1]
            img.alt =
              typeof options.alt === 'function' ? options.alt(el) : options.alt
            const style =
              typeof options.imgStyle === 'function'
                ? options.imgStyle(el)
                : (options.imgStyle ?? defaultImgStyle)
            img.setAttribute('style', style)

            if (options.reuseAsContainer) {
              // The figure's own caption (ASCII art's title) stays.
              const caption = el.querySelector(':scope > figcaption')
              el.replaceChildren(img, ...(caption ? [caption] : []))
              if (options.figureStyle)
                el.setAttribute('style', options.figureStyle)
            } else if (options.wrapInFigure) {
              const figure = document.createElement('figure')
              figure.setAttribute(
                'style',
                options.figureStyle ||
                  'margin: 1.5em auto; text-align: center; page-break-inside: avoid;',
              )
              figure.appendChild(img)
              el.replaceWith(figure)
            } else {
              el.replaceWith(img)
            }
          } catch (e) {
            console.error(`Error replacing ${selector}:`, e)
          }
        })
      }

      // Replace <lia-embed> elements with their pre-captured cover screenshots
      replaceWithImage(
        'lia-embed[data-embed-index]',
        'data-embed-index',
        embedImagesData,
        {
          alt: 'Embedded media',
          imgStyle: (el) =>
            el.getAttribute('style') || 'width:250px;height:250px;',
        },
      )

      // Replace <lia-chart> elements with their extracted SVG images
      replaceWithImage(
        'lia-chart[data-chart-index]',
        'data-chart-index',
        chartImagesData,
        {
          alt: (el) => el.getAttribute('aria-label') || 'Chart',
          wrapInFigure: true,
        },
      )

      // Replace ABC notation blocks with pre-captured SVG
      replaceWithImage(
        '.lia-code-terminal[data-abc-index]',
        'data-abc-index',
        abcImagesData,
        {
          alt: 'ABC Music Notation',
          wrapInFigure: true,
        },
      )

      // Replace standalone ABC notation elements (from template macros like @ABCJS.render)
      replaceWithImage(
        'lia-abcjs[data-standalone-abc-index]',
        'data-standalone-abc-index',
        standaloneAbcImagesData,
        {
          alt: 'ABC Music Notation',
          wrapInFigure: true,
        },
      )

      // Replace SVG diagrams with PNG images for better EPUB compatibility
      replaceWithImage(
        'figure.lia-figure[data-svg-index]',
        'data-svg-index',
        svgImagesData,
        {
          alt: 'ASCII Diagram',
          reuseAsContainer: true,
          figureStyle:
            'margin: 1.5em auto; padding: 1.5em; background-color: #f8f9fa; ' +
            'border: 1px solid #dee2e6; border-radius: 4px; text-align: center; ' +
            'page-break-inside: avoid; max-width: 90%;',
        },
      )

      // Replace inline SVGs (foreignObject, interactive content) with PNG screenshots
      replaceWithImage(
        'svg[data-inline-svg-index]',
        'data-inline-svg-index',
        inlineSvgImagesData,
        {
          alt: 'SVG Graphic',
          wrapInFigure: true,
          figureStyle:
            'margin: 1.5em auto; text-align: center; page-break-inside: avoid;',
        },
      )

      // Replace <canvas> drawings (matplotlib, scripts) with their PNG
      replaceWithImage(
        'canvas[data-canvas-index]',
        'data-canvas-index',
        canvasImagesData,
        { alt: 'Drawing' },
      )

      // Replace <lia-formula> elements with their pre-extracted MathML/KaTeX HTML
      bodyClone
        .querySelectorAll('lia-formula[data-formula-index]')
        .forEach((formula: Element) => {
          try {
            const idx = parseInt(
              formula.getAttribute('data-formula-index') || '-1',
            )
            const entry = formulasData.find((item: any) => item[0] === idx)
            if (entry && entry[1]) {
              const isBlock = formula.getAttribute('displaymode') === 'true'
              const wrapper = document.createElement(isBlock ? 'div' : 'span')
              wrapper.innerHTML = entry[1]

              // Set display attribute on <math> element for EPUB3 MathML rendering
              const mathEl = wrapper.querySelector('math')
              if (mathEl) {
                mathEl.setAttribute('display', isBlock ? 'block' : 'inline')
                if (isBlock) {
                  wrapper.setAttribute(
                    'style',
                    'text-align: center; margin: 1em 0;',
                  )
                }
              }

              formula.replaceWith(wrapper)
            }
          } catch (e) {
            console.error('Error replacing formula:', e)
          }
        })

      // Process terminal output blocks
      bodyClone
        .querySelectorAll('.lia-code-terminal')
        .forEach((terminal: Element) => {
          try {
            // Skip if this is an ABC block (already handled above)
            if (terminal.querySelector('lia-abcjs')) {
              terminal.remove()
              return
            }

            // If the terminal contains rendered MathML (from @runFormula macro)
            // Extract the formula and replace the terminal with it
            const mathEls = terminal.querySelectorAll('math')
            if (mathEls.length > 0) {
              const container = document.createElement('div')
              container.setAttribute(
                'style',
                'text-align: center; margin: 1em 0; background-color: #1e1e1e; color: #d4d4d4; padding: 1em; border-radius: 4px;',
              )
              mathEls.forEach((m) => {
                m.setAttribute('display', 'block')
                container.appendChild(m.cloneNode(true))
              })
              terminal.replaceWith(container)
              return
            }

            // If terminal still has an unreplaced <lia-formula> (no data extracted), remove it
            if (terminal.querySelector('lia-formula')) {
              terminal.remove()
              return
            }

            const terminalOutput = terminal.querySelector('lia-terminal')
            if (!terminalOutput) return

            const pre = document.createElement('pre')
            const code = document.createElement('code')

            pre.setAttribute(
              'style',
              'background-color: #1e1e1e; color: #d4d4d4; padding: 1em; ' +
                'border-radius: 4px; font-family: monospace; overflow-x: auto;',
            )

            const textDivs = terminalOutput.querySelectorAll(
              'div[class^="text-"]',
            )
            if (textDivs.length > 0) {
              textDivs.forEach((div: Element) => {
                const span = document.createElement('span')
                span.textContent = div.textContent || ''
                if (div.classList.contains('text-error')) {
                  span.setAttribute('style', 'color: #f48771;')
                } else if (div.classList.contains('text-warning')) {
                  span.setAttribute('style', 'color: #dcdcaa;')
                }
                code.appendChild(span)
                code.appendChild(document.createTextNode('\n'))
              })
            } else {
              code.textContent = terminalOutput.textContent || ''
            }

            pre.appendChild(code)
            terminal.replaceWith(pre)
          } catch (e) {
            console.error('Error processing terminal block:', e)
          }
        })

      // Replace Ace Editor code blocks with pre-extracted syntax-highlighted HTML
      bodyClone
        .querySelectorAll('.lia-code__input')
        .forEach((codeInput: Element) => {
          try {
            const idx = parseInt(
              codeInput.getAttribute('data-code-index') || '-1',
            )
            const entry = codeBlocks.find((item) => item[0] === idx)
            if (entry && entry[1]) {
              const wrapper = document.createElement('div')
              wrapper.innerHTML = entry[1]
              codeInput.replaceWith(wrapper.firstChild || wrapper)
            }
          } catch (e) {
            console.error('Error injecting highlighted code block:', e)
          }
        })

      // A quiz cannot be answered in a book, and EPUB's XHTML rejects the live
      // widget markup: a radio <input> without `aria-checked`, `role` on a
      // <label>, block content (<div>, <h3>) inside a <label>. Choices and
      // tasks became printed boxes and lines before (quizPaper).
      bodyClone.querySelectorAll('button, select').forEach((el: Element) => el.remove())
      bodyClone.querySelectorAll('[role]').forEach((el: Element) => {
        el.removeAttribute('role')
        Array.from(el.attributes).forEach((attribute) => {
          if (attribute.name.startsWith('aria-')) el.removeAttribute(attribute.name)
        })
      })
      bodyClone.querySelectorAll('label').forEach((label: Element) => {
        const div = document.createElement('div')
        Array.from(label.attributes).forEach((a) => div.setAttribute(a.name, a.value))
        while (label.firstChild) div.appendChild(label.firstChild)
        label.replaceWith(div)
      })

      const isRemote = (url: string) => /^(https?:|\/\/|mailto:)/i.test(url)

      // Audio, video and embedded pages: readers seldom play them, a remote
      // one would have to be declared and an embedded page cannot be in a book
      // at all, and inside a link (LiaScript wraps them in one) none of them is
      // valid. Each becomes a line that names it, a link if it is remote, a
      // YouTube video under its thumbnail, as in the web app.
      bodyClone.querySelectorAll('audio, video, iframe').forEach((el: Element) => {
        const src =
          el.getAttribute('src') ||
          el.querySelector('source')?.getAttribute('src') ||
          ''
        const figure = el.closest('figure')
        const target = figure ?? el
        const outer = target.parentElement?.tagName === 'A' ? target.parentElement : target
        if (!src) {
          outer.remove()
          return
        }

        const described = el.getAttribute('title') || figure?.querySelector('figcaption')?.textContent || ''
        const label =
          described.trim() || decodeURIComponent(src.split(/[?#]/)[0].split('/').pop() || '') || 'Media'
        const prefix = el.tagName === 'AUDIO' ? '♪ ' : el.tagName === 'VIDEO' ? '▶ ' : '🔗 '

        const p = document.createElement('p')
        p.setAttribute('style', 'text-align: center; margin: 0.5em 0;')
        if (isRemote(src)) {
          const a = document.createElement('a')
          a.href = src
          a.textContent = prefix + label
          p.appendChild(a)
        } else {
          p.textContent = prefix + label
        }

        const youtube = src.match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)([\w-]{11})/)
        if (youtube) {
          const img = document.createElement('img')
          img.src = `https://img.youtube.com/vi/${youtube[1]}/hqdefault.jpg`
          img.alt = 'Video'
          img.setAttribute('style', 'max-width: 100%; height: auto; display: block; margin: 0 auto;')
          p.prepend(img)
        }

        outer.replaceWith(p)
      })

      // Hidden is hidden in a book too, and the library writes the bare
      // attribute, which is no XML (the ChemLab template has one)
      bodyClone.querySelectorAll('[hidden]').forEach((el: Element) => el.remove())

      // A span takes no block (LiaScript's read-aloud effect puts a div in one)
      bodyClone.querySelectorAll('span div').forEach((div: Element) => {
        const span = document.createElement('span')
        Array.from(div.attributes).forEach((a) => span.setAttribute(a.name, a.value))
        while (div.firstChild) span.appendChild(div.firstChild)
        div.replaceWith(span)
      })

      // A caption belongs to its figure, as its first or last child; one left
      // elsewhere (after an embed became an image) moves there, or becomes text
      bodyClone.querySelectorAll('figcaption').forEach((caption: Element) => {
        if (caption.parentElement?.tagName === 'FIGURE') return
        const figure = caption.closest('figure')
        if (figure && !figure.querySelector(':scope > figcaption')) {
          figure.appendChild(caption)
        } else {
          const p = document.createElement('p')
          while (caption.firstChild) p.appendChild(caption.firstChild)
          caption.replaceWith(p)
        }
      })

      // Links to local files would point into this machine's file system;
      // keep only what they show.
      bodyClone.querySelectorAll('a[href]').forEach((a: Element) => {
        const href = a.getAttribute('href') || ''
        if (isRemote(href) || href.startsWith('#')) return
        a.replaceWith(...Array.from(a.childNodes))
      })

      // Extract chapters from <main> elements
      const mainElements = bodyClone.querySelectorAll('main')
      const chapterList: Array<{ title: string; data: string }> = []

      if (mainElements.length > 0) {
        mainElements.forEach((main: Element, index: number) => {
          let chapterTitle = `Chapter ${index + 1}`
          const headerEl = main.querySelector('header')
          const hTag = headerEl?.querySelector('.h1, .h2, .h3, .h4, .h5, .h6')
          if (hTag?.textContent) {
            chapterTitle = hTag.textContent.trim()
          }
          // Remove the header from DOM to avoid duplicate titles
          if (headerEl) {
            headerEl.remove()
          }

          main.querySelectorAll('script').forEach((el: Element) => el.remove())

          const tempDiv = document.createElement('div')
          tempDiv.appendChild(main.cloneNode(true))
          chapterList.push({ title: chapterTitle, data: tempDiv.innerHTML })
        })

        return chapterList
      } else {
        bodyClone
          .querySelectorAll('script')
          .forEach((el: Element) => el.remove())
        return [{ title: 'Content', data: bodyClone.outerHTML }]
      }
    }, payload)

    // Convert external/URL-based images to data URIs
    console.log('Fetching external/URL-based images as data URIs...')
    for (const chapter of chapters) {
      chapter.data = await page.evaluate(async (html: string) => {
        const parser = new DOMParser()
        const doc = parser.parseFromString(html, 'text/html')

        const imgs = Array.from(doc.querySelectorAll('img[src]'))
        await Promise.all(
          imgs.map(async (img) => {
            const src = img.getAttribute('src')!
            // Skip already-inlined data URIs and local file:// paths
            if (src.startsWith('data:') || src.startsWith('file://')) return

            try {
              const response = await fetch(src)
              if (!response.ok) return
              const blob = await response.blob()
              const dataUri = await new Promise<string>((resolve) => {
                const reader = new FileReader()
                reader.onload = () => resolve(reader.result as string)
                reader.readAsDataURL(blob)
              })
              img.setAttribute('src', dataUri)
            } catch (e) {
              console.warn('Failed to fetch image:', src, e)
            }
          }),
        )

        return doc.body.innerHTML
      }, chapter.data)
    }

    // Sanitize chapter HTML for XHTML/XML compatibility
    const svgDir = fs.mkdtempSync(path.join(tmpdir(), 'liaex-epub-svg-'))
    // read back when the book is written, so it stays until exit
    helper.removeOnExit(svgDir)
    for (const chapter of chapters) {
      // Strip HTML comments — XML forbids "--" inside comment bodies
      chapter.data = chapter.data.replace(/<!--[\s\S]*?-->/g, '')

      // Escape namespace-prefixed tags like <jc:trillian.mit.edu> that aren't valid HTML elements
      chapter.data = chapter.data.replace(
        /<((?!\/?\s*(?:svg|math|xlink|xml|xmlns)[:\s>])[a-zA-Z][a-zA-Z0-9]*:[^\s>]+[^>]*)>/g,
        '&lt;$1&gt;',
      )

      chapter.data = repairLocalSvgs(dropForeignFiles(chapter.data, dirname), svgDir)

      // --epub-form: the runtime goes with every chapter that has a quiz
      if (argument['epub-form'] && /\bliaex-(f|quiz)\b/.test(chapter.data)) {
        chapter.data += runtimeScript((text) => Buffer.from(text, 'utf8').toString('base64'))
      }
    }

    // Read CSS and fonts from the pdf assets folder
    const pdfAssetsPath = path.join(dirname, 'assets', 'pdf')
    const cssFiles = fs
      .readdirSync(pdfAssetsPath)
      .filter((f) => f.endsWith('.css'))

    let allCSS = ''
    const fontPaths: string[] = []

    if (cssFiles.length > 0) {
      cssFiles.forEach((cssFile) => {
        allCSS +=
          fs.readFileSync(path.join(pdfAssetsPath, cssFile), 'utf-8') + '\n'
      })

      allCSS = bookCss(allCSS)

      const fontMatches = allCSS.match(
        /url\(['"]?([^'")\s]+\.(?:woff2?|ttf|otf|eot))['"]?\)/gi,
      )
      if (fontMatches) {
        const uniqueFonts = new Set<string>()
        fontMatches.forEach((match) => {
          const fontMatch = match.match(/url\(['"]?([^'")\s]+)['"]?\)/)
          if (fontMatch?.[1]) {
            uniqueFonts.add(path.basename(fontMatch[1]))
          }
        })
        uniqueFonts.forEach((fontFilename) => {
          const fontPath = path.join(pdfAssetsPath, fontFilename)
          if (fs.existsSync(fontPath)) {
            fontPaths.push(fontPath)
          } else {
            console.warn(`Warning: Font file not found: ${fontPath}`)
          }
        })
      }
    } else {
      console.warn('Warning: No CSS files found in pdf assets folder')
    }

    // Include KaTeX font files not already referenced in CSS
    fs.readdirSync(pdfAssetsPath)
      .filter(
        (f) =>
          f.startsWith('KaTeX_') &&
          (f.endsWith('.woff') || f.endsWith('.woff2') || f.endsWith('.ttf')),
      )
      .forEach((fontFile) => {
        const fontPath = path.join(pdfAssetsPath, fontFile)
        if (!fontPaths.includes(fontPath) && fs.existsSync(fontPath)) {
          fontPaths.push(fontPath)
        }
      })

    console.log(
      `Building EPUB with ${chapters.length} chapter(s) and ${fontPaths.length} font(s)...`,
    )

    let authors: string | string[] = argument['epub-author'] || 'Unknown'
    if (typeof authors === 'string' && authors.includes(';')) {
      authors = authors.split(';').map((a) => a.trim())
    }


    // The first chapter is the course's title slide
    if (argument['epub-chapter-title'] && chapters.length > 0) {
      chapters[0].title = String(argument['epub-chapter-title'])
    }

    let fonts: string[] = [...fontPaths]
    if (argument['epub-fonts']) {
      fonts.push(
        ...String(argument['epub-fonts'])
          .split(',')
          .map((f) => path.resolve(f.trim())),
      )
    }

    let customCSS = allCSS
    if (argument['epub-stylesheet']) {
      try {
        customCSS =
          customCSS +
          '\n' +
          fs.readFileSync(path.resolve(argument['epub-stylesheet']), 'utf-8')
      } catch (e) {
        console.warn(`Warning: Could not read custom stylesheet: ${e}`)
      }
    }

    

    const epubOptions: any = {
      title: argument['epub-title'] ,
      author: authors,
      lang: argument['epub-language'] || DEFAULT_LANG,
      tocTitle: argument['epub-toc-title'] || DEFAULT_TOC_TITLE,
      appendChapterTitles: DEFAULT_APPEND_CHAPTER_TITLES,
      hideToC: argument['epub-hide-toc'] ?? DEFAULT_HIDE_TOC,
      css: customCSS,
      version: Number(argument['epub-version'] || DEFAULT_EPUB_VERSION) as 2 | 3,
      content: withChapterFiles(chapters),
      verbose: false,
      // Per run: the library removes only its own subfolder, and only on
      // success; the patched OPF template lands here too.
      tempDir: await helper.tmpDir().then((dir) => {
        helper.removeOnExit(dir)
        return dir
      }),
    }

    if (argument['epub-publisher'])
      epubOptions.publisher = argument['epub-publisher']
    if (argument['epub-cover']) {
      const cover = await localCover(argument['epub-cover'], epubOptions.tempDir)
      // a local cover is read from disk by the library, so it must be the course's
      const foreign = cover === argument['epub-cover'] && isForeignFile(cover, dirname)
      if (cover && !foreign) epubOptions.cover = cover
    }
    if (argument['epub-description'])
      epubOptions.description = argument['epub-description']
    if (fonts.length > 0) epubOptions.fonts = fonts

    const opfTemplate = patchedOpfTemplate(epubOptions.version, epubOptions.tempDir)
    if (opfTemplate) epubOptions.customOpfTemplatePath = opfTemplate

    const outputPath = argument.output.endsWith('.epub')
      ? argument.output
      : argument.output + '.epub'

    // Use dynamic import with a variable to prevent Parcel from converting it to require()
    // The @lesjoursfr/html-to-epub package is ESM-only and cannot be require()'d
    const epubModuleName = '@lesjoursfr/html-to-epub'
    const epubModule = await (
      new Function('m', 'return import(m)') as (m: string) => Promise<any>
    )(epubModuleName)
    const EPub = epubModule.EPub
    // the marks the book's runtime reads; the library checks the attribute by
    // its hast property name. Every other attribute as before.
    if (argument['epub-form']) {
      epubOptions.allowedAttributes = [...epubModule.defaultAllowedAttributes, 'dataLiaex', 'data-liaex']
    }
    await useHttpAdapterInEpubLibrary()
    try {
      const epub = new EPub(epubOptions, outputPath)

      // The library re-serializes every chapter as HTML, which drops the MathML
      // namespace, and in XHTML an un-namespaced <math> is an unknown element.
      // Text between two MathML elements is invalid as well; KaTeX writes a
      // thin space there, which becomes the equivalent <mspace>.
      for (const content of epub.content) {
        if (typeof content.data !== 'string') continue

        // The same for inline SVG (the ChemLab template draws its controls in
        // it): without its namespace it is an unknown element in XHTML.
        content.data = content.data.replace(/<svg\b(?![^>]*\sxmlns=)/g, '<svg xmlns="http://www.w3.org/2000/svg"')
        // HTML inside a foreignObject (Chartist labels) is in the SVG namespace without it
        // shortcut: a foreignObject nested in another one breaks the lazy match, upgrade to a DOM pass then
        content.data = content.data.replace(
          /(<foreignObject\b[^>]*>)([\s\S]*?)(<\/foreignObject>)/g,
          '$1<div xmlns="http://www.w3.org/1999/xhtml">$2</div>$3',
        )

        content.data = content.data.replace(/<math\b[\s\S]*?<\/math>/g, (math: string) =>
          math
            .replace(/^<math\b(?![^>]*\sxmlns=)/, '<math xmlns="http://www.w3.org/1998/Math/MathML"')
            .replace(/(<\/m[a-z]+>)([^<]+)(?=<m)/g, (_match, close: string, text: string) =>
              /^[ \t\r\n]*$/.test(text) ? close : `${close}<mspace width="0.1667em"></mspace>`,
            ),
        )
      }

      await epub.render()
    } finally {
      fs.rmSync(svgDir, { recursive: true, force: true })
    }
    console.log(`EPUB successfully generated: ${outputPath}`)
  } catch (e) {
    const error = e as Error
    throw new Error(`Failed to generate EPUB: ${error.message}`)
  }
}

/**
 * Points local SVG images at comment-free copies.
 *
 * Course authors write prose in SVG comments, and a `--` there is a fatal XML
 * error for every reader; the library copies a local image byte for byte.
 */
function repairLocalSvgs(html: string, dir: string): string {
  return html.replace(/src="file:\/\/([^"]+?\.svg)"/gi, (match, file: string) => {
    try {
      const source = fs.readFileSync(decodeURIComponent(file), 'utf-8')
      const svg = source.replace(/<!--[\s\S]*?-->/g, '')
      if (svg === source) return match

      const copy = path.join(dir, `${helper.random(12)}.svg`)
      fs.writeFileSync(copy, svg)
      return `src="file://${copy}"`
    } catch {
      return match
    }
  })
}

/**
 * Makes LiaScript's style sheet valid for a book.
 *
 * - Rules selecting with `:-webkit-any()` or `:-moz-any()` are dropped. Parcel
 *   emits them as a fallback next to an identical `:is()` rule, so nothing is
 *   lost, and epubcheck cannot parse them (CSS-008).
 * - Rules selecting with `:has()` are dropped too (CSS-008), they only style
 *   interactive states, such as the focus ring of a dark editor.
 * - Font URLs point into `fonts/`, where the library packs them (RSC-007).
 *   EOT and SVG fonts are not packed, so their `src` entries go.
 */
function bookCss(css: string): string {
  return dropRules(
    css,
    (prelude) =>
      prelude.includes(':-webkit-any(') ||
      prelude.includes(':-moz-any(') ||
      prelude.includes(':has('),
  )
    .replace(/src:([^;}]*)(;?)/g, (_match, value: string, end: string) => {
      const kept = value
        .split(/,(?![^(]*\))/)
        .filter((source) => !/url\([^)]*\.(?:eot|svg)\b/i.test(source))
      return kept.length ? `src:${kept.join(',')}${end}` : ''
    })
    .replace(
      /url\((['"]?)([^'")\s]+\.(?:woff2?|ttf|otf))\1\)/gi,
      (_match, quote: string, url: string) =>
        `url(${quote}fonts/${path.basename(url)}${quote})`,
    )
}

/**
 * Removes the style rules whose selector matches `drop`, descending into
 * at-rules such as `@media`. Strings and comments are skipped over, so a brace
 * inside them does not end a block.
 */
function dropRules(css: string, drop: (prelude: string) => boolean): string {
  // Index just past the end of the string or comment starting at `i`, or `i`.
  const skip = (i: number): number => {
    const c = css[i]
    if (c === '"' || c === "'") {
      let j = i + 1
      while (j < css.length && css[j] !== c) j += css[j] === '\\' ? 2 : 1
      return j + 1
    }
    if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2)
      return end < 0 ? css.length : end + 2
    }
    return i
  }

  // Index of the `}` closing the block opened at `open`.
  const close = (open: number): number => {
    let depth = 0
    for (let i = open; i < css.length; ) {
      const next = skip(i)
      if (next !== i) {
        i = next
        continue
      }
      if (css[i] === '{') depth++
      else if (css[i] === '}' && --depth === 0) return i
      i++
    }
    return css.length
  }

  const walk = (from: number, to: number): string => {
    let out = ''
    let start = from

    for (let i = from; i < to; ) {
      const next = skip(i)
      if (next !== i) {
        i = next
        continue
      }

      if (css[i] === ';') {
        out += css.slice(start, i + 1)
        start = i + 1
      } else if (css[i] === '{') {
        const end = close(i)
        const prelude = css.slice(start, i)

        if (prelude.trim().startsWith('@')) {
          out += prelude + '{' + walk(i + 1, end) + '}'
        } else if (!drop(prelude)) {
          out += css.slice(start, end + 1)
        }

        i = start = end + 1
        continue
      }
      i++
    }

    return out + css.slice(start, to)
  }

  return walk(0, css.length)
}

/**
 * Returns the library's own OPF template with two fixes, or nothing if the
 * template has changed and they no longer apply:
 *
 * - html-to-epub (6.0.1 up to at least 6.2.0) leaves its cover page out of the
 *   manifest but still lists it in the spine, as `content_0_item_0`, which
 *   breaks the package document.
 * - EPUB 3 requires `properties="mathml"` on a chapter that contains MathML
 *   (OPF-014); the library never sets it.
 */
function patchedOpfTemplate(version: 2 | 3, dir: string): string | undefined {
  try {
    const manifest = createRequire(path.join(helper.dirname(), 'index.js')).resolve(
      '@lesjoursfr/html-to-epub/package.json',
    )
    const source = fs.readFileSync(
      path.join(path.dirname(manifest), `templates/epub${version}/content.opf.ejs`),
      'utf8',
    )
    let fixed = source.replace(
      '<% if(content.beforeToc){ %>',
      '<% if(content.beforeToc && !content.isCover){ %>',
    )
    if (fixed === source) return undefined

    if (version === 3) {
      const item = 'href="<%= content.href %>" media-type="application/xhtml+xml" />'
      if (!fixed.includes(item)) return undefined
      fixed = fixed.replace(
        item,
        'href="<%= content.href %>" media-type="application/xhtml+xml"' +
          `<% var props = [/<math\\b/.test(content.data || "") && "mathml", /<script\\b/.test(content.data || "") && "scripted", /<svg\\b/.test(content.data || "") && "svg"].filter(Boolean); %>` +
          `<% if(props.length){ %> properties="<%= props.join(" ") %>"<% } %> />`,
      )

      // The library's EPUB 3 template drops the description, EPUB 2 has it
      const title = '<dc:title><%= title %></dc:title>'
      if (fixed.includes(title) && !fixed.includes('<dc:description>')) {
        fixed = fixed.replace(
          title,
          title +
            '<% if(description){ %>\n        <dc:description><%= description %></dc:description><% } %>',
        )
      }
    }

    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, `content-epub${version}.opf.ejs`)
    fs.writeFileSync(file, fixed)
    return file
  } catch (e) {
    console.warn('Could not patch the EPUB package template:', (e as Error).message)
    return undefined
  }
}

/**
 * Extracts syntax-highlighted HTML from all Ace Editor code blocks in the live page
 *
 * @param page - Puppeteer page instance
 * @returns Map of block indexes to static highlighted HTML strings
 */
async function extractHighlightedCode(
  page: Page,
): Promise<Map<number, string>> {
  const result = await page.evaluate(() => {
    const escape = (text: string) =>
      text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')

    const blocks: [number, string][] = []
    let idx = 0

    document
      .querySelectorAll('.lia-code__input')
      .forEach((codeInput: Element) => {
        codeInput.setAttribute('data-code-index', idx.toString())

        try {
          const aceEditor = codeInput.querySelector('.ace_editor')
          const aceContent = aceEditor?.querySelector('.ace_text-layer')

          if (!aceEditor || !aceContent) {
            blocks.push([idx, ''])
            idx++
            return
          }

          const gutterCells = aceEditor.querySelectorAll('.ace_gutter-cell')
          const lineNumbers: string[] = []
          gutterCells.forEach((cell: Element) => {
            const n = cell.textContent?.trim()
            if (n && !isNaN(parseInt(n))) lineNumbers.push(n)
          })

          const bgColor =
            window.getComputedStyle(aceEditor as HTMLElement).backgroundColor ||
            '#f5f5f5'

          let codeHTML = ''
          let lineIndex = 0

          // Helper: render a single .ace_line element's content as HTML string
          const renderLineContent = (line: Element): string => {
            let lineHTML = ''
            const hasTokenSpans =
              line.querySelector('span[class*="ace_"]') !== null
            if (hasTokenSpans) {
              line.childNodes.forEach((node: ChildNode) => {
                if (node.nodeType === Node.TEXT_NODE) {
                  // Plain text node — raw space/whitespace between tokens
                  const text = node.textContent || ''
                  // Strip Ace zero-width / invisible control chars but keep real spaces
                  const cleaned = text.replace(/[\u200B-\u200D\uFEFF]/g, '')
                  if (cleaned) lineHTML += escape(cleaned)
                } else if (node.nodeType === Node.ELEMENT_NODE) {
                  const tokenEl = node as HTMLElement
                  // Recurse one level: Ace sometimes nests spans (e.g. ace_indent_guide inside ace_indent)
                  const text = tokenEl.textContent || ''
                  if (!text) return
                  const cleaned = text.replace(/[\u200B-\u200D\uFEFF]/g, '')
                  if (!cleaned) return
                  const color = window.getComputedStyle(tokenEl).color
                  const fontWeight = window.getComputedStyle(tokenEl).fontWeight
                  const fontStyle = window.getComputedStyle(tokenEl).fontStyle
                  const escaped = escape(cleaned)
                  let style = ''
                  if (
                    color &&
                    color !== 'rgb(0, 0, 0)' &&
                    color !== 'rgba(0, 0, 0, 0)'
                  ) {
                    style += `color:${color};`
                  }
                  if (fontWeight === 'bold' || parseInt(fontWeight) >= 700)
                    style += 'font-weight:bold;'
                  if (fontStyle === 'italic') style += 'font-style:italic;'
                  lineHTML += style
                    ? `<span style="${style}">${escaped}</span>`
                    : escaped
                }
              })
            } else {
              const cleanText = (line.textContent || '').replace(
                /[\u200B-\u200D\uFEFF\n]/g,
                '',
              )
              lineHTML += escape(cleanText)
            }
            return lineHTML
          }

          aceContent
            .querySelectorAll('.ace_line_group')
            .forEach((lineGroup: Element) => {
              // Each .ace_line_group represents ONE logical source line
              const subLines = lineGroup.querySelectorAll('.ace_line')
              if (subLines.length === 0) return

              let lineHTML = ''

              // Emit the gutter line number for this logical line
              if (lineIndex < lineNumbers.length) {
                lineHTML += `<span style="color:#858585;display:inline-block;width:3em;text-align:right;margin-right:1em;user-select:none;">${lineNumbers[lineIndex]}</span>`
                lineIndex++
              }

              // Concatenate content from every sub-line (soft-wrap continuations)
              subLines.forEach((line: Element) => {
                lineHTML += renderLineContent(line)
              })

              codeHTML += `<span style="display:block;">${lineHTML}\n</span>`
            })

          const html =
            `<pre style="background-color:${bgColor};padding:1em;border-radius:4px;` +
            `border-left:3px solid #4caf50;overflow-x:auto;font-family:monospace;` +
            `white-space:pre;margin:0.5em 0;">` +
            `<code style="display:block;">${codeHTML}</code></pre>`

          blocks.push([idx, html])
        } catch (e) {
          blocks.push([idx, ''])
        }

        idx++
      })

    return blocks
  })

  return new Map(result)
}

/**
 * Screenshots every <lia-abcjs> music-notation element
 *
 * @param page - Puppeteer page instance
 * @returns Map of ABC block indexes to base64 PNG data URIs
 */
async function screenshotAbcBlocks(page: Page): Promise<Map<number, string>> {
  const abcImages = new Map<number, string>()

  // Tag each .lia-code-terminal that wraps a <lia-abcjs> element
  const abcCount = await page.evaluate(() => {
    let abcIndex = 0
    document
      .querySelectorAll('.lia-code-terminal')
      .forEach((terminal: Element) => {
        if (terminal.querySelector('lia-abcjs')) {
          terminal.setAttribute('data-abc-index', abcIndex.toString())
          abcIndex++
        }
      })
    return abcIndex
  })

  // Find each <lia-abcjs> element and capture a screenshot of its rendered SVG content
  for (let i = 0; i < abcCount; i++) {
    try {
      const elements = await page.$$('lia-abcjs')
      const el = elements[i]
      if (!el) continue

      const svgDataUri = await page.evaluate((host: Element) => {
        const svg = host.shadowRoot
          ?.getElementById('paper')
          ?.querySelector('svg')
        if (!svg) return null
        const svgString = new XMLSerializer().serializeToString(svg)
        return 'data:image/svg+xml;base64,' + btoa(svgString)
      }, el)

      if (svgDataUri) {
        abcImages.set(i, svgDataUri)
      }
    } catch (e) {
      console.error(`Failed to convert ABC block ${i}:`, e)
    }
  }

  return abcImages
}

/**
 * Extracts SVG from standalone <lia-abcjs> elements (NOT inside .lia-code-terminal).
 * These come from imported template macros like @ABCJS.render.
 *
 * @param page - Puppeteer page instance
 * @returns Map of standalone ABC indexes to base64 SVG data URIs
 */
async function screenshotStandaloneAbcBlocks(
  page: Page,
): Promise<Map<number, string>> {
  const standaloneAbcImages = new Map<number, string>()

  // Tag each <lia-abcjs> that is NOT inside a .lia-code-terminal
  const count = await page.evaluate(() => {
    let idx = 0
    document.querySelectorAll('lia-abcjs').forEach((el: Element) => {
      if (!el.closest('.lia-code-terminal')) {
        el.setAttribute('data-standalone-abc-index', idx.toString())
        idx++
      }
    })
    return idx
  })

  // Extract SVG from each standalone <lia-abcjs> element's Shadow DOM
  for (let i = 0; i < count; i++) {
    try {
      const el = await page.$(`lia-abcjs[data-standalone-abc-index="${i}"]`)
      if (!el) continue

      const svgDataUri = await page.evaluate((host: Element) => {
        const svg = host.shadowRoot
          ?.getElementById('paper')
          ?.querySelector('svg')
        if (!svg) return null
        const svgString = new XMLSerializer().serializeToString(svg)
        return 'data:image/svg+xml;base64,' + btoa(svgString)
      }, el)

      if (svgDataUri) {
        standaloneAbcImages.set(i, svgDataUri)
      }
    } catch (e) {
      console.error(`Failed to convert standalone ABC block ${i}:`, e)
    }
  }

  return standaloneAbcImages
}

/**
 * Extracts SVG from every <lia-chart> element (ECharts, open Shadow DOM)
 *
 * @param page - Puppeteer page instance
 * @returns Map of chart indexes to base64 SVG data URIs
 */
async function extractChartSvgs(page: Page): Promise<Map<number, string>> {
  const count = await page.evaluate(() => {
    let idx = 0
    document.querySelectorAll('lia-chart').forEach((el: Element) => {
      el.setAttribute('data-chart-index', idx.toString())
      idx++
    })
    return idx
  })

  const images = new Map<number, string>()
  const elements = await page.$$('lia-chart')

  for (let i = 0; i < count; i++) {
    try {
      const el = elements[i]
      if (!el) continue

      const svgDataUri = await page.evaluate((host: Element) => {
        const svg = host.shadowRoot?.querySelector('svg')
        if (!svg) return null
        const svgString = new XMLSerializer().serializeToString(svg)
        return 'data:image/svg+xml;base64,' + btoa(svgString)
      }, el)

      if (svgDataUri) {
        images.set(i, svgDataUri)
      }
    } catch (e) {
      console.error(`Failed to extract chart ${i}:`, e)
    }
  }

  return images
}

/**
 * Extracts rendered KaTeX HTML from every <lia-formula> element (open Shadow DOM)
 *
 * @param page - Puppeteer page instance
 * @returns Map of formula indexes to rendered KaTeX HTML strings
 */
async function extractFormulaHtml(page: Page): Promise<Map<number, string>> {
  const result = await page.evaluate(() => {
    const formulas: [number, string][] = []
    let idx = 0

    document.querySelectorAll('lia-formula').forEach((el: Element) => {
      el.setAttribute('data-formula-index', idx.toString())

      try {
        const shadow = el.shadowRoot
        if (!shadow) {
          formulas.push([idx, ''])
          idx++
          return
        }

        // Collect all <style> content from the Shadow DOM
        let styleHTML = ''
        shadow.querySelectorAll('style').forEach((s: Element) => {
          styleHTML += `<style>${s.textContent || ''}</style>`
        })

        // Get the rendered KaTeX span
        const span = shadow.querySelector('span')
        if (!span) {
          formulas.push([idx, ''])
          idx++
          return
        }

        const spanClone = span.cloneNode(true) as HTMLElement
        const mathml = spanClone.querySelector('.katex-mathml')

        if (mathml) {
          // Extract the <math> element from inside .katex-mathml
          const mathEl = mathml.querySelector('math')
          formulas.push([idx, mathEl ? mathEl.outerHTML : spanClone.outerHTML])
        } else {
          // Fallback: strip MathML and use visual HTML if no MathML found
          spanClone.querySelectorAll('.katex-mathml').forEach((m) => m.remove())
          formulas.push([idx, styleHTML + spanClone.outerHTML])
        }
      } catch (e) {
        formulas.push([idx, ''])
      }

      idx++
    })

    return formulas
  })

  return new Map(result)
}

/**
 * Tags matching elements with a data attribute index, then screenshots each one
 *
 * @param page       - Puppeteer page instance
 * @param selector   - CSS selector to find elements
 * @param dataAttr   - data-attribute name used for indexing (e.g. 'data-svg-index')
 * @param label      - human-readable label for error messages
 * @param tagFilter  - optional filter run inside page.evaluate(); receives each
 *                     matched element and returns true to tag it
 * @returns Map of element indexes to base64 PNG data URIs
 */
async function screenshotTaggedElements(
  page: Page,
  selector: string,
  dataAttr: string,
  label: string,
  tagFilter?: string, // JS function body: (el) => boolean, serialised as string
): Promise<Map<number, string>> {
  const count = await page.evaluate(
    (sel: string, attr: string, filterBody: string | null) => {
      let idx = 0
      const filterFn = filterBody
        ? (new Function('el', filterBody) as (el: Element) => boolean)
        : null
      document.querySelectorAll(sel).forEach((el: Element) => {
        if (!filterFn || filterFn(el)) {
          el.setAttribute(attr, idx.toString())
          idx++
        }
      })
      return idx
    },
    selector,
    dataAttr,
    tagFilter ?? null,
  )

  const images = new Map<number, string>()
  for (let i = 0; i < count; i++) {
    try {
      const el = await page.$(`${selector}[${dataAttr}="${i}"]`)
      if (el) {
        const screenshot = await el.screenshot({ type: 'png' })
        images.set(
          i,
          `data:image/png;base64,${Buffer.from(screenshot).toString('base64')}`,
        )
      }
    } catch (e) {
      console.error(`Failed to screenshot ${label} ${i}:`, e)
    }
  }

  return images
}
