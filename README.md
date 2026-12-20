# Travel English PWA

常時稼働サーバー不要・オフライン対応・iPhone片手操作最優先の、自分専用旅行英会話PWAです。

## 主な画面（下部タブバー）
1. **ホーム（Stage 1〜8 教室マップ）**: 空港・移動・ホテル・食事・買い物・ツアー・トラブル・雑談の8ステージを進捗バー付きで管理
2. **レッスン・クイズ**: 英語フレーズ＋カタカナ発音ヒント＋日本語訳、Web Speech API 音声再生（通常 / ゆっくり）、折りたたみ式の緊急サバイバル単語＆お守りリアクション、3択クイズ、日常雑談分岐カード
3. **マイ旅ノート**: 旅先でのメモ・調べた英語・OCRテキスト貼付をオフライン保存（オンライン時はワンタップの「🌐 Google翻訳で確認」リンク付き）
4. **データ管理**: 未処理キューの `queue.json` エクスポートと、Colab生成済み `lesson_cards.json` のスキーマ検証付きインポート

---

## 1. ローカルでの起動方法（Mac）

```bash
cd /Users/koji/Projects/English-Learning-App
python3 -m http.server 8000
```

ブラウザで `http://localhost:8000/` を開きます。

> **注意**: iPhone実機で Service Worker（オフライン起動）と「ホーム画面に追加」のPWA機能をフル動作させるには **HTTPS配信** が必要です。次の GitHub Pages 公開を使うと無料で簡単にHTTPS化できます。

---

## 2. GitHub Pages で無料公開する手順

このリポジトリには自動公開用ワークフロー（`.github/workflows/deploy-pages.yml`）と `.nojekyll` を同梱しています。

1. GitHub で新しいリポジトリ（例: `travel-english-pwa`）を作成します（**Public** 推奨。Private リポジトリでの Pages は有料プランが必要です）。
2. ローカルで初回コミットして `main` ブランチへ push します：
   ```bash
   cd /Users/koji/Projects/English-Learning-App
   git init
   git branch -M main
   git add .
   git commit -m "Initial commit: Travel English PWA"
   git remote add origin https://github.com/<あなたのユーザー名>/travel-english-pwa.git
   git push -u origin main
   ```
3. GitHub リポジトリの **Settings → Pages** を開きます。
4. **Build and deployment → Source** を **GitHub Actions** に切り替えます。
5. 数十秒〜1分ほどで Actions タブのデプロイが完了し、`https://<あなたのユーザー名>.github.io/travel-english-pwa/` が発行されます。

---

## 3. iPhone（Safari）でPWAとしてホーム画面に追加する手順

1. iPhone の **Safari** で公開URL（`https://<ユーザー名>.github.io/travel-english-pwa/`）を開きます。
2. 画面下部の **共有ボタン（□に↑）** をタップします。
3. **「ホーム画面に追加」** を選び、名前を確認して **「追加」** をタップします。
4. ホーム画面の **TravelEng** アイコンから起動します（ブラウザのURLバーが消え、アプリ画面として全画面表示されます）。
5. **オフライン動作確認**:
   - 一度オンラインでアプリを開き、Stage 1〜8が表示されたことを確認します。
   - iPhone を **機内モード** にしてアプリを再起動し、レッスン閲覧・クイズ回答・マイ旅ノートへの追加ができることを確認します。

---

## 4. Google Colab で `queue.json` → `lesson_cards.json` を生成する手順

帰国後（または旅の合間）に、貯めた旅ノートから新しい教材カードを一括生成できます。

1. PWA の **「📦 データ管理」** → **「queue.json をダウンロード」** で未処理メモを書き出します。
2. Google Colab を開き、[colab/generate_lesson_cards.ipynb](colab/generate_lesson_cards.ipynb) をアップロード（またはGitHub連携で開く）します。
3. Colab 左メニューの **鍵アイコン（シークレット）** に `GEMINI_API_KEY` を登録し、「ノートブックからのアクセス」を ON にします。
4. 上から順にセルを実行し、`queue.json` をアップロードすると、スキーマ検証済みの `lesson_cards.json` が自動ダウンロードされます。
5. PWA の **「📦 データ管理」** → **「lesson_cards.json を選択して読み込む」** で取り込むと、即座にレッスン画面へ反映されます。

### MacローカルのCLIからテストする場合（ドライラン）
APIキーなしでもキュー検証とプロンプト確認ができます：

```bash
python3 colab/generate_lesson_cards.py --queue data/queue.json --existing data/lesson_cards.json --dry-run
```
