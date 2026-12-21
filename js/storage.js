import { STORAGE_KEYS } from './constants.js';

function readJsonStorage(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeJsonStorage(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

export function formatLocalIsoTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const tzOffsetMin = -date.getTimezoneOffset();
  const sign = tzOffsetMin >= 0 ? '+' : '-';
  const absMin = Math.abs(tzOffsetMin);
  const tzHours = pad(Math.floor(absMin / 60));
  const tzMins = pad(absMin % 60);

  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${sign}${tzHours}:${tzMins}`
  );
}

export function generateEntryId(existingItems, date = new Date()) {
  const pad = (n, len = 2) => String(n).padStart(len, '0');
  const ymd = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
  const prefix = `ent_${ymd}_`;
  let maxSeq = 0;

  for (const item of existingItems) {
    if (typeof item.entry_id === 'string' && item.entry_id.startsWith(prefix)) {
      const seq = Number.parseInt(item.entry_id.slice(prefix.length), 10);
      if (Number.isInteger(seq) && seq > maxSeq) {
        maxSeq = seq;
      }
    }
  }

  return `${prefix}${pad(maxSeq + 1, 3)}`;
}

export function normalizeCard(card) {
  const emergencyWords =
    typeof card.emergency_words === 'string'
      ? card.emergency_words.trim()
      : Array.isArray(card.emergency_words)
        ? card.emergency_words
            .map((item) =>
              typeof item === 'string' ? item.trim() : String(item?.word_en ?? '').trim()
            )
            .filter(Boolean)
            .join(' / ')
        : '';

  return {
    card_id: String(card.card_id).trim(),
    entry_id:
      typeof card.entry_id === 'string' && card.entry_id.trim().length > 0
        ? card.entry_id.trim()
        : null,
    stage_id: Number(card.stage_id),
    created_at:
      typeof card.created_at === 'string' && card.created_at.trim().length > 0
        ? card.created_at.trim()
        : formatLocalIsoTimestamp(),
    phrase_en: String(card.phrase_en).trim(),
    katakana_hint: String(card.katakana_hint).trim(),
    simple_ja: String(card.simple_ja).trim(),
    emergency_words: emergencyWords,
    safety_reaction: {
      phrase_en: String(card.safety_reaction.phrase_en).trim(),
      tip_ja: String(card.safety_reaction.tip_ja).trim(),
    },
    quiz: {
      question_ja: String(card.quiz.question_ja).trim(),
      choices: card.quiz.choices.map((choice) => String(choice).trim()),
      answer_index: Number(card.quiz.answer_index),
      explanation_ja: String(card.quiz.explanation_ja).trim(),
    },
    small_talk_branch: {
      partner_en: String(card.small_talk_branch.partner_en).trim(),
      reply_hint_en: String(card.small_talk_branch.reply_hint_en).trim(),
      reply_hint_ja: String(card.small_talk_branch.reply_hint_ja).trim(),
    },
    image_prompt:
      typeof card.image_prompt === 'string' && card.image_prompt.trim().length > 0
        ? card.image_prompt.trim()
        : null,
    image_url:
      typeof card.image_url === 'string' && card.image_url.trim().length > 0
        ? card.image_url.trim()
        : null,
  };
}

export function validateLessonCardsPayload(parsed) {
  if (!parsed || typeof parsed !== 'object') {
    return {
      ok: false,
      error: 'JSONの形式が正しくありません。オブジェクトまたは配列を指定してください。',
    };
  }

  const rawCards = Array.isArray(parsed) ? parsed : parsed.cards;
  if (!Array.isArray(rawCards)) {
    return {
      ok: false,
      error: '「cards」配列が見つかりません。data/lesson_cards.json の形式を確認してください。',
    };
  }

  if (rawCards.length === 0) {
    return {
      ok: false,
      error: 'レッスンカードが0件です。1枚以上のカードを含むJSONを読み込んでください。',
    };
  }

  const normalized = [];
  const seenIds = new Set();

  for (let i = 0; i < rawCards.length; i += 1) {
    const c = rawCards[i];
    const label = `${i + 1}番目のカード`;

    if (!c || typeof c !== 'object') {
      return { ok: false, error: `${label}がオブジェクト形式ではありません。` };
    }

    if (typeof c.card_id !== 'string' || !c.card_id.trim()) {
      return { ok: false, error: `${label}に有効な「card_id」がありません。` };
    }
    const cardId = c.card_id.trim();
    if (seenIds.has(cardId)) {
      return { ok: false, error: `card_id「${cardId}」が重複しています。` };
    }
    seenIds.add(cardId);

    const stageId = Number(c.stage_id);
    if (!Number.isInteger(stageId) || stageId < 1 || stageId > 8) {
      return {
        ok: false,
        error: `${label}（${cardId}）の「stage_id」は1〜8の整数にしてください。`,
      };
    }

    for (const field of ['phrase_en', 'katakana_hint', 'simple_ja']) {
      if (typeof c[field] !== 'string' || !c[field].trim()) {
        return {
          ok: false,
          error: `${label}（${cardId}）に必須項目「${field}」がありません。`,
        };
      }
    }

    const hasEmergencyWords =
      (typeof c.emergency_words === 'string' && c.emergency_words.trim().length > 0) ||
      (Array.isArray(c.emergency_words) && c.emergency_words.length > 0);
    if (!hasEmergencyWords) {
      return {
        ok: false,
        error: `${label}（${cardId}）に「emergency_words」がありません。`,
      };
    }

    if (
      !c.safety_reaction ||
      typeof c.safety_reaction !== 'object' ||
      typeof c.safety_reaction.phrase_en !== 'string' ||
      !c.safety_reaction.phrase_en.trim() ||
      typeof c.safety_reaction.tip_ja !== 'string' ||
      !c.safety_reaction.tip_ja.trim()
    ) {
      return {
        ok: false,
        error: `${label}（${cardId}）の「safety_reaction」に phrase_en と tip_ja が必要です。`,
      };
    }

    if (!c.quiz || typeof c.quiz !== 'object') {
      return { ok: false, error: `${label}（${cardId}）に「quiz」がありません。` };
    }
    if (typeof c.quiz.question_ja !== 'string' || !c.quiz.question_ja.trim()) {
      return {
        ok: false,
        error: `${label}（${cardId}）の「quiz.question_ja」が空です。`,
      };
    }
    if (
      !Array.isArray(c.quiz.choices) ||
      c.quiz.choices.length !== 3 ||
      c.quiz.choices.some((choice) => typeof choice !== 'string' || !choice.trim())
    ) {
      return {
        ok: false,
        error: `${label}（${cardId}）の「quiz.choices」は空でない3択（要素数3）にしてください。`,
      };
    }
    const answerIndex = Number(c.quiz.answer_index);
    if (!Number.isInteger(answerIndex) || answerIndex < 0 || answerIndex > 2) {
      return {
        ok: false,
        error: `${label}（${cardId}）の「quiz.answer_index」は0〜2の整数にしてください。`,
      };
    }
    if (typeof c.quiz.explanation_ja !== 'string' || !c.quiz.explanation_ja.trim()) {
      return {
        ok: false,
        error: `${label}（${cardId}）の「quiz.explanation_ja」が空です。`,
      };
    }

    if (
      !c.small_talk_branch ||
      typeof c.small_talk_branch !== 'object' ||
      typeof c.small_talk_branch.partner_en !== 'string' ||
      !c.small_talk_branch.partner_en.trim() ||
      typeof c.small_talk_branch.reply_hint_en !== 'string' ||
      !c.small_talk_branch.reply_hint_en.trim() ||
      typeof c.small_talk_branch.reply_hint_ja !== 'string' ||
      !c.small_talk_branch.reply_hint_ja.trim()
    ) {
      return {
        ok: false,
        error: `${label}（${cardId}）の「small_talk_branch」に partner_en / reply_hint_en / reply_hint_ja が必要です。`,
      };
    }

    if (c.image_prompt !== null && c.image_prompt !== undefined && typeof c.image_prompt !== 'string') {
      return {
        ok: false,
        error: `${label}（${cardId}）の「image_prompt」は文字列または null にしてください。`,
      };
    }

    if (c.image_url !== null && c.image_url !== undefined && typeof c.image_url !== 'string') {
      return {
        ok: false,
        error: `${label}（${cardId}）の「image_url」は文字列または null にしてください。`,
      };
    }

    normalized.push(normalizeCard(c));
  }

  return { ok: true, cards: normalized };
}

export function isQueueItemDone(item) {
  return item?.status === 'done' || item?.status === 'processed';
}

export function normalizeQueueItems(parsed) {
  const items = Array.isArray(parsed) ? parsed : parsed?.items;
  if (!Array.isArray(items)) return [];

  return items
    .filter((item) => item && typeof item === 'object')
    .map((item, idx) => ({
      entry_id: String(item.entry_id ?? `ent_loaded_${idx + 1}`).trim(),
      created_at: String(item.created_at ?? formatLocalIsoTimestamp()),
      stage_id:
        Number.isInteger(Number(item.stage_id)) &&
        Number(item.stage_id) >= 1 &&
        Number(item.stage_id) <= 8
          ? Number(item.stage_id)
          : 1,
      source_type: ['ocr', 'search', 'memo'].includes(item.source_type)
        ? item.source_type
        : 'memo',
      raw_text: String(item.raw_text ?? '').trim(),
      user_memo: String(item.user_memo ?? '').trim(),
      location_tag: String(item.location_tag ?? '').trim(),
      status: item.status === 'done' || item.status === 'processed' ? item.status : 'pending',
    }));
}

async function fetchJsonFile(path) {
  const response = await fetch(path, { cache: 'no-cache' });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} (${path})`);
  }
  return response.json();
}

