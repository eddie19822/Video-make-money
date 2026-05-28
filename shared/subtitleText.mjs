/** 字幕展示：去掉空白与标点（口播原文仍保留标点） */
export function stripSubtitlePunctuation(text) {
  return String(text || '')
    .replace(/\s/g, '')
    .replace(
      /[，。！？、；：,.!?;:'"()[\]{}<>《》「」『』【】〔〕…—–·~@#$%^&*_+=|\\\/\-“”‘’〈〉〖〗]/g,
      '',
    )
}
