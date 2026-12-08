import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { WavFileWriter } from '@infrastructure/audio/wav'
import {
  CrispAsrTranscriber,
  crispAsrProgressReader,
  describeCrispAsrFailure
} from '@infrastructure/transcription/CrispAsrTranscriber'
import type { CliRunner } from '@infrastructure/transcription/cliRunner'

const output = JSON.stringify({
  transcription: [
    {
      offsets: { from: 1_000, to: 2_000 },
      text: 'こんにちは。',
      words: [{ text: 'こんにちは', offsets: { from: 1_000, to: 1_800 } }],
      tokens: [
        { text: '▁こんにちは', p: 0.99 },
        { text: '。', p: 0.99 }
      ]
    }
  ]
})

describe('CrispAsrTranscriber', () => {
  let dir: string
  let wavPath: string
  const config = { binaryPath: '/bin/crispasr', modelPath: '/models/cohere.gguf', vadModelPath: '/models/vad.bin' }

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'omr-crispasr-'))
    wavPath = join(dir, 'remote.wav')
    await writeFile(wavPath, 'dummy', 'utf8')
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  /** 渡された引数を記録し、CrispASR の代わりに JSON を書き出すランナー。 */
  const writing = (seen: string[][] = []): CliRunner => {
    return async ({ argv }) => {
      seen.push([...argv])
      await writeFile(`${argv[argv.indexOf('-of') + 1]}.json`, output, 'utf8')
    }
  }

  it('モデル・言語・VAD・出力先を渡し、JSON を文字起こしにして片付ける', async () => {
    const seen: string[][] = []

    const segments = await new CrispAsrTranscriber(config, writing(seen)).transcribe({
      wavPath,
      language: 'ja',
      speakerId: 'remote'
    })

    const argv = seen[0] ?? []
    expect(argv[argv.indexOf('-m') + 1]).toBe('/models/cohere.gguf')
    expect(argv[argv.indexOf('-f') + 1]).toBe(wavPath)
    expect(argv[argv.indexOf('-l') + 1]).toBe('ja')
    // トークンの確率と語の時刻はフル出力にしか載らない。
    expect(argv).toContain('-ojf')
    // 無音や BGM から文を作らせないため、VAD は設定に関わらず常に掛ける。
    expect(argv).toContain('--vad')
    expect(argv[argv.indexOf('-vm') + 1]).toBe('/models/vad.bin')
    // Silero は声の始まりを 0.5 秒ほど遅れて検出することがあり、既定の余白（30ms）では語頭が削れる。
    expect(argv[argv.indexOf('-vp') + 1]).toBe('500')
    // VAD のモデルを読めないと、黙って固定長の区切りで起こし続ける。それをさせない。
    expect(argv).toContain('--require-vad')
    expect(segments).toEqual([{ speakerId: 'remote', startMs: 1_000, endMs: 1_800, text: 'こんにちは。' }])
    expect(existsSync(join(dir, 'remote.json'))).toBe(false)
  })

  it('Cohere のモデルか VAD のモデルが無ければ、起動せずに理由を返す', async () => {
    const seen: string[][] = []
    const transcribe = (paths: { modelPath: string; vadModelPath: string }) =>
      new CrispAsrTranscriber({ ...config, ...paths }, writing(seen)).transcribe({
        wavPath,
        language: 'ja',
        speakerId: 'remote'
      })

    await expect(transcribe({ modelPath: '', vadModelPath: '/v' })).rejects.toMatchObject({
      reason: { code: 'cohereModelNotConfigured' }
    })
    await expect(transcribe({ modelPath: '/m', vadModelPath: '' })).rejects.toMatchObject({
      reason: { code: 'cohereModelNotConfigured' }
    })
    expect(seen).toEqual([])
  })

  it('中身の無い WAV（マイクの無い環境）は起動せずに空を返す', async () => {
    const empty = join(dir, 'mic.wav')
    const writer = await WavFileWriter.create(empty, { sampleRate: 16_000 })
    await writer.close()
    const seen: string[][] = []

    const segments = await new CrispAsrTranscriber(config, writing(seen)).transcribe({
      wavPath: empty,
      language: 'ja',
      speakerId: 'self'
    })

    expect(segments).toEqual([])
    expect(seen).toEqual([])
  })

  it('進捗を出させ、読み取った割合を呼び出し側へ渡す', async () => {
    const fractions: number[] = []
    const run: CliRunner = async (args) => {
      expect(args.argv).toContain('-pp')
      args.onStderr?.('crispasr: progress =   7% (1/14 slices)\ncrispasr: progress =  1')
      args.onStderr?.('4% (2/14 slices)\n')
      await writing()(args)
    }

    await new CrispAsrTranscriber(config, run).transcribe({
      wavPath,
      language: 'ja',
      speakerId: 'remote',
      onProgress: (f) => fractions.push(f)
    })

    expect(fractions).toEqual([0.07, 0.14])
  })

  it('VAD が発話を 1 件も拾わず JSON を書かずに終わったら、空を返す（ミュートしたマイクのトラック）', async () => {
    const quiet: CliRunner = async () => {}

    const segments = await new CrispAsrTranscriber(config, quiet).transcribe({
      wavPath,
      language: 'ja',
      speakerId: 'self'
    })

    expect(segments).toEqual([])
  })

  it('失敗しても中間の JSON を残さない', async () => {
    const run: CliRunner = async ({ argv }) => {
      await writeFile(`${argv[argv.indexOf('-of') + 1]}.json`, '{', 'utf8')
    }

    await expect(
      new CrispAsrTranscriber(config, run).transcribe({ wavPath, language: 'ja', speakerId: 'remote' })
    ).rejects.toMatchObject({ reason: { code: 'transcriptionOutputUnreadable' } })
    expect(existsSync(join(dir, 'remote.json'))).toBe(false)
  })
})

describe('describeCrispAsrFailure', () => {
  it('同梱の CrispASR が無ければ、そのパスを添えて知らせる', () => {
    expect(describeCrispAsrFailure('/bin/crispasr', new Error('spawn /bin/crispasr ENOENT'), '')).toEqual({
      code: 'crispasrNotFound',
      binaryPath: '/bin/crispasr'
    })
  })

  it('モデルを読めなければ、モデルの読み込みの失敗として知らせる', () => {
    const stderr =
      "gguf_init_from_file: failed to open GGUF file '/m.gguf'\nerror: failed to initialize whisper context"
    expect(describeCrispAsrFailure('/bin/crispasr', new Error('Command failed'), stderr)).toEqual({
      code: 'cohereModelLoadFailed'
    })
  })

  it('VAD のモデルを読めなければ、モデルが無いこととして知らせる', () => {
    const stderr =
      "crispasr: error: required VAD model '/v.bin' failed to load for 'remote.wav' (--require-vad/--strict-pipeline)"
    expect(describeCrispAsrFailure('/bin/crispasr', new Error('Command failed'), stderr)).toEqual({
      code: 'cohereModelNotConfigured'
    })
  })

  it('それ以外は詳細を添える', () => {
    expect(describeCrispAsrFailure('/bin/crispasr', new Error('killed'), '')).toEqual({
      code: 'transcriptionFailed',
      detail: 'killed'
    })
  })
})

describe('crispAsrProgressReader', () => {
  it('whisper の形式の行は読まない（別のプログラムの出力と取り違えない）', () => {
    const fractions: number[] = []
    crispAsrProgressReader((f) => fractions.push(f))('whisper_print_progress_callback: progress =  50%\n')
    expect(fractions).toEqual([])
  })
})
