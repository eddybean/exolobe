import { readFile, rm } from 'node:fs/promises'
import type { TranscriptionPort } from '@application/ports'
import { toMessage, type ErrorReason } from '@domain/errors'
import type { TranscriptSegment } from '@domain/TranscriptSegment'
import { parseCrispAsrJson } from './crispAsrJson'
import type { DroppedSegmentReporter } from './segmentFilters'
import { TranscriptionError, execFileRunner, hasNoSamples, progressReader, type CliRunner } from './cliRunner'

/** `-pp` が stderr に出す行。`crispasr: progress =   7% (1/14 slices)` のように空白で桁を揃える。 */
export const crispAsrProgressReader = progressReader(/^crispasr:\s*progress\s*=\s*(\d+)%/)

/** VAD の区間の前後に足す余白（ミリ秒）。250 では足りなかった（ADR-051）。 */
const VAD_SPEECH_PAD_MS = 500

/** CrispASR の失敗を、利用者が次に何をすべきか分かる理由へ翻訳する。 */
export const describeCrispAsrFailure = (binaryPath: string, error: unknown, stderr: string): ErrorReason => {
  const message = toMessage(error)
  if (/ENOENT/.test(message)) return { code: 'crispasrNotFound', binaryPath }
  // `--require-vad` で止めたもの。VAD のモデルが消えたか壊れているので、取り直しを促す。
  if (/required VAD model/i.test(stderr)) return { code: 'cohereModelNotConfigured' }
  if (/failed to open GGUF|failed to initialize/i.test(`${message}${stderr}`)) return { code: 'cohereModelLoadFailed' }
  return { code: 'transcriptionFailed', detail: message }
}

/**
 * Cohere Transcribe 2.0（2B / nano）を、同梱の CrispASR の CLI で動かす文字起こし（ADR-051）。
 *
 * whisper-cli と同じく 1 トラックに 1 回起動し、JSON を読んで片付ける。VAD は設定に関わらず
 * 常に掛ける。無音や BGM の区間を渡さないためで、区間ごとに起こすので長い録音でもメモリが伸びない。
 * 用語集は渡さない（Cohere は任意の文脈を受け取らない）。
 */
export class CrispAsrTranscriber implements TranscriptionPort {
  constructor(
    private readonly config: {
      binaryPath: string
      /** GGUF。未取得なら空文字が来る。 */
      modelPath: string
      /** whisper と同じ ggml 形式の Silero VAD。未取得なら空文字が来る。 */
      vadModelPath: string
      threads?: number
      /** 落としたセグメントの通知先。計測モードのときだけ渡す。 */
      onDropped?: DroppedSegmentReporter
    },
    private readonly run: CliRunner = execFileRunner(describeCrispAsrFailure)
  ) {}

  async transcribe(params: {
    wavPath: string
    language: string
    speakerId: string
    onProgress?: (fraction: number) => void
  }): Promise<TranscriptSegment[]> {
    if (!this.config.modelPath || !this.config.vadModelPath) {
      throw new TranscriptionError({ code: 'cohereModelNotConfigured' })
    }
    // マイクの無い環境では mic.wav がヘッダだけで残る（ADR-017）。発話が 0 件なのは事実なので空で返す。
    if (await hasNoSamples(params.wavPath)) return []

    const outputPrefix = params.wavPath.replace(/\.wav$/, '')
    const jsonPath = `${outputPrefix}.json`
    const argv = [
      '-m',
      this.config.modelPath,
      '-f',
      params.wavPath,
      '-l',
      params.language,
      // トークンの確率と語の時刻はフル出力にしか載らない。
      '-ojf',
      '-of',
      outputPrefix,
      '-np',
      // 進捗は -np を付けたままでも stderr に出る。処理画面の割合表示に使う。
      '-pp',
      '--vad',
      '-vm',
      this.config.vadModelPath,
      // Silero は声の始まりを 0.5 秒ほど遅れて検出することがあり、既定の余白（30ms）では区間の頭の語が削れた
      // （実録音で「承知しました」が「しました」に）。区間は 1 トラックの中なので、広げても入るのは自分の声か無音。
      '-vp',
      String(VAD_SPEECH_PAD_MS),
      // VAD のモデルを読めないと、CrispASR は警告だけ出して固定長の区切りで起こし続ける。無音から文を作らせないために止める。
      '--require-vad',
      ...(this.config.threads ? ['-t', String(this.config.threads)] : [])
    ]
    const readProgress = params.onProgress ? crispAsrProgressReader(params.onProgress) : undefined

    try {
      await this.run({
        binaryPath: this.config.binaryPath,
        argv,
        ...(readProgress ? { onStderr: readProgress } : {})
      })
      // VAD が発話を 1 件も拾わないと、CrispASR は JSON を書かずに正常終了する（v0.8.57 で実測）。
      // ミュートしたマイクのトラックで普通に起きるので、失敗ではなく「発話 0 件」として扱う。
      const raw = await readFile(jsonPath, 'utf8').catch((error: unknown) => {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
        throw error
      })
      if (raw === undefined) return []
      return parseCrispAsrJson(raw, params.speakerId, this.config.onDropped)
    } finally {
      // 中間 JSON は保存先を汚さないよう必ず片付ける。
      await rm(jsonPath, { force: true })
    }
  }
}
