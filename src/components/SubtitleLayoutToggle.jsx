import {
  SUBTITLE_LAYOUTS,
  normalizeSubtitleStyleId,
} from '../../shared/subtitleStyles.mjs'

export function SubtitleLayoutToggle({ value, onChange }) {
  const active = normalizeSubtitleStyleId(value)

  return (
    <div className="subtitle-layout-toggle" role="group" aria-label="字幕版式">
      {SUBTITLE_LAYOUTS.map((layout) => (
        <button
          key={layout.id}
          type="button"
          className={`subtitle-layout-btn${active === layout.id ? ' active' : ''}`}
          aria-pressed={active === layout.id}
          onClick={() => onChange(layout.id)}
        >
          {layout.label}
        </button>
      ))}
    </div>
  )
}
