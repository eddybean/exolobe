import { join } from 'node:path'
import { type BundledBinaryParams, resolveBundledBinary } from '@infrastructure/system/resolveBundledBinary'

/**
 * 同梱した crispasr（Cohere Transcribe を動かす CLI）の場所を解決する（ADR-051）。
 *
 * `npm run build:crispasr` が resources/bin へ生成する成果物で、配布版では electron-builder が
 * Resources/bin へ入れる。whisper-cli と違って Homebrew 版が無いので、開発時もリポジトリの
 * resources/bin を見る。macOS は bin 直下の単体のバイナリ、Windows は bin/crispasr/crispasr.exe と
 * その DLL。Windows の ggml の DLL は whisper-cli のものと同じ名前で版が違うため、フォルダを分ける。
 *
 * 見つからなければ undefined を返す。呼び出し側が名前だけで起動し、無ければ
 * `crispasrNotFound` で文字起こしが理由つきで止まる。
 */
export const resolveCrispAsrBinary = (params: BundledBinaryParams): string | undefined =>
  resolveBundledBinary(
    (params.platform ?? process.platform) === 'win32' ? join('crispasr', 'crispasr') : 'crispasr',
    params
  )
