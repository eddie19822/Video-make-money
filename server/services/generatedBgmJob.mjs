import { randomUUID } from 'node:crypto'
import {
  submitInstrumentalGeneration,
  pollInstrumentalTask,
  pickInstrumentalAudioUrl,
} from './murekaInstrumental.mjs'
import {
  createPendingGeneratedBgm,
  updateGeneratedBgmMurekaTask,
  markGeneratedBgmReady,
  markGeneratedBgmFailed,
  listAllPendingGeneratedBgm,
  getGeneratedBgmByKey,
} from './generatedBgmStore.mjs'

const running = new Set()

export function newGeneratedBgmJobKey() {
  return `job:${randomUUID()}`
}

/**
 * @param {{ userId: string, jobKey: string, quote: string, mood?: string }} params
 */
export function enqueueGeneratedBgmJob(params) {
  const userId = String(params.userId || '').trim()
  const jobKey = String(params.jobKey || '').trim()
  if (!userId || !jobKey) return

  const runKey = `${userId}:${jobKey}`
  if (running.has(runKey)) return
  running.add(runKey)

  void (async () => {
    try {
      let record = getGeneratedBgmByKey(userId, jobKey)
      if (!record || record.status !== 'pending') return

      const quote = String(record.quote || params.quote || '').trim()
      const mood = record.mood || params.mood || 'neutral'
      if (!quote) {
        markGeneratedBgmFailed(userId, jobKey, { error: '口播文案缺失' })
        return
      }

      let murekaTaskId = record.murekaTaskId
      if (!murekaTaskId) {
        const submitted = await submitInstrumentalGeneration({ quote, mood })
        murekaTaskId = submitted.taskId
        updateGeneratedBgmMurekaTask(userId, jobKey, {
          murekaTaskId,
          mood: submitted.mood,
        })
        record = getGeneratedBgmByKey(userId, jobKey)
      }

      const result = await pollInstrumentalTask(murekaTaskId)
      const audioUrl = pickInstrumentalAudioUrl(result)
      if (!audioUrl) {
        throw new Error('Mureka 未返回音频地址')
      }

      markGeneratedBgmReady(userId, jobKey, {
        audioUrl,
        murekaTaskId,
        title: record?.title,
      })
    } catch (e) {
      markGeneratedBgmFailed(userId, jobKey, {
        error: e?.message || '配乐生成失败',
      })
    } finally {
      running.delete(runKey)
    }
  })()
}

/** 服务启动时恢复未完成的云端配乐任务 */
export function resumePendingGeneratedBgmJobs() {
  const pending = listAllPendingGeneratedBgm()
  for (const row of pending) {
    enqueueGeneratedBgmJob({
      userId: row.userId,
      jobKey: row.jobKey,
      quote: row.quote,
      mood: row.mood,
    })
  }
}
