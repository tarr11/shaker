#!/usr/bin/env node
// The SDK owns stdio. Physics always runs in the Rust service.
import { endpoint } from './endpoint.mjs'
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { unzipSync, strFromU8 } from 'fflate'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { createHash } from 'node:crypto'
import {
  mkdir,
  readdir,
  readFile,
  realpath,
  open,
  mkdtemp,
  writeFile,
  rm,
  stat,
} from 'node:fs/promises'
import { basename, extname, isAbsolute, relative, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import { parseArgs } from 'node:util'
const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: { url: { type: 'string' }, project: { type: 'string' } },
})
if (positionals.length !== 1)
  throw Error('Usage: node server.mjs sound-folder [--url https://host] [--project game-folder]')
const root = await realpath(positionals[0])
const projectRoot = options.project ? await realpath(options.project) : root
if (!(await stat(projectRoot)).isDirectory()) throw Error('Expected a game directory')
if (!(await stat(root)).isDirectory()) throw Error('Expected a directory')
async function localWorker() {
  const executable = fileURLToPath(
    new URL(
      '../../target/release/studio' + (process.platform === 'win32' ? '.exe' : ''),
      import.meta.url,
    ),
  )
  const child = spawn(executable, ['agent-worker'], {
    stdio: ['pipe', 'pipe', 'inherit'],
    env: { ...process.env, RAYON_NUM_THREADS: process.env.RAYON_NUM_THREADS || '4' },
  })
  child.on('error', (e) => {
    console.error('Build with cargo build --release --bin studio first.', e.message)
    process.exit(1)
  })
  child.on('exit', (code) => process.exit(code ?? 1))
  process.on('exit', () => child.kill())
  const [url] = await once(createInterface({ input: child.stdout }), 'line')
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(url)) throw Error('Unexpected Studio address')

  return url
}
const remote = options.url !== undefined
const url = remote ? endpoint(options.url) : await localWorker()
for (const event of ['SIGTERM', 'SIGINT']) process.on(event, () => process.exit(0))
process.stdin.on('end', () => process.exit(0))

