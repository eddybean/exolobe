/** 同梱の exe の横に置く Visual C++ ランタイムの DLL。 */
export declare const VC_RUNTIME_DLLS: readonly string[]

/** cmake の実行ファイル。見つからなければ undefined。 */
export declare const findCmake: () => string | undefined

/**
 * 再頒布用ランタイムの各 DLL のパス（VC_RUNTIME_DLLS と同じ順）と、それを取った Visual Studio の場所。
 * instance は cmake の CMAKE_GENERATOR_INSTANCE に渡し、同じインストールのコンパイラでビルドする。揃わなければ undefined。
 */
export declare const findVcRuntime: () => { readonly instance: string; readonly dlls: readonly string[] } | undefined
