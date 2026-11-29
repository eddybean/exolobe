import { createRequire } from 'node:module'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * 配布物の Electron に掛ける Fuses。
 *
 * 書き換えは afterPack（build/after-pack.cjs）が署名の前に行うので、実際に効いているかは
 * パッケージを作って `npx @electron/fuses read --app <実行ファイル>` で確かめる。ここでは
 * 「外部から Node として動かせる・中身を差し替えられる」穴を誰かが開け直さないことだけを見る。
 */
const require = createRequire(import.meta.url)
const { ELECTRON_FUSES } = require(join(__dirname, '../../build/fuses.cjs')) as {
  ELECTRON_FUSES: Record<string, boolean>
}

describe('ELECTRON_FUSES', () => {
  it('環境変数や引数で Electron を素の Node・デバッガとして動かせない', () => {
    expect(ELECTRON_FUSES['runAsNode']).toBe(false)
    expect(ELECTRON_FUSES['enableNodeOptionsEnvironmentVariable']).toBe(false)
    expect(ELECTRON_FUSES['enableNodeCliInspectArguments']).toBe(false)
  })

  it('app.asar 以外からアプリを読まず、asar の改ざんを検出する', () => {
    expect(ELECTRON_FUSES['onlyLoadAppFromAsar']).toBe(true)
    expect(ELECTRON_FUSES['enableEmbeddedAsarIntegrityValidation']).toBe(true)
  })

  it('ad-hoc 署名の間は Cookie を暗号化しない（版を上げるたびに Keychain のパスワードを求められる）', () => {
    expect(ELECTRON_FUSES['enableCookieEncryption']).toBe(false)
  })
})
