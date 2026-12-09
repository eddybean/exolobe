/**
 * Windows で ggml 系の CLI（whisper-cli / crispasr）をビルドして同梱するときの道具探し（ADR-048 / ADR-051）。
 * build-whisper.mjs と build-crispasr.mjs が共用する。
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

/**
 * exe と DLL が読む Visual C++ ランタイム。Windows に最初から入っているとは限らない
 * （UCRT の api-ms-win-crt-* は Windows 10 以降に入っている）。Visual Studio の再頒布用フォルダから
 * exe の横に置く（Microsoft が認めるアプリローカルの配置）。DLL が分かれているので、ランタイムを
 * 静的に組み込むと DLL ごとにヒープが分かれ、モジュールをまたぐ解放で壊れうるため、静的にはしない。
 * vcomp140.dll は ggml-cpu-*.dll が読む OpenMP のランタイムで、無いと CPU のバックエンドを読めない。
 */
export const VC_RUNTIME_DLLS = ['msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll', 'vcomp140.dll']

/**
 * C++ のツールを入れた Visual Studio（Build Tools を含む）の場所。新しいものから順に。
 * Community と Build Tools が並んで入っていると、cmake は片方にしか無いことがあるので、1 つに決めずに全部を返す。
 */
const visualStudios = () => {
  const programFiles = process.env['ProgramFiles(x86)'] ?? 'C:/Program Files (x86)'
  const vswhere = join(programFiles, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe')
  if (!existsSync(vswhere)) return []
  const found = spawnSync(
    vswhere,
    [
      '-all',
      '-sort',
      '-products',
      '*',
      '-requires',
      'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
      '-property',
      'installationPath'
    ],
    { encoding: 'utf8' }
  )
  return (found.stdout ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
}

/** PATH の cmake、無ければ Visual Studio（Build Tools）に付いてくる cmake。 */
export const findCmake = () => {
  if (spawnSync('cmake', ['--version'], { stdio: 'ignore' }).status === 0) return 'cmake'
  return visualStudios()
    .map((install) =>
      join(install, 'Common7', 'IDE', 'CommonExtensions', 'Microsoft', 'CMake', 'CMake', 'bin', 'cmake.exe')
    )
    .find((cmake) => existsSync(cmake))
}

/**
 * 再頒布用の Visual C++ ランタイム（x64）の各 DLL のパスと、それを取った Visual Studio の場所。
 *
 * ランタイムはビルドに使うコンパイラ以上の版でなければならない（新しいツールセットで作った exe は、古い
 * msvcp140.dll では std::mutex などで起動直後に落ちる）。そこで 1 つのインストールの中で、既定のツールセットと
 * 組の再頒布ランタイム（Microsoft.VCRedistVersion.default.txt が指す版）を取り、呼び出し側は cmake の
 * CMAKE_GENERATOR_INSTANCE で同じインストールのコンパイラを使う。CRT（msvcp / vcruntime）と OpenMP（vcomp）は
 * 別のフォルダにあるので、同じ版の中から両方を集める。
 */
export const findVcRuntime = () => {
  for (const install of visualStudios()) {
    const versionFile = join(install, 'VC', 'Auxiliary', 'Build', 'Microsoft.VCRedistVersion.default.txt')
    if (!existsSync(versionFile)) continue
    const x64 = join(install, 'VC', 'Redist', 'MSVC', readFileSync(versionFile, 'utf8').trim(), 'x64')
    if (!existsSync(x64)) continue
    const dirs = readdirSync(x64)
      .filter((dir) => /^Microsoft[.]VC[0-9]+[.](CRT|OpenMP)$/.test(dir))
      .map((dir) => join(x64, dir))
    const dlls = VC_RUNTIME_DLLS.map((dll) => dirs.map((dir) => join(dir, dll)).find((path) => existsSync(path)))
    if (dlls.every((path) => path !== undefined)) return { instance: install, dlls }
  }
  return undefined
}
