import { type BundledBinaryParams, resolveBundledBinary } from '@infrastructure/system/resolveBundledBinary'

/**
 * 同梱した crispasr（Cohere Transcribe を動かす CLI）の場所を解決する（ADR-051）。
 *
 * scripts/build-crispasr.sh が resources/bin へ生成する成果物で、配布版では electron-builder が
 * Resources/bin へ入れる。whisper-cli と違って Homebrew 版が無いので、開発時もリポジトリの
 * resources/bin を見る（`npm run build:crispasr` で作られる）。今は macOS にだけ同梱する。
 *
 * 見つからなければ undefined を返す。呼び出し側が名前だけで起動し、無ければ
 * `crispasrNotFound` で文字起こしが理由つきで止まる。
 */
export const resolveCrispAsrBinary = (params: BundledBinaryParams): string | undefined =>
  resolveBundledBinary('crispasr', params)
