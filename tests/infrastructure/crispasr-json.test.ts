import { describe, expect, it } from 'vitest'
import { parseCrispAsrJson } from '@infrastructure/transcription/crispAsrJson'
import type { DroppedSegment } from '@infrastructure/transcription/segmentFilters'

/** CrispASR の `-ojf` の出力のうち、読む部分だけを組み立てる。 */
interface Word {
  text: string
  from: number
  to: number
}
const entry = (params: { from: number; to: number; tokens: [string, number][]; words: Word[] }) => ({
  offsets: { from: params.from, to: params.to },
  text: params.tokens.map(([text]) => text).join(''),
  words: params.words.map((w) => ({ text: w.text, offsets: { from: w.from, to: w.to } })),
  // トークンは時刻を持たない（t0 / t1 は -1）。確率だけを使う。
  tokens: params.tokens.map(([text, p]) => ({ text, p, t0: -1, t1: -1 }))
})
const json = (...entries: ReturnType<typeof entry>[]): string => JSON.stringify({ transcription: entries })

/** 1 字ずつの語。CrispASR の日本語の words はおおむね 1〜2 字で、句読点を含まない。 */
const charWords = (text: string, from: number, step: number): Word[] =>
  [...text].map((ch, i) => ({ text: ch, from: from + i * step, to: from + (i + 1) * step }))

