import type { TranscriptSegment } from '@domain/TranscriptSegment'
import { parseCliJson } from './cliRunner'
import { gateSegments, type DroppedSegmentReporter, type ScoredPiece } from './segmentFilters'
import { decodeByteTokens, isByteToken, joinTokens } from './sentencePiece'

/**
 * CrispASR が `--output-json-full` で書く JSON の必要な部分だけを写した型。
 *
 * 1 件は VAD の発話区間 1 つで、時刻は元の音声の時間軸（ミリ秒）。区間には複数の文が入りうる
 * （実測で 45 秒の区間があった）。`words` は時刻を持つが、句読点と byte fallback の字を落とす。
 * `tokens` は確率 `p` を持つが時刻を持たない。そのため本文と確信度はトークンから、時刻は語から取る。
 */
interface CrispAsrJson {
  transcription?: CrispAsrEntry[]
}

interface CrispAsrEntry {
  offsets?: { from?: number; to?: number }
  text?: string
  words?: { text?: string; offsets?: { from?: number; to?: number } }[]
  tokens?: { text?: string; p?: number }[]
}

/** 文末の記号。長い区間はここで分ける。英語の終止符は小数の点と紛れるので `endsSentence` で別に見る。 */
const SENTENCE_END = /[。．？?！!]$/u

/**
 * 句点が無くても分ける語の間（ミリ秒）。相づちと次の発言が 1 行にまとまると、話者識別で区間を
 * 割り当てるときの粒度が粗くなる。廃止した Haas（ADR-049）で使っていた値を引き継ぐ。
 */
const PAUSE_MS = 600

/** プロンプトの制御トークン（`<|ja|>` など）。発話ではない。 */
const SPECIAL_TOKEN = /^<\|.*\|>$/u

/** 時刻の対応づけで比べる字。句読点・記号・空白（語頭の印 `▁` も）は語の側に無いので外す。 */
const comparable = (text: string): string[] => [...text.toLowerCase()].filter((ch) => /[\p{L}\p{N}]/u.test(ch))

/** 語の時刻と対応づけた字がこれに満たなければ、分けずに区間ごと返す（時刻を当て推量で付けない）。 */
const MIN_ALIGNED_RATIO = 0.5

/**
 * 合わない字に出会ったとき、相手の側を先まで探す字数。語の側から消えるのは句読点と byte fallback の字で、
 * たいてい 1〜2 字ずつ現れる。これより長い抜けは、見つからないまま 1 字ずつ進めて追いつく。
 */
const LOOKAHEAD = 4

/** byte fallback の連なりを 1 字にまとめたトークン。`text` は語頭の印 `▁` を残したまま持つ。 */
interface Unit {
  readonly text: string
  readonly probs: readonly number[]
}

/** 単位の字が対応づいた語の番号（最初と最後）。 */
interface WordSpan {
  readonly first: number
  readonly last: number
}

interface Word {
  readonly text: string
  readonly from: number
  readonly to: number
}

/** 1 つの文。`first` / `last` は文の中で語と対応づいた最初と最後の語の番号。 */
interface Sentence {
  readonly units: Unit[]
  first: number | undefined
  last: number | undefined
}

/**
 * CrispASR の JSON 出力を TranscriptSegment へ変換する（ADR-051）。
 *
 * 区間を文に分け、whisper と同じ関門（繰り返し・定型句・確信度）に掛ける。
 */
export const parseCrispAsrJson = (
  raw: string,
  speakerId: string,
  onDropped?: DroppedSegmentReporter
): TranscriptSegment[] => {
  const entries = (parseCliJson(raw) as CrispAsrJson).transcription
  if (!Array.isArray(entries)) return []
  return gateSegments(entries.flatMap(piecesOf), speakerId, onDropped)
}

