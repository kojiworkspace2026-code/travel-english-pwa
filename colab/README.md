# Colab QLoRA 学習・教材カード生成手順（`batch_generate.ipynb`）

Google Colab の無料〜標準 GPU（T4 16GB）で `Qwen/Qwen2.5-3B-Instruct` を 4bit 量子化（QLoRA）学習し、学習済み LoRA アダプタを Google Drive（`/content/drive/MyDrive/travel-english-lora/`）へ保存・再利用して `queue.json` → `lesson_cards.json`（`schema_version: "1.0"`）を一括生成する手順です。

## ファイル一覧
- `sample_train.jsonl`: Stage 1〜8 × 各5件（計40件）の QLoRA 学習・検証用データセット（単語だけ・日本語だけ・看板OCR等の多様な旅先メモ収録）
- `batch_generate.ipynb`: T4 GPU 省メモリ QLoRA 学習＋Google Drive アダプタ保存／再読込対応のバッチ生成ノートブック
- `quick_colab.py`: 最短1セルで Colab 動作確認したいときのコピペ用スクリプト
- `generate_lesson_cards.ipynb` / `generate_lesson_cards.py`: Gemini API を直接使って変換したい場合の別ルート（任意）

---

## 初回（学習＋生成）と 2回目以降（生成のみ）の切り替え

ノートブック **セル 2** 先頭のフラグだけを切り替えます：

| 実行パターン | `RUN_LORA_FINETUNE` | `LOAD_SAVED_LORA` | `USE_GOOGLE_DRIVE` | アップロードするファイル |
| --- | --- | --- | --- | --- |
| **初回（学習＋生成）** | `True` | `True` | `True` | `queue.json` と `sample_train.jsonl` |
| **2回目以降（生成のみ）** | `False` | `True` | `True` | `queue.json` のみ |

---

## 最短実行手順（Colab → PWA取り込み）

1. **PWA から `queue.json` を書き出す**
   - ローカルの PWA（`http://localhost:8000/`）または公開URLで **「📦 データ管理」** → **「queue.json を書き出す」** を押す。
2. **Google Colab で `batch_generate.ipynb` を開く**
   - Colab に `colab/batch_generate.ipynb` をアップロード（または GitHub リンクから直接開く）。
   - メニューの **「ランタイム」→「ランタイムのタイプを変更」** で **T4 GPU** を選択して保存する。
3. **セル 1〜2 を実行する**
   - セル 1 で `transformers` / `bitsandbytes` / `peft` / `trl` 等を導入し GPU を確認。
   - セル 2 で上の表に合わせてフラグを設定して実行（Google Drive マウント許可 → ファイルアップロード）。
4. **セル 3〜6 を実行して `lesson_cards.json` を生成・ダウンロード**
   - **初回**は `sample_train.jsonl`（40件）で QLoRA 学習し、アダプタを `/content/drive/MyDrive/travel-english-lora/qwen25-3b-travel-v1` へ保存してからバッチ生成へ進む。
   - **2回目以降**は学習をスキップし、Google Drive の保存済み LoRA を読み込んで未処理キューだけ高速生成する。
   - セル 5 でスキーマ検証され、セル 6 で `lesson_cards.json` が自動ダウンロード（＋Drive バックアップ保存）される。
5. **セル 7 で GPU ランタイムを切断する（クレジット節約）**
   - ダウンロード完了を確認したら `AUTO_DISCONNECT_RUNTIME = True`（またはコメントアウト解除）で `runtime.unassign()` を実行する。
6. **PWA に取り込む**
   - `http://localhost:8000/`（または iPhone PWA）の **「📦 データ管理」** で **「➕ 追記マージ」** を選び、ダウンロードした `lesson_cards.json` を取り込む。

---

## ローカル検証コマンド（任意）
```bash
python3 -c '
import json
from pathlib import Path
from colab.generate_lesson_cards import validate_card

lines = [l for l in Path("colab/sample_train.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
for line in lines:
    obj = json.loads(line)
    validate_card(obj["output"])
print(f"OK: {len(lines)} lines validated")
'
```
