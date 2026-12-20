# Colab 教材カード生成手順（`batch_generate.ipynb`）

Google Colab の無料〜標準 GPU（T4 等）を使って、旅先で保存した `queue.json` から PWA 用の `lesson_cards.json`（`schema_version: "1.0"`）を一括生成する最短手順です。

## ファイル一覧
- `sample_train.jsonl`: Stage 1〜8 × 各2件（計16件）の LoRA 学習・検証用ミニデータセット
- `batch_generate.ipynb`: 軽量オープンモデル（既定：`Qwen/Qwen2.5-3B-Instruct` 4bit量子化）＋ LoRA 学習対応のバッチ生成ノートブック
- `quick_colab.py`: 最短1セルで Colab 動作確認したいときのコピペ用スクリプト
- `generate_lesson_cards.ipynb` / `generate_lesson_cards.py`: Gemini API を直接使って変換したい場合の別ルート（任意）

---

## 最短実行手順（Colab → PWA取り込み）

1. **PWA から `queue.json` を書き出す**
   - ローカルの PWA（`http://localhost:8000/`）または公開URLを開く。
   - 下部タブ **「📦 データ管理」** → **「queue.json を書き出す」** で未処理（`pending`）メモをダウンロードする。
2. **Google Colab にノートブックをアップロードする**
   - [Google Colab](https://colab.research.google.com/) を開き、「ファイル」→「ノートブックをアップロード」から `colab/batch_generate.ipynb` を選ぶ。
   - メニューの **「ランタイム」→「ランタイムのタイプを変更」** でハードウェアアクセラレータを **T4 GPU** にして保存する。
3. **セル 1〜2 を実行してファイルを読み込む**
   - セル 1 で必要ライブラリ（`transformers`, `bitsandbytes`, `peft`, `trl` 等）をインストールする。
   - セル 2 を実行し、手順 1 で書き出した `queue.json` をアップロードする（LoRA 学習も試す場合は `colab/sample_train.jsonl` も一緒に選択する）。
4. **セル 3 を実行してモデル準備（必要に応じて LoRA 学習）**
   - ベースモデル（`Qwen/Qwen2.5-3B-Instruct`）の読み込みと先頭1件の推論テストが走る。
   - `sample_train.jsonl` で出力スタイルを寄せたい場合は、セル 3-B の `RUN_LORA_FINETUNE = True` に変更して実行する（不要なら `False` のままでスキップ可）。
5. **セル 4〜6 を実行して `lesson_cards.json` を出力する**
   - セル 4 で未処理キューをループ生成し（失敗時は自動リトライ）、セル 5 でスキーマ検証を行う。
   - セル 6 を実行すると、検証済みの `lesson_cards.json` が自動でダウンロードされる。
6. **セル 7 で GPU ランタイムを切断する（クレジット節約）**
   - ダウンロード完了を確認したら、セル 7 のコメントアウトを外すか `AUTO_DISCONNECT_RUNTIME = True` にしてランタイムを切断する。
7. **PWA に取り込んで学習を始める**
   - `http://localhost:8000/`（または iPhone の PWA）で **「📦 データ管理」** を開く。
   - 「取り込み方式」を **「➕ 追記マージ」**（既存カードを消さず追加）または **「♻️ 上書き」** に選び、ダウンロードした `lesson_cards.json` を読み込む。
   - ホーム（教室マップ）とレッスン画面に新しいカードが即座に反映されます。

---

## ローカル検証コマンド（任意）
`sample_train.jsonl` を編集したあとは、以下で16件すべてのJSON構文・必須キーを事前チェックできます。

```bash
python3 -c '
import json
from pathlib import Path
from colab.generate_lesson_cards import validate_card

lines = [l for l in Path("colab/sample_train.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
for i, line in enumerate(lines, 1):
    obj = json.loads(line)
    assert "input" in obj and "output" in obj
    validate_card(obj["output"])
print(f"OK: {len(lines)} lines validated")
'
```
