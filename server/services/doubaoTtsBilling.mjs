import { isLocalLibraryQuote } from './localQuoteLibrary.mjs'
import {
  countQuoteChars,
  computeDoubaoTtsPointsCost,
  requiresDoubaoTtsBilling,
} from '../../shared/doubaoTtsBilling.mjs'

export { countQuoteChars, computeDoubaoTtsPointsCost, requiresDoubaoTtsBilling }

export function estimateDoubaoTtsBilling({ quote, quoteId, speaker }) {
  const charCount = countQuoteChars(quote)
  const isLocalQuote = isLocalLibraryQuote({ quoteId, quoteText: quote })
  const requiresDoubao = requiresDoubaoTtsBilling({
    isLocalLibraryQuote: isLocalQuote,
    speaker,
  })
  const pointsCost = requiresDoubao ? computeDoubaoTtsPointsCost(charCount) : 0

  return {
    charCount,
    isLocalQuote,
    requiresDoubao,
    pointsCost,
    usesLocalVoice: isLocalQuote && !requiresDoubao,
  }
}
