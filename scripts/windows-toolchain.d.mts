/** 同梱の exe の横に置く Visual C++ ランタイムの DLL。 */
export declare const VC_RUNTIME_DLLS: readonly string[]

/** cmake の実行ファイル。見つからなければ undefined。 */
export declare const findCmake: () => string | undefined

/** VC_RUNTIME_DLLS と同じ順の、再頒布用ランタイムの各 DLL のパス。揃わなければ undefined。 */
export declare const findVcRuntime: () => readonly string[] | undefined
