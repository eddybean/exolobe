import { execFile } from 'node:child_process'
import { AppError, type ErrorReason } from '@domain/errors'
import { wavDurationMs } from '@infrastructure/audio/wav'

/**
 * 文字起こしの CLI（whisper-cli と、その派生の CrispASR）に共通する部品。
 * どちらも 1 トラックに 1 回起動し、stderr に進捗を出し、JSON を書いて終わる（ADR-051）。
 */

export class TranscriptionError extends AppError {}

/** CLI を起動する処理。テストで差し替えられるよう切り出す。 */
export type CliRunner = (args: {
  binaryPath: string
  argv: readonly string[]
  /** stderr を届いた順に渡す。進捗を読むために使う。 */
  onStderr?: (chunk: string) => void
}) => Promise<void>

/** CLI を起動するランナーを作る。失敗の翻訳はプログラムごとに違うので受け取る。 */
export const execFileRunner =
  (describe: (binaryPath: string, error: unknown, stderr: string) => ErrorReason): CliRunner =>
  ({ binaryPath, argv, onStderr }) =>
    new Promise((resolve, reject) => {
      const child = execFile(
        binaryPath,
        [...argv],
        // VAD を使うときはログを止めないので、長い会議では発話区間 1 つにつき 3 行ずつ増える。
        // 既定の 1MB を越えると CLI ごと止められるため、上限を十分に上げておく。
        { maxBuffer: 64 * 1024 * 1024 },
        (error, _stdout, stderr) => {
          if (error) {
            reject(new TranscriptionError(describe(binaryPath, error, stderr), { cause: error }))
            return
          }
          resolve()
        }
      )
      // execFile は stderr を溜めて失敗時の文言に使うので、その経路は残したまま横から覗く。
      if (onStderr) child.stderr?.on('data', (chunk: Buffer | string) => onStderr(String(chunk)))
    })

/**
 * stderr のチャンクから、`pattern` の 1 つ目の組（百分率）を進捗の割合（0〜1）として読む関数を作る。
 *
 * stderr は行の区切りと無関係な単位で届くため、行が揃うまで溜めてから読む。
 * 切れ目でそのまま読むと「progress = 2」と「1%」に割れて、21% を取り逃がす。
 */
export const progressReader =
  (pattern: RegExp) =>
  (onProgress: (fraction: number) => void): ((chunk: string) => void) => {
    let pending = ''
    return (chunk) => {
      const lines = (pending + chunk).split('\n')
      pending = lines.pop() ?? ''
      for (const line of lines) {
        const match = pattern.exec(line)
        if (match?.[1]) onProgress(Number(match[1]) / 100)
      }
    }
  }

/**
 * サンプルを 1 つも持たない WAV かどうか。
 *
 * WAV として読めないものは false を返して CLI に判断させる。ここで握り潰すと
 * 壊れたファイルまで「発話なし」になり、本当の失敗が見えなくなる。
 */
export const hasNoSamples = async (wavPath: string): Promise<boolean> => {
  try {
    return (await wavDurationMs(wavPath)) === 0
  } catch {
    return false
  }
}

/** CLI が書いた JSON を読む。壊れていれば、読めなかったことを理由に持たせて投げる。 */
export const parseCliJson = (raw: string): unknown => {
  try {
    return JSON.parse(raw) as unknown
  } catch (error: unknown) {
    throw new TranscriptionError({ code: 'transcriptionOutputUnreadable' }, { cause: error })
  }
}
