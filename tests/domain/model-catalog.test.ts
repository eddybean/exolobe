import { describe, expect, it } from 'vitest'

import {
  MANAGED_ASSETS,
  MODEL_PACKAGES,
  RETIRED_ASSETS,
  findAsset,
  findPackage,
  modelPackagesFor,
  requiredAssets
} from '@domain/ModelCatalog'

describe('MANAGED_ASSETS', () => {
  it('Hugging Face の URL はブランチではなくコミットで固定する', () => {
    // resolve/main は上流の差し替えでチェックサムが合わなくなり、新規のダウンロードが壊れる。
    const unpinned = MANAGED_ASSETS.filter(
      (asset) => asset.url.startsWith('https://huggingface.co/') && !/\/resolve\/[0-9a-f]{40}\//.test(asset.url)
    ).map((asset) => asset.id)
    expect(unpinned).toEqual([])
  })

  it('すべてのファイルにチェックサムを持たせる', () => {
    // GitHub のリリース資産も後から差し替えられるため、URL だけでは同じ中身を保証できない。
    const missing = MANAGED_ASSETS.filter((asset) => asset.sha256 === undefined).map((asset) => asset.id)
    expect(missing).toEqual([])
  })

  it('話者の埋め込みモデルは GitHub のリリースではなく Hugging Face のコミットから取る', () => {
    // sherpa-onnx の speaker-recongition-models は 2026-11-19 に同名のまま中身が差し替わり、
    // チェックサムが合わずに新規のダウンロードが必ず「壊れています」で失敗した。
    expect(findAsset('diarization-embedding')?.url).toMatch(
      /^https:\/\/huggingface\.co\/csukuangfj\/speaker-embedding-models\/resolve\/[0-9a-f]{40}\//
    )
  })
})

describe('Cohere Transcribe 2.0 のパッケージ（ADR-051）', () => {
  it('2B と nano を別々に取得させる（片方だけで動く）', () => {
    expect(findPackage('cohere-2b')?.assets.map((asset) => asset.fileName)).toEqual(['cohere-transcribe-2-q8_0.gguf'])
    expect(findPackage('cohere-nano')?.assets.map((asset) => asset.fileName)).toEqual([
      'cohere-transcribe-2-nano-q8_0.gguf'
    ])
  })

  it('任意で、録音を通すのに欠かせないものには入れない', () => {
    expect(requiredAssets().filter((asset) => asset.id.startsWith('cohere-'))).toEqual([])
  })

  it('取得したパスを設定のそれぞれの項目に書く', () => {
    expect(findAsset('cohere-2b')?.applyTo('/m/a.gguf')).toEqual({ transcription: { cohereModelPath: '/m/a.gguf' } })
    expect(findAsset('cohere-nano')?.applyTo('/m/b.gguf')).toEqual({
      transcription: { cohereNanoModelPath: '/m/b.gguf' }
    })
  })

  it('CrispASR を同梱していない環境（Windows）では一覧に出さない', () => {
    const ids = (crispAsr: boolean) => modelPackagesFor({ coreMl: crispAsr, crispAsr }).map((pkg) => pkg.id)

    expect(ids(true)).toEqual(expect.arrayContaining(['cohere-2b', 'cohere-nano']))
    expect(ids(false)).not.toContain('cohere-2b')
    expect(ids(false)).not.toContain('cohere-nano')
  })
})

describe('廃止した配布物', () => {
  it('Haas-ja-v1.0（ADR-049、ADR-051 で廃止）はカタログに無く、片付ける対象に載る', () => {
    expect(MODEL_PACKAGES.filter((pkg) => pkg.id.startsWith('haas'))).toEqual([])
    expect(RETIRED_ASSETS).toEqual([
      { id: 'haas-encoder', fileName: 'haas-ja-v1.0' },
      { id: 'haas-encoder-data', fileName: 'haas-ja-v1.0' },
      { id: 'haas-decoder', fileName: 'haas-ja-v1.0' },
      { id: 'haas-joiner', fileName: 'haas-ja-v1.0' },
      { id: 'haas-tokens', fileName: 'haas-ja-v1.0' },
      { id: 'haas-vad', fileName: 'silero_vad.onnx' }
    ])
  })

  it('今のカタログと名前が重ならない（使っているファイルを消さない）', () => {
    const live = new Set(MANAGED_ASSETS.flatMap((asset) => [asset.id, asset.fileName.split('/')[0]]))

    expect(RETIRED_ASSETS.filter((retired) => live.has(retired.id) || live.has(retired.fileName))).toEqual([])
  })

  it('models ディレクトリの外を指さない', () => {
    expect(RETIRED_ASSETS.filter((retired) => /(^|\/)\.\.(\/|$)|^\//.test(retired.fileName))).toEqual([])
  })
})