describe('parseCrispAsrJson', () => {
  it('1 つの区間に入った複数の文を、文末で分け、語の時刻を付ける', () => {
    const raw = json(
      entry({
        from: 1_000,
        to: 9_000,
        tokens: [
          ['▁今日は', 0.99],
          ['晴れ', 0.98],
          ['です。', 0.99],
          ['明日', 0.97],
          ['は', 0.99],
          ['雨。', 0.98]
        ],
        words: [...charWords('今日は晴れです', 1_000, 200), ...charWords('明日は雨', 5_000, 300)]
      })
    )

    expect(parseCrispAsrJson(raw, 'remote')).toEqual([
      { speakerId: 'remote', startMs: 1_000, endMs: 2_400, text: '今日は晴れです。' },
      { speakerId: 'remote', startMs: 5_000, endMs: 6_200, text: '明日は雨。' }
    ])
  })

  it('語彙に無い字（byte fallback）を UTF-8 に戻し、時刻の対応を崩さない', () => {
    // 「孤」は words に現れない（CrispASR が落とす）。
    const raw = json(
      entry({
        from: 0,
        to: 3_000,
        tokens: [
          ['▁平和', 0.99],
          ['と', 0.99],
          ['<0xE5>', 0.9],
          ['<0xAD>', 0.9],
          ['<0xA4>', 0.9],
          ['立', 0.99],
          ['。', 0.99]
        ],
        words: charWords('平和と立', 100, 300)
      })
    )

    expect(parseCrispAsrJson(raw, 'self')).toEqual([
      { speakerId: 'self', startMs: 100, endMs: 1_300, text: '平和と孤立。' }
    ])
  })

  it('句点が無くても、語の間が 0.6 秒以上空いたら分ける', () => {
    const raw = json(
      entry({
        from: 0,
        to: 5_000,
        tokens: [
          ['▁はい', 0.99],
          ['では', 0.99],
          ['始め', 0.99],
          ['ます', 0.99]
        ],
        words: [...charWords('はい', 0, 200), ...charWords('では始めます', 1_400, 200)]
      })
    )

    expect(parseCrispAsrJson(raw, 'remote').map((s) => [s.startMs, s.text])).toEqual([
      [0, 'はい'],
      [1_400, 'では始めます']
    ])
  })

  it('英語は単語の間の空白を残す', () => {
    const raw = json(
      entry({
        from: 0,
        to: 2_000,
        tokens: [
          ['▁Hello', 0.99],
          ['▁world', 0.99],
          ['.', 0.99]
        ],
        words: [
          { text: 'Hello', from: 0, to: 400 },
          { text: 'world', from: 450, to: 900 }
        ]
      })
    )

    expect(parseCrispAsrJson(raw, 'remote').map((s) => s.text)).toEqual(['Hello world.'])
  })

  it('平均対数確率が -1 を下回る文は落とし、ほかの文は残す', () => {
    const dropped: DroppedSegment[] = []
    const raw = json(
      entry({
        from: 0,
        to: 6_000,
        tokens: [
          ['▁本物', 0.95],
          ['です。', 0.95],
          ['ざわ', 0.2],
          ['ざわ。', 0.2]
        ],
        words: [...charWords('本物です', 0, 200), ...charWords('ざわざわ', 3_000, 200)]
      })
    )

    const segments = parseCrispAsrJson(raw, 'remote', (d) => dropped.push(d))

    expect(segments.map((s) => s.text)).toEqual(['本物です。'])
    expect(dropped).toMatchObject([{ reason: 'low-confidence', text: 'ざわざわ。', startMs: 3_000 }])
    expect(dropped[0]?.avgLogprob).toBeCloseTo(Math.log(0.2))
  })

  it('無音から生まれやすい定型句は落とす', () => {
    const raw = json(
      entry({
        from: 0,
        to: 2_000,
        tokens: [['▁ご視聴ありがとうございました。', 0.99]],
        words: charWords('ご視聴ありがとうございました', 0, 100)
      })
    )

    expect(parseCrispAsrJson(raw, 'remote')).toEqual([])
  })

  it('語の時刻と対応が取れないときは、区間を 1 つの発言として返す', () => {
    const raw = json(
      entry({
        from: 2_000,
        to: 4_000,
        tokens: [
          ['▁あ', 0.99],
          ['。', 0.99],
          ['い', 0.99]
        ],
        words: []
      })
    )

    expect(parseCrispAsrJson(raw, 'remote')).toEqual([
      { speakerId: 'remote', startMs: 2_000, endMs: 4_000, text: 'あ。い' }
    ])
  })

  it('トークンが無ければ区間の本文を使う', () => {
    const raw = JSON.stringify({ transcription: [{ offsets: { from: 0, to: 1_000 }, text: ' こんにちは ' }] })

    expect(parseCrispAsrJson(raw, 'remote')).toEqual([
      { speakerId: 'remote', startMs: 0, endMs: 1_000, text: 'こんにちは' }
    ])
  })

  it('空の区間や transcription の無い出力は何も返さない', () => {
    expect(
      parseCrispAsrJson(JSON.stringify({ transcription: [{ offsets: { from: 0, to: 1 }, text: '' }] }), 'r')
    ).toEqual([])
    expect(parseCrispAsrJson('{}', 'r')).toEqual([])
  })

  it('読めない JSON は理由つきで失敗させる', () => {
    expect(() => parseCrispAsrJson('{', 'r')).toThrow(
      expect.objectContaining({ reason: { code: 'transcriptionOutputUnreadable' } })
    )
  })

  it('記号だけが続いても、それだけの発言にせず直前の文に付ける', () => {
    // 「！」で区切った後の「？」は語と対応づかない。独立させると区間の先頭から次の文までかかる発言になる。
    const raw = json(
      entry({
        from: 1_000,
        to: 9_000,
        tokens: [
          ['▁本当', 0.99],
          ['です', 0.99],
          ['か', 0.99],
          ['！', 0.99],
          ['？', 0.99],
          ['▁はい', 0.99],
          ['。', 0.99]
        ],
        words: [...charWords('本当ですか', 1_000, 200), ...charWords('はい', 4_000, 200)]
      })
    )

    expect(parseCrispAsrJson(raw, 'remote')).toEqual([
      { speakerId: 'remote', startMs: 1_000, endMs: 2_000, text: '本当ですか！？' },
      { speakerId: 'remote', startMs: 4_000, endMs: 4_400, text: 'はい。' }
    ])
  })

  it('語に現れない字（byte fallback）が長く続いても、その後の文に語の時刻を付ける', () => {
    const bytes = [...new TextEncoder().encode('鬱鬱鬱鬱鬱')].map((byte): [string, number] => [
      `<0x${byte.toString(16).toUpperCase()}>`,
      0.9
    ])
    const raw = json(
      entry({
        from: 0,
        to: 3_000,
        tokens: [
          ['▁会議', 0.99],
          ...bytes,
          ['の', 0.99],
          ['結果', 0.99],
          ['。', 0.99],
          ['▁次', 0.99],
          ['へ', 0.99],
          ['。', 0.99]
        ],
        words: [...charWords('会議', 0, 200), ...charWords('の結果', 1_500, 200), ...charWords('次へ', 2_300, 200)]
      })
    )

    expect(parseCrispAsrJson(raw, 'remote')).toEqual([
      { speakerId: 'remote', startMs: 0, endMs: 2_100, text: '会議鬱鬱鬱鬱鬱の結果。' },
      { speakerId: 'remote', startMs: 2_300, endMs: 2_700, text: '次へ。' }
    ])
  })

  it('英語の小数の点では文を分けない', () => {
    const raw = json(
      entry({
        from: 0,
        to: 2_000,
        tokens: [
          ['▁version', 0.99],
          ['▁2', 0.99],
          ['.', 0.99],
          ['5', 0.99],
          ['▁is', 0.99],
          ['▁out', 0.99],
          ['.', 0.99]
        ],
        words: [
          { text: 'version', from: 0, to: 400 },
          { text: '2', from: 500, to: 600 },
          { text: '5', from: 600, to: 700 },
          { text: 'is', from: 800, to: 900 },
          { text: 'out', from: 900, to: 1_000 }
        ]
      })
    )

    expect(parseCrispAsrJson(raw, 'remote')).toEqual([
      { speakerId: 'remote', startMs: 0, endMs: 1_000, text: 'version 2.5 is out.' }
    ])
  })
})