export async function loadInitialData() {
  let cards = readJsonStorage(STORAGE_KEYS.cards);
  let queue = readJsonStorage(STORAGE_KEYS.queue);
  const clearedRaw = readJsonStorage(STORAGE_KEYS.cleared);
  const meta = readJsonStorage(STORAGE_KEYS.meta) || {
    cardsSource: 'sample',
    schemaVersion: '1.0',
    updatedAt: null,
  };

  if (!Array.isArray(cards) || cards.length === 0) {
    const sampleCardsJson = await fetchJsonFile('./data/lesson_cards.json');
    const validated = validateLessonCardsPayload(sampleCardsJson);
    if (!validated.ok) {
      throw new Error(validated.error);
    }
    cards = validated.cards;
    writeJsonStorage(STORAGE_KEYS.cards, cards);
    meta.cardsSource = 'sample';
    meta.schemaVersion = String(sampleCardsJson.schema_version ?? '1.0');
    meta.updatedAt = formatLocalIsoTimestamp();
    writeJsonStorage(STORAGE_KEYS.meta, meta);
  } else if (meta.cardsSource === 'sample') {
    // If the user is still using bundled sample cards and newer sample cards exist, seamlessly refresh them
    try {
      const sampleCardsJson = await fetchJsonFile('./data/lesson_cards.json');
      const validated = validateLessonCardsPayload(sampleCardsJson);
      if (validated.ok && validated.cards.length > cards.length) {
        cards = validated.cards;
        writeJsonStorage(STORAGE_KEYS.cards, cards);
        meta.updatedAt = formatLocalIsoTimestamp();
        writeJsonStorage(STORAGE_KEYS.meta, meta);
      }
    } catch {
      // Offline or fetch unavailable: keep cached LocalStorage cards cleanly
    }
  }

  if (!Array.isArray(queue)) {
    try {
      const sampleQueueJson = await fetchJsonFile('./data/queue.json');
      queue = normalizeQueueItems(sampleQueueJson);
    } catch {
      queue = [];
    }
    writeJsonStorage(STORAGE_KEYS.queue, queue);
  }

  const clearedIds = new Set(Array.isArray(clearedRaw) ? clearedRaw : []);
  return { cards, queue, clearedIds, meta };
}

