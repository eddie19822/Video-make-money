/**
 * 校验各字幕样式的 FFmpeg filter 图（无 colorchannelmixer、分批不重复氛围）
 */
import { buildComposeFilterString, assertWasmSafeFilterGraph } from '../../shared/composeFilters.mjs'
import { SUBTITLE_LAYOUTS } from '../../shared/subtitleStyles.mjs'

const w = 720
const h = 1280
const sampleCues = [
  { filename: 'sub-001.png', start: 0.12, end: 2.5, text: '后来才懂' },
  { filename: 'sub-002.png', start: 3, end: 6, text: '成长' },
]

let failed = 0

for (const style of SUBTITLE_LAYOUTS) {
  const pass0 = buildComposeFilterString(w, h, sampleCues, 'melancholy', style.id, {
    applyAtmosphere: true,
    wasmSafeOverlay: false,
  })
  const pass1 = buildComposeFilterString(w, h, sampleCues, 'melancholy', style.id, {
    applyAtmosphere: false,
    wasmSafeOverlay: true,
  })

  try {
    assertWasmSafeFilterGraph(pass0)
    assertWasmSafeFilterGraph(pass1)
  } catch (e) {
    console.error(style.id, e.message)
    failed++
    continue
  }

  if (pass1.includes('vignette=') || pass1.includes('colorbalance=')) {
    console.error(style.id, 'batch pass 1 must not re-apply atmosphere')
    failed++
    continue
  }

  if (/colorchannelmixer/i.test(pass0 + pass1)) {
    console.error(style.id, 'forbidden colorchannelmixer')
    failed++
    continue
  }

  console.log('ok', style.id)
}

if (failed) process.exit(1)
console.log('all subtitle compose filters ok')
