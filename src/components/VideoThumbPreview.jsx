import { useEffect, useRef, useState } from 'react'
import { acquirePreviewSlot } from '../clientRender/previewLimiter.js'

/**
 * @param {{ src: string, posterSrc?: string | null, variant?: 'stream' | 'local' }} props
 * - stream：云端素材，进视口后静音循环播放（并发受限）
 * - local：本机 blob，只取首帧静态预览
 */
export function VideoThumbPreview({ src, posterSrc, variant = 'stream' }) {
  const videoRef = useRef(null)
  const visibleRef = useRef(false)
  const releaseSlotRef = useRef(null)
  const sessionRef = useRef(0)
  const retryTimerRef = useRef(null)
  const [posterOk, setPosterOk] = useState(Boolean(posterSrc))
  const [videoVisible, setVideoVisible] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const isLocal = variant === 'local' || Boolean(src?.startsWith('blob:'))

  useEffect(() => {
    setPosterOk(Boolean(posterSrc))
    setVideoVisible(false)
    setLoadFailed(false)
  }, [posterSrc, src])

  useEffect(() => {
    const video = videoRef.current
    if (!video || !src) return undefined

    const releaseSlot = () => {
      if (releaseSlotRef.current) {
        releaseSlotRef.current()
        releaseSlotRef.current = null
      }
    }

    const stopPlayback = () => {
      video.pause()
      try {
        video.removeAttribute('src')
        video.load()
      } catch {
        /* ignore */
      }
      setVideoVisible(false)
      releaseSlot()
    }

    const showFirstFrame = () => {
      try {
        const dur = video.duration
        if (Number.isFinite(dur) && dur > 0) {
          video.currentTime = Math.min(0.15, dur * 0.05)
        }
      } catch {
        /* ignore */
      }
      setVideoVisible(true)
      setLoadFailed(false)
    }

    const attachSource = () => {
      video.muted = true
      video.playsInline = true
      video.loop = !isLocal
      video.preload = 'auto'
      if (video.getAttribute('src') !== src) {
        video.src = src
      }
      try {
        video.load()
      } catch {
        /* ignore */
      }
    }

    const waitUntilReady = (timeoutMs = 15000) =>
      new Promise((resolve, reject) => {
        if (video.readyState >= 2) {
          resolve()
          return
        }
        let settled = false
        const finish = (fn) => {
          if (settled) return
          settled = true
          cleanup()
          fn()
        }
        const onReady = () => finish(resolve)
        const onErr = () => finish(() => reject(new Error('load failed')))
        const cleanup = () => {
          video.removeEventListener('loadeddata', onReady)
          video.removeEventListener('loadedmetadata', onReady)
          video.removeEventListener('canplay', onReady)
          video.removeEventListener('error', onErr)
          clearTimeout(timer)
        }
        const timer = window.setTimeout(() => finish(() => reject(new Error('timeout'))), timeoutMs)
        video.addEventListener('loadeddata', onReady)
        video.addEventListener('loadedmetadata', onReady)
        video.addEventListener('canplay', onReady)
        video.addEventListener('error', onErr)
      })

    const startPreview = async (session, isRetry = false) => {
      releaseSlot()
      if (session !== sessionRef.current || !visibleRef.current) return

      let release
      try {
        release = await acquirePreviewSlot()
      } catch {
        return
      }
      if (session !== sessionRef.current || !visibleRef.current) {
        release()
        return
      }
      releaseSlotRef.current = release

      attachSource()
      try {
        await waitUntilReady()
        if (session !== sessionRef.current || !visibleRef.current) return

        if (isLocal) {
          showFirstFrame()
          return
        }

        try {
          video.currentTime = Math.min(0.15, video.duration || 0.15)
        } catch {
          /* seek */
        }
        try {
          await video.play()
          if (session !== sessionRef.current || !visibleRef.current) return
          setVideoVisible(true)
          setLoadFailed(false)
        } catch {
          showFirstFrame()
        }
      } catch {
        if (session !== sessionRef.current || !visibleRef.current) {
          releaseSlot()
          return
        }
        if (!isRetry) {
          clearTimeout(retryTimerRef.current)
          retryTimerRef.current = window.setTimeout(() => {
            if (visibleRef.current && session === sessionRef.current) {
              void startPreview(session, true)
            }
          }, 500)
        } else {
          setLoadFailed(true)
          setVideoVisible(false)
          releaseSlot()
        }
      }
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        const visible = Boolean(entry?.isIntersecting)
        visibleRef.current = visible
        if (visible) {
          const session = ++sessionRef.current
          clearTimeout(retryTimerRef.current)
          void startPreview(session)
        } else {
          sessionRef.current += 1
          clearTimeout(retryTimerRef.current)
          stopPlayback()
        }
      },
      { rootMargin: '48px', threshold: 0.08 },
    )
    observer.observe(video)

    return () => {
      sessionRef.current += 1
      clearTimeout(retryTimerRef.current)
      visibleRef.current = false
      observer.disconnect()
      stopPlayback()
    }
  }, [src, isLocal])

  const showPoster = Boolean(posterSrc && posterOk && (!videoVisible || loadFailed))

  return (
    <>
      {showPoster ? (
        <img
          src={posterSrc}
          alt=""
          className="video-thumb-poster"
          loading="lazy"
          decoding="async"
          onError={() => setPosterOk(false)}
        />
      ) : null}
      <video
        ref={videoRef}
        className={videoVisible ? 'is-playing' : ''}
        muted
        loop={!isLocal}
        playsInline
        preload="metadata"
        disablePictureInPicture
      />
      {loadFailed && !videoVisible && !showPoster ? (
        <span className="video-thumb-fallback" aria-hidden="true">
          视频
        </span>
      ) : null}
    </>
  )
}
