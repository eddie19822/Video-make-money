/** 按情绪匹配推荐视频（去重 + 相关性排序） */

export {
  enrichStockItems,
  enrichStockItem,
  rankStockForMood as rankStockByMood,
  scoreItemForMood,
  inferMoodTags,
  inferPrimaryMood,
} from './stockCurate.mjs'
