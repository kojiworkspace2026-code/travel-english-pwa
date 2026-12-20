export const STAGES = [
  {
    id: 1,
    name_ja: '空港・入国',
    name_en: 'Airport & Immigration',
    icon: '✈️',
    description_ja: '入国審査・手荷物・乗継の基本フレーズ',
  },
  {
    id: 2,
    name_ja: '移動・交通',
    name_en: 'Transit & Directions',
    icon: '🚆',
    description_ja: '電車・バス・タクシー・道案内',
  },
  {
    id: 3,
    name_ja: 'ホテル',
    name_en: 'Hotel & Stay',
    icon: '🏨',
    description_ja: 'チェックイン・荷物預かり・部屋の相談',
  },
  {
    id: 4,
    name_ja: '食事・カフェ',
    name_en: 'Food & Cafe',
    icon: '☕',
    description_ja: '注文カスタマイズ・アレルギー・お会計',
  },
  {
    id: 5,
    name_ja: '買い物・会計',
    name_en: 'Shopping & Payment',
    icon: '🛍️',
    description_ja: 'サイズ確認・試着・免税・袋の有無',
  },
  {
    id: 6,
    name_ja: 'ツアー・アクティビティ',
    name_en: 'Tours & Activities',
    icon: '🎟️',
    description_ja: '集合時間・チケット購入・写真のお願い',
  },
  {
    id: 7,
    name_ja: 'トラブル・緊急',
    name_en: 'Help & Emergency',
    icon: '🆘',
    description_ja: '忘れ物・体調不良・困ったときの助け',
  },
  {
    id: 8,
    name_ja: '日常会話・スモールトーク',
    name_en: 'Small Talk',
    icon: '💬',
    description_ja: '地元グルメの質問・気持ちよい別れ際',
  },
];

export const STAGE_MAP = new Map(STAGES.map((stage) => [stage.id, stage]));

export const SOURCE_TYPES = [
  { id: 'memo', label: 'メモ', icon: '✍️' },
  { id: 'search', label: '調べた英語', icon: '🔍' },
  { id: 'ocr', label: 'OCR貼付', icon: '📷' },
];

export const LOCATION_SUGGESTIONS = [
  'airport',
  'station',
  'hotel',
  'cafe',
  'shop',
  'tour_bus',
];

export const OCR_DUMMY_SAMPLES = [
  {
    stage_id: 6,
    raw_text: 'Please meet back at the bus at 3:15 PM.',
    user_memo: 'ツアーガイドの集合案内が聞き取れなかった',
    location_tag: 'tour_bus',
  },
  {
    stage_id: 4,
    raw_text: 'Oat milk / Decaf espresso available (+$1.00)',
    user_memo: 'オーツミルクに変更できるかカフェで聞きたかった',
    location_tag: 'cafe',
  },
  {
    stage_id: 2,
    raw_text: 'Platform 3: Express to Airport (Terminal 1 & 2 only)',
    user_memo: '第2ターミナルに止まる急行か駅員さんに確認したかった',
    location_tag: 'station',
  },
];

export const STORAGE_KEYS = {
  cards: 'travel_english_cards_v2',
  queue: 'travel_english_queue_v2',
  cleared: 'travel_english_cleared_v2',
  meta: 'travel_english_meta_v2',
};
