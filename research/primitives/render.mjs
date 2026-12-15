import { readFileSync, writeFileSync } from 'node:fs'
import { render, wav } from './engine.mjs'
const [file, output, seed] = process.argv.slice(2)
if (!file || !output) throw Error('Usage: node render.mjs scene.json out.wav [seed]')
const scene = JSON.parse(readFileSync(file, 'utf8'))
writeFileSync(output, wav(render(scene, seed === undefined ? scene.seed : Number(seed))))