export async function reloadSampleData() {
  const [sampleCardsJson, sampleQueueJson] = await Promise.all([
    fetchJsonFile('./data/lesson_cards.json'),
    fetchJsonFile('./data/queue.json'),
  ]);
  const validated = validateLessonCardsPayload(sampleCardsJson);
  if (!validated.ok) {
    throw new Error(validated.error);
  }
  const queue = normalizeQueueItems(sampleQueueJson);
  const meta = {
    cardsSource: 'sample',
    schemaVersion: String(sampleCardsJson.schema_version ?? '1.0'),
    updatedAt: formatLocalIsoTimestamp(),
  };

  writeJsonStorage(STORAGE_KEYS.cards, validated.cards);
  writeJsonStorage(STORAGE_KEYS.queue, queue);
  writeJsonStorage(STORAGE_KEYS.meta, meta);

  return { cards: validated.cards, queue, meta };
}

export function saveCards(cards, source = 'imported', schemaVersion = '1.0') {
  const meta = {
    cardsSource: source,
    schemaVersion,
    updatedAt: formatLocalIsoTimestamp(),
  };
  writeJsonStorage(STORAGE_KEYS.cards, cards);
  writeJsonStorage(STORAGE_KEYS.meta, meta);
  return meta;
}

export function mergeLessonCards(existingCards, incomingCards) {
  const byId = new Map();
  const orderedIds = [];

  for (const card of existingCards) {
    byId.set(card.card_id, card);
    orderedIds.push(card.card_id);
  }

  let added = 0;
  let updated = 0;

  for (const card of incomingCards) {
    if (byId.has(card.card_id)) {
      byId.set(card.card_id, card);
      updated += 1;
    } else {
      byId.set(card.card_id, card);
      orderedIds.push(card.card_id);
      added += 1;
    }
  }

  return {
    cards: orderedIds.map((id) => byId.get(id)),
    added,
    updated,
  };
}

