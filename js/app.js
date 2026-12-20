import {
  LOCATION_SUGGESTIONS,
  OCR_DUMMY_SAMPLES,
  SOURCE_TYPES,
  STAGE_MAP,
  STAGES,
} from './constants.js';
import {
  buildQueueExportPayload,
  downloadJsonFile,
  escapeHtml,
  formatLocalIsoTimestamp,
  generateEntryId,
  loadInitialData,
  mergeLessonCards,
  reloadSampleData,
  saveCards,
  saveClearedIds,
  saveQueue,
  validateLessonCardsPayload,
} from './storage.js';
import { isSpeechSupported, speakEnglish, stopSpeaking } from './speech.js';

const state = {
  activeTab: 'home',
  cards: [],
  queue: [],
  clearedIds: new Set(),
  meta: { cardsSource: 'sample', schemaVersion: '1.0', updatedAt: null },

  // Lesson screen state
  lessonMode: 'stage', // 'stage' | 'review'
  currentStageId: 1,
  currentCardIndex: 0,
  reviewCardIds: [],
  reviewIndex: 0,
  safetyOpen: false,
  safetyTab: 'words',
  quizAnswers: {}, // { [card_id]: originalChoiceIndex }
  quizChoiceOrders: {}, // { [card_id]: number[] }
  speakingKey: null,

  // Travel Notes screen state
  editingEntryId: null,
  noteForm: {
    source_type: 'memo',
    stage_id: 6,
    raw_text: '',
    user_memo: '',
    location_tag: '',
  },
  ocrDummyCursor: 0,
  noteFilterStage: 'all',

  // Data screen state
  importMode: 'merge', // 'merge' | 'replace'
  importFeedback: null, // { type: 'success' | 'error', message: string }
};

const els = {
  main: document.getElementById('app-main'),
  subtitle: document.getElementById('header-subtitle'),
  progressPill: document.getElementById('progress-pill'),
  offlineBadge: document.getElementById('offline-badge'),
  notesTabBadge: document.getElementById('notes-tab-badge'),
  toast: document.getElementById('toast'),
  tabButtons: Array.from(document.querySelectorAll('.tab-btn')),
};

let toastTimer = null;

function showToast(message, type = 'info') {
  els.toast.textContent = message;
  els.toast.className = 'toast show';
  if (type === 'error') els.toast.classList.add('toast-error');
  if (type === 'success') els.toast.classList.add('toast-success');

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.remove('show');
  }, 2600);
}

function getStageCards(stageId) {
  return state.cards.filter((card) => card.stage_id === stageId);
}

function getStageProgress(stageId) {
  const stageCards = getStageCards(stageId);
  const clearedCount = stageCards.filter((card) => state.clearedIds.has(card.card_id)).length;
  return {
    total: stageCards.length,
    cleared: clearedCount,
    complete: stageCards.length > 0 && clearedCount === stageCards.length,
  };
}

function getOverallProgress() {
  const total = state.cards.length;
  const cleared = state.cards.filter((card) => state.clearedIds.has(card.card_id)).length;
  const completedStages = STAGES.filter((s) => getStageProgress(s.id).complete).length;
  return { total, cleared, uncleared: total - cleared, completedStages };
}

function getPendingQueueItems() {
  return state.queue.filter((item) => item.status !== 'processed');
}

function findNextUncompletedTarget() {
  for (const stage of STAGES) {
    const cards = getStageCards(stage.id);
    const uncompletedIdx = cards.findIndex((c) => !state.clearedIds.has(c.card_id));
    if (uncompletedIdx !== -1) {
      return { stageId: stage.id, cardIndex: uncompletedIdx };
    }
  }
  const firstWithCards = STAGES.find((s) => getStageCards(s.id).length > 0);
  return { stageId: firstWithCards ? firstWithCards.id : 1, cardIndex: 0 };
}

