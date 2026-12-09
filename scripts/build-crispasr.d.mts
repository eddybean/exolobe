export declare const CRISPASR_VERSION: string
export declare const CRISPASR_COMMIT: string

export interface CrispAsrBuildCommand {
  readonly command: string
  readonly args: readonly string[]
  readonly env: Readonly<Record<string, string>>
}

/** 外部のスクリプトに任せる OS ではそのコマンド。ここでビルドする OS（Windows）では undefined。 */
export declare const crispAsrBuildCommand: (platform: NodeJS.Platform) => CrispAsrBuildCommand | undefined

/**
 * Windows の cmake の構成の引数。manifestPath は crispasr.exe に埋め込むマニフェスト、
 * generatorInstance は同梱するランタイムを取った Visual Studio の場所。
 */
export declare const windowsCrispAsrCmakeArgs: (
  sourceDir: string,
  buildDir: string,
  manifestPath: string,
  generatorInstance: string
) => readonly string[]

/** プロセスの ANSI コードページを UTF-8 にするマニフェスト。 */
export declare const UTF8_CODE_PAGE_MANIFEST: string

/** cohere_v2.cpp を DLL に分けた構成でリンクできるように直す。replaced は置き換えた数。 */
export declare const useDlSafeCpuCheck: (source: string) => { readonly source: string; readonly replaced: number }

/** ビルド成果物のファイル名のうち、resources/bin/crispasr に運ぶもの。 */
export declare const bundledCrispAsrFiles: (files: readonly string[]) => readonly string[]
