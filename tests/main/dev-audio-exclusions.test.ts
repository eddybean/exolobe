import { describe, expect, it } from 'vitest'
import { excludedSystemAudioProcessIds } from '../../src/main/devAudioExclusions'

describe('excludedSystemAudioProcessIds', () => {
  it('開発版では、カンマ区切りの PID を読む', () => {
    expect(excludedSystemAudioProcessIds({ packaged: false, value: '123, 456' })).toEqual([123, 456])
  })

  it('配布版では、環境変数があっても何も除かない', () => {
    expect(excludedSystemAudioProcessIds({ packaged: true, value: '123' })).toEqual([])
  })

  it('未設定なら何も除かない', () => {
    expect(excludedSystemAudioProcessIds({ packaged: false, value: undefined })).toEqual([])
  })

  it('PID として読めない値は捨てる', () => {
    expect(excludedSystemAudioProcessIds({ packaged: false, value: 'abc,0,-1,1.5,,789' })).toEqual([789])
  })
})
