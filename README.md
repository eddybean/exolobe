# Exolobe

[![Release](https://img.shields.io/github/v/release/eddybean/exolobe?sort=semver&display_name=tag)](https://github.com/eddybean/exolobe/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/eddybean/exolobe/total)](https://github.com/eddybean/exolobe/releases)
[![Homebrew](https://img.shields.io/badge/homebrew-eddybean%2Ftap%2Fexolobe-FBB040?logo=homebrew&logoColor=white)](https://github.com/eddybean/homebrew-tap)
[![Platform](https://img.shields.io/badge/platform-macOS%2014.2%2B%20%7C%20Windows%2010%2B-lightgrey)](#動作要件)
[![License](https://img.shields.io/badge/license-PolyForm%20Internal%20Use%20%2B%20addendum-blue)](LICENSE)
[![CI](https://github.com/eddybean/exolobe/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/eddybean/exolobe/actions/workflows/ci.yml)
[![Release build](https://github.com/eddybean/exolobe/actions/workflows/release.yml/badge.svg)](https://github.com/eddybean/exolobe/actions/workflows/release.yml)

Google Meet / Zoom などの Web 会議を Mac で録音し、**文字起こし・話者識別・要約までを
ローカルだけで**行うデスクトップアプリ。音声もテキストも外部には送信しません。

![録音一覧と詳細画面。左にフォルダで絞り込めるライブラリ、右に話者ごとの発言の帯・話者付きの文字起こし・議事録要約](docs/images/app-library.png)

<sub>画面はダミーデータによるものです。</sub>

## 名前の由来

**Exolobe**（エクソローブ）は、*exo-*（外の）と *lobe*（脳葉）を合わせた造語です。
会議で聞いたこと・話したことを、自分の頭の外にもう一つ増えた脳葉に預けておき、
あとから検索やチャットで引き出せる — 「ミーティングにおける脳の外部記憶装置」という
このアプリの役割をそのまま名前にしています。その脳葉は Mac の中にあり、外部には出ていきません。

## 主な機能

- **仮想オーディオデバイス不要の 2 トラック録音** — 相手（システム音声）と自分（マイク）を別々に録り、
  推論なしで「誰の発言か」を確定させる。手元の音声ファイルの取り込みにも対応
- **話者識別と声の記憶** — 相手側をさらに参加者ごとに分け、一度名前を付けた相手は声で覚えて
  次の録音から自動で名前を当てる
- **誤った文章を混ぜない文字起こし** — whisper.cpp に発話区間だけを渡し、無音や繰り返しから
  生まれる「ご視聴ありがとうございました」のような文を議事録に残さない。用語集で固有名詞の誤変換も減らす
- **議事録要約** — 概要・決定事項・ToDo・議論の流れをまとめる。録音中に取った時刻付きのメモも材料にする
- **意味検索とチャット** — 「予算の話をした会議」のような自然文で録音を探し、録音をまたいで
  ローカル LLM に問いかけられる。答えには根拠の録音が引用される
- **録り忘れを防ぐ** — 他のアプリがマイクを使い始めたら録音を促し、カレンダーの予定から
  タイトルと参加者を埋める。会議 URL 付きの予定に合わせた自動録音も選べる
- **録音中のアシスト（リサーチプレビュー、macOS 26 以降）** — 設定で有効にすると、録音中に 2 トラックのライブ字幕、
  「先週の〜の件」に当たる過去の録音の箇所、今の話題の見出しを出す。ここまでの要約と ToDo の候補は押したときだけ作り、
  メモに書くのは選んだものだけ。認識は macOS の SpeechAnalyzer、生成は Apple Intelligence で、字幕は保存しない

## 動作要件

| 項目 | 要件 |
| --- | --- |
| macOS | 14.2 以上（Core Audio Process Tap を使用） |
| CPU | Apple Silicon 推奨 |
| メモリ | 16GB 以上を推奨 |
| 空き容量 | 約 10GB（モデル用） |

Windows 版（対応中）は、Windows 10 バージョン 2004 以降 / x64 で動きます。GPU は Vulkan で使い（NVIDIA・AMD・Intel）、
GPU が無い機体では CPU で動きます。カレンダー連携・Apple Intelligence での要約・録音中のアシストは Windows にはありません。

## インストール方法

Homebrewもしくは手動インストールどちらかをお選びください。

### Homebrew(推奨)

```sh
brew install --cask eddybean/tap/exolobe
```

自前の tap（[eddybean/homebrew-tap](https://github.com/eddybean/homebrew-tap)）から入れます。
下の `xattr` の操作は自動で行うので不要です。

### 手動インストール

[Releases ページ](https://github.com/eddybean/exolobe/releases/latest) から最新の
`.dmg` をダウンロードし、`Exolobe.app` を「アプリケーション」フォルダへドラッグします。

配布版は Apple Developer 証明書による署名・公証をしていない（ad-hoc 署名）ため、
初回起動の前にターミナルで一度だけ次のコマンドを実行してください。

```sh
xattr -dr com.apple.quarantine "/Applications/Exolobe.app"
```

この手順は .dmg に同梱した「はじめにお読みください.txt」と、Release の説明文にも書いてあります。

### Windows

[Releases ページ](https://github.com/eddybean/exolobe/releases/latest) から `exolobe-<版>-x64.exe` を
ダウンロードして実行します。インストール先を選べ、スタートメニューに「Exolobe」が入ります。

コード署名をしていないため、初回の実行で SmartScreen の「Windows によって PC が保護されました」が出ます。
「詳細情報」を押し、「実行」を選んでください。アンインストールは、設定の「アプリ」から行えます。
モデル・設定・作業用のファイルは一緒に消えます。会議の録音は保存先に残ります。

### 更新

新しい版が出ると、画面上部の右端に「新しい版」の札が出ます。押すと設定の
「このアプリについて」に更新の手順が出ます（アプリが自分で更新を入れることはありません）。
Homebrew で入れた場合は `brew update && brew upgrade --cask exolobe`、.dmg で入れた場合は
Releases ページから新しい .dmg を取得してアプリを入れ替えてください。Windows は新しい .exe を実行すれば
上書きで更新されます。録音とモデルはそのまま残ります。

## 使い始める

配布されたアプリを使う場合、事前に用意するものはありません。初回起動時の画面で
保存先を選び、モデルの「ダウンロード」を押すだけです。

| モデル | 用途 | サイズ |
| --- | --- | --- |
| whisper large-v3-turbo (q5_0) | 文字起こし | 574MB |
| Silero VAD v5.1.2 (ggml) | 無音区間の除外 | 0.9MB |
| Gemma 4 E4B (QAT q4_0) | 要約 | 5.2GB |
| pyannote segmentation / 3D-Speaker | 話者分割（任意） | 約 35MB |
| whisper エンコーダ (Core ML) | 文字起こしの高速化（任意） | 1.2GB |
| Cohere Transcribe 2.0 / nano (Q8_0) | 文字起こしの別のエンジン（任意） | 2.3GB / 0.5GB |

ダウンロードは中断でき、次回は途中から再開します。チェックサムを検証するため、
壊れたモデルを掴むことはありません。**モデルが無くても録音は始められます**ので、
先に会議を録っておいて、後から詳細画面で文字起こしと要約を実行できます。

会議では自分も相手も大半の時間は喋っていません。無音をそのまま whisper に通すと、
学習データ（動画の字幕）由来の「ご視聴ありがとうございました」のような文が生成されて
議事録に混ざります。これを防ぐため、**Silero VAD で発話区間だけを whisper に渡します**。
0.9MB と極小なので既定で取得しますが、無くても文字起こしは従来どおり動きます。

### 文字起こしの高速化（Core ML）

任意の 1.2GB をダウンロードすると、whisper のエンコーダが GPU ではなく
Neural Engine で動きます。M4 / 16GB での実測（638 秒の日本語音声）は次のとおりです。

| | Metal のみ | Core ML |
| --- | --- | --- |
| 処理時間 | 41.2 秒（15.5 倍速） | **29.7 秒（21.5 倍速）** |
| エンコード 1 回 | 914ms | 459ms |
| ピークメモリ | 約 960MB | 約 953MB |

**メモリは増えません**し、文字起こしの内容も変わりません（句読点を除いた
文字列で 99.4% 一致）。初回だけ Neural Engine 向けのコンパイルに 20 秒ほど
余計にかかりますが、以降はキャッシュされます。

モデル本体より大きい 1.2GB を全員に強いるだけの差ではないので任意にしています。
**取得しなければ従来どおり Metal だけで動きます**（設定画面からいつでも削除できます）。

要約に Gemma 4 E4B を既定にしているのは **128K のコンテキスト**を持つためです。
1 時間規模の会議でも分割せず一度に読ませられるので、部分要約で文脈が切れて
決定事項を取りこぼすことがありません。既定のコンテキスト長は KV キャッシュの
メモリ消費を抑えるため 32K に設定していますが（設定画面で変更できます）、
1 時間の会議でも分割は起きません。日本語の扱いも強く、QAT 版なので q4 でも
品質の劣化が小さく済みます。要約は `node-llama-cpp` でアプリ内から直接動かすため、
Ollama のような常駐サーバーは不要です。

要約はモデルとコンテキストで約 7GB を一度に確保します。他のアプリで空きが
足りないときは、**モデルを読み込む前に要約を止めて失敗として記録します**。
音声・文字起こし・エンコードはそのまま残るので、アプリを閉じてから詳細画面の
「再実行」を押せば続きから処理できます。判定の厳しさは設定の「メモリ保護」で
「保守的 / 標準 / オフ」から選べます（既定は標準）。→ ADR-024

### 開発者向け

```bash
npm install
npm run setup   # macOS: whisper-cli を Homebrew で導入（開発時の近道）
npm run dev
```

モデルはアプリの初期設定画面からダウンロードできるので、`npm run setup` が
入れるのは `whisper-cli` と補助プログラムだけです（cmake があれば、Cohere の文字起こしに使う `crispasr` もビルドします）。Windows（対応中）では `npm run setup` は道具の有無を
確かめて知らせるだけで、何も入れません（Vulkan SDK があれば `whisper-cli` と `crispasr` はビルドします）。

## 音声キャプチャの方式

仮想オーディオデバイスは使いません。macOS 14.2 以降の **Core Audio Process Tap** で
システムの出力を複製して取得します。ScreenCaptureKit（画面収録 API）を使わない理由：

| | Core Audio Tap（採用） | ScreenCaptureKit |
| --- | --- | --- |
| 権限 | オーディオ録音のみ | 画面収録 |
| 収録インジケータ | 出ない | 紫のインジケータが常時点灯 |
| 音量の影響 | 受けない（プリミキサー） | システム音量に追従 |
| 映像処理 | 無し | あり |

初回の録音時に「マイク」と「オーディオ録音」の許可を求められます。

## 保存されるもの

保存先は設定画面で選びます（あとから変更できます）。保存先ルートの直下に
各録音のディレクトリが並び、一覧とフォルダの情報は JSON 1 ファイルずつで持ちます。

```
<保存先>/
├── index.json                      # 一覧用のキャッシュ
├── folders.json                    # フォルダの定義（id / 名前 / 親子関係）
├── voiceprints.json                # 覚えた声（次の録音で話者名を自動で当てる）
├── 2026-09-06_1430-3f9c2a71/       # 1 録音 = 1 ディレクトリ
│   ├── meta.json                   # この録音の情報（一覧はここから再構築できる）
│   ├── audio.m4a                   # AAC-LC 32kbps mono（1 時間あたり約 14MB）
│   ├── transcript.json             # 話者・時刻つき（機械可読）
│   ├── transcript.md               # コピペ用
│   ├── summary.md                  # 要約
│   ├── voices.json                 # 話者ごとの声紋（名前を付けたときに覚えるため）
│   └── note.md                     # 自分のメモ
└── 2026-09-06_1600-8d1e04b2/
    └── ...
```

### ディレクトリ名

`YYYY-MM-DD_HHmm-<録音 id の先頭 8 桁>` です。タイトルは後から自由にリネームでき、
その都度ディレクトリを移動したくないので、**タイトルは名前に含めません**。
日時と id だけで一意になります。

### フォルダは物理ディレクトリではない

フォルダ（「チーム定例」など）は `folders.json` に定義だけを持つ論理的な分類で、
保存先にネストしたディレクトリは作りません。各録音の所属は `meta.json` の
`folderId` に入ります。ファイルを移動しないので、分類を変えても録音ディレクトリの
パスは変わらず、Finder や他のツールから開いていたパスが壊れません。

- 未設定の録音は「未分類」として扱われます（サイドバーの「すべて」「未分類」は
  実体のない行で、フォルダと同じ見た目でドロップ先になります）。
- フォルダを削除しても中身は消えません。子フォルダと録音は親フォルダ
  （トップレベルなら未分類）へ退避してから、フォルダ定義だけを消します。

### index.json はキャッシュにすぎない

正は各録音ディレクトリの `meta.json` です。`index.json` は一覧表示を速くするための
キャッシュで、失われたり壊れたりしても各ディレクトリの `meta.json` を走査して
作り直します。利用者が Finder で録音ディレクトリを移動・整理しても壊れません。

### 保存先に置かないもの

録音中の中間ファイルは保存先ではなく、アプリの作業ディレクトリ
（`~/Library/Application Support/<アプリ名>/work/<録音 id>/`）に置きます。
`system.wav`（相手）・`mic.wav`（自分）・`mix.wav`・`tracks.json` が入り、
エンコードが終わると削除されます。保存先には**他のツールからも読める形**
（m4a / Markdown / JSON）だけを残すためです。

音声コーデックは設定で変更できます。既定を AAC-LC にしているのは、HE-AAC (`aach`) を
16kHz モノラルに指定すると `afconvert` が指定ビットレートを無視してコアを 8kHz・
約 10kbps まで落とし、会議音声の明瞭さを損なうためです。

モデルは録音の保存先ではなく `~/Library/Application Support/<アプリ名>/models/` に
置かれます。モデルは会議の成果物ではなく再取得できるキャッシュなので、
保存先を圧迫させないためです。設定は同じ場所の `settings.json` に保存します。
不要になったモデルは設定画面から削除でき、必要になったら再びダウンロードできます。

## 外部との通信

録音・文字起こし・要約・検索はすべてこの Mac の中で行い、**音声も会議のテキストも外部には送りません**。
アプリがネットワークに出るのは次の 2 つだけです。

| 通信 | 相手 | 時機 | 送るもの |
| --- | --- | --- | --- |
| モデルのダウンロード | Hugging Face | 設定画面で「ダウンロード」「更新」を押したとき | 取得するファイルの要求のみ |
| 新しい版の確認 | GitHub（`api.github.com`） | 設定の間隔（既定は週 1 回、毎日〜確認しないから選択）と「今すぐ確認」を押したとき | 最新の Release の要求のみ。相手に届くのは IP アドレスと User-Agent（アプリの名前と版） |

新しい版の確認は、設定の「このアプリについて」で「確認しない」にすると一切行いません
（[ADR-044](docs/decisions.html#adr-044)）。

録音中のアシストを初めて使うとき、macOS が音声認識のモデルを Apple から取得することがあります。取得するのは OS で、
アプリは通信しません。認識も生成もこの Mac の中で動き、音声や字幕は送りません（[ADR-050](docs/decisions.html#adr-050)）。

## ドキュメント

`docs/` に HTML で置いています。ブラウザで直接開けます。

| ページ | 内容 |
| --- | --- |
| [docs/index.html](docs/index.html) | 概要と現状 |
| [docs/specification.html](docs/specification.html) | 仕様（動作要件・保存形式・画面・設定・非対応範囲） |
| [docs/architecture.html](docs/architecture.html) | アーキテクチャ（層構造・プロセス構成・パイプライン） |
| [docs/decisions.html](docs/decisions.html) | 意思決定記録。採用／不採用の根拠と実測値 |

## 開発

```bash
npm test         # 1236 件（domain / application / infrastructure / 統合）
npm run typecheck
npm run dev
npm run build
npm run package  # 配布用の .dmg を作る
```

`npm test` には含めていない実機確認が [tests/manual/](tests/manual/) にあります。
システム音声の取得（Core Audio Process Tap）のように、権限と実際に鳴っている音が
無いと確かめられないものを置いてあり、CI では走りません。audiotee や Electron を
上げたあとに手元で通してください。

```bash
npm run test:manual   # 音が鳴るので、会議中は避けてください
```

文字起こしの施策（whisper の引数やハルシネーションの除去）で良くなったか悪くなったかは、
[tests/eval/transcription/](tests/eval/transcription/) の評価で確かめます。`say` で読み上げた
会議風の音声（雑音・相づち・声の重なり・BGM）をアプリと同じ経路で起こし、CER・無音区間に出た
文字数・取りこぼした発話・同じ文の連続を、基準（`baseline.json`）と並べて出します。
モデルと whisper-cli が要り、数値が macOS の版で揺れるので CI では走りません。
`crispasr`（`npm run build:crispasr`）と Cohere のモデルがあれば、Cohere Transcribe の 2 行も並べて測ります。

```bash
npm run eval:transcription                             # 基準との差を表で出す
OMR_EVAL_UPDATE_BASELINE=1 npm run eval:transcription  # 施策を採ったら基準を取り直す
```

### リリース

GitHub の Actions タブから **Bump version** を手動で実行します（patch / minor / major を選ぶ）。
版を上げた PR（`release/vX.Y.Z`）ができるので、CI が通ったらマージします。マージされると
[Tag release](.github/workflows/tag-release.yml) がタグを打ち、[Release](.github/workflows/release.yml)
が macOS ランナーで .dmg をビルドして Release に添付します。

手元から出すこともできます（`v` から始まるタグの push で Release が動く）。

```bash
npm version patch      # package.json の version を上げてタグを作る
git push --follow-tags
```

証明書を用意しない場合は ad-hoc 署名でビルドされます。Core Audio Process Tap の
権限は署名済みバイナリでしか有効にならないため、まったく署名しないという選択肢は
ありません。ad-hoc 署名の配布物は Gatekeeper に隔離されるので、利用者側で
[インストール方法](#インストール方法)にある `xattr` の操作が一度だけ必要です。

## ライセンス

[PolyForm Internal Use License 1.0.0](LICENSE) に
[追加条項](LICENSE-ADDENDUM.md)を加えた条件で公開しています。OSI 承認のオープン
ソースライセンスではなく、ソースを公開しているだけの **source-available** な
プロジェクトです。

- **個人での非商用利用は自由**です（学習・研究・趣味など）
- **企業・団体の内部業務での利用も自由**です。営利企業が自社の会議の録音に使う
  場合も含み、社員や業務委託先への展開もできます（その会社の業務に使う範囲で）。改変して社内で使うこともできます
- **第三者への配布・販売はできません**（有償・無償を問わず、改変版も同じ）。
  入手は本リポジトリの GitHub Releases と Homebrew tap からに限ります。
  配布や製品への組み込みを希望する場合は個別の許諾が必要です
- 本リポジトリのコードを機械学習モデルの訓練・評価に使うことを禁じます
  （アプリを**動かして得た**録音・文字起こし・要約は利用者のものです）

Pull Request は歓迎します。ライセンス上の前提は [CONTRIBUTING.md](CONTRIBUTING.md)
を参照してください。

同梱・利用しているサードパーティのライブラリはいずれも許諾的ライセンスです
（whisper.cpp / CrispASR / audiotee / node-llama-cpp / Electron / React = MIT、
sherpa-onnx = Apache-2.0）。それぞれのライセンスは各配布元に従います。
