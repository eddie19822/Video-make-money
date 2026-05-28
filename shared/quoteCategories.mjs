/** 本地文案库五大类型（与 seed-quote-library 一致） */
export const QUOTE_CATEGORIES = [
  {
    id: '1',
    label: '遗憾扎心',
    tagline: '高共情、易走心',
    description:
      '文案要属于遗憾、走心、单向付出与错过，能给用户带来高共情、易走心，像深夜独白，真诚不鸡汤。',
    defaultMood: 'melancholy',
  },
  {
    id: '2',
    label: '清醒成长',
    tagline: '高转发、吸粉固粉',
    description:
      '文案要清醒、成熟、自我成长，强调情绪自理、边界与通透，适合转发共鸣，不贩卖焦虑。',
    defaultMood: 'neutral',
  },
  {
    id: '3',
    label: '婚姻亲密',
    tagline: '戳中女性、高转化',
    description:
      '文案要围绕婚姻、亲密关系、孤独与经营，戳中已婚女性的委屈与期待，温柔但有力量。',
    defaultMood: 'melancholy',
  },
  {
    id: '4',
    label: '自我治愈',
    tagline: '高收藏、慢热长效',
    description:
      '文案要自我治愈、与自己和解、允许脆弱，温柔鼓励，适合收藏反复看，不喊口号。',
    defaultMood: 'healing',
  },
  {
    id: '5',
    label: '现实底气',
    tagline: '戳人性、适合变现',
    description:
      '文案要现实、独立、金钱与底气，戳中人性与清醒法则，先谋生再谋爱，有力但不刻薄。',
    defaultMood: 'neutral',
  },
]

export function getQuoteCategory(categoryId) {
  return QUOTE_CATEGORIES.find((c) => c.id === String(categoryId)) ?? null
}
