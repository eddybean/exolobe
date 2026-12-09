import { describe, expect, it } from 'vitest'
import { VC_RUNTIME_DLLS } from '../../scripts/windows-toolchain.mjs'

describe('VC_RUNTIME_DLLS', () => {
  it('同梱の exe と DLL が読む Visual C++ ランタイムを、アプリの横に置く分だけ持つ', () => {
    // vcomp140.dll は ggml-cpu-*.dll が読む OpenMP のランタイム。無いと CPU のバックエンドを読めない。
    expect([...VC_RUNTIME_DLLS].sort()).toEqual([
      'msvcp140.dll',
      'vcomp140.dll',
      'vcruntime140.dll',
      'vcruntime140_1.dll'
    ])
  })
})
