import { describe, expect, it } from 'vitest'
import {
  CRISPASR_COMMIT,
  CRISPASR_VERSION,
  UTF8_CODE_PAGE_MANIFEST,
  bundledCrispAsrFiles,
  crispAsrBuildCommand,
  useDlSafeCpuCheck,
  windowsCrispAsrCmakeArgs
} from '../../scripts/build-crispasr.mjs'

describe('crispAsrBuildCommand', () => {
  it('macOS は build-crispasr.sh を bash で呼び、固定する版とコミットを渡す', () => {
    expect(crispAsrBuildCommand('darwin')).toEqual({
      command: 'bash',
      args: ['scripts/build-crispasr.sh'],
      env: { CRISPASR_VERSION, CRISPASR_COMMIT }
    })
  })

  it('macOS 以外では外部のスクリプトを呼ばない', () => {
    expect(crispAsrBuildCommand('win32')).toBeUndefined()
  })
})

describe('windowsCrispAsrCmakeArgs', () => {
  const args = windowsCrispAsrCmakeArgs('C:/src', 'C:/src/b', 'C:/src/utf8.manifest', 'C:/VS/BuildTools')

  it('Vulkan を有効にし、CUDA は使わない（whisper-cli と同じ、ADR-048）', () => {
    expect(args).toContain('-DGGML_VULKAN=ON')
    expect(args.some((arg) => arg.startsWith('-DGGML_CUDA=ON'))).toBe(false)
  })

  it('バックエンドを DLL に分け、Vulkan が読めない機体でも CPU で動かす', () => {
    expect(args).toEqual(
      expect.arrayContaining(['-DGGML_BACKEND_DL=ON', '-DBUILD_SHARED_LIBS=ON', '-DGGML_CPU_ALL_VARIANTS=ON'])
    )
    expect(args).toContain('-DGGML_NATIVE=OFF')
  })

  it('同梱するランタイムを取った Visual Studio のコンパイラでビルドする（ランタイムがコンパイラより古いと落ちる）', () => {
    expect(args).toContain('-DCMAKE_GENERATOR_INSTANCE=C:/VS/BuildTools')
  })

  it('UTF-8 のコードページのマニフェストを exe に埋め込む（日本語のパスを開けるように）', () => {
    expect(args).toContain('-DCMAKE_EXE_LINKER_FLAGS_INIT=/MANIFESTINPUT:"C:/src/utf8.manifest"')
  })

  it('サーバ・テスト・C2PA の取得は作らない（macOS と同じ）', () => {
    expect(args).toEqual(
      expect.arrayContaining(['-DCRISPASR_BUILD_TESTS=OFF', '-DCRISPASR_BUILD_SERVER=OFF', '-DCRISPASR_C2PA_FETCH=OFF'])
    )
  })
})

describe('UTF8_CODE_PAGE_MANIFEST', () => {
  it('プロセスの ANSI コードページを UTF-8 にする', () => {
    expect(UTF8_CODE_PAGE_MANIFEST).toMatch(/<activeCodePage[^>]*>UTF-8<\/activeCodePage>/)
  })
})

describe('useDlSafeCpuCheck', () => {
  it('ggml_backend_is_cpu を、DLL に分けた構成でもリンクできる上流の包みに置き換える', () => {
    const source = [
      'const bool cpu = ggml_backend_is_cpu(c->backend);',
      'if (!ggml_backend_is_cpu(b)) {}',
      'core_cpu_backend::is_cpu(backend)'
    ].join('\n')

    expect(useDlSafeCpuCheck(source)).toEqual({
      source: [
        'const bool cpu = core_cpu_backend::is_cpu(c->backend);',
        'if (!core_cpu_backend::is_cpu(b)) {}',
        'core_cpu_backend::is_cpu(backend)'
      ].join('\n'),
      replaced: 2
    })
  })

  it('上流で直っていれば何も変えず、置き換えた数 0 を返す（手当てを外す合図）', () => {
    const source = 'core_cpu_backend::is_cpu(backend)'
    expect(useDlSafeCpuCheck(source)).toEqual({ source, replaced: 0 })
  })
})

describe('bundledCrispAsrFiles', () => {
  it('crispasr.exe と、それが読む crispasr・ggml の DLL だけを運ぶ', () => {
    const files = [
      'crispasr.exe',
      'crispasr.dll',
      'whisper.dll',
      'ggml.dll',
      'ggml-base.dll',
      'ggml-vulkan.dll',
      'ggml-cpu-haswell.dll',
      'crispasr-quantize.exe',
      'crispasr.pdb'
    ]

    expect(bundledCrispAsrFiles(files)).toEqual([
      'crispasr.exe',
      'crispasr.dll',
      'ggml.dll',
      'ggml-base.dll',
      'ggml-vulkan.dll',
      'ggml-cpu-haswell.dll'
    ])
  })
})