const piecesOf = (entry: CrispAsrEntry): ScoredPiece[] => {
  const startMs = entry.offsets?.from
  const endMs = entry.offsets?.to
  if (typeof startMs !== 'number' || typeof endMs !== 'number') return []

  const units = unitsOf(entry.tokens ?? [])
  if (units.length === 0) {
    const text = (entry.text ?? '').trim()
    return text ? [{ startMs, endMs, text, avgLogprob: undefined }] : []
  }

  const words = (entry.words ?? []).flatMap((word): Word[] => {
    const from = word.offsets?.from
    const to = word.offsets?.to
    return typeof from === 'number' && typeof to === 'number' ? [{ text: word.text ?? '', from, to }] : []
  })
  const spans = wordSpansOf(units, words)
  if (spans === undefined) return nonEmpty([pieceOf(units, startMs, endMs)])

  const clamp = (value: number): number => Math.min(Math.max(value, startMs), endMs)
  const sentences = attachUntimed(sentencesOf(units, spans, words))
  let previousEnd = startMs
  return nonEmpty(
    sentences.map((sentence, index) => {
      const nextFirst = sentences[index + 1]?.first
      const from = sentence.first === undefined ? previousEnd : words[sentence.first]?.from
      const to =
        sentence.last === undefined
          ? nextFirst === undefined
            ? endMs
            : words[nextFirst]?.from
          : words[sentence.last]?.to
      const piece = pieceOf(sentence.units, clamp(from ?? previousEnd), clamp(to ?? endMs))
      previousEnd = piece.endMs
      return piece
    })
  )
}

/** トークンを単位にまとめる。byte fallback の連なりは 1 字に戻すまで割らない。 */
const unitsOf = (tokens: readonly { text?: string; p?: number }[]): Unit[] => {
  const units: Unit[] = []
  let bytes: { text: string; probs: number[] } | undefined
  const flush = (): void => {
    if (bytes) units.push({ text: decodeByteTokens(bytes.text), probs: bytes.probs })
    bytes = undefined
  }
  for (const token of tokens) {
    const text = token.text ?? ''
    if (SPECIAL_TOKEN.test(text)) continue
    const probs = typeof token.p === 'number' ? [token.p] : []
    if (isByteToken(text)) {
      if (bytes) {
        bytes.text += text
        bytes.probs.push(...probs)
      } else {
        bytes = { text, probs }
      }
      continue
    }
    flush()
    units.push({ text, probs })
  }
  flush()
  return units
}

/**
 * 各単位の字を語の字に順に当て、単位ごとに対応づいた語の番号を返す。対応が十分に取れなければ undefined。
 *
 * 合わない字に出会ったら、語の字を単位の少し先に、単位の字を語の少し先に探し、近い方へ飛ぶ。
 * 単位の側には語に無い字（句読点・byte fallback）が、語の側には表記の揺れがある。どちらの近くにも
 * 無ければ単位の側の抜け（長い byte fallback）とみなし、単位を 1 字進めて追いつく。
 */
const wordSpansOf = (units: readonly Unit[], words: readonly Word[]): (WordSpan | undefined)[] | undefined => {
  const wordChars = words.flatMap((word, index) => comparable(word.text).map((ch) => ({ ch, index })))
  if (wordChars.length === 0) return undefined
  const unitChars = units.flatMap((unit, index) => comparable(unit.text).map((ch) => ({ ch, index })))

  const nearby = (chars: readonly { ch: string }[], from: number, ch: string): number | undefined => {
    for (let k = from; k < Math.min(from + LOOKAHEAD, chars.length); k += 1) if (chars[k]?.ch === ch) return k
    return undefined
  }

  const spans: (WordSpan | undefined)[] = units.map(() => undefined)
  let matched = 0
  let i = 0
  let j = 0
  while (i < unitChars.length && j < wordChars.length) {
    const unit = unitChars[i]
    const word = wordChars[j]
    if (!unit || !word) break
    if (unit.ch === word.ch) {
      spans[unit.index] = { first: spans[unit.index]?.first ?? word.index, last: word.index }
      matched += 1
      i += 1
      j += 1
      continue
    }
    const inUnits = nearby(unitChars, i + 1, word.ch)
    const inWords = nearby(wordChars, j + 1, unit.ch)
    if (inUnits !== undefined && (inWords === undefined || inUnits - i <= inWords - j)) i = inUnits
    else if (inWords !== undefined) j = inWords
    else i += 1
  }
  return matched / wordChars.length >= MIN_ALIGNED_RATIO ? spans : undefined
}