function createShuffledIndices(length = 3) {
  const arr = Array.from({ length }, (_, idx) => idx);
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function getQuizChoiceOrder(cardId) {
  if (!Array.isArray(state.quizChoiceOrders[cardId])) {
    state.quizChoiceOrders[cardId] = createShuffledIndices(3);
  }
  return state.quizChoiceOrders[cardId];
}

function updateHeaderAndChrome() {
  const { total, cleared } = getOverallProgress();
  els.progressPill.textContent = `${cleared} / ${total} クリア`;

  const lessonSubtitle =
    state.lessonMode === 'review'
      ? '未クリア集中復習モード'
      : `Stage ${state.currentStageId}: ${STAGE_MAP.get(state.currentStageId)?.name_ja ?? ''}`;

  const subtitles = {
    home: 'Stage 1〜8 教室マップ',
    lesson: lessonSubtitle,
    notes: '旅先の記録キュー',
    data: 'JSONエクスポート / インポート',
  };
  els.subtitle.textContent = subtitles[state.activeTab] || '';

  const pendingCount = getPendingQueueItems().length;
  if (pendingCount > 0) {
    els.notesTabBadge.textContent = String(pendingCount > 99 ? '99+' : pendingCount);
    els.notesTabBadge.classList.remove('hidden');
  } else {
    els.notesTabBadge.classList.add('hidden');
  }

  els.tabButtons.forEach((btn) => {
    const isActive = btn.dataset.tab === state.activeTab;
    btn.classList.toggle('active', isActive);
    if (isActive) {
      btn.setAttribute('aria-current', 'page');
    } else {
      btn.removeAttribute('aria-current');
    }
  });
}

function updateOnlineIndicator() {
  els.offlineBadge.classList.toggle('hidden', navigator.onLine);
}

function switchTab(tabName, { scrollTop = true } = {}) {
  stopSpeaking();
  state.speakingKey = null;
  state.activeTab = tabName;
  render();
  if (scrollTop) {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
}

function openStageLesson(stageId, cardIndex = null) {
  stopSpeaking();
  state.speakingKey = null;
  state.lessonMode = 'stage';
  state.currentStageId = stageId;
  const stageCards = getStageCards(stageId);

  if (cardIndex !== null && cardIndex >= 0 && cardIndex < stageCards.length) {
    state.currentCardIndex = cardIndex;
  } else {
    const firstUncleared = stageCards.findIndex((c) => !state.clearedIds.has(c.card_id));
    state.currentCardIndex = firstUncleared !== -1 ? firstUncleared : 0;
  }

  state.safetyOpen = false;
  state.safetyTab = 'words';
  state.activeTab = 'lesson';
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function startReviewMode() {
  const uncleared = state.cards.filter((c) => !state.clearedIds.has(c.card_id));
  if (uncleared.length === 0) {
    showToast('未クリアのカードはありません！すべて制覇済みです 🎉', 'success');
    return;
  }
  stopSpeaking();
  state.speakingKey = null;
  state.lessonMode = 'review';
  state.reviewCardIds = uncleared.map((c) => c.card_id);
  state.reviewIndex = 0;
  state.safetyOpen = false;
  state.safetyTab = 'words';
  state.activeTab = 'lesson';
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function formatDateJa(isoString) {
  try {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('ja-JP', {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function buildGoogleTranslateUrl(text) {
  const clean = String(text ?? '').trim();
  const hasJapanese = /[\u3040-\u30ff\u3400-\u9fff]/.test(clean);
  const sl = hasJapanese ? 'ja' : 'en';
  const tl = hasJapanese ? 'en' : 'ja';
  return `https://translate.google.com/?sl=${sl}&tl=${tl}&text=${encodeURIComponent(clean)}&op=translate`;
}

/* =========================================================
   RENDER: SCREEN 1 — HOME (Classroom Map)
   ========================================================= */
function renderHomeScreen() {
  const { total, cleared, uncleared, completedStages } = getOverallProgress();
  const percent = total > 0 ? Math.round((cleared / total) * 100) : 0;
  const nextTarget = findNextUncompletedTarget();
  const nextStage = STAGE_MAP.get(nextTarget.stageId);
  const pendingCount = getPendingQueueItems().length;

  const stageCardsHtml = STAGES.map((stage) => {
    const prog = getStageProgress(stage.id);
    const pct = prog.total > 0 ? Math.round((prog.cleared / prog.total) * 100) : 0;
    const badgeClass = prog.total === 0 ? 'empty' : prog.complete ? 'done' : 'progress';
    const badgeLabel =
      prog.total === 0
        ? '0枚（未登録）'
        : prog.complete
          ? `✓ ${prog.cleared} / ${prog.total} クリア`
          : `${prog.cleared} / ${prog.total} クリア`;

    return `
      <button
        type="button"
        class="stage-card ${prog.complete ? 'is-complete' : ''} ${prog.total === 0 ? 'is-empty' : ''}"
        data-action="open-stage"
        data-stage-id="${stage.id}"
      >
        <div class="stage-avatar" aria-hidden="true">
          <span class="stage-num-chip">S${stage.id}</span>
          <span>${stage.icon}</span>
        </div>
        <div class="stage-info">
          <div class="stage-title-row">
            <h3 class="stage-name">${escapeHtml(stage.name_ja)}</h3>
            <span class="stage-badge ${badgeClass}">${badgeLabel}</span>
          </div>
          <p class="stage-sub">${escapeHtml(stage.description_ja)}</p>
          <div class="mini-progress" aria-hidden="true">
            <div class="mini-progress-fill" style="width: ${pct}%"></div>
          </div>
        </div>
        <span class="stage-arrow" aria-hidden="true">›</span>
      </button>
    `;
  }).join('');

  return `
    <div class="section-stack">
      <section class="classroom-hero" aria-label="学習進捗サマリー">
        <p class="hero-eyebrow">My Travel Classroom</p>
        <h2 class="hero-title">旅の8シーンをカードで攻略しよう</h2>
        <div class="hero-stats">
          <div class="hero-stat">
            <span class="hero-stat-num">${cleared} / ${total}</span>
            <span class="hero-stat-label">クリアカード</span>
          </div>
          <div class="hero-stat">
            <span class="hero-stat-num">${completedStages} / 8</span>
            <span class="hero-stat-label">クリア済ステージ</span>
          </div>
          <div class="hero-stat">
            <span class="hero-stat-num">${pendingCount}件</span>
            <span class="hero-stat-label">未処理キュー</span>
          </div>
        </div>
        <div class="hero-progress-bar" role="progressbar" aria-valuenow="${percent}" aria-valuemin="0" aria-valuemax="100">
          <div class="hero-progress-fill" style="width: ${percent}%"></div>
        </div>
        <div class="hero-actions">
          <button
            type="button"
            class="btn btn-primary btn-block"
            data-action="resume-lesson"
            data-stage-id="${nextTarget.stageId}"
            data-card-index="${nextTarget.cardIndex}"
          >
            <span>▶</span>
            <span>${
              total === 0
                ? 'データ管理からカードを読み込む'
                : uncleared === 0
                  ? `復習する（Stage ${nextTarget.stageId} ${escapeHtml(nextStage?.name_ja ?? '')}）`
                  : `続きから学ぶ（Stage ${nextTarget.stageId} ${escapeHtml(nextStage?.name_ja ?? '')}）`
            }</span>
          </button>
          ${
            uncleared > 0
              ? `
              <button
                type="button"
                class="btn btn-hero-ghost btn-sm btn-block"
                data-action="start-review"
              >
                <span>🔥</span>
                <span>未クリアだけ集中復習（全ステージ ${uncleared}枚）</span>
              </button>
            `
              : ''
          }
        </div>
      </section>

      <div class="section-heading">
        <h2>教室マップ（Stage 1〜8）</h2>
        <span>タップしてレッスンへ</span>
      </div>

      <section class="stage-map" aria-label="ステージ一覧">
        ${stageCardsHtml}
      </section>
    </div>
  `;
}

/* =========================================================
   RENDER: SCREEN 2 — LESSON & QUIZ
   ========================================================= */
function renderLessonScreen() {
  const isReviewMode = state.lessonMode === 'review';
  const reviewCards = isReviewMode
    ? state.reviewCardIds
        .map((id) => state.cards.find((c) => c.card_id === id))
        .filter(Boolean)
    : [];

  const activeCards = isReviewMode ? reviewCards : getStageCards(state.currentStageId);
  let activeIndex = isReviewMode ? state.reviewIndex : state.currentCardIndex;

  if (activeIndex >= activeCards.length) {
    activeIndex = 0;
    if (isReviewMode) {
      state.reviewIndex = 0;
    } else {
      state.currentCardIndex = 0;
    }
  }

  const stageOptionsHtml = STAGES.map((s) => {
    const p = getStageProgress(s.id);
    const selected = !isReviewMode && s.id === state.currentStageId ? 'selected' : '';
    return `<option value="${s.id}" ${selected}>Stage ${s.id}: ${escapeHtml(s.name_ja)} (${p.cleared}/${p.total})</option>`;
  }).join('');

  if (activeCards.length === 0) {
    const stage = STAGE_MAP.get(state.currentStageId) || STAGES[0];
    const availableStage = STAGES.find((s) => getStageCards(s.id).length > 0);
    return `
      <div class="section-stack">
        ${
          !isReviewMode
            ? `
            <div class="lesson-topbar">
              <select id="lesson-stage-select" class="stage-select-pill" aria-label="ステージ切替">
                ${stageOptionsHtml}
              </select>
            </div>
          `
            : ''
        }
        <div class="empty-state">
          <span class="empty-state-icon">${isReviewMode ? '🏆' : stage.icon}</span>
          ${
            isReviewMode
              ? `
              <p><strong>未クリアのカードはすべて完了しました！</strong></p>
              <p>素晴らしいペースです。教室マップから好きなステージを復習できます。</p>
            `
              : `
              <p><strong>Stage ${stage.id}: ${escapeHtml(stage.name_ja)}</strong> のレッスンカードはまだ登録されていません。</p>
              <p>旅先メモをマイ旅ノートに貯め、Colabで生成した <code>lesson_cards.json</code> をデータ管理から取り込めます。</p>
            `
          }
          <div style="display:flex; gap:8px; justify-content:center; flex-wrap:wrap; margin-top:12px;">
            ${
              !isReviewMode && availableStage
                ? `<button type="button" class="btn btn-primary btn-sm" data-action="open-stage" data-stage-id="${availableStage.id}">
                    ${availableStage.icon} Stage ${availableStage.id} を開く
                  </button>`
                : ''
            }
            <button type="button" class="btn btn-navy btn-sm" data-action="go-tab" data-tab="home">
              教室マップへ戻る
            </button>
          </div>
        </div>
      </div>
    `;
  }

  const card = activeCards[activeIndex];
  const stage = STAGE_MAP.get(card.stage_id) || STAGES[0];
  const isCleared = state.clearedIds.has(card.card_id);
  const selectedChoice = state.quizAnswers[card.card_id];
  const hasAnswered = typeof selectedChoice === 'number';
  const isCorrectAnswer = hasAnswered && selectedChoice === card.quiz.answer_index;
  const speechOk = isSpeechSupported();

  const dotsHtml = activeCards
    .map((c, idx) => {
      const cls = [
        'card-dot',
        state.clearedIds.has(c.card_id) ? 'cleared' : '',
        idx === activeIndex ? 'active' : '',
      ]
        .filter(Boolean)
        .join(' ');
      return `<button type="button" class="${cls}" data-action="jump-card" data-index="${idx}" aria-label="カード ${idx + 1}"></button>`;
    })
    .join('');

  const visualHtml = card.image_url
    ? `<img src="${escapeHtml(card.image_url)}" alt="${escapeHtml(card.simple_ja)}" onerror="this.remove(); this.parentElement.textContent='${escapeHtml(stage.icon)}';" />`
    : `<span aria-hidden="true">${escapeHtml(stage.icon)}</span>`;

  const speechControlsHtml = speechOk
    ? `
      <div class="speech-controls">
        <button
          type="button"
          class="btn btn-navy btn-sm speech-btn ${state.speakingKey === 'main-normal' ? 'is-speaking' : ''}"
          data-action="speak"
          data-speak-key="main-normal"
          data-rate="1.0"
          data-text="${escapeHtml(card.phrase_en)}"
        >
          <span>🔊</span>
          <span>音声を聞く</span>
        </button>
        <button
          type="button"
          class="btn btn-secondary btn-sm speech-btn ${state.speakingKey === 'main-slow' ? 'is-speaking' : ''}"
          data-action="speak"
          data-speak-key="main-slow"
          data-rate="0.68"
          data-text="${escapeHtml(card.phrase_en)}"
        >
          <span>🐢</span>
          <span>ゆっくり再生</span>
        </button>
      </div>
    `
    : `<p class="speech-fallback-note">🔇 この環境は音声読み上げ非対応のため、カタカナ発音ヒントで練習できます。</p>`;

  const emergencyWordsHtml = `
    <div class="emergency-single-box">
      <div>
        <p class="emergency-single-text">${escapeHtml(card.emergency_words)}</p>
        <p class="emergency-single-note">フル文が出てこないときは、この単語だけでも通じます</p>
      </div>
      ${
        speechOk
          ? `<button type="button" class="mini-speak-btn" data-action="speak" data-speak-key="emergency" data-rate="0.88" data-text="${escapeHtml(card.emergency_words)}" aria-label="緊急サバイバル単語を発音">🔊</button>`
          : ''
      }
    </div>
  `;

  const reactionHtml = `
    <div class="reaction-card">
      <div class="smalltalk-row">
        <div>
          <p class="reaction-en">${escapeHtml(card.safety_reaction.phrase_en)}</p>
        </div>
        ${
          speechOk
            ? `<button type="button" class="mini-speak-btn" data-action="speak" data-speak-key="safety" data-rate="0.92" data-text="${escapeHtml(card.safety_reaction.phrase_en)}" aria-label="お守りリアクションを発音">🔊</button>`
            : ''
        }
      </div>
      <p class="reaction-tip">💡 ${escapeHtml(card.safety_reaction.tip_ja)}</p>
    </div>
  `;

  const letters = ['A', 'B', 'C'];
  const choiceOrder = getQuizChoiceOrder(card.card_id);
  const quizChoicesHtml = choiceOrder
    .map((origIdx, displayIdx) => {
      const choice = card.quiz.choices[origIdx];
      let extraClass = '';
      if (hasAnswered) {
        if (origIdx === card.quiz.answer_index) {
          extraClass = 'is-correct';
        } else if (origIdx === selectedChoice) {
          extraClass = 'is-wrong';
        }
      }
      return `
        <button
          type="button"
          class="quiz-choice-btn ${extraClass}"
          data-action="answer-quiz"
          data-card-id="${escapeHtml(card.card_id)}"
          data-choice-index="${origIdx}"
          ${hasAnswered ? 'disabled' : ''}
        >
          <span class="choice-letter">${letters[displayIdx]}</span>
          <span>${escapeHtml(choice)}</span>
        </button>
      `;
    })
    .join('');

  const quizFeedbackHtml = hasAnswered
    ? `
      <div class="quiz-feedback ${isCorrectAnswer ? 'correct' : 'wrong'}">
        <p class="quiz-feedback-title">${isCorrectAnswer ? '🎉 正解！クリアとして記録しました' : '💡 惜しい！解説を確認してもう一度挑戦しよう'}</p>
        <p>${escapeHtml(card.quiz.explanation_ja)}</p>
        ${
          !isCorrectAnswer
            ? `<button type="button" class="btn btn-outline btn-sm" style="margin-top:10px;" data-action="retry-quiz" data-card-id="${escapeHtml(card.card_id)}">もう一度答える（シャッフル）</button>`
            : ''
        }
      </div>
    `
    : '';

  const remainingUncleared = state.cards.filter((c) => !state.clearedIds.has(c.card_id)).length;
  const stageProgress = getStageProgress(stage.id);
  const isLastCard = activeIndex === activeCards.length - 1;
  const nextStageWithCards =
    STAGES.find((s) => s.id > state.currentStageId && getStageCards(s.id).length > 0) || null;

  return `
    <div class="section-stack">
      ${
        isReviewMode
          ? `
          <div class="review-banner">
            <div>
              <p class="review-banner-title">🔥 未クリア集中復習モード（${activeIndex + 1} / ${activeCards.length}）</p>
              <p class="review-banner-sub">残り未クリア：全ステージ合計 ${remainingUncleared}枚</p>
            </div>
            <button type="button" class="btn btn-outline btn-sm" data-action="exit-review">
              通常モードへ
            </button>
          </div>
        `
          : `
          <div class="lesson-topbar">
            <select id="lesson-stage-select" class="stage-select-pill" aria-label="ステージ切替">
              ${stageOptionsHtml}
            </select>
            <span class="card-counter-pill">${activeIndex + 1} / ${activeCards.length}</span>
          </div>
        `
      }

      <div class="card-dots" aria-label="カード進捗">${dotsHtml}</div>

      <article class="card">
        <div class="scene-banner">
          <div class="scene-visual">${visualHtml}</div>
          <div class="scene-meta">
            <div class="scene-tags">
              <span class="tag-chip">${stage.icon} Stage ${stage.id}: ${escapeHtml(stage.name_ja)}</span>
              ${isCleared ? '<span class="tag-chip cleared">✓ クリア済</span>' : ''}
            </div>
            <h2 class="scene-title">${escapeHtml(card.simple_ja)}</h2>
            <p class="scene-desc">
              ID: ${escapeHtml(card.card_id)}${card.entry_id ? ` / 旅ノート: ${escapeHtml(card.entry_id)}` : ''}
            </p>
          </div>
        </div>

        <div class="phrase-box">
          <p class="phrase-en">${escapeHtml(card.phrase_en)}</p>
          <p class="phrase-katakana">${escapeHtml(card.katakana_hint)}</p>
          <p class="phrase-ja">${escapeHtml(card.simple_ja)}</p>
          ${speechControlsHtml}
        </div>
      </article>

      <section class="safety-panel" aria-label="緊急サバイバル単語とお守りリアクション">
        <button
          type="button"
          class="safety-toggle"
          data-action="toggle-safety"
          aria-expanded="${state.safetyOpen ? 'true' : 'false'}"
        >
          <span>
            🛡️ 緊急サバイバル単語 ＆ お守りリアクション
            <span class="safety-toggle-sub">とっさに言葉が出ないときの切り札を表示</span>
          </span>
          <span aria-hidden="true">${state.safetyOpen ? '▲' : '▼'}</span>
        </button>

        ${
          state.safetyOpen
            ? `
            <div class="safety-body">
              <div class="safety-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected="${state.safetyTab === 'words'}"
                  class="safety-tab-btn ${state.safetyTab === 'words' ? 'active' : ''}"
                  data-action="switch-safety-tab"
                  data-safety-tab="words"
                >
                  緊急サバイバル単語
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected="${state.safetyTab === 'reaction'}"
                  class="safety-tab-btn ${state.safetyTab === 'reaction' ? 'active' : ''}"
                  data-action="switch-safety-tab"
                  data-safety-tab="reaction"
                >
                  お守りリアクション
                </button>
              </div>
              ${state.safetyTab === 'words' ? emergencyWordsHtml : reactionHtml}
            </div>
          `
            : ''
        }
      </section>

      <section class="quiz-card" aria-label="3択クイズ">
        <div class="quiz-header">
          <span class="quiz-label">🎯 3択クイズ（シャッフル出題）</span>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            data-action="toggle-clear"
            data-card-id="${escapeHtml(card.card_id)}"
          >
            ${isCleared ? '✓ クリア済を解除' : 'クリア済にする'}
          </button>
        </div>
        <p class="quiz-question">${escapeHtml(card.quiz.question_ja)}</p>
        <div class="quiz-choices">${quizChoicesHtml}</div>
        ${quizFeedbackHtml}
      </section>

      <section class="smalltalk-card" aria-label="日常雑談へ分岐">
        <span class="smalltalk-eyebrow">🌿 日常雑談へ分岐</span>

        <div class="smalltalk-row">
          <div>
            <span class="smalltalk-label">相手からのひとこと（partner_en）</span>
            <p class="smalltalk-phrase">${escapeHtml(card.small_talk_branch.partner_en)}</p>
          </div>
          ${
            speechOk
              ? `<button type="button" class="mini-speak-btn" data-action="speak" data-speak-key="st-partner" data-rate="0.95" data-text="${escapeHtml(card.small_talk_branch.partner_en)}" aria-label="相手の英語フレーズを発音">🔊</button>`
              : ''
          }
        </div>

        <div class="smalltalk-reply">
          <div class="smalltalk-row">
            <div>
              <span class="smalltalk-label">返答ヒント（reply_hint_en / reply_hint_ja）</span>
              <p class="smalltalk-phrase" style="font-size:1.05rem;">${escapeHtml(card.small_talk_branch.reply_hint_en)}</p>
              <p class="smalltalk-ja">${escapeHtml(card.small_talk_branch.reply_hint_ja)}</p>
            </div>
            ${
              speechOk
                ? `<button type="button" class="mini-speak-btn" data-action="speak" data-speak-key="st-reply" data-rate="0.95" data-text="${escapeHtml(card.small_talk_branch.reply_hint_en)}" aria-label="返答ヒントを発音">🔊</button>`
                : ''
            }
          </div>
        </div>
      </section>

      ${
        isReviewMode && isLastCard && remainingUncleared === 0
          ? `
          <div class="stage-clear-banner">
            <h3>🏆 全ステージの未クリアカードを制覇！</h3>
            <p>登録されている全 ${state.cards.length} 枚のカードをクリアしました。</p>
            <button type="button" class="btn btn-primary btn-sm" data-action="go-tab" data-tab="home">
              教室マップへ戻る
            </button>
          </div>
        `
          : !isReviewMode && isLastCard && stageProgress.complete
            ? `
          <div class="stage-clear-banner">
            <h3>🏆 Stage ${stage.id}「${escapeHtml(stage.name_ja)}」クリア！</h3>
            <p>このステージの登録カード（${activeCards.length}枚）をすべてクリアしました。</p>
            <button type="button" class="btn btn-primary btn-sm" data-action="go-tab" data-tab="home">
              教室マップへ戻る
            </button>
          </div>
        `
            : ''
      }

      <div class="lesson-footer-nav">
        <button
          type="button"
          class="btn btn-outline"
          data-action="prev-card"
          ${activeIndex === 0 ? 'disabled' : ''}
        >
          ← 前のカード
        </button>
        ${
          !isLastCard
            ? `<button type="button" class="btn btn-primary" data-action="next-card">${isReviewMode ? '次の未クリアへ →' : '次のカードへ →'}</button>`
            : isReviewMode
              ? remainingUncleared > 0
                ? `<button type="button" class="btn btn-primary" data-action="start-review">残り ${remainingUncleared}枚をもう一度復習</button>`
                : `<button type="button" class="btn btn-navy" data-action="go-tab" data-tab="home">教室マップへ戻る</button>`
              : nextStageWithCards
                ? `<button type="button" class="btn btn-navy" data-action="open-stage" data-stage-id="${nextStageWithCards.id}">Stage ${nextStageWithCards.id} へ →</button>`
                : `<button type="button" class="btn btn-navy" data-action="go-tab" data-tab="home">教室マップへ戻る</button>`
        }
      </div>
    </div>
  `;
}

/* =========================================================
   RENDER: SCREEN 3 — MY TRAVEL NOTES (Queue)
   ========================================================= */
function renderNotesScreen() {
  const f = state.noteForm;
  const isEditing = Boolean(state.editingEntryId);

  const sourceSegmentHtml = SOURCE_TYPES.map(
    (src) => `
      <button
        type="button"
        class="segment-btn ${f.source_type === src.id ? 'active' : ''}"
        data-action="set-source-type"
        data-source-type="${src.id}"
      >
        ${src.icon} ${src.label}
      </button>
    `
  ).join('');

  const stageSelectOptions = STAGES.map(
    (s) =>
      `<option value="${s.id}" ${Number(f.stage_id) === s.id ? 'selected' : ''}>Stage ${s.id}: ${escapeHtml(s.name_ja)}</option>`
  ).join('');

  const locationChipsHtml = LOCATION_SUGGESTIONS.map(
    (loc) => `
      <button
        type="button"
        class="chip-btn ${f.location_tag === loc ? 'active' : ''}"
        data-action="pick-location"
        data-location="${escapeHtml(loc)}"
      >
        ${escapeHtml(loc)}
      </button>
    `
  ).join('');

  const filteredQueue =
    state.noteFilterStage === 'all'
      ? state.queue
      : state.noteFilterStage === 'pending'
        ? state.queue.filter((item) => item.status !== 'processed')
        : state.queue.filter((item) => item.stage_id === Number(state.noteFilterStage));

  const pendingTotal = getPendingQueueItems().length;
  const filterChipsHtml = [
    `<button type="button" class="chip-btn ${state.noteFilterStage === 'all' ? 'active' : ''}" data-action="filter-notes" data-stage="all">すべて (${state.queue.length})</button>`,
    `<button type="button" class="chip-btn ${state.noteFilterStage === 'pending' ? 'active' : ''}" data-action="filter-notes" data-stage="pending">未処理のみ (${pendingTotal})</button>`,
    ...STAGES.map((s) => {
      const count = state.queue.filter((q) => q.stage_id === s.id).length;
      if (count === 0) return '';
      return `<button type="button" class="chip-btn ${Number(state.noteFilterStage) === s.id ? 'active' : ''}" data-action="filter-notes" data-stage="${s.id}">${s.icon} S${s.id} (${count})</button>`;
    }),
  ].join('');

  const queueListHtml =
    filteredQueue.length === 0
      ? `
      <div class="empty-state">
        <span class="empty-state-icon">📝</span>
        <p>表示できる旅ノートがありません。</p>
        <p>上のフォームから現地で気になった英語やメモを追加しましょう。</p>
      </div>
    `
      : filteredQueue
          .map((item) => {
            const stage = STAGE_MAP.get(item.stage_id);
            const srcObj = SOURCE_TYPES.find((s) => s.id === item.source_type) || SOURCE_TYPES[0];
            const isProcessed = item.status === 'processed';
            return `
              <article class="queue-card ${isProcessed ? 'is-processed' : ''}">
                <div class="queue-card-top">
                  <div class="queue-badges">
                    <span class="source-badge ${escapeHtml(item.source_type)}">${srcObj.icon} ${srcObj.label}</span>
                    <span class="tag-chip">${stage ? `${stage.icon} S${stage.id} ${escapeHtml(stage.name_ja)}` : `Stage ${item.stage_id}`}</span>
                  </div>
                  <div style="display:flex; gap:6px; align-items:center;">
                    <button
                      type="button"
                      class="status-toggle-btn ${isProcessed ? 'is-processed' : ''}"
                      data-action="toggle-note-status"
                      data-entry-id="${escapeHtml(item.entry_id)}"
                      title="未処理・処理済みを切り替え"
                    >
                      ${isProcessed ? '✓ 処理済' : '未処理'}
                    </button>
                    <button
                      type="button"
                      class="note-edit-btn"
                      data-action="edit-note"
                      data-entry-id="${escapeHtml(item.entry_id)}"
                    >
                      編集
                    </button>
                    <button
                      type="button"
                      class="delete-btn"
                      data-action="delete-note"
                      data-entry-id="${escapeHtml(item.entry_id)}"
                      aria-label="この旅ノートを削除"
                    >
                      削除
                    </button>
                  </div>
                </div>
                ${item.raw_text ? `<p class="queue-raw">${escapeHtml(item.raw_text)}</p>` : ''}
                ${item.user_memo ? `<p class="queue-memo">${escapeHtml(item.user_memo)}</p>` : ''}
                <div class="queue-meta">
                  <span>📍 ${escapeHtml(item.location_tag || '未設定')} ・ ${escapeHtml(item.entry_id)}</span>
                  <span>${escapeHtml(formatDateJa(item.created_at))}</span>
                </div>
                ${
                  item.raw_text || item.user_memo
                    ? `
                    <div class="queue-actions">
                      ${
                        navigator.onLine
                          ? `<a
                              class="translate-link"
                              href="${escapeHtml(buildGoogleTranslateUrl(item.raw_text || item.user_memo))}"
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <span>🌐</span>
                              <span>Google翻訳で確認</span>
                            </a>`
                          : `<span class="translate-link is-offline" aria-disabled="true">
                              <span>🌐</span>
                              <span>Google翻訳（オフライン不可）</span>
                            </span>`
                      }
                    </div>
                  `
                    : ''
                }
              </article>
            `;
          })
          .join('');

  return `
    <div class="section-stack">
      <form id="note-form" class="card section-stack" novalidate>
        <div class="section-heading" style="margin:0;">
          <h2>${isEditing ? '旅先メモを編集' : '旅先メモを素早く追加'}</h2>
          <span>端末に自動保存</span>
        </div>

        ${
          isEditing
            ? `
            <div class="editing-banner">
              <span>✏️ 編集中：${escapeHtml(state.editingEntryId)}</span>
              <button type="button" class="btn btn-outline btn-sm" data-action="cancel-edit-note">
                キャンセル
              </button>
            </div>
          `
            : `
            <p style="margin:0; font-size:0.78rem; color:var(--text-muted);">
              ※旅先ではオフライン記録に専念します。日本語訳・カタカナ・クイズ化は帰国後に <code>queue.json</code> をColabへ渡して一括生成する設計です。
            </p>
          `
        }

        <div class="form-group">
          <span class="form-label">記録タイプ（source_type）</span>
          <div class="segment-control">${sourceSegmentHtml}</div>
        </div>

        ${
          f.source_type === 'ocr'
            ? `
            <div class="ocr-helper-box">
              <span>📷 iPhoneのカメラ／写真アプリで看板やメニューの英語を長押しコピー（テキスト認識表示）して、下のボタンから即貼り付けできます。</span>
              <div class="ocr-helper-actions">
                <button type="button" class="btn btn-navy btn-sm" data-action="paste-clipboard">
                  📋 クリップボード貼付
                </button>
                <button type="button" class="btn btn-outline btn-sm" data-action="fill-ocr-dummy">
                  ダミー入力
                </button>
              </div>
            </div>
          `
            : ''
        }

        <div class="form-group">
          <label class="form-label" for="note-stage">ステージ（stage_id）</label>
          <select id="note-stage" name="stage_id" class="form-control">
            ${stageSelectOptions}
          </select>
        </div>

        <div class="form-group">
          <label class="form-label" for="note-raw-text">
            ${f.source_type === 'ocr' ? '看板・案内のテキスト（raw_text）' : f.source_type === 'search' ? '調べた英語表現（raw_text）' : 'キーワード・英語メモ（raw_text）'}
          </label>
          <textarea
            id="note-raw-text"
            name="raw_text"
            class="form-control"
            placeholder="${f.source_type === 'ocr' ? '例: Please meet back at the bus at 3:15 PM.' : '例: What time do we return?'}"
          >${escapeHtml(f.raw_text)}</textarea>
        </div>

        <div class="form-group">
          <label class="form-label" for="note-user-memo">言いたかったこと・状況メモ（user_memo）</label>
          <input
            id="note-user-memo"
            name="user_memo"
            type="text"
            class="form-control"
            placeholder="例: ツアーガイドの集合案内が聞き取れなかった"
            value="${escapeHtml(f.user_memo)}"
          />
        </div>

        <div class="form-group">
          <label class="form-label" for="note-location">場所タグ（location_tag）</label>
          <input
            id="note-location"
            name="location_tag"
            type="text"
            class="form-control"
            placeholder="例: tour_bus / cafe / hotel"
            value="${escapeHtml(f.location_tag)}"
          />
          <div class="quick-chips">${locationChipsHtml}</div>
        </div>

        <button type="submit" class="btn btn-primary btn-block">
          <span>${isEditing ? '✓' : '＋'}</span>
          <span>${isEditing ? '変更を保存' : '旅ノート（キュー）に追加'}</span>
        </button>
      </form>

      <div class="section-heading">
        <h2>保存済みキュー一覧</h2>
        <span>全 ${state.queue.length} 件（未処理 ${pendingTotal} 件）</span>
      </div>

      <div class="quick-chips">${filterChipsHtml}</div>

      <section class="queue-list" aria-label="旅ノート一覧">
        ${queueListHtml}
      </section>
    </div>
  `;
}

/* =========================================================
   RENDER: SCREEN 4 — DATA MANAGEMENT (JSON I/O)
   ========================================================= */
function renderDataScreen() {
  const { total, cleared } = getOverallProgress();
  const pendingCount = getPendingQueueItems().length;
  const feedbackHtml = state.importFeedback
    ? `
      <div class="alert-box ${state.importFeedback.type === 'error' ? 'alert-error' : 'alert-success'}" role="alert">
        ${escapeHtml(state.importFeedback.message)}
      </div>
    `
    : '';

  return `
    <div class="section-stack">
      <section class="card">
        <div class="section-heading" style="margin:0;">
          <h2>ゼロサーバー学習ループ</h2>
          <span>schema_version 1.0</span>
        </div>
        <div class="flow-steps">
          <div class="flow-step">
            <span class="flow-step-icon">📝</span>
            旅先で記録＆<br />queue.json出力
          </div>
          <div class="flow-step">
            <span class="flow-step-icon">⚡</span>
            帰国後Colabで<br />カード生成
          </div>
          <div class="flow-step">
            <span class="flow-step-icon">📖</span>
            PWAへ取込＆<br />オフライン学習
          </div>
        </div>
      </section>

      <section class="card section-stack">
        <div class="section-heading" style="margin:0;">
          <h2>1. 未処理キューをエクスポート</h2>
          <span>未処理 ${pendingCount} 件</span>
        </div>
        <p style="margin:0; font-size:0.84rem; color:var(--text-muted);">
          端末内の未処理（<code>pending</code>）項目を <code>data/queue.json</code> 互換形式でダウンロードします。
        </p>
        <button
          type="button"
          class="btn btn-navy btn-block"
          data-action="export-queue"
          ${pendingCount === 0 ? 'disabled' : ''}
        >
          <span>⬇️</span>
          <span>queue.json をダウンロード（${pendingCount}件）</span>
        </button>
        <button
          type="button"
          class="btn btn-outline btn-sm btn-block"
          data-action="mark-all-processed"
          ${pendingCount === 0 ? 'disabled' : ''}
        >
          <span>✓</span>
          <span>Colab出力後：未処理 ${pendingCount}件をまとめて「処理済」にする</span>
        </button>
      </section>

      <section class="card section-stack">
        <div class="section-heading" style="margin:0;">
          <h2>2. レッスンカードをインポート</h2>
          <span>現在 ${state.cards.length} 枚</span>
        </div>
        <p style="margin:0; font-size:0.84rem; color:var(--text-muted);">
          Colabで生成した <code>lesson_cards.json</code> を取り込みます。既定の「追記マージ」なら既存カードを消さずに新しいカードだけ追加・更新できます。
        </p>

        <div class="form-group">
          <span class="form-label">読み込み方式</span>
          <div class="import-mode-group">
            <button
              type="button"
              class="segment-btn ${state.importMode === 'merge' ? 'active' : ''}"
              data-action="set-import-mode"
              data-import-mode="merge"
            >
              ➕ 追記マージ（推奨）
            </button>
            <button
              type="button"
              class="segment-btn ${state.importMode === 'replace' ? 'active' : ''}"
              data-action="set-import-mode"
              data-import-mode="replace"
            >
              ♻️ すべて上書き
            </button>
          </div>
        </div>

        <label class="file-dropzone" for="import-cards-input">
          <span style="font-size:1.7rem;" aria-hidden="true">📂</span>
          <strong>lesson_cards.json を選択して読み込む</strong>
          <span>${state.importMode === 'merge' ? '既存カードを保持しつつ新規追加・同一ID更新します' : '現在のカードをすべて新しいJSONで置き換えます'}</span>
        </label>
        <input
          id="import-cards-input"
          type="file"
          accept=".json,application/json"
          class="hidden"
        />
        ${feedbackHtml}
      </section>

      <section class="card section-stack">
        <div class="section-heading" style="margin:0;">
          <h2>端末データ・オフライン状態</h2>
          <span>LocalStorage</span>
        </div>
        <ul class="info-list">
          <li>
            <span>通信状態</span>
            <strong>${navigator.onLine ? '🟢 オンライン' : '🟠 オフライン（ローカル動作中）'}</strong>
          </li>
          <li>
            <span>読み込み元</span>
            <strong>${state.meta.cardsSource === 'imported' ? 'インポート済みJSON' : '初期サンプル（data/）'}</strong>
          </li>
          <li>
            <span>学習進捗</span>
            <strong>${cleared} / ${total} カードクリア</strong>
          </li>
          <li>
            <span>最終更新</span>
            <strong>${escapeHtml(state.meta.updatedAt ? formatDateJa(state.meta.updatedAt) : '—')}</strong>
          </li>
        </ul>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
          <button type="button" class="btn btn-outline btn-sm" data-action="reload-sample">
            サンプル再読込
          </button>
          <button type="button" class="btn btn-danger-outline btn-sm" data-action="reset-progress">
            進捗をリセット
          </button>
        </div>
      </section>
    </div>
  `;
}

/* =========================================================
   MAIN RENDER & EVENTS
   ========================================================= */
function render() {
  updateHeaderAndChrome();

  let html = '';
  switch (state.activeTab) {
    case 'home':
      html = renderHomeScreen();
      break;
    case 'lesson':
      html = renderLessonScreen();
      break;
    case 'notes':
      html = renderNotesScreen();
      break;
    case 'data':
      html = renderDataScreen();
      break;
    default:
      html = renderHomeScreen();
  }

  els.main.innerHTML = html;
}

function syncSpeakingButtons() {
  const buttons = els.main.querySelectorAll('[data-speak-key]');
  buttons.forEach((btn) => {
    btn.classList.toggle('is-speaking', btn.dataset.speakKey === state.speakingKey);
  });
}

function handleSpeakAction(button) {
  const key = button.dataset.speakKey;
  const text = button.dataset.text;
  const rate = Number(button.dataset.rate) || 1.0;

  if (state.speakingKey === key) {
    stopSpeaking();
    state.speakingKey = null;
    syncSpeakingButtons();
    return;
  }

  state.speakingKey = key;
  syncSpeakingButtons();

  const started = speakEnglish(text, {
    rate,
    onEnd: () => {
      if (state.speakingKey === key) {
        state.speakingKey = null;
        syncSpeakingButtons();
      }
    },
    onError: () => {
      if (state.speakingKey === key) {
        state.speakingKey = null;
        syncSpeakingButtons();
      }
      showToast('音声を再生できませんでした。端末の音量設定をご確認ください。', 'error');
    },
  });

  if (!started) {
    state.speakingKey = null;
    syncSpeakingButtons();
  }
}

async function handleImportFile(file) {
  if (!file) return;
  try {
    const text = await file.text();
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (parseErr) {
      state.importFeedback = {
        type: 'error',
        message: `JSONの構文エラーです：${parseErr.message}`,
      };
      showToast('JSONの読み込みに失敗しました', 'error');
      render();
      return;
    }

    const validated = validateLessonCardsPayload(parsed);
    if (!validated.ok) {
      state.importFeedback = {
        type: 'error',
        message: `データ検証エラー：${validated.error}`,
      };
      showToast('不正なレッスンデータです', 'error');
      render();
      return;
    }

    const schemaVersion =
      !Array.isArray(parsed) && parsed?.schema_version ? String(parsed.schema_version) : '1.0';

    if (state.importMode === 'merge') {
      const merged = mergeLessonCards(state.cards, validated.cards);
      state.cards = merged.cards;
      state.meta = saveCards(state.cards, 'imported', schemaVersion);
      state.importFeedback = {
        type: 'success',
        message: `✅ ${file.name} を追記マージしました（新規 ${merged.added}枚・更新 ${merged.updated}枚 / 合計 ${state.cards.length}枚）。`,
      };
      showToast(`新規 ${merged.added}枚・更新 ${merged.updated}枚を取り込みました`, 'success');
    } else {
      state.cards = validated.cards;
      state.meta = saveCards(state.cards, 'imported', schemaVersion);
      state.quizAnswers = {};
      state.quizChoiceOrders = {};
      state.currentCardIndex = 0;
      const firstStageWithCards = STAGES.find((s) => getStageCards(s.id).length > 0);
      if (firstStageWithCards) {
        state.currentStageId = firstStageWithCards.id;
      }
      const coveredStages = new Set(state.cards.map((c) => c.stage_id)).size;
      state.importFeedback = {
        type: 'success',
        message: `✅ ${file.name} で上書き読み込みしました（${state.cards.length}枚 / ${coveredStages}ステージ）。`,
      };
      showToast(`${state.cards.length}枚のレッスンカードで上書きしました`, 'success');
    }

    state.lessonMode = 'stage';
    render();
  } catch (err) {
    state.importFeedback = {
      type: 'error',
      message: `ファイルの読み込みに失敗しました：${err.message}`,
    };
    showToast('ファイルの読み込みに失敗しました', 'error');
    render();
  }
}

function resetNoteForm() {
  state.editingEntryId = null;
  state.noteForm.raw_text = '';
  state.noteForm.user_memo = '';
  state.noteForm.location_tag = '';
}

function attachEvents() {
  els.tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      switchTab(btn.dataset.tab);
    });
  });

  els.main.addEventListener('click', async (event) => {
    const target = event.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;

    switch (action) {
      case 'open-stage': {
        openStageLesson(Number(target.dataset.stageId));
        break;
      }

      case 'resume-lesson': {
        if (state.cards.length === 0) {
          switchTab('data');
        } else {
          openStageLesson(Number(target.dataset.stageId), Number(target.dataset.cardIndex));
        }
        break;
      }

      case 'start-review': {
        startReviewMode();
        break;
      }

      case 'exit-review': {
        state.lessonMode = 'stage';
        state.safetyOpen = false;
        render();
        break;
      }

      case 'go-tab': {
        switchTab(target.dataset.tab);
        break;
      }

      case 'jump-card': {
        stopSpeaking();
        state.speakingKey = null;
        if (state.lessonMode === 'review') {
          state.reviewIndex = Number(target.dataset.index);
        } else {
          state.currentCardIndex = Number(target.dataset.index);
        }
        state.safetyOpen = false;
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        break;
      }

      case 'prev-card': {
        if (state.lessonMode === 'review') {
          if (state.reviewIndex > 0) {
            stopSpeaking();
            state.speakingKey = null;
            state.reviewIndex -= 1;
            state.safetyOpen = false;
            render();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        } else if (state.currentCardIndex > 0) {
          stopSpeaking();
          state.speakingKey = null;
          state.currentCardIndex -= 1;
          state.safetyOpen = false;
          render();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        break;
      }

      case 'next-card': {
        if (state.lessonMode === 'review') {
          if (state.reviewIndex < state.reviewCardIds.length - 1) {
            stopSpeaking();
            state.speakingKey = null;
            state.reviewIndex += 1;
            state.safetyOpen = false;
            render();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        } else {
          const stageCards = getStageCards(state.currentStageId);
          if (state.currentCardIndex < stageCards.length - 1) {
            stopSpeaking();
            state.speakingKey = null;
            state.currentCardIndex += 1;
            state.safetyOpen = false;
            render();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        }
        break;
      }

      case 'speak': {
        handleSpeakAction(target);
        break;
      }

      case 'toggle-safety': {
        state.safetyOpen = !state.safetyOpen;
        render();
        break;
      }

      case 'switch-safety-tab': {
        state.safetyTab = target.dataset.safetyTab;
        render();
        break;
      }

      case 'answer-quiz': {
        const cardId = target.dataset.cardId;
        const choiceIndex = Number(target.dataset.choiceIndex);
        const card = state.cards.find((c) => c.card_id === cardId);
        if (!card) return;

        state.quizAnswers[cardId] = choiceIndex;
        if (choiceIndex === card.quiz.answer_index) {
          state.clearedIds.add(cardId);
          saveClearedIds(state.clearedIds);
          showToast('正解！カードをクリアしました 🎉', 'success');
        }
        render();
        break;
      }

      case 'retry-quiz': {
        const cardId = target.dataset.cardId;
        delete state.quizAnswers[cardId];
        state.quizChoiceOrders[cardId] = createShuffledIndices(3);
        render();
        break;
      }

      case 'toggle-clear': {
        const cardId = target.dataset.cardId;
        if (state.clearedIds.has(cardId)) {
          state.clearedIds.delete(cardId);
          showToast('クリア済を解除しました');
        } else {
          state.clearedIds.add(cardId);
          showToast('クリア済にしました ✓', 'success');
        }
        saveClearedIds(state.clearedIds);
        render();
        break;
      }

      case 'set-source-type': {
        state.noteForm.source_type = target.dataset.sourceType;
        render();
        break;
      }

      case 'paste-clipboard': {
        if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
          showToast('このブラウザでは自動貼付非対応のため、入力欄を長押ししてペーストしてください', 'error');
          return;
        }
        try {
          const clipText = await navigator.clipboard.readText();
          if (!clipText.trim()) {
            showToast('クリップボードにテキストが見つかりませんでした', 'error');
            return;
          }
          state.noteForm.raw_text = clipText.trim();
          showToast('クリップボードから貼り付けました 📋', 'success');
          render();
        } catch {
          showToast('貼付権限が許可されませんでした。入力欄を長押ししてペーストしてください', 'error');
        }
        break;
      }

      case 'fill-ocr-dummy': {
        const sample = OCR_DUMMY_SAMPLES[state.ocrDummyCursor % OCR_DUMMY_SAMPLES.length];
        state.ocrDummyCursor += 1;
        state.noteForm.stage_id = sample.stage_id;
        state.noteForm.raw_text = sample.raw_text;
        state.noteForm.user_memo = sample.user_memo;
        state.noteForm.location_tag = sample.location_tag;
        showToast('OCRダミーテキストを入力しました');
        render();
        break;
      }

      case 'pick-location': {
        state.noteForm.location_tag = target.dataset.location;
        render();
        break;
      }

      case 'filter-notes': {
        state.noteFilterStage = target.dataset.stage;
        render();
        break;
      }

      case 'edit-note': {
        const entryId = target.dataset.entryId;
        const item = state.queue.find((q) => q.entry_id === entryId);
        if (!item) return;
        state.editingEntryId = item.entry_id;
        state.noteForm = {
          source_type: item.source_type,
          stage_id: item.stage_id,
          raw_text: item.raw_text,
          user_memo: item.user_memo,
          location_tag: item.location_tag,
        };
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        break;
      }

      case 'cancel-edit-note': {
        resetNoteForm();
        render();
        break;
      }

      case 'toggle-note-status': {
        const entryId = target.dataset.entryId;
        const item = state.queue.find((q) => q.entry_id === entryId);
        if (!item) return;
        item.status = item.status === 'processed' ? 'pending' : 'processed';
        saveQueue(state.queue);
        showToast(
          item.status === 'processed'
            ? '「処理済」にしました（queue.json出力対象外）'
            : '「未処理」に戻しました（queue.json出力対象）'
        );
        render();
        break;
      }

      case 'delete-note': {
        const entryId = target.dataset.entryId;
        state.queue = state.queue.filter((item) => item.entry_id !== entryId);
        if (state.editingEntryId === entryId) {
          resetNoteForm();
        }
        saveQueue(state.queue);
        showToast('旅ノートを削除しました');
        render();
        break;
      }

      case 'export-queue': {
        const payload = buildQueueExportPayload(state.queue);
        downloadJsonFile('queue.json', payload);
        showToast(`queue.json をダウンロードしました（${payload.items.length}件）`, 'success');
        break;
      }

      case 'mark-all-processed': {
        const pending = getPendingQueueItems();
        if (pending.length === 0) return;
        const confirmed = window.confirm(
          `未処理の旅ノート ${pending.length} 件をすべて「処理済（processed）」に変更しますか？（ノート自体は履歴として残ります）`
        );
        if (!confirmed) return;
        state.queue = state.queue.map((item) => ({ ...item, status: 'processed' }));
        saveQueue(state.queue);
        showToast(`${pending.length} 件を「処理済」にしました ✓`, 'success');
        render();
        break;
      }

      case 'set-import-mode': {
        state.importMode = target.dataset.importMode === 'replace' ? 'replace' : 'merge';
        render();
        break;
      }

      case 'reload-sample': {
        const confirmed = window.confirm(
          'data/lesson_cards.json と data/queue.json の初期サンプルを再読み込みして上書きしますか？'
        );
        if (!confirmed) return;
        try {
          const reloaded = await reloadSampleData();
          state.cards = reloaded.cards;
          state.queue = reloaded.queue;
          state.meta = reloaded.meta;
          state.lessonMode = 'stage';
          state.quizAnswers = {};
          state.quizChoiceOrders = {};
          state.currentCardIndex = 0;
          resetNoteForm();
          const firstWithCards = STAGES.find((s) => getStageCards(s.id).length > 0);
          if (firstWithCards) state.currentStageId = firstWithCards.id;
          state.importFeedback = {
            type: 'success',
            message: `サンプルデータを再読み込みしました（カード${state.cards.length}枚・旅ノート${state.queue.length}件）。`,
          };
          showToast('サンプルデータを再読み込みしました', 'success');
          render();
        } catch (err) {
          showToast(`再読み込みに失敗しました：${err.message}`, 'error');
        }
        break;
      }

      case 'reset-progress': {
        const confirmed = window.confirm('すべてのカードクリア進捗をリセットしますか？');
        if (!confirmed) return;
        state.clearedIds.clear();
        state.quizAnswers = {};
        state.quizChoiceOrders = {};
        state.lessonMode = 'stage';
        saveClearedIds(state.clearedIds);
        showToast('学習進捗をリセットしました');
        render();
        break;
      }

      default:
        break;
    }
  });

  els.main.addEventListener('change', (event) => {
    const target = event.target;
    if (target.id === 'lesson-stage-select') {
      openStageLesson(Number(target.value));
      return;
    }
    if (target.id === 'note-stage') {
      state.noteForm.stage_id = Number(target.value);
      return;
    }
    if (target.id === 'import-cards-input') {
      const file = target.files?.[0];
      handleImportFile(file);
      target.value = '';
    }
  });

  els.main.addEventListener('input', (event) => {
    const target = event.target;
    if (target.id === 'note-raw-text') {
      state.noteForm.raw_text = target.value;
    } else if (target.id === 'note-user-memo') {
      state.noteForm.user_memo = target.value;
    } else if (target.id === 'note-location') {
      state.noteForm.location_tag = target.value;
    }
  });

  els.main.addEventListener('submit', (event) => {
    if (event.target.id !== 'note-form') return;
    event.preventDefault();

    const rawText = state.noteForm.raw_text.trim();
    const userMemo = state.noteForm.user_memo.trim();
    const locationTag = state.noteForm.location_tag.trim();

    if (!rawText && !userMemo) {
      showToast('テキストまたは状況メモのどちらかを入力してください', 'error');
      return;
    }

    if (state.editingEntryId) {
      const editingId = state.editingEntryId;
      state.queue = state.queue.map((item) =>
        item.entry_id === editingId
          ? {
              ...item,
              stage_id: Number(state.noteForm.stage_id) || 1,
              source_type: state.noteForm.source_type,
              raw_text: rawText || userMemo,
              user_memo: userMemo || rawText,
              location_tag: locationTag,
            }
          : item
      );
      saveQueue(state.queue);
      resetNoteForm();
      showToast(`旅ノートを更新しました（${editingId}）`, 'success');
      render();
      return;
    }

    const now = new Date();
    const newItem = {
      entry_id: generateEntryId(state.queue, now),
      created_at: formatLocalIsoTimestamp(now),
      stage_id: Number(state.noteForm.stage_id) || 1,
      source_type: state.noteForm.source_type,
      raw_text: rawText || userMemo,
      user_memo: userMemo || rawText,
      location_tag: locationTag,
      status: 'pending',
    };

    state.queue = [newItem, ...state.queue];
    saveQueue(state.queue);

    resetNoteForm();
    state.noteFilterStage = 'all';

    showToast(`マイ旅ノートに追加しました（${newItem.entry_id}）`, 'success');
    render();
  });

  window.addEventListener('online', () => {
    updateOnlineIndicator();
    if (state.activeTab === 'data' || state.activeTab === 'notes') render();
  });

  window.addEventListener('offline', () => {
    updateOnlineIndicator();
    if (state.activeTab === 'data' || state.activeTab === 'notes') render();
  });
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Ignore registration errors on unsupported origins (e.g. file://)
      });
    });
  }
}

async function init() {
  updateOnlineIndicator();
  attachEvents();
  registerServiceWorker();

  try {
    const initial = await loadInitialData();
    state.cards = initial.cards;
    state.queue = initial.queue;
    state.clearedIds = initial.clearedIds;
    state.meta = initial.meta;

    const firstWithCards = STAGES.find((s) => getStageCards(s.id).length > 0);
    if (firstWithCards) {
      state.currentStageId = firstWithCards.id;
    }

    render();
  } catch (err) {
    els.main.innerHTML = `
      <div class="card section-stack">
        <div class="alert-box alert-error">
          初期データの読み込みに失敗しました：${escapeHtml(err.message)}<br />
          ローカルHTTPサーバー（例: <code>python3 -m http.server 8000</code>）経由で開いてください。
        </div>
      </div>
    `;
  }
}

init();
