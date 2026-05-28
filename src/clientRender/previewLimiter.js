/** 同时最多加载 N 个视频预览，避免网格一次性拉满带宽 */
const MAX_ACTIVE = 3
let active = 0
const queue = []

function release() {
  active = Math.max(0, active - 1)
  const next = queue.shift()
  if (next) next()
}

export function acquirePreviewSlot() {
  return new Promise((resolve) => {
    const grant = () => {
      active += 1
      resolve(release)
    }
    if (active < MAX_ACTIVE) grant()
    else queue.push(grant)
  })
}