/**
 * 文末の記号の後と、語の間が `PAUSE_MS` 以上空いた所で分ける。
 *
 * 間に語と対応づかない字（語の側から抜けた byte fallback の字）があれば、その間は喋っているので分けない。
 * 抜けた字のぶん語の時刻が飛び、無音のように見えるため。
 */
const sentencesOf = (
  units: readonly Unit[],
  spans: readonly (WordSpan | undefined)[],
  words: readonly Word[]
): Sentence[] => {
  const sentences: Sentence[] = []
  let current: Sentence = { units: [], first: undefined, last: undefined }
  const close = (): void => {
    if (current.units.length > 0) sentences.push(current)
    current = { units: [], first: undefined, last: undefined }
  }
  let untimedSpeech = false
  units.forEach((unit, index) => {
    const span = spans[index]
    const previousEnd = current.last === undefined ? undefined : words[current.last]?.to
    const start = span === undefined ? undefined : words[span.first]?.from
    if (!untimedSpeech && previousEnd !== undefined && start !== undefined && start - previousEnd >= PAUSE_MS) close()
    untimedSpeech = span === undefined ? untimedSpeech || comparable(unit.text).length > 0 : false
    current.units.push(unit)
    current.first ??= span?.first
    current.last = span?.last ?? current.last
    if (endsSentence(unit, units[index + 1])) close()
  })
  close()
  return sentences
}

/**
 * 文がこの単位で終わるか。英語の終止符は、次が語頭（`▁`）か区間の終わりのときだけ文末とみなす。
 * 数字と小数の点は別のトークンで届く（`▁2` `.` `5`）ので、そのままでは「2.5」が 2 行に割れる。
 * 「Mr. Smith」のような略語は次が語頭なので割れるが、本文は失われない。
 */
const endsSentence = (unit: Unit, next: Unit | undefined): boolean => {
  const text = unit.text.trimEnd()
  if (SENTENCE_END.test(text)) return true
  return text.endsWith('.') && (next === undefined || next.text.startsWith('▁'))
}

/**
 * 語と 1 つも対応づかない文（「！」の後の「？」のような記号だけの断片）を、直前の文に付ける（先頭なら次の文に）。
 * 独立させると時刻を持たず、区間の先頭から次の文までかかる発言になってしまう。
 */
const attachUntimed = (sentences: readonly Sentence[]): Sentence[] => {
  const attached: Sentence[] = []
  let leading: Unit[] = []
  for (const sentence of sentences) {
    const previous = attached.at(-1)
    if (sentence.first !== undefined) {
      attached.push({ ...sentence, units: [...leading, ...sentence.units] })
      leading = []
    } else if (previous) {
      previous.units.push(...sentence.units)
    } else {
      leading.push(...sentence.units)
    }
  }
  return attached.length > 0 ? attached : [{ units: leading, first: undefined, last: undefined }]
}

const pieceOf = (units: readonly Unit[], startMs: number, endMs: number): ScoredPiece => {
  const probs = units.flatMap((unit) => unit.probs)
  return {
    startMs,
    endMs,
    text: joinTokens(units.map((unit) => unit.text)),
    // 確率 0 は ln(0) = -Infinity で閾値を下回るので、そのまま落ちてよい。
    avgLogprob: probs.length === 0 ? undefined : probs.reduce((sum, p) => sum + Math.log(p), 0) / probs.length
  }
}

const nonEmpty = (pieces: readonly ScoredPiece[]): ScoredPiece[] => pieces.filter((piece) => piece.text.length > 0)
