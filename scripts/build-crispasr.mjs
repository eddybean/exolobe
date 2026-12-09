/**
 * `npm run build:crispasr` の入口。Cohere Transcribe を動かす crispasr（CrispASR の CLI）を OS ごとに
 * ビルドして resources/bin に置く（ADR-051）。無くてもアプリは動き、Cohere を選んだときの文字起こしだけが
 * `crispasrNotFound` で止まる。
 *
 * macOS は build-crispasr.sh（Metal）に任せる。Windows はここで Vulkan と CPU のビルドを作る。
 * whisper-cli と同じく、バックエンドを DLL に分けて実行時に読み込む（GGML_BACKEND_DL）。Vulkan を静的に
 * 組み込むと、GPU ドライバの無い機体では crispasr.exe そのものが起動しない。
 *
 * Windows の成果物は resources/bin/crispasr/ に分けて置く。ggml.dll などが whisper-cli のものと同じ名前で
 * 版が違い、同じフォルダに置くとどちらかが相手の DLL を読んで壊れる。exe は自分のフォルダの DLL を先に読む。
 *
 * 公式のリリースの Windows 版は使わない。第三者の派生を同梱するので、コミットを確かめたソースから作る。
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { VC_RUNTIME_DLLS, findCmake, findVcRuntime } from './windows-toolchain.mjs'

// タグは付け替えられうるので、取得したものがこのコミットであることを確かめる。版を上げたら公開コーパスで
// 前後を比べる（ADR-051）。macOS の build-crispasr.sh にも環境変数で渡し、固定する場所をここ 1 つにする。
export const CRISPASR_VERSION = 'v0.8.57'
export const CRISPASR_COMMIT = '328e046a018610c4ac0354b1cc0d6fe2a9694f8e'

export const crispAsrBuildCommand = (platform) =>
  platform === 'darwin'
    ? { command: 'bash', args: ['scripts/build-crispasr.sh'], env: { CRISPASR_VERSION, CRISPASR_COMMIT } }
    : undefined

export const windowsCrispAsrCmakeArgs = (sourceDir, buildDir, manifestPath, generatorInstance) => [
  '-S',
  sourceDir,
  '-B',
  buildDir,
  '-A',
  'x64',
  // 同梱するランタイムを取ったインストールのコンパイラを使う（ランタイムがコンパイラより古いと落ちる）。
  `-DCMAKE_GENERATOR_INSTANCE=${generatorInstance}`,
  '-DCMAKE_BUILD_TYPE=Release',
  '-DGGML_VULKAN=ON',
  '-DGGML_BACKEND_DL=ON',
  '-DGGML_CPU_ALL_VARIANTS=ON',
  // ビルドした機体の命令セットに合わせると、古い CPU で落ちる。
  '-DGGML_NATIVE=OFF',
  '-DBUILD_SHARED_LIBS=ON',
  // _INIT に足すと、CMake が付ける既定の /machine:x64 などを消さずに済む。
  `-DCMAKE_EXE_LINKER_FLAGS_INIT=/MANIFESTINPUT:"${manifestPath}"`,
  // サーバ・テスト・C2PA の取得は使わないので作らない（C2PA はビルド中にネットワークへ出る）。
  '-DCRISPASR_BUILD_TESTS=OFF',
  '-DCRISPASR_BUILD_SERVER=OFF',
  '-DCRISPASR_C2PA_FETCH=OFF'
]

/**
 * crispasr.exe に埋め込む、プロセスの ANSI コードページを UTF-8 にするマニフェスト（Windows 10 1903 以降）。
 * crispasr は引数を UTF-8 に直すが、ファイルを開くのは ANSI の API なので、そのままでは日本語を含む
 * パスを Shift-JIS として読んで開けない（v0.8.57 で実測）。利用者名が日本語だとモデルの置き場所
 * （%APPDATA%）も該当するので、文字起こしそのものができなくなる。
 */
export const UTF8_CODE_PAGE_MANIFEST = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly manifestVersion="1.0" xmlns="urn:schemas-microsoft-com:asm.v1">
  <application>
    <windowsSettings>
      <activeCodePage xmlns="http://schemas.microsoft.com/SMI/2019/WindowsSettings">UTF-8</activeCodePage>
    </windowsSettings>
  </application>
