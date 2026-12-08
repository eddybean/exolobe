/**
 * SentencePiece のトークン列を文字列に戻す。Cohere Transcribe（CrispASR）のトークンの列で使う（ADR-051）。
 */

/**
 * 語彙に無い字は、SentencePiece の byte fallback で UTF-8 の 1 バイトずつ `<0xE6>` の形で届く。
 * 連なりの途中で切れて UTF-8 として不完全なら、置換文字（U+FFFD）になる。
 */
const BYTE_TOKENS = /(?:<0x[0-9A-Fa-f]{2}>)+/gu

export const isByteToken = (token: string): boolean => /^<0x[0-9A-Fa-f]{2}>$/u.test(token)

export const decodeByteTokens = (text: string): string =>
  text.replace(BYTE_TOKENS, (run) =>
    new TextDecoder().decode(Uint8Array.from(run.match(/[0-9A-Fa-f]{2}(?=>)/gu) ?? [], (hex) => parseInt(hex, 16)))
  )

/**
 * トークンをつなぐ。語頭の印 `▁` は空白に戻し、日本語の文字に接する空白は落として、
 * 英単語どうしの間（「Google Meet」など）だけ残す。
 */
export const joinTokens = (tokens: readonly string[]): string =>
  decodeByteTokens(tokens.join(''))
    .replace(/▁/gu, ' ')
    .replace(/\s+/gu, ' ')
    .replace(/ (?=\P{ASCII})|(?<=\P{ASCII}) /gu, '')
    .trim()