export function saveQueue(queue) {
  writeJsonStorage(STORAGE_KEYS.queue, queue);
}

export function saveClearedIds(clearedSet) {
  writeJsonStorage(STORAGE_KEYS.cleared, Array.from(clearedSet));
}

export function buildQueueExportPayload(queue) {
  const pendingItems = queue.filter((item) => !isQueueItemDone(item));
  return {
    schema_version: '1.0',
    items: pendingItems,
  };
}

export function buildFullBackupPayload({ cards, queue, clearedIds, meta }) {
  return {
    backup_version: '1.0',
    app: 'Travel English PWA',
    exported_at: formatLocalIsoTimestamp(),
    cards,
    queue,
    cleared_ids: Array.from(clearedIds),
    meta: meta || { cardsSource: 'sample', schemaVersion: '1.0', updatedAt: formatLocalIsoTimestamp() },
  };
}

export function validateFullBackupPayload(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      error: 'バックアップJSONの形式が正しくありません。',
    };
  }
  if (!Array.isArray(parsed.cards) || !Array.isArray(parsed.queue)) {
    return {
      ok: false,
      error: 'バックアップファイルに「cards」または「queue」配列が見つかりません。',
    };
  }

  const cardsResult = validateLessonCardsPayload({
    schema_version: parsed.meta?.schemaVersion || '1.0',
    cards: parsed.cards,
  });
  if (!cardsResult.ok) {
    return {
      ok: false,
      error: `バックアップ内の教材カード検証エラー：${cardsResult.error}`,
    };
  }

  const queue = normalizeQueueItems(parsed.queue);
  const clearedIds = new Set(
    Array.isArray(parsed.cleared_ids)
      ? parsed.cleared_ids.filter((id) => typeof id === 'string' && id.trim().length > 0)
      : []
  );
  const meta = {
    cardsSource: parsed.meta?.cardsSource === 'imported' ? 'imported' : 'sample',
    schemaVersion: String(parsed.meta?.schemaVersion ?? '1.0'),
    updatedAt: formatLocalIsoTimestamp(),
  };

  return { ok: true, cards: cardsResult.cards, queue, clearedIds, meta };
}

export async function resetAllToInitialState() {
  Object.values(STORAGE_KEYS).forEach((key) => localStorage.removeItem(key));
  return loadInitialData();
}

export function downloadJsonFile(filename, dataObj) {
  const jsonText = JSON.stringify(dataObj, null, 2);
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
