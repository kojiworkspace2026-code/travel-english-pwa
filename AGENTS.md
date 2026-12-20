# Project Rules: English Learning App

## 言語ルール
- 説明・計画・完了報告・UI文言はすべて日本語で行う。
- コードの識別子・コマンド・ファイルパス・エラー原文は英語のまま維持する。

## アプリ前提
- 自分専用PWA（常時稼働サーバーなし、静的配信＋ローカル保存）。
- 旅先は記録キュー（queue.json）の保存に専念し、帰国後にColabで生成した lesson_cards.json を取り込む。
- チャットUIにはせず、Stage 1〜8の教室風レッスン＋マイ旅ノート＋3択クイズで構成する。
- 画像生成は保留。image_prompt / image_url は null 許容のまま扱う。

## 参照データ
- 旅先キュー構造: data/queue.json
- 教材カード構造: data/lesson_cards.json
