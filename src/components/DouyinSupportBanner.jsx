import { useCallback, useState } from 'react'
import { useToast } from '../toast/ToastContext.jsx'

/** 官方抖音号（用户在抖音 App 内搜索） */
export const DOUYIN_ACCOUNT_ID = '83700705394'

export function DouyinSupportBanner() {
  const { showToast } = useToast()
  const [copied, setCopied] = useState(false)

  const copyId = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(DOUYIN_ACCOUNT_ID)
      setCopied(true)
      showToast('抖音号已复制')
      setTimeout(() => setCopied(false), 2000)
    } catch {
      showToast(`请手动复制：${DOUYIN_ACCOUNT_ID}`)
    }
  }, [showToast])

  return (
    <aside className="douyin-support" aria-labelledby="douyin-support-title">
      <p id="douyin-support-title" className="douyin-support-title">
        使用问题？复制抖音号联系我们
      </p>
      <p className="douyin-support-desc">
        打开抖音，在搜索框粘贴下方抖音号，私信反馈即可。
      </p>
      <div className="douyin-support-row">
        <span className="douyin-support-id" aria-label="抖音号">
          {DOUYIN_ACCOUNT_ID}
        </span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copyId()}>
          {copied ? '已复制' : '复制抖音号'}
        </button>
      </div>
    </aside>
  )
}
