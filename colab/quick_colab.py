"""Travel English PWA — 最短1セルで動く Google Colab テスト用スクリプト（Qwen2.5-3B-Instruct）

Google Colab（T4 GPU）のコードセルにそのまま貼り付けて実行できます。
本格運用（LoRA学習・Googleドライブ連携・ランタイム自動切断）は `colab/batch_generate.ipynb` を使用してください。
"""

# 1. ライブラリ導入とモデル読み込み（T4 GPUなら fp16 で約6GB VRAMに収まる）
# Colab のセル上で実行する際は先頭の # を外してください:
# !pip install -q transformers accelerate

import json
from datetime import datetime, timedelta, timezone

import torch
from google.colab import files
from transformers import AutoModelForCausalLM, AutoTokenizer

JST = timezone(timedelta(hours=9))
model_id = "Qwen/Qwen2.5-3B-Instruct"
tokenizer = AutoTokenizer.from_pretrained(model_id)
model = AutoModelForCausalLM.from_pretrained(
    model_id, torch_dtype=torch.float16, device_map="auto"
)

# 2. queue.json をアップロード
print("data/queue.json を選択してアップロードしてください")
uploaded = files.upload()
queue_filename = list(uploaded.keys())[0]
with open(queue_filename, "r", encoding="utf-8") as f:
    queue_data = json.load(f)

# 3. 未処理アイテムから lesson_cards.json を生成
cards = []
ymd = datetime.now(JST).strftime("%Y%m%d")

for idx, item in enumerate(queue_data.get("items", []), start=1):
    if item.get("status", "pending") != "pending":
        continue

    prompt = f"""あなたは初心者向け旅行英会話の先生です。以下のメモからJSONオブジェクトを1件だけ出力してください。説明文やコードブロックは不要です。
入力: {json.dumps(item, ensure_ascii=False)}

必ずこのJSON構造のみを出力:
{{
  "phrase_en": "短い旅行英語フレーズ",
  "katakana_hint": "カタカナ発音ヒント",
  "simple_ja": "シンプルな日本語訳",
  "emergency_words": "単語だけの短縮表現",
  "safety_reaction": {{"phrase_en": "聞き返すお守り英語", "tip_ja": "日本語の安心コツ"}},
  "quiz": {{"question_ja": "3択問題文", "choices": ["英語A", "英語B", "英語C"], "answer_index": 0, "explanation_ja": "日本語の解説"}},
  "small_talk_branch": {{"partner_en": "相手の英語", "reply_hint_en": "返答英語", "reply_hint_ja": "返答の日本語訳"}}
}}"""

    messages = [{"role": "user", "content": prompt}]
    text = tokenizer.apply_chat_template(
        messages, tokenize=False, add_generation_prompt=True
    )
    inputs = tokenizer([text], return_tensors="pt").to(model.device)

    for attempt in range(2):
        try:
            with torch.no_grad():
                out = model.generate(
                    **inputs, max_new_tokens=512, do_sample=True, temperature=0.3
                )
            res = tokenizer.decode(
                out[0][inputs.input_ids.shape[1] :], skip_special_tokens=True
            )
            start, end = res.find("{"), res.rfind("}") + 1
            gen = json.loads(res[start:end])

            # メタ情報と型を PWA スキーマ（schema_version 1.0）に合わせて確実に補完
            card = {
                "card_id": f"card_{ymd}_{idx:03d}",
                "entry_id": item.get("entry_id"),
                "stage_id": int(item.get("stage_id", 1)),
                "created_at": datetime.now(JST).replace(microsecond=0).isoformat(),
                "phrase_en": str(gen["phrase_en"]).strip(),
                "katakana_hint": str(gen["katakana_hint"]).strip(),
                "simple_ja": str(gen["simple_ja"]).strip(),
                "emergency_words": str(gen["emergency_words"]).strip(),
                "safety_reaction": {
                    "phrase_en": str(gen["safety_reaction"]["phrase_en"]).strip(),
                    "tip_ja": str(gen["safety_reaction"]["tip_ja"]).strip(),
                },
                "quiz": {
                    "question_ja": str(gen["quiz"]["question_ja"]).strip(),
                    "choices": [str(c).strip() for c in gen["quiz"]["choices"][:3]],
                    "answer_index": int(gen["quiz"]["answer_index"]),
                    "explanation_ja": str(gen["quiz"]["explanation_ja"]).strip(),
                },
                "small_talk_branch": {
                    "partner_en": str(gen["small_talk_branch"]["partner_en"]).strip(),
                    "reply_hint_en": str(
                        gen["small_talk_branch"]["reply_hint_en"]
                    ).strip(),
                    "reply_hint_ja": str(
                        gen["small_talk_branch"]["reply_hint_ja"]
                    ).strip(),
                },
                "image_prompt": None,
                "image_url": None,
            }
            assert len(card["quiz"]["choices"]) == 3 and card["quiz"][
                "answer_index"
            ] in (0, 1, 2)
            cards.append(card)
            print(f"[OK] {card['card_id']}: {card['phrase_en']}")
            break
        except Exception as e:
            print(f"[Retry {attempt + 1}] {item.get('entry_id')}: {e}")

# 4. lesson_cards.json を書き出してダウンロード
output_data = {"schema_version": "1.0", "cards": cards}
with open("lesson_cards.json", "w", encoding="utf-8") as f:
    json.dump(output_data, f, ensure_ascii=False, indent=2)

print(f"生成完了: {len(cards)}件")
files.download("lesson_cards.json")
