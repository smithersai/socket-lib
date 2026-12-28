/**
 * @file Seeded property tests for src/ansi/strip. Inputs are assembled from
 *   known text and escape chunks, so the expected output comes from the
 *   construction and never from a second ANSI parser. Failures report the seed,
 *   case number, and escaped input.
 */

import { describe, expect, it } from 'vitest'

import {
  ANSI_BOLD,
  ANSI_RESET,
  ANSI_UNDERLINE,
} from '../../../src/ansi/constants'
import { ansiRegex, stripAnsi } from '../../../src/ansi/strip'

type Random = (bound: number) => number

const CASES = 300

// Text that resembles escape syntax but has no introducer, plus UTF-16 edges.
const TEXTS = [
  '',
  'm',
  '[31m',
  '0;1m',
  ']8;;',
  '\\',
  '\x07',
  ' \t\r\n',
  '\0',
  'e\u0301',
  '你好',
  '👩\u200d💻',
  '\ud83c',
  '\udf89',
]
const PARAMS = ['', '0', '1', '5', '38', '255']
const CSI = ['\x1b[2K', '\x1b[1A', '\x1b[10;20H', '\x1b[?25l']
const COLON_SGR = ['\x1b[4:3m', '\x1b[38:2::255:0:0m']
const OSC_BODIES = ['8;;', '8;;https://example.com/m?a=1;b=[0m', '0;title 🎉']
const OSC_TERMINATORS = ['\x07', '\x1b\\', '\x9c']

// Mulberry32: a small, reproducible PRNG returning integers in [0, bound).
function createRandom(seed: number): Random {
  let state = seed
  return bound => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) % bound
  }
}

function pick(random: Random, values: readonly string[]): string {
  return values[random(values.length)]!
}

function sgrParams(random: Random): string {
  return Array.from({ length: random(6) }, () => pick(random, PARAMS)).join(';')
}

function sgr(random: Random): string {
  return random(4) === 0
    ? pick(random, [ANSI_BOLD, ANSI_RESET, ANSI_UNDERLINE])
    : `\x1b[${sgrParams(random)}m`
}

function anyEscape(random: Random): string {
  const makers = [
    () => sgr(random),
    () => `\x9b${sgrParams(random)}m`,
    () => pick(random, COLON_SGR),
    () => pick(random, CSI),
    () => `\x1b]${pick(random, OSC_BODIES)}${pick(random, OSC_TERMINATORS)}`,
  ]
  return makers[random(makers.length)]!()
}

function compose(random: Random, makeEscape: (random: Random) => string) {
  const texts = Array.from({ length: 1 + random(7) }, () => pick(random, TEXTS))
  // Every case splits a surrogate pair, which stripping must rejoin.
  texts.push('\ud83c', '\udf89')
  const escapes = texts.slice(1).map(() => makeEscape(random))
  const input = texts.map((text, i) => text + (escapes[i] ?? '')).join('')
  return { escapes, input, texts }
}

describe('ansi/strip (src) — seeded properties', () => {
  it('stripAnsi removes exactly the SGR sequences', () => {
    const seed = 0x5eed01
    const random = createRandom(seed)
    for (let i = 0; i < CASES; i += 1) {
      const { input, texts } = compose(random, sgr)
      const label = `seed=${seed} case=${i} input=${JSON.stringify(input)}`
      expect(stripAnsi(input), label).toBe(texts.join(''))
    }
  })

  it('ansiRegex finds each complete sequence without consuming text', () => {
    const seed = 0x5eed02
    const random = createRandom(seed)
    for (let i = 0; i < CASES; i += 1) {
      const { escapes, input, texts } = compose(random, anyEscape)
      const label = `seed=${seed} case=${i} input=${JSON.stringify(input)}`
      expect(input.match(ansiRegex()), label).toEqual(escapes)
      expect(input.replace(ansiRegex(), ''), label).toBe(texts.join(''))

      const first = ansiRegex({ onlyFirst: true }).exec(input)
      expect(first?.[0], label).toBe(escapes[0])
      expect(first?.index, label).toBe(texts[0]!.length)
    }
  })
})
