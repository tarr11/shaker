#!/usr/bin/env node
// Run with npm run setup:mcp -- <folder>. Never edits a host's configuration.
import { endpoint } from './endpoint.mjs'
import { existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { mkdir, realpath, stat } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    url: { type: 'string' },
    project: { type: 'string' },
    check: { type: 'boolean' },
    format: { type: 'string', default: 'both' },
  },
})
if (positionals.length !== 1 || !['both', 'json', 'toml'].includes(values.format)) {
  console.error(
    'Usage: npm run setup:mcp -- <sound-folder> [--project game-folder] [--url https://host] [--check] [--format json|toml|both]',
  )
  process.exit(2)
}
const root = fileURLToPath(new URL('../../', import.meta.url))
const dir = resolve(process.env.INIT_CWD || process.cwd(), positionals[0])
const entry = fileURLToPath(new URL('./server.mjs', import.meta.url))
function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: root, stdio: ['ignore', 2, 2] })
  if (r.error) throw r.error
  if (r.status !== 0) throw Error(cmd + ' failed')
}
async function prepare() {
  if (Number(process.versions.node.split('.')[0]) < 22) throw Error('Use Node 22 or newer')
  const host = values.url === undefined ? null : endpoint(values.url)
  if (!host && !existsSync(join(root, 'Cargo.toml')))
    throw Error('This adapter needs --url followed by the address of a trusted Studio server.')
  if (host)
    console.error(
      'Using ' +
        host +
        ' for rendering. Imported assets, recordings and recipes are sent to this host.',
    )
  if (!values.check) {
    if (!process.env.npm_execpath)
      throw Error('Use npm run setup:mcp to install the adapter dependencies')
    if (!host)
      run('cargo', [
        'build',
        '--release',
        '--bin',
        'studio',
        '--target-dir',
        join(root, 'target'),
        '-j',
        '3',
      ])
    run(process.execPath, [
      process.env.npm_execpath,
      'ci',
      '--prefix',
      join(root, 'clients/mcp'),
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
    ])
    await mkdir(dir, { recursive: true })
  }
  if (!(await stat(dir)).isDirectory()) throw Error('Expected a directory')
  const config = { command: process.execPath, args: [entry, await realpath(dir)] }
  if (host) config.args.push('--url', host)
  if (values.project)
    config.args.push(
      '--project',
      await realpath(resolve(process.env.INIT_CWD || process.cwd(), values.project)),
    )
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
  const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js')
  const client = new Client({ name: 'soundlab-setup', version: '1.0.0' })
  try {
    await client.connect(new StdioClientTransport(config))
    const { tools } = await client.listTools()
    const result = await client.callTool({ name: 'soundlab_catalog', arguments: {} })
    if (result.isError || !result.structuredContent?.objects?.length)
      throw Error('Could not load the Soundlab catalog')
    console.error(
      'Connected to Soundlab with ' +
        tools.length +
        ' tools and ' +
        result.structuredContent.objects.length +
        ' object presets. No agent settings were changed.',
    )
  } finally {
    await client.close()
  }
  // JSON string escaping also covers ordinary quoted TOML path strings on Windows.
  const json = JSON.stringify({ mcpServers: { soundlab: config } }, null, 2)
  const toml = [
    '[mcp_servers.soundlab]',
    'command = ' + JSON.stringify(config.command),
    'args = ' + JSON.stringify(config.args),
    'tool_timeout_sec = 300',
  ].join('\n')
  console.log(
    values.format === 'json'
      ? json
      : values.format === 'toml'
        ? toml
        : 'MCP JSON\n' + json + '\n\nCodex config.toml\n' + toml,
  )
}
prepare().catch((err) => {
  console.error('Setup failed. ' + err.message)
  process.exitCode = 1
})