async function input(name, extensions, maxBytes = 16 * 1024 * 1024) {
  if (
    isAbsolute(name) ||
    name.split(/[\\/]/).includes('..') ||
    !extensions.includes(extname(name).toLowerCase())
  )
    throw Error('Use a relative path in the sound folder with extension ' + extensions.join(', '))
  const path = await realpath(join(root, name))
  const rel = relative(root, path)
  if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep))
    throw Error('Outside the sound folder')
  if (!(await stat(path)).isFile()) throw Error('Expected a regular file')
  const handle = await open(path, 'r')
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.size > maxBytes) throw Error('Expected a file up to 16 MiB')
    return await handle.readFile()
  } finally {
    await handle.close()
  }
}
const recipe = async (name) => JSON.parse((await input(name, ['.json'])).toString('utf8'))
async function save(files, operation, summary, runtime) {
  const dir = await mkdtemp(join(root, 'sound-'))
  try {
    const result = {}
    for (const [key, [name, data]] of Object.entries(files)) {
      await writeFile(join(dir, name), data, { flag: 'wx' })
      result[key] = basename(dir) + '/' + name
    }
    if (runtime) {
      const audioDir = join(dir, 'audio')
      await mkdir(audioDir)
      await writeFile(join(audioDir, 'events.json'), runtime['events.json'], { flag: 'wx' })
      const events = JSON.parse(strFromU8(runtime['events.json'])).events
      for (const cue of Object.values(events)) {
        if (!/^sfx_[a-z0-9_]{1,64}$/.test(cue.folder)) throw Error('Invalid audio folder')
        await mkdir(join(audioDir, cue.folder))
        for (const { file } of cue.clips) {
          if (
            !/^sfx_[a-z0-9_]{1,64}\/take_[0-9]{2}\.wav$/.test(file) ||
            file.split('/')[0] !== cue.folder ||
            !runtime[file]
          )
            throw Error('Missing event audio')
          await writeFile(join(audioDir, file), runtime[file], { flag: 'wx' })
        }
      }
      result.runtime = basename(dir) + '/audio'
    }
    const receipt = receiptSchema.parse({
      version: 1,
      created: new Date().toISOString(),
      operation,
      summary: summary.slice(0, 2048),
      files: Object.fromEntries(Object.entries(files).map(([k, [name]]) => [k, name])),
    })
    await writeFile(join(dir, 'soundlab-run.json'), JSON.stringify(receipt), { flag: 'wx' })
    for (const [key, [, data]] of Object.entries(files)) offer(result[key], data)
    return result
  } catch (e) {
    await rm(dir, { recursive: true, force: true })
    throw e
  }
}
async function request(path, value, signal) {
  const binary = Buffer.isBuffer(value)
  const response = await fetch(url + path, {
    method: value === undefined ? 'GET' : 'POST',
    redirect: 'error',
    signal,
    headers: { 'Content-Type': binary ? 'application/octet-stream' : 'application/json' },
    body: binary ? value : JSON.stringify(value),
  })
  if (!response.ok) {
    if (!response.headers.get('content-type')?.startsWith('application/json'))
      throw Error(
        'Soundlab returned HTTP ' + response.status + '. Check the configured Studio address.',
      )
    const problem = await response.json()
    throw Error(problem.error.message.slice(0, 600))
  }
  const mime = response.headers.get('content-type')?.split(';')[0]
  if (mime === 'application/json') return response.json()
  if (!['audio/wav', 'application/zip', 'text/plain'].includes(mime))
    throw Error('Unexpected response. Check the configured Studio address.')
  return {
    bytes: Buffer.from(await response.arrayBuffer()),
    info: JSON.parse(response.headers.get('x-soundlab') || '{}'),
  }
}
function compact({ obj, partner, ...r }) {
  return partner ? { ...r, partner: compact(partner) } : r
}
// Small previews can be fetched by clients without shared filesystem access.
// Index only outputs from this session and check that the files haven't changed.
const published = new Map()
const digest = (data) => createHash('sha256').update(data).digest('hex')
const mimeTypes = {
  '.wav': 'audio/wav',
  '.html': 'text/html',
  '.json': 'application/json',
  '.zip': 'application/zip',
  '.usda': 'text/plain',
  '.mjs': 'text/javascript',
}
function offer(path, data) {
  const size = Buffer.byteLength(data)
  if (size > 4 * 1024 * 1024) return
  const uri = 'soundlab://output/' + path
  const link = { type: 'resource_link', uri, name: path, mimeType: mimeTypes[extname(path)], size }
  published.set(uri, { path, link, hash: digest(data) })
}
function links(data) {
  const paths = [
    ...Object.values(data.files || {}),
    ...(data.entries || []).map((x) => x.files?.recipe),
  ]
  return paths.map((path) => published.get('soundlab://output/' + path)?.link).filter(Boolean)
}
const server = new McpServer(
  { name: 'soundlab', version: '0.2.0' },
  {
    instructions:
      (remote
        ? 'This adapter sends designs, imported assets and recordings to ' + url + '. '
        : '') +
      'For a game project read soundlab://guide, use soundlab_discover then soundlab_game, wire native events and test playback. Keep recipe paths for edits. Use soundlab_variations for named alternatives and hand back files.page for listening. Paths are relative to the configured sound folder. Resource links point to small session outputs. Read soundlab://guide for the workflow.',
  },
)
server.registerResource(
  'Soundlab workflow',
  'soundlab://guide',
  { mimeType: 'text/markdown' },
  async (uri) => ({
    contents: [
      {
        uri: uri.href,
        mimeType: 'text/markdown',
        text: await readFile(new URL('../../skills/soundlab/SKILL.md', import.meta.url), 'utf8'),
      },
    ],
  }),
)
server.registerResource(
  'Soundlab outputs',
  new ResourceTemplate('soundlab://output/{folder}/{file}', { list: undefined }),
  { description: 'Files generated in this session, up to 4 MiB each' },
  async (uri) => {
    const item = published.get(uri.href)
    if (!item) throw Error('Unknown output in this session')
    const bytes = await input(item.path, Object.keys(mimeTypes))
    if (digest(bytes) !== item.hash) throw Error('This file changed after rendering')
    return {
      contents: [{ uri: uri.href, mimeType: item.link.mimeType, blob: bytes.toString('base64') }],
    }
  },
)
function tool(name, description, shape, fn, readOnly = false) {
  server.registerTool(
    'soundlab_' + name,
    {
      description,
      inputSchema: z.strictObject(shape),
      annotations: {
        readOnlyHint: readOnly,
        destructiveHint: false,
        openWorldHint: remote && !['history', 'discover'].includes(name),
      },
    },
    async (args, extra) => {
      try {
        const data = await fn(args, (path, value) => request(path, value, extra.signal))
        return {
          content: [{ type: 'text', text: JSON.stringify(data) }, ...links(data)],
          structuredContent: data,
        }
      } catch (err) {
        return {
          isError: true,
          content: [{ type: 'text', text: String(err.message).slice(0, 700) }],
        }
      }
    },
  )
}
tool(
  'catalog',
  'List object and water presets, room names, materials, shared property definitions and values, installed solver assignments and actions. Specify striker to get its adjustable controls and units.',
  { striker: z.string().optional() },
  async ({ striker }, call) => {
    const { controls, ...catalog } = await call('/v1/catalog')
    if (!striker) return catalog
    if (!catalog.strikers.includes(striker)) throw Error('Unknown striker')
    return { striker, controls: Object.fromEntries(controls)[striker] || [] }
  },
  true,
)
tool(
  'examples',
  'Find editable sounds from the listening desk by title, group or preset. Use a returned id as example in design, inspect, resize, variations or scene.',
  { query: z.string().max(160).optional() },
  async ({ query = '' }, call) => {
    const { examples } = await call('/v1/examples')
    const words = query.trim().toLowerCase().split(/\s+/)
    const matches = examples.filter((item) => {
      const text = Object.values(item).join(' ').toLowerCase()
      return words.every((word) => text.includes(word))
    })
    return { examples: matches }
  },
  true,
)
const pathSchema = z.string().min(1).describe('Relative path inside the configured sound folder')
const xyz = z.tuple([z.number(), z.number(), z.number()])
const overrides = z.strictObject({
  material: z.string().optional(),
  size_mm: z.number().min(20).max(2000).optional(),
  wall_mm: z.number().nonnegative().optional(),
  speed: z.number().min(0.05).max(4).describe('Impact speed in m/s').optional(),
  point: xyz
    .describe('XYZ hit location centered on object, scaled by longest side, -0.5 to 0.5')
    .optional(),
  striker: z
    .enum([
      'mallet',
      'rod',
      'knuckle',
      'step',
      'gait',
      'peg',
      'latch',
      'floor',
      'roll',
      'drop',
      'rattle',
      'rub',
      'scrape',
      'pair',
    ])
    .optional(),
  contacts: z
    .record(z.string(), z.record(z.string(), z.number()))
    .describe('Per-striker overrides keyed by striker and control from catalog. Replaces contacts.')
    .optional(),
  shell: z.boolean().optional(),
  sealed: z.boolean().optional(),
  detail: z.boolean().optional(),
  facing: z
    .strictObject({ material: z.string(), thickness_mm: z.number().positive() })
    .nullable()
    .describe('Bonded skin on each side of a shell')
    .optional(),
  crease_n: z.number().nonnegative().optional(),
  receiver: xyz.nullable().describe('Unit vector from object to listener').optional(),
  properties: z
    .strictObject({ young_gpa: z.number(), density_kg_m3: z.number(), loss: z.number() })
    .nullable()
    .optional(),
  room: z
    .strictObject({
      size: xyz,
      source: xyz,
      listener: xyz,
      absorption: z.array(z.number()).length(6),
      stereo: z.strictObject({ spacing_cm: z.number(), facing_deg: z.number() }).optional(),
    })
    .describe(
      'Custom room in metres. Absorption order X min/max, Y min/max, floor, ceiling. Omit named room.',
    )
    .optional(),
  radius_mm: z.number().optional(),
  spread: z.number().optional(),
  height_m: z.number().optional(),
  volume_ml: z.number().optional(),
  air_percent: z.number().optional(),
  seconds: z.number().optional(),
  seed: z.number().int().nonnegative().optional(),
})
const changes = {
  set: overrides.optional(),
  room: z.string().describe('dry, Outdoors, Studio, Kitchen or Glass hall').optional(),
  dimensions_mm: z
    .array(z.number().nullable())
    .length(3)
    .describe('XYZ millimetres, null preserves an axis')
    .optional(),
}
const source = {
  example: z
    .string()
    .regex(/^\d{2}$/)
    .describe('Two-digit id from soundlab_examples. Use instead of preset or recipe.')
    .optional(),
  preset: z.string().optional(),
  recipe: pathSchema.optional(),
  description: z.string().max(512).optional(),
  ...changes,
  partner: pathSchema.describe('Second prop recipe for a two-body impact').optional(),
}
async function expand({ recipe: file, partner, ...spec }) {
  if (file) spec.recipe = await recipe(file)
  if (partner) spec.set = { ...spec.set, striker: 'pair', partner: await recipe(partner) }
  return spec
}
tool(
  'design',
  'Create or revise a sound. Start with a preset or a saved recipe. Optional controlled description e.g. "30 cm steel bowl, 6 mm wall, mallet". Naming an object resets its settings. Use set for precise changes. Saves a new Studio recipe and by default a 24-bit preview WAV. Returns paths, physical settings and diagnostics.',
  {
    ...source,
    preview: z.boolean().optional(),
  },
  async ({ preview = true, ...options }, call) => {
    const r = await call('/v1/recipe', await expand(options))
    const files = { recipe: ['recipe.json', JSON.stringify(r)] }
    let diagnostics
    if (preview) {
      const { bytes, info } = await call('/v1/render', { recipe: r })
      files.wav = ['preview.wav', bytes]
      diagnostics = info
    }
    return {
      files: await save(files, 'design', summarize(r)),
      settings: compact(r),
      diagnostics: diagnostics || null,
    }
  },
)
tool(
  'export',
  'Render a saved recipe. wav includes its room. bank is a dry WAV ZIP, unreal a dry Unreal ZIP. ir exports a room impulse response. usd writes a prop scene.',
  { recipe: pathSchema, format: z.enum(['wav', 'bank', 'unreal', 'ir', 'usd']) },
  async ({ recipe: file, format }, call) => {
    const { bytes, info } = await call('/v1/' + (format === 'wav' ? 'render' : format), {
      recipe: await recipe(file),
    })
    const name = {
      wav: 'preview.wav',
      bank: 'bank.zip',
      unreal: 'unreal.zip',
      ir: 'room.wav',
      usd: 'prop.usda',
    }[format]
    return {
      files: await save({ [format]: [name, bytes] }, 'export', format + ' · ' + file),
      bytes: bytes.length,
      diagnostics: info,
    }
  },
)
tool(
  'import',
  'Convert local OBJ, embedded glTF, GLB or USD meshes to editable prop recipes. Returns a page of up to 20 objects. Check inferred materials and sizes before rendering.',
  { file: pathSchema, offset: z.number().int().nonnegative().optional() },
  async ({ file, offset = 0 }, call) => {
    const body = await input(file, ['.obj', '.glb', '.gltf', '.usd', '.usda', '.usdc'])
    const ext = extname(file).toLowerCase()
    const { entries: rows } =
      ext === '.obj'
        ? await call('/v1/import/obj', { name: basename(file, ext), obj: body.toString('utf8') })
        : await call(ext.startsWith('.usd') ? '/v1/import/usd' : '/v1/import/gltf', body)
    const entries = []
    for (const { path, error, recipe: r } of rows.slice(offset, offset + 20)) {
      if (error) {
        entries.push({ path, error })
        continue
      }
      entries.push({
        path,
        settings: compact(r),
        files: await save(
          { recipe: ['recipe.json', JSON.stringify(r)] },
          'import',
          path + ' · ' + summarize(r),
        ),
      })
    }
    return { total: rows.length, offset, entries }
  },
)
tool(
  'measure',
  'Measure resonance peaks and decay from a local WAV strike. Optionally compare to a saved prop. A peak may be a higher mode. Verify correspondence before fitting.',
  {
    wav: pathSchema,
    recipe: pathSchema.optional(),
    anchor: z
      .number()
      .int()
      .nonnegative()
      .describe('Zero-based index of a confirmed first mode to exclude from scoring')
      .optional(),
  },
  async ({ wav, recipe: file, anchor }, call) => {
    if (anchor !== undefined && !file) throw Error('Anchor requires a prop recipe')
    const { peaks } = await call('/v1/measure', await input(wav, ['.wav']))
    return {
      peaks,
      comparison: file
        ? await call('/v1/compare-peaks', { design: { recipe: await recipe(file) }, peaks, anchor })
        : null,
    }
  },
  true,
)
// Unpack only the fixed filenames produced by our own worker. User labels
// never participate in filesystem paths.
async function listen(batch, call) {
  const { bytes } = await call('/v1/variations', batch)
  const contents = unzipSync(bytes)
  const { takes } = JSON.parse(strFromU8(contents['manifest.json']))
  const files = {
    page: ['index.html', contents['index.html']],
    manifest: ['manifest.json', contents['manifest.json']],
  }
  for (let i = 0; i < takes.length; i++) {
    const id = String.fromCharCode(65 + i)
    files[id] = [id + '.wav', contents[id + '.wav']]
    files[id + '_recipe'] = [id + '.json', contents[id + '.json']]
  }
  const summary = takes
    .map(
      ({ id, label }) =>
        id + ' ' + label + ' · ' + summarize(JSON.parse(strFromU8(contents[id + '.json']))),
    )
    .join(' / ')
  const paths = await save(files, batch.base ? 'variations' : 'compare', summary)
  return {
    files: paths,
    results: takes.map(({ id, label, diagnostics }) => ({
      id,
      label,
      diagnostics,
      recipe: paths[id + '_recipe'],
      wav: paths[id],
    })),
  }
}

