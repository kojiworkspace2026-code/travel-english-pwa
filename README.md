# Travel English PWA

常時稼働サーバー不要・オフライン完結・iPhone片手操作最優先の、自分専用旅行英会話PWAです。

- **公開PWA URL（GitHub Pages）**: https://kojiworkspace2026-code.github.io/travel-english-pwa/
- **Colab バッチ生成＆QLoRAノートブック**: https://colab.research.google.com/github/kojiworkspace2026-code/travel-english-pwa/blob/main/colab/batch_generate.ipynb

---

## 1. iPhone の Safari で「ホーム画面に追加」する手順

1. iPhone の **Safari** で公開URL（https://kojiworkspace2026-code.github.io/travel-english-pwa/）を開きます。
2. 画面下部の **共有ボタン（□に↑）** をタップします。
3. 下へスクロールして **「ホーム画面に追加」** をタップします。
4. アプリ名（`TravelEng`）とブルーのアイコンを確認し、右上の **「追加」** をタップします。
5. ホーム画面に追加された **TravelEng** アイコンから起動します（URLバーなしの全画面PWAとして動作します）。

> **更新を反映したいとき**: GitHub Pages へ新しいバージョンを反映したあと、iPhone のホーム画面アプリは一度タスク終了（下からスワイプで終了）して起動し直すと最新の Service Worker キャッシュへ切り替わります。

---

## 2. 機内モード（オフライン）での動作確認チェックリスト

出発前に、オンラインで一度全画面を開いたあと **iPhone を機内モード（Wi-FiもOFF）** にして以下を確認しておくと安心です。

- [ ] **画面表示**: ホーム画面アイコンから起動でき、上部に「オフライン」バッジが出て Stage 1〜8 の教室マップが表示されること
- [ ] **レッスン閲覧**: 任意のステージを開き、英語フレーズ・カタカナ発音ヒント・お守りアコーディオン・3択クイズ・日常雑談カードが表示＆回答できること
- [ ] **音声再生**: 「🔊 音声を聞く」「🐢 ゆっくり」ボタンで iPhone 本体のオフライン英語音声が再生されること（マナーモード解除・音量を確認）
- [ ] **メモ追加**: 「📝 マイ旅ノート」で新しいメモを追加し、アプリを一度閉じて開き直しても消えずに保存されていること

---

## 3. 帰国後の定期ルーチン（旅ノート → 教材カード化）

旅先で貯めたメモを、帰国後に自分のオリジナル教材カードへ変換する最短フローです。

1. **`queue.json` を書き出す**
   - PWA の **「📦 データ管理」** → **「旅先キューを書き出す」** から `queue.json` をダウンロードする。
2. **Google Colab で `lesson_cards.json` を生成する**
   - [batch_generate.ipynb](https://colab.research.google.com/github/kojiworkspace2026-code/travel-english-pwa/blob/main/colab/batch_generate.ipynb) を Colab（ランタイム：**T4 GPU**）で開く。
   - **初回**: セル 2 で `RUN_LORA_FINETUNE = True` にして `queue.json` と `colab/sample_train.jsonl`（40件）をアップロードして実行（学習済み LoRA アダプタが Google Drive へ保存される）。
   - **2回目以降**: セル 2 は既定値（`RUN_LORA_FINETUNE = False` / `LOAD_SAVED_LORA = True`）のまま `queue.json` のみアップロードして実行（学習スキップで高速生成）。
   - 生成された `lesson_cards.json` をダウンロードし、最後のセルで `runtime.unassign()` を実行してクレジットを節約する。
   - 詳細は [colab/README.md](colab/README.md) を参照。
3. **PWA へ取り込む**
   - PWA の **「📦 データ管理」** → **「教材カードを取り込む」** で取り込み方式を **「➕ 追記マージ」** にし、ダウンロードした `lesson_cards.json` を読み込む。
4. **キューを処理済み（`done`）にして重複生成を防ぐ**
   - 取り込みが確認できたら、**「旅先キューを書き出す」** カード内の **「✓ 一括で処理済(done)」**（履歴を残したい場合）または **「🗑️ キューをクリア」** を押しておく。

> **バックアップのすすめ**: 機種変更や Safari の履歴消去を行う前に、「📦 データ管理」下部の **「💾 全バックアップ」** で学習進捗・マイ旅ノート・教材カードをまるごと JSON 保存しておくと、いつでも **「📂 復元する」** から元に戻せます。

---

## ローカルでの起動方法（Mac）

```bash
cd /Users/koji/Projects/English-Learning-App
python3 -m http.server 8000
```

ブラウザで `http://localhost:8000/` を開きます。