</assembly>
`

/**
 * v0.8.57 の cohere_v2.cpp は CPU のバックエンドかを ggml_backend_is_cpu で直接確かめていて、DLL に分けた
 * 構成ではリンクできない（ggml-cpu が読み込み式になり、その関数をリンクできない）。上流は同じ目的の包み
 * core_cpu_backend::is_cpu を用意して他のモデルでは使っているので、それに置き換える。
 * 置き換えた数が 0 なら上流で直っているので、この手当ては外してよい。
 */
export const useDlSafeCpuCheck = (source) => {
  let replaced = 0
  const patched = source.replace(/\bggml_backend_is_cpu\(/g, () => {
    replaced += 1
    return 'core_cpu_backend::is_cpu('
  })
  return { source: patched, replaced }
}

/**
 * ビルド成果物のうち同梱するもの。crispasr.exe と、それが読む DLL（crispasr・ggml・各バックエンド）。
 * whisper.dll は crispasr.dll と同じ中身の互換用の別名で、crispasr.exe は読まない。
 */
export const bundledCrispAsrFiles = (files) =>
  files.filter((file) => file === 'crispasr.exe' || file === 'crispasr.dll' || /^ggml.*\.dll$/.test(file))

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'resources', 'bin', 'crispasr')

const run = (command, args, options = {}) => {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options })
  if (result.error !== undefined || result.status !== 0) {
    console.error(`[build-crispasr] 失敗しました: ${command} ${args.join(' ')}`)
    process.exit(1)
  }
}

const buildWindows = () => {
  const ready = ['crispasr.exe', 'ggml-vulkan.dll', ...VC_RUNTIME_DLLS].every((file) => existsSync(join(outDir, file)))
  if (ready && process.env.FORCE !== '1') {
    console.log('[build-crispasr] resources/bin/crispasr/crispasr.exe は既にあります（FORCE=1 で再ビルド）。')
    return
  }
  const cmake = findCmake()
  const vcRuntime = findVcRuntime()
  if (cmake === undefined || vcRuntime === undefined) {
    console.error('[build-crispasr] cmake か Visual C++ の再頒布用ランタイムが見つかりません。')
    console.error('[build-crispasr] Visual Studio Build Tools（C++ によるデスクトップ開発）を入れてください。')
    process.exit(1)
  }
  // Vulkan のシェーダを組み込むのに、Vulkan SDK の glslc とヘッダが要る（実行時には要らない）。
  if (process.env.VULKAN_SDK === undefined) {
    console.error('[build-crispasr] Vulkan SDK が見つかりません（VULKAN_SDK が未設定）。')
    console.error('[build-crispasr] winget install --id KhronosGroup.VulkanSDK で入れ、端末を開き直してください。')
    process.exit(1)
  }

  // ビルドの木は深く、MSBuild の FileTracker がパスの長さの上限（260 文字）を超えて止まるので、短い名前にする。
  const sourceDir = join(tmpdir(), 'omr-crispasr')
  const buildDir = join(sourceDir, 'b')
  console.log(`[build-crispasr] CrispASR ${CRISPASR_VERSION} を取得しています...`)
  rmSync(sourceDir, { recursive: true, force: true })
  run('git', [
    'clone',
    '--depth',
    '1',
    '--branch',
    CRISPASR_VERSION,
    'https://github.com/CrispStrobe/CrispASR',
    sourceDir
  ])
  const actual = spawnSync('git', ['-C', sourceDir, 'rev-parse', 'HEAD^{commit}'], { encoding: 'utf8' }).stdout?.trim()
  if (actual !== CRISPASR_COMMIT) {
    console.error(`[build-crispasr] ${CRISPASR_VERSION} のコミットが想定（${CRISPASR_COMMIT}）と違います: ${actual}`)
    process.exit(1)
  }
  // ggml と c2pa-audio はサブモジュールで、版は上のコミットが固定している。C2PA の署名は使わないが、
  // CLI が c2pa-audio の SHA-256 のヘッダを読むので、取らないと構成の段階で止まる。
  run('git', ['-C', sourceDir, 'submodule', 'update', '--init', '--depth', '1', 'ggml', 'third_party/c2pa-audio'])

  const cohere = join(sourceDir, 'src', 'cohere_v2.cpp')
  const patch = useDlSafeCpuCheck(readFileSync(cohere, 'utf8'))
  if (patch.replaced === 0) {
    console.log('[build-crispasr] cohere_v2.cpp は既に DLL の構成に対応しています。useDlSafeCpuCheck を外せます。')
  }
  writeFileSync(cohere, patch.source)
  const manifest = join(sourceDir, 'utf8.manifest')
  writeFileSync(manifest, UTF8_CODE_PAGE_MANIFEST)

  console.log('[build-crispasr] Vulkan / CPU（バックエンドは DLL）でビルドしています...')
  run(cmake, windowsCrispAsrCmakeArgs(sourceDir, buildDir, manifest, vcRuntime.instance))
  run(cmake, ['--build', buildDir, '--config', 'Release', '--target', 'crispasr-cli', '--parallel'])

  const built = join(buildDir, 'bin', 'Release')
  // 前のビルドの同梱物（なくなったバックエンドの DLL など）が紛れ込まないよう、フォルダごと置き直す。
  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })
  for (const file of bundledCrispAsrFiles(readdirSync(built))) copyFileSync(join(built, file), join(outDir, file))
  for (const dll of vcRuntime.dlls) copyFileSync(dll, join(outDir, basename(dll)))
  rmSync(sourceDir, { recursive: true, force: true })

  console.log(`[build-crispasr] 完了: ${join(outDir, 'crispasr.exe')}`)
  run(join(outDir, 'crispasr.exe'), ['--help'], { stdio: 'ignore' })
  console.log('[build-crispasr] 動作確認 OK')
}

// npm run から直接実行されたときだけ動かす。テストから import したときは走らせない。
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const command = crispAsrBuildCommand(process.platform)
  if (command !== undefined) {
    const result = spawnSync(command.command, command.args, {
      stdio: 'inherit',
      env: { ...process.env, ...command.env }
    })
    process.exit(result.status ?? 1)
  }
  if (process.platform !== 'win32') {
    console.log(
      `[build-crispasr] ${process.platform} では作りません（Cohere の文字起こしは macOS と Windows だけ、ADR-051）。`
    )
    process.exit(0)
  }
  buildWindows()
}
