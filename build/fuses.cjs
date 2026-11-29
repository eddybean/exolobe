'use strict'

/**
 * 配布物の Electron に掛ける Fuses（実行ファイルに焼き込む、起動後に変えられない設定）。
 *
 * electron-builder.yml の electronFuses には書かない。electron-builder はそれを afterPack の後に
 * 書き換えるが、証明書の無いときの ad-hoc 署名は afterPack（after-pack.cjs）の中で済ませているので、
 * 署名した後にバイナリが変わって署名が壊れる。after-pack.cjs が署名より先にこれを掛ける。
 *
 * 録音・文字起こし・声紋という外に出してはいけないデータを扱うので、同じ利用者の権限で動く
 * 別のプログラムが、このアプリの署名と権限（マイク・システム音声）を借りて任意のコードを
 * 走らせる経路を塞ぐ。
 */
exports.ELECTRON_FUSES = {
  // ELECTRON_RUN_AS_NODE で素の Node として動かせると、署名済みのアプリの権限で任意の JS を
  // 走らせられる（実際に CVE が出ている）。ワーカーは utilityProcess で、これに頼っていない。
  runAsNode: false,
  // NODE_OPTIONS（--require で任意のファイルを先に読ませられる）と --inspect の類も同じ穴。
  enableNodeOptionsEnvironmentVariable: false,
  enableNodeCliInspectArguments: false,
  // app.asar 以外（展開した app/ など）からアプリを読まず、app.asar の中身をヘッダのハッシュで検める。
  // ハッシュは electron-builder が Info.plist（macOS）・実行ファイルのリソース（Windows）に入れる。
  // asarUnpack で外に出したネイティブモジュールは検査の対象外。
  onlyLoadAppFromAsar: true,
  enableEmbeddedAsarIntegrityValidation: true,
  // Cookie は使っていないが、Chromium の保存物を平文で残さない。一度有効にすると戻せない
  // （戻すと既存の Cookie が読めなくなる）が、失って困るものが無い。
  enableCookieEncryption: true
  // grantFileProtocolExtraPrivileges は既定（有効）のまま。画面を loadFile（file://）で読み、
  // 録音の再生も file: を使っているので、切るなら先にカスタムプロトコルへ移す必要がある。
}
