#!/usr/bin/env python3
"""Generate Travel English PWA lesson_cards.json (schema_version 1.0) from queue.json.

Usage (local dry-run without API calls):
    python3 colab/generate_lesson_cards.py --queue data/queue.json --dry-run

Usage (generate and merge into existing lesson_cards.json with Gemini API):
    export GEMINI_API_KEY="your-api-key"
    python3 colab/generate_lesson_cards.py \\
      --queue data/queue.json \\
      --existing data/lesson_cards.json \\
      --out lesson_cards_generated.json
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

JST = timezone(timedelta(hours=9))

STAGE_LABELS = {
    1: "空港・入国 (Airport & Immigration)",
    2: "移動・交通 (Transit & Directions)",
    3: "ホテル (Hotel & Stay)",
    4: "食事・カフェ (Food & Cafe)",
    5: "買い物・会計 (Shopping & Payment)",
    6: "ツアー・アクティビティ (Tours & Activities)",
    7: "トラブル・緊急 (Help & Emergency)",
    8: "日常会話・スモールトーク (Small Talk)",
}


def now_jst_iso() -> str:
    return datetime.now(JST).replace(microsecond=0).isoformat()


def next_card_id(existing_cards: list[dict[str, Any]], now: datetime | None = None) -> str:
    dt = now or datetime.now(JST)
    prefix = f"card_{dt.strftime('%Y%m%d')}_"
    max_seq = 0
    for card in existing_cards:
        cid = str(card.get("card_id", ""))
        if cid.startswith(prefix):
            tail = cid[len(prefix) :]
            if tail.isdigit():
                max_seq = max(max_seq, int(tail))
    return f"{prefix}{max_seq + 1:03d}"


def build_prompt(entry: dict[str, Any]) -> str:
    stage_id = int(entry.get("stage_id", 1))
    stage_name = STAGE_LABELS.get(stage_id, f"Stage {stage_id}")
    return f"""あなたは日本人旅行者向けのやさしい英会話教材デザイナーです。
以下の「旅先メモ」をもとに、スマホ1画面でテンポよく学べる英会話レッスンカードを1件だけJSONで生成してください。

## 旅先メモ（入力）
- stage_id: {stage_id} ({stage_name})
- source_type: {entry.get("source_type", "memo")}
- location_tag: {entry.get("location_tag", "")}
- raw_text: {entry.get("raw_text", "")}
- user_memo: {entry.get("user_memo", "")}

## 生成ルール
1. 実際の海外旅行でとっさに口から出せる、短く自然な英語フレーズ（phrase_en）にする。
2. katakana_hint は読みやすく区切ったカタカナ発音ヒントにする。
3. simple_ja は簡潔で自然な日本語訳にする。
4. emergency_words は単語だけでも通じる超短縮サバイバル表現（文字列1本、例: "Return? What time?"）にする。
5. safety_reaction は聞き取れなかった・詰まったときの「お守りリアクション」英語（phrase_en）と日本語の安心コツ（tip_ja）にする。
6. quiz は実践的な日本語の問題文（question_ja）、英語の3択（choices: 必ず3要素）、正解インデックス（answer_index: 0, 1, 2 のいずれか）、日本語の解説（explanation_ja）にする。
7. small_talk_branch は会話が少し弾んだときの相手の英語（partner_en）、返答ヒント英語（reply_hint_en）、その日本語訳（reply_hint_ja）にする。
8. 画像生成は行わない。出力JSONは以下のキーのみを含む単一JSONオブジェクトとする。

