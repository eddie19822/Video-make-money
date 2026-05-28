/** 内存中的成片任务状态（开发/单机足够；重启后丢失） */

import { randomUUID } from 'node:crypto'

const jobs = new Map()
const TTL_MS = 60 * 60 * 1000

export function createRenderJob() {
  const jobId = randomUUID()
  const job = {
    jobId,
    status: 'pending',
    percent: 0,
    label: '排队中…',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    result: null,
    error: null,
  }
  jobs.set(jobId, job)
  return job
}

export function getRenderJob(jobId) {
  const job = jobs.get(jobId)
  if (!job) return null
  return job
}

export function updateRenderJob(jobId, patch) {
  const job = jobs.get(jobId)
  if (!job) return null
  Object.assign(job, patch, { updatedAt: Date.now() })
  return job
}

export function completeRenderJob(jobId, result) {
  return updateRenderJob(jobId, {
    status: 'done',
    percent: 100,
    label: '生成完成',
    result,
    error: null,
  })
}

export function failRenderJob(jobId, message) {
  return updateRenderJob(jobId, {
    status: 'error',
    label: '生成失败',
    error: message,
  })
}

/** 对外暴露的进度快照 */
export function renderJobSnapshot(job) {
  return {
    jobId: job.jobId,
    status: job.status,
    percent: job.percent,
    label: job.label,
    result: job.result,
    error: job.error,
  }
}

setInterval(() => {
  const now = Date.now()
  for (const [id, job] of jobs) {
    if (now - job.updatedAt > TTL_MS) jobs.delete(id)
  }
}, 10 * 60 * 1000)