tool(
  'variations',
  'Create 2–6 named variations in one call. Each take independently overrides the base design. Open files.page to audition and pick a letter. Pass results[i].recipe into design or export to continue.',
  {
    base: z.strictObject(source),
    takes: z
      .array(z.strictObject({ label: z.string().min(1).max(96), ...changes }))
      .min(2)
      .max(6),
  },
  async ({ base, takes }, call) => listen({ base: await expand(base), takes }, call),
)

tool(
  'inspect',
  'Solve a prop without writing audio. Reports mass in kg, mode frequencies in Hz, decay t60 in seconds, resolution limits and warnings. The lowest mode may be quiet. For pairs, analyzes the primary body.',
  {
    ...source,
    limit: z.number().int().min(1).max(100).optional(),
  },
  async ({ limit = 10, ...spec }, call) => {
    const { modes, ...body } = await call('/v1/inspect', await expand(spec))
    return { ...body, mode_count: modes.length, modes: modes.slice(0, limit) }
  },
  true,
)

tool(
  'compare',
  'Audition 2–6 existing saved recipes on an offline listening page. Levels are preserved. Use variations to create new takes from a common design.',
  { recipes: z.array(pathSchema).min(2).max(6) },
  async ({ recipes }, call) => {
    const takes = []
    for (const [i, file] of recipes.entries()) {
      const r = await recipe(file)
      const label = r.kind || [r.name, r.material, r.size_mm + ' mm', r.striker].join(' · ')
      takes.push({
        label:
          i +
          1 +
          '. ' +
          Array.from(label.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' '))
            .slice(0, 22)
            .join(''),
        recipe: r,
      })
    }
    const result = await listen({ takes }, call)
    result.results.forEach((item, i) => {
      item.file = recipes[i]
    })
    return result
  },
)
tool(
  'fit',
  'Save a calibrated prop recipe. Choose wall for measured mass at fixed material. Choose material for a verified first mode frequency with optional measured mass and decay. Check additional peaks independently with measure.',
  {
    recipe: pathSchema,
    mode: z.enum(['wall', 'material']),
    mass_kg: z.number().positive().optional(),
    first_hz: z.number().positive().optional(),
    t60_seconds: z.number().positive().optional(),
  },
  async ({ recipe: file, mode, mass_kg, first_hz, t60_seconds }, call) => {
    const { recipe: edited, fit } = await call('/v1/fit', {
      design: { recipe: await recipe(file) },
      mode,
      mass_kg,
      first_hz,
      t60_seconds,
    })
    return {
      files: await save(
        { recipe: ['recipe.json', JSON.stringify(edited)] },
        'fit',
        mode + ' · ' + summarize(edited),
      ),
      fit,
      settings: compact(edited),
    }
  },
)
tool(
  'resize',
  'Uniformly resize a prop to target its first resonance (Hz) or mass (kg). Choose exactly one. Preserves material and proportions, scales walls and skins. Re-solves and reports the error. Check within_one_percent before claiming success. Use design to audition the resulting recipe.',
  {
    ...source,
    first_hz: z.number().min(20).max(20000).optional(),
    mass_kg: z.number().positive().optional(),
  },
  async ({ first_hz, mass_kg, ...design }, call) => {
    const { recipe: r, ...result } = await call('/v1/resize', {
      design: await expand(design),
      first_hz,
      mass_kg,
    })
    return {
      ...result,
      files: await save({ recipe: ['recipe.json', JSON.stringify(r)] }, 'resize', summarize(r)),
    }
  },
)
tool(
  'scene',
  'Bake dry banks for 1–32 labeled prop designs or saved recipes into one WAV or Unreal ZIP. Preserve imported scene paths. Check failed and entries for partial results before reporting completion.',
  {
    format: z.enum(['wav', 'unreal']),
    entries: z
      .array(
        z.strictObject({
          path: z
            .string()
            .min(1)
            .max(512)
            .describe('Unique label for the scene index, e.g. /Kitchen/Bowl'),
          ...source,
        }),
      )
      .min(1)
      .max(32),
  },
  async ({ format, entries }, call) => {
    const batch = []
    for (const { path, ...item } of entries) batch.push({ path, design: await expand(item) })
    const { bytes } = await call('/v1/scene', { format, entries: batch })
    const index = unzipSync(bytes, { filter: (file) => file.name === 'scene.json' })['scene.json']
    const rows = JSON.parse(strFromU8(index))
    const failed = rows.filter((row) => row.error).length
    return {
      files: await save(
        {
          archive: ['scene-' + format + '.zip', bytes],
          index: ['scene.json', index],
        },
        'scene',
        format + ' · ' + rows.map((row) => row.path).join(' / '),
      ),
      rendered: rows.length - failed,
      failed,
      entries: rows,
    }
  },
)
tool(
  'discover',
  'Scan JS, TS, JSX, TSX and inline HTML, plus common C++, C# and GDScript callbacks inside the configured project. Return likely gameplay events, source locations and draft arguments for soundlab_game. Verify the hooks and any existing effects before baking. Never sends source to the solver.',
  {
    offset: z.number().int().nonnegative().optional(),
    limit: z.number().int().min(1).max(40).optional(),
  },
  async ({ offset = 0, limit = 15 }) => {
    const { discover } = await import('./discover.mjs')
    const { candidates, draft, ...status } = await discover(projectRoot)
    return {
      ...status,
      total: candidates.length,
      offset,
      candidates: candidates.slice(offset, offset + limit),
      draft: {
        format: draft.format,
        events: draft.events.map(({ event, design, ...options }) => ({
          event,
          ...options,
          ...design,
        })),
      },
    }
  },
  true,
)
tool(
  'game',
  'Bake game event IDs into stable dry audio files and events.json. Inspect the game code first. Use its real event names and connect the files using its native audio system. For WAV, copy files.runtime into the project. Browser games can also use the optional files.player ES module. Keep files.plan for revisions. Set increasing speeds_m_s for impact tiers or takes for alternating gait or water sounds. Use a shared mix_group for related events. Apply mix_gain directly for a balanced starting level, or gain for a calibrated mix. Rebuild by passing the saved plan path.',
  {
    format: z.enum(['wav', 'unreal']).optional(),
    plan: pathSchema.optional(),
    events: z
      .array(
        z.strictObject({
          event: z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/),
          mix_group: z
            .string()
            .regex(/^[A-Za-z0-9_.-]{1,64}$/)
            .optional(),
          speeds_m_s: z.array(z.number().min(0.05).max(4)).min(1).max(6).optional(),
          takes: z.number().int().min(1).max(6).optional(),
          ...source,
        }),
      )
      .min(1)
      .max(32)
      .optional(),
  },
  async ({ events, plan, format }, call) => {
    if (!!events === !!plan) throw Error('Provide events or a saved plan')
    let project
    if (plan) {
      project = await recipe(plan)
      if (format) project.format = format
    } else {
      project = { format: format || 'wav', events: [] }
      for (const { event, speeds_m_s, takes, mix_group, ...item } of events) {
        project.events.push({ event, speeds_m_s, takes, mix_group, design: await expand(item) })
      }
    }
    const { bytes } = await call('/v1/game', project)
    const contents = unzipSync(bytes, {
      filter: (file) =>
        file.compression === 0 &&
        (file.name === 'events.json' ||
          file.name === 'soundlab.json' ||
          (project.format === 'wav' &&
            (file.name.endsWith('.wav') || file.name === 'soundlab-player.mjs'))),
    })
    const bindings = JSON.parse(strFromU8(contents['events.json'])).events
    return {
      files: await save(
        {
          archive: ['game-audio.zip', bytes],
          bindings: ['events.json', contents['events.json']],
          plan: ['soundlab.json', contents['soundlab.json']],
          ...(contents['soundlab-player.mjs']
            ? { player: ['soundlab-player.mjs', contents['soundlab-player.mjs']] }
            : {}),
        },
        'game',
        Object.keys(bindings).join(' / '),
        project.format === 'wav' ? contents : undefined,
      ),
      events: bindings,
    }
  },
)
// Receipts travel with their output folder. The server needs no database
// or log of conversations. History never opens source files or mesh data.
function summarize(r) {
  return r.kind
    ? [r.kind, 'seed ' + r.seed].join(' · ')
    : [r.name, r.material, r.size_mm + ' mm', r.striker].join(' · ')
}
const receiptSchema = z.strictObject({
  version: z.literal(1),
  created: z.string().datetime(),
  operation: z.enum([
    'game',
    'design',
    'variations',
    'compare',
    'scene',
    'fit',
    'resize',
    'export',
    'import',
  ]),
  summary: z.string().max(2048),
  files: z.record(z.string().regex(/^[A-Za-z_]+$/), z.string().regex(/^[A-Za-z0-9_-]+\.[a-z]+$/)),
})
tool(
  'history',
  'Find previous Soundlab outputs in the configured sound folder, newest first. Search by words such as brass short. For a comparison use files.B_recipe to continue from take B. Dates are UTC.',
  {
    query: z.string().max(160).optional(),
    limit: z.number().int().min(1).max(20).optional(),
    offset: z.number().int().nonnegative().optional(),
  },
  async ({ query = '', limit = 5, offset = 0 }) => {
    const words = query.toLowerCase().trim().split(/\s+/)
    const matches = []
    for (const item of await readdir(root, { withFileTypes: true })) {
      if (!item.isDirectory() || !/^sound-[a-zA-Z0-9]{6}$/.test(item.name)) continue
      let receipt
      try {
        const bytes = await input(item.name + '/soundlab-run.json', ['.json'], 16384)
        receipt = receiptSchema.parse(JSON.parse(bytes.toString('utf8')))
      } catch {
        continue
      }
      const { created, operation, summary, files } = receipt
      const haystack = [item.name, created, operation, summary].join(' ').toLowerCase()
      if (!words.every((word) => haystack.includes(word))) continue
      const present = new Set(
        (await readdir(join(root, item.name), { withFileTypes: true }))
          .filter((f) => f.isFile())
          .map((f) => f.name),
      )
      const paths = Object.entries(files)
        .filter(([, name]) => present.has(name))
        .map(([key, name]) => [key, item.name + '/' + name])
      if (
        operation === 'game' &&
        present.has('events.json') &&
        (await readdir(join(root, item.name), { withFileTypes: true })).some(
          (f) => f.name === 'audio' && f.isDirectory(),
        )
      )
        paths.push(['runtime', item.name + '/audio'])
      if (paths.length)
        matches.push({ created, operation, summary, files: Object.fromEntries(paths) })
    }
    matches.sort((a, b) => b.created.localeCompare(a.created))
    return { total: matches.length, offset, runs: matches.slice(offset, offset + limit) }
  },
  true,
)

await server.connect(new StdioServerTransport())