## 出力JSONスキーマ（厳守）
{{
  "phrase_en": "string",
  "katakana_hint": "string",
  "simple_ja": "string",
  "emergency_words": "string",
  "safety_reaction": {{
    "phrase_en": "string",
    "tip_ja": "string"
  }},
  "quiz": {{
    "question_ja": "string",
    "choices": ["string", "string", "string"],
    "answer_index": 0,
    "explanation_ja": "string"
  }},
  "small_talk_branch": {{
    "partner_en": "string",
    "reply_hint_en": "string",
    "reply_hint_ja": "string"
  }}
}}
"""


def validate_card(card: dict[str, Any]) -> None:
    required_str = ["card_id", "phrase_en", "katakana_hint", "simple_ja", "emergency_words"]
    for key in required_str:
        val = card.get(key)
        if not isinstance(val, str) or not val.strip():
            raise ValueError(f"Missing or empty string field: {key}")

    stage_id = card.get("stage_id")
    if not isinstance(stage_id, int) or not (1 <= stage_id <= 8):
        raise ValueError(f"stage_id must be integer 1..8, got: {stage_id!r}")

    sr = card.get("safety_reaction")
    if not isinstance(sr, dict) or not str(sr.get("phrase_en", "")).strip() or not str(sr.get("tip_ja", "")).strip():
        raise ValueError("safety_reaction must contain non-empty phrase_en and tip_ja")

    quiz = card.get("quiz")
    if not isinstance(quiz, dict):
        raise ValueError("quiz must be an object")
    choices = quiz.get("choices")
    if not isinstance(choices, list) or len(choices) != 3 or any(not isinstance(c, str) or not c.strip() for c in choices):
        raise ValueError("quiz.choices must be a list of 3 non-empty strings")
    answer_index = quiz.get("answer_index")
    if not isinstance(answer_index, int) or answer_index not in (0, 1, 2):
        raise ValueError(f"quiz.answer_index must be 0, 1, or 2, got: {answer_index!r}")
    if not str(quiz.get("question_ja", "")).strip() or not str(quiz.get("explanation_ja", "")).strip():
        raise ValueError("quiz.question_ja and quiz.explanation_ja must be non-empty strings")

    stb = card.get("small_talk_branch")
    if (
        not isinstance(stb, dict)
        or not str(stb.get("partner_en", "")).strip()
        or not str(stb.get("reply_hint_en", "")).strip()
        or not str(stb.get("reply_hint_ja", "")).strip()
    ):
        raise ValueError("small_talk_branch must contain partner_en, reply_hint_en, reply_hint_ja")

    if card.get("image_prompt") is not None and not isinstance(card.get("image_prompt"), str):
        raise ValueError("image_prompt must be null or string")
    if card.get("image_url") is not None and not isinstance(card.get("image_url"), str):
        raise ValueError("image_url must be null or string")


def generate_card_with_gemini(
    entry: dict[str, Any],
    card_id: str,
    model_name: str,
    api_key: str,
) -> dict[str, Any]:
    try:
        from google import genai
        from google.genai import types
    except ImportError as exc:
        raise RuntimeError(
            "google-genai package is not installed. Run `pip install -U google-genai` in Colab or your environment."
        ) from exc

    client = genai.Client(api_key=api_key)
    response = client.models.generate_content(
        model=model_name,
        contents=build_prompt(entry),
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            temperature=0.4,
        ),
    )

    raw_text = (response.text or "").strip()
    generated = json.loads(raw_text)

    card = {
        "card_id": card_id,
        "entry_id": entry.get("entry_id"),
        "stage_id": int(entry.get("stage_id", 1)),
        "created_at": now_jst_iso(),
        "phrase_en": str(generated["phrase_en"]).strip(),
        "katakana_hint": str(generated["katakana_hint"]).strip(),
        "simple_ja": str(generated["simple_ja"]).strip(),
        "emergency_words": str(generated["emergency_words"]).strip(),
        "safety_reaction": {
            "phrase_en": str(generated["safety_reaction"]["phrase_en"]).strip(),
            "tip_ja": str(generated["safety_reaction"]["tip_ja"]).strip(),
        },
        "quiz": {
            "question_ja": str(generated["quiz"]["question_ja"]).strip(),
            "choices": [str(c).strip() for c in generated["quiz"]["choices"]],
            "answer_index": int(generated["quiz"]["answer_index"]),
            "explanation_ja": str(generated["quiz"]["explanation_ja"]).strip(),
        },
        "small_talk_branch": {
            "partner_en": str(generated["small_talk_branch"]["partner_en"]).strip(),
            "reply_hint_en": str(generated["small_talk_branch"]["reply_hint_en"]).strip(),
            "reply_hint_ja": str(generated["small_talk_branch"]["reply_hint_ja"]).strip(),
        },
        "image_prompt": None,
        "image_url": None,
    }
    validate_card(card)
    return card


def load_queue_items(queue_path: Path) -> list[dict[str, Any]]:
    payload = json.loads(queue_path.read_text(encoding="utf-8"))
    items = payload if isinstance(payload, list) else payload.get("items", [])
    if not isinstance(items, list):
        raise ValueError("queue.json must contain an 'items' list")
    return [item for item in items if isinstance(item, dict) and item.get("status", "pending") != "processed"]


def load_existing_cards(existing_path: Path | None) -> list[dict[str, Any]]:
    if not existing_path or not existing_path.exists():
        return []
    payload = json.loads(existing_path.read_text(encoding="utf-8"))
    cards = payload if isinstance(payload, list) else payload.get("cards", [])
    if not isinstance(cards, list):
        raise ValueError("Existing lesson_cards.json must contain a 'cards' list")
    for card in cards:
        validate_card(card)
    return cards


def main() -> int:
    parser = argparse.ArgumentParser(description="Convert queue.json into Travel English PWA lesson_cards.json")
    parser.add_argument("--queue", type=Path, default=Path("data/queue.json"), help="Input queue.json path")
    parser.add_argument("--existing", type=Path, default=None, help="Optional existing lesson_cards.json to merge into")
    parser.add_argument("--out", type=Path, default=Path("lesson_cards_generated.json"), help="Output lesson_cards.json path")
    parser.add_argument("--model", default=os.environ.get("GEMINI_MODEL", "gemini-2.5-flash"), help="Gemini model name")
    parser.add_argument("--skip-existing-entries", action="store_true", help="Skip queue entries whose entry_id already exists in --existing")
    parser.add_argument("--dry-run", action="store_true", help="Validate queue and preview prompts without calling Gemini API")
    args = parser.parse_args()

    pending_items = load_queue_items(args.queue)
    existing_cards = load_existing_cards(args.existing)
    existing_entry_ids = {c.get("entry_id") for c in existing_cards if c.get("entry_id")}

    target_items = [
        item
        for item in pending_items
        if not (args.skip_existing_entries and item.get("entry_id") in existing_entry_ids)
    ]

    print(f"未処理キュー: {len(pending_items)} 件 / 生成対象: {len(target_items)} 件 / 既存カード: {len(existing_cards)} 枚")

    if args.dry_run:
        preview_cards = list(existing_cards)
        for item in target_items:
            cid = next_card_id(preview_cards)
            preview_cards.append({"card_id": cid})
            print(f"\n--- [DRY-RUN] {item.get('entry_id')} -> {cid} (Stage {item.get('stage_id')}) ---")
            print(build_prompt(item))
        print("\n[DRY-RUN] 検証完了（API通信・ファイル書き込みは行っていません）")
        return 0

    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        print("エラー: 環境変数 GEMINI_API_KEY が設定されていません。", file=sys.stderr)
        return 1

    all_cards = list(existing_cards)
    created_count = 0

    for item in target_items:
        cid = next_card_id(all_cards)
        print(f"生成中: {item.get('entry_id')} -> {cid} (Stage {item.get('stage_id')}) ...")
        card = generate_card_with_gemini(item, cid, args.model, api_key)
        all_cards.append(card)
        created_count += 1

    output_payload = {
        "schema_version": "1.0",
        "cards": all_cards,
    }
    args.out.write_text(json.dumps(output_payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"完了: {created_count} 枚を新規生成し、合計 {len(all_cards)} 枚を {args.out} に保存しました。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
