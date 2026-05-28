import { useEffect, useRef, useState } from 'react'

/**
 * 素材全屏预览（弹层占满视口，带原生播放控件）
 * @param {{ src: string, posterSrc?: string | null, label?: string } | null} clip
 */
export function VideoFullscreenModal({ clip, onClose }) {
  const videoRef = useRef(null)
  const [buffering, setBuffering] = useState(true)

  useEffect(() => {
    if (!clip) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
    }
  }, [clip, onClose])

  useEffect(() => {
    if (!clip) return
    setBuffering(true)
    const video = videoRef.current
    if (!video) return undefined

    const tryPlay = () => {
      video.currentTime = 0
      video.play().catch(() => {})
    }

    const onReady = () => {
      setBuffering(false)
      tryPlay()
    }
    const onWaiting = () => setBuffering(true)
    const onPlaying = () => setBuffering(false)

    video.addEventListener('loadeddata', onReady)
    video.addEventListener('canplay', onReady)
    video.addEventListener('waiting', onWaiting)
    video.addEventListener('playing', onPlaying)

    if (video.readyState >= 2) onReady()

    return () => {
      video.removeEventListener('loadeddata', onReady)
      video.removeEventListener('canplay', onReady)
      video.removeEventListener('waiting', onWaiting)
      video.removeEventListener('playing', onPlaying)
      try {
        video.pause()
      } catch {
        /* ignore */
      }
    }
  }, [clip])

  if (!clip?.src) return null

  return (
    <div className="video-fs-backdrop" role="presentation">
      <button type="button" className="video-fs-scrim" aria-label="关闭预览" onClick={onClose} />
      <div className="video-fs-panel" role="dialog" aria-modal="true" aria-label="视频全屏预览">
        <button type="button" className="video-fs-close" onClick={onClose} aria-label="关闭">
          ×
        </button>
        <div className="video-fs-player-wrap">
          {buffering ? (
            <div className="video-fs-loading" aria-live="polite">
              <span className="spinner" />
              <span>加载中…</span>
            </div>
          ) : null}
          {clip.posterSrc && buffering ? (
            <img src={clip.posterSrc} alt="" className="video-fs-poster" />
          ) : null}
          <video
            ref={videoRef}
            key={clip.src}
            className="video-fs-player"
            src={clip.src}
            poster={clip.posterSrc || undefined}
            controls
            playsInline
            muted
            preload="metadata"
          />
        </div>
        {clip.label ? <p className="video-fs-label">{clip.label}</p> : null}
      </div>
    </div>
  )
}
