import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveCrispAsrBinary } from '@infrastructure/transcription/resolveCrispAsrBinary'

describe('resolveCrispAsrBinary', () => {
  const exists = (): boolean => true

  it('macOS は bin 直下の単体のバイナリを使う', () => {
    expect(resolveCrispAsrBinary({ packaged: true, resourcesPath: '/App/Resources', platform: 'darwin', exists })).toBe(
      join('/App/Resources', 'bin', 'crispasr')
    )
  })

  it('Windows は bin/crispasr の中の exe を使う（ggml の DLL が whisper-cli のものと同名で版が違うため、フォルダを分ける）', () => {
    expect(resolveCrispAsrBinary({ packaged: true, resourcesPath: '/App/resources', platform: 'win32', exists })).toBe(
      join('/App/resources', 'bin', 'crispasr', 'crispasr.exe')
    )
  })

  it('開発時の Windows はリポジトリの resources/bin/crispasr を見る', () => {
    expect(resolveCrispAsrBinary({ packaged: false, resourcesPath: '', cwd: '/repo', platform: 'win32', exists })).toBe(
      join('/repo', 'resources', 'bin', 'crispasr', 'crispasr.exe')
    )
  })

  it('無ければ undefined を返す', () => {
    expect(
      resolveCrispAsrBinary({ packaged: true, resourcesPath: '/App/resources', platform: 'win32', exists: () => false })
    ).toBeUndefined()
  })
})
