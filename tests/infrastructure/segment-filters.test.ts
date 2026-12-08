import { describe, expect, it } from 'vitest'
import { gateSegments, textDropReason, type DroppedSegment } from '@infrastructure/transcription/segmentFilters'

describe('textDropReason', () => {
  it('非発話マーカーだけのセグメントを落とす', () => {
    expect(textDropReason('[音楽]')).toBe('non-speech')
    expect(textDropReason('♪♪')).toBe('non-speech')
  })

  it('動画の締めの定型句は、句読点や大文字の揺れを無視して落とす', () => {
    expect(textDropReason('ご視聴ありがとうございました。')).toBe('boilerplate')
    expect(textDropReason('Thanks for watching!')).toBe('boilerplate')
  })

  it('定型句を含むだけの本物の発言は残す', () => {
    expect(textDropReason('資料の共有ありがとうございました')).toBeUndefined()
  })
})

describe('gateSegments', () => {
  const piece = (text: string, avgLogprob: number | undefined = -0.1) => ({
    startMs: 0,
    endMs: 1_000,
    text,
    avgLogprob
  })

  it('定型句と確信度の低いものを落とし、理由を知らせる', () => {
    const dropped: DroppedSegment[] = []

    const kept = gateSegments(
      [
        piece('本題に入ります'),
        piece('ご視聴ありがとうございました'),
        piece('なるほどね', -1.25),
        piece('確率なし', undefined)
      ],
      'remote',
      (d) => dropped.push(d)
    )

    expect(kept.map((s) => s.text)).toEqual(['本題に入ります', '確率なし'])
    expect(dropped.map((d) => [d.text, d.reason, d.avgLogprob])).toEqual([
      ['ご視聴ありがとうございました', 'boilerplate', -0.1],
      ['なるほどね', 'low-confidence', -1.25]
    ])
  })
})
