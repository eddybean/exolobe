/**
 * システム音声の取り込みから除くプロセス（OMR_SYSTEM_AUDIO_EXCLUDE_PIDS）。
 *
 * 仮想マイク（BlackHole）へ音を流して録音を確かめるとき、流している側のプロセスの音も
 * プロセスタップがシステム音声として拾い、「自分」の発言が「相手」にも重複して起こされる。
 * 流す側の PID を除けば、本物のマイクと同じ 2 トラックになる。
 * 配布版で効かせると、利用者の環境変数ひとつで相手の声が録られなくなるので開発版だけにする。
 */
export const excludedSystemAudioProcessIds = ({
  packaged,
  value
}: {
  packaged: boolean
  value: string | undefined
}): number[] => {
  if (packaged || value === undefined) return []
  return value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => /^\d+$/.test(part))
    .map(Number)
    .filter((pid) => pid > 0)
}
