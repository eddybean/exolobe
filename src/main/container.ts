import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { app } from 'electron'
import { ImportAudioFile } from '@application/usecases/ImportAudioFile'
import { StartRecording } from '@application/usecases/StartRecording'
import { StopRecording } from '@application/usecases/StopRecording'
import { DiscardRecording } from '@application/usecases/DiscardRecording'
import { RecoverInterruptedSteps } from '@application/usecases/RecoverInterruptedSteps'
import { CheckForUpdate } from '@application/usecases/CheckForUpdate'
import {
  CreateFolder,
  DeleteFolder,
  ListFolders,
  MoveFolder,
  MoveRecordingToFolder,
  RenameFolder
} from '@application/usecases/folders'
import {
  ClearVoiceprints,
  DeleteRecording,
  EditSegmentText,
  GetRecordingDetail,
  GetSetupState,
  ListRecordings,
  ListVoiceprints,
  RememberSpeakerVoice,
  RemoveVoiceprint,
  RenameRecording,
  RenameSpeaker,
  UpdateNote,
  AddBookmark,
  UpdateSummary,
  UpdateSettings
} from '@application/usecases/library'
import { ClearSearchIndex, GetSearchIndexStatus } from '@application/usecases/search'
import { SearchTranscripts } from '@application/usecases/SearchTranscripts'
import {
  CancelModelDownload,
  DeleteModel,
  DownloadModel,
  GetModelStatus,
  PruneRetiredModels,
  UpdateModel
} from '@application/usecases/models'
import type { ImportFormats } from '@domain/AudioImport'
import { resolveAudioConvBinary } from '@infrastructure/audio/resolveAudioConvBinary'
import { audioConvertersFor } from './audioConverters'
import { AudioTeeSource } from '@infrastructure/audio/AudioTeeSource'
import { excludedSystemAudioProcessIds } from './devAudioExclusions'
import { SysCaptureSource } from '@infrastructure/audio/SysCaptureSource'
import { resolveSysCaptureBinary } from '@infrastructure/audio/resolveSysCaptureBinary'
import { resolveAudioTeeBinary } from '@infrastructure/audio/resolveAudioTeeBinary'
import { DualTrackRecorder, type SystemAudioSource } from '@infrastructure/audio/DualTrackRecorder'
import { FileFolderRepository } from '@infrastructure/persistence/FileFolderStore'
import { FileVoiceprintRepository } from '@infrastructure/persistence/FileVoiceprintStore'
import { WorkerVoiceExtraction } from './voiceLearning'
import { FileRecordingArtifactStore, FileRecordingRepository } from '@infrastructure/persistence/FileRecordingStore'
import { MicUsageProbe } from '@infrastructure/mic/MicUsageProbe'
import { resolveMicWatchBinary } from '@infrastructure/mic/resolveMicWatchBinary'
import { EventKitCalendar } from '@infrastructure/calendar/EventKitCalendar'
import { resolveCalendarBinary } from '@infrastructure/calendar/resolveCalendarBinary'
import type { AppleIntelligenceStatus } from '@domain/AppleIntelligence'
import type { PastRecordingSearchPort } from '@application/ports'
import { LiveAssistSession } from '@application/usecases/live-assist'
import type { LiveCaptionStatus } from '@domain/LiveCaption'
import type { MeetingLanguage } from '@domain/MeetingLanguage'
import { AppleLiveTranscriber, liveTranscribeStatus } from '@infrastructure/live/AppleLiveTranscriber'
import { AppleLmLiveModel } from '@infrastructure/live/AppleLmLiveModel'
import { resolveLiveTranscribeBinary } from '@infrastructure/live/resolveLiveTranscribeBinary'
import {
  ScriptedLiveAssistModel,
  ScriptedLiveTranscriber,
  ScriptedPastRecordingSearch
} from '@infrastructure/live/scripted'
import { modelPackagesFor } from '@domain/ModelCatalog'
import { appleIntelligenceStatus } from '@infrastructure/summarization/AppleLmSessionFactory'
import { resolveAppleLmBinary } from '@infrastructure/summarization/resolveAppleLmBinary'
import { FileModelStore } from '@infrastructure/download/FileModelStore'
import { FileSearchIndex, SEARCH_INDEX_DIR } from '@infrastructure/search/FileSearchIndex'
import { NodeFileInfoProbe } from '@infrastructure/system/NodeFileInfoProbe'
import { CaskroomInstallSource } from '@infrastructure/update/CaskroomInstallSource'
import { FileUpdateCheckStore } from '@infrastructure/update/FileUpdateCheckStore'
import { GitHubReleaseFeed } from '@infrastructure/update/GitHubReleaseFeed'
import { appLocale } from './i18n'
import { NodeSystemResourceProbe } from '@infrastructure/system/NodeSystemResourceProbe'
import { JsonSettingsRepository, SettingsStorageLocator } from '@infrastructure/settings/JsonSettingsRepository'
import { platformFeatures, toAppPlatform } from '@shared/platform'

/**
 * 依存を結線する唯一の場所。
 *
 * ここから内側（usecases / domain）は Electron も whisper も llama.cpp も知らない。
 * 差し替えたい実装があればこのファイルだけを変える。
 */
export interface Container {
  readonly settings: JsonSettingsRepository
  readonly recorder: DualTrackRecorder
  /** 取り込める音声の拡張子。OS の変換器で決まる（ADR-048）。 */
  readonly importFormats: ImportFormats
  /** テスト録音用に、録音とは別のシステム音声の取り込みを作る。 */
  readonly createSystemAudioSource: () => SystemAudioSource
  readonly micUsage: MicUsageProbe
  /** 録音開始時の予定の問い合わせと、設定画面での許可の確認に使う（ADR-040）。 */
  readonly calendar: EventKitCalendar
  /** 要約に Apple Intelligence を選べるか（ADR-046）。要約そのものはパイプラインのワーカーが呼ぶ。 */
  readonly appleIntelligence: () => Promise<AppleIntelligenceStatus>
  /** 録音中のアシスト（ADR-050）。録音を始めるたびにセッションを作る。 */
  readonly liveAssist: {
    readonly createSession: (params: {
      model: boolean
      search: PastRecordingSearchPort | undefined
    }) => LiveAssistSession
    /** 設定画面に出す、ライブ字幕の認識器の可否。 */
    readonly status: (language: MeetingLanguage) => Promise<LiveCaptionStatus>
    /** 開発用の台本で動かしているとき（OMR_LIVE_ASSIST_FAKE=1）の、過去の録音の代わり。 */
    readonly scripted?: { readonly search: PastRecordingSearchPort }
  }
  readonly startRecording: StartRecording
  readonly stopRecording: StopRecording
  readonly importAudioFile: ImportAudioFile
  readonly listRecordings: ListRecordings
  readonly searchTranscripts: SearchTranscripts
  readonly getRecordingDetail: GetRecordingDetail
  readonly updateNote: UpdateNote
  readonly addBookmark: AddBookmark
  readonly updateSummary: UpdateSummary
  readonly renameRecording: RenameRecording
  readonly renameSpeaker: RenameSpeaker
  readonly editSegmentText: EditSegmentText
  readonly rememberSpeakerVoice: RememberSpeakerVoice
  /** 声紋の取り直しの窓。ワーカーを持つ側（IPC 登録時）が実体を差し込む。 */
  readonly voiceExtraction: WorkerVoiceExtraction
  readonly deleteRecording: DeleteRecording
  /** 自動で始めた録音を、パイプラインにかけずに消す（ADR-041）。 */
  readonly discardRecording: DiscardRecording
  /** 実行中のまま残ったステップを失敗に直す。パイプラインが何も動かしていないときだけ呼ぶ。 */
  readonly recoverInterruptedSteps: RecoverInterruptedSteps
  /** カタログから外したモデルを片付ける（ADR-051）。起動時に呼ぶ。 */
  readonly pruneRetiredModels: PruneRetiredModels
  readonly listFolders: ListFolders
  readonly createFolder: CreateFolder
  readonly renameFolder: RenameFolder
  readonly moveFolder: MoveFolder
  readonly deleteFolder: DeleteFolder
  readonly moveRecordingToFolder: MoveRecordingToFolder
  readonly updateSettings: UpdateSettings
  readonly getSetupState: GetSetupState
  readonly getModelStatus: GetModelStatus
  readonly downloadModel: DownloadModel
  readonly updateModel: UpdateModel
  readonly cancelModelDownload: CancelModelDownload
  readonly deleteModel: DeleteModel
  readonly getSearchIndexStatus: GetSearchIndexStatus
  readonly clearSearchIndex: ClearSearchIndex
  readonly listVoiceprints: ListVoiceprints
  readonly removeVoiceprint: RemoveVoiceprint
  readonly clearVoiceprints: ClearVoiceprints
  /** いま動いているアプリの版（`0.2.2`）。 */
  readonly appVersion: string
  readonly checkForUpdate: CheckForUpdate
}

/** 新しい版を配る場所（ADR-044）。DMG も Homebrew の cask も、ここの Release を配る。 */
const RELEASE_REPOSITORY = 'eddybean/exolobe'

export const createContainer = (): Container => {
  const userData = app.getPath('userData')
  const settings = new JsonSettingsRepository(join(userData, 'settings.json'), appLocale())
  const locator = new SettingsStorageLocator(settings)

  const repository = new FileRecordingRepository(locator)
  const artifacts = new FileRecordingArtifactStore(locator, join(userData, 'work'))
  const folderRepository = new FileFolderRepository(locator)
  const voiceprints = new FileVoiceprintRepository(locator)
  const voiceExtraction = new WorkerVoiceExtraction()
  const folderDeps = {
    folders: folderRepository,
    recordings: repository,
    ids: { next: () => randomUUID() }
  }
  // Windows は syscapture.exe（WASAPI のプロセス loopback）で、main の PID 以下の木（このアプリの音）を除いて録る。
  // audiotee は自分の JS の位置からバイナリを探すため、パッケージ済みアプリでは
  // asar 内のパスを解決してしまい起動できない。実パスを明示的に渡す。
  // テスト録音は自分の確認音が入るかで判定するので、Windows でも自分の音を除かない。
  const createSystemAudioSource = ({ excludeOwnAudio }: { excludeOwnAudio: boolean }): SystemAudioSource =>
    process.platform === 'win32'
      ? new SysCaptureSource(
          resolveSysCaptureBinary({ packaged: app.isPackaged, resourcesPath: process.resourcesPath }),
          excludeOwnAudio ? process.pid : undefined
        )
      : new AudioTeeSource(
          resolveAudioTeeBinary({ packaged: app.isPackaged, resourcesPath: process.resourcesPath }),
          excludedSystemAudioProcessIds({
            packaged: app.isPackaged,
            value: process.env.OMR_SYSTEM_AUDIO_EXCLUDE_PIDS
          })
        )
  const recorder = new DualTrackRecorder(createSystemAudioSource({ excludeOwnAudio: true }))
  // 取り込みの変換。録音の保存（エンコード）はパイプラインのワーカーが同じ関数で選ぶ。
  const converters = audioConvertersFor(
    process.platform,
    resolveAudioConvBinary({ packaged: app.isPackaged, resourcesPath: process.resourcesPath })
  )
  // 録音していない間だけ動かす見張り。同梱物が無ければ available が false になり、
  // 開始忘れの通知だけが無効になる。
  const micUsage = new MicUsageProbe(
    resolveMicWatchBinary({ packaged: app.isPackaged, resourcesPath: process.resourcesPath })
  )
  // 同梱物が無ければ予定なしとして振る舞い、カレンダー連携だけが無効になる。
  const calendar = new EventKitCalendar(
    resolveCalendarBinary({ packaged: app.isPackaged, resourcesPath: process.resourcesPath })
  )
  const appleLm = resolveAppleLmBinary({
    packaged: app.isPackaged,
    resourcesPath: process.resourcesPath
  })
  const liveTranscribe = resolveLiveTranscribeBinary({
    packaged: app.isPackaged,
    resourcesPath: process.resourcesPath
  })
  // 画面を確かめるための台本。配布版では環境変数があっても効かせない。
  const scripted = !app.isPackaged && process.env.OMR_LIVE_ASSIST_FAKE === '1'
  const clock = { now: () => new Date() }
  const liveAssist: Container['liveAssist'] = {
    createSession: ({ model, search }) =>
      new LiveAssistSession({
        transcription: scripted ? new ScriptedLiveTranscriber() : new AppleLiveTranscriber(liveTranscribe),
        clock,
        ...(model ? { model: scripted ? new ScriptedLiveAssistModel() : new AppleLmLiveModel(appleLm) } : {}),
        ...(search ? { search } : {})
      }),
    status: async (language) =>
      scripted
        ? { availability: 'available', assets: 'installed' }
        : liveTranscribeStatus(liveTranscribe, language === 'en' ? 'en-US' : 'ja-JP'),
    ...(scripted
      ? {
          scripted: {
            // 台本の「先週の〜の件」に当たるよう、最新の録音を 1 週間前のものとして返す。
            search: new ScriptedPastRecordingSearch(async () => {
              const latest = (await repository.list())
                .filter((recording) => recording.status !== 'recording')
                .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())[0]
              return latest
                ? {
                    recordingId: latest.id,
                    title: latest.title,
                    startedAt: new Date(Date.now() - 7 * 24 * 60 * 60_000),
                    excerpt: 'ログイン画面のバグは、セッションの有効期限の計算が原因でした。',
                    startMs: 60_000
                  }
                : undefined
            })
          }
        }
      : {})
  }
  // モデルは再取得できるキャッシュなので、録音の保存先とは分けて置く。
  const models = new FileModelStore(join(userData, 'models'))
  // Core ML は macOS にしか無い。Windows では Core ML のエンコーダを一覧にも出さない（ADR-048）。
  // Cohere のモデルは CrispASR を同梱する OS でだけ出す。設定画面の選択肢と同じ条件（ADR-051）。
  const modelPackages = modelPackagesFor({
    coreMl: process.platform === 'darwin',
    crispAsr: platformFeatures(toAppPlatform(process.platform)).cohereTranscription
  })
  // 意味検索の索引も再生成できるキャッシュ。書き込みは検索ワーカーが行い、
  // main は容量の確認と一括削除にだけ使う。
  const searchIndex = new FileSearchIndex(join(userData, SEARCH_INDEX_DIR))

  const appVersion = app.getVersion()

  const library = { repository, artifacts }
  const capture = { repository, capture: recorder, artifacts }

  return {
    settings,
    recorder,
    importFormats: converters.importFormats,
    createSystemAudioSource: () => createSystemAudioSource({ excludeOwnAudio: false }),
    micUsage,
    calendar,
    appleIntelligence: () => appleIntelligenceStatus(appleLm),
    liveAssist,
    startRecording: new StartRecording({
      settings,
      repository,
      capture: recorder,
      artifacts,
      calendar,
      clock: { now: () => new Date() },
      ids: { next: () => randomUUID() },
      fallbackLanguage: appLocale()
    }),
    stopRecording: new StopRecording(capture),
    discardRecording: new DiscardRecording(capture),
    recoverInterruptedSteps: new RecoverInterruptedSteps({ repository }),
    pruneRetiredModels: new PruneRetiredModels(models),
    // 変換は取り込み時に済ませるので、パイプライン側の結線は増えない（ADR-030）。
    importAudioFile: new ImportAudioFile({
      settings,
      repository,
      artifacts,
      decoder: converters.decoder,
      files: new NodeFileInfoProbe(),
      clock: { now: () => new Date() },
      ids: { next: () => randomUUID() },
      formats: converters.importFormats
    }),
    listRecordings: new ListRecordings(library),
    searchTranscripts: new SearchTranscripts(library),
    getRecordingDetail: new GetRecordingDetail(library),
    updateNote: new UpdateNote(library),
    addBookmark: new AddBookmark(library),
    updateSummary: new UpdateSummary(library),
    renameRecording: new RenameRecording(library),
    renameSpeaker: new RenameSpeaker(library),
    editSegmentText: new EditSegmentText(library),
    rememberSpeakerVoice: new RememberSpeakerVoice({
      ...library,
      voiceprints,
      voices: voiceExtraction,
      clock: { now: () => new Date() }
    }),
    voiceExtraction,
    deleteRecording: new DeleteRecording(library),
    listFolders: new ListFolders(folderDeps),
    createFolder: new CreateFolder(folderDeps),
    renameFolder: new RenameFolder(folderDeps),
    moveFolder: new MoveFolder(folderDeps),
    deleteFolder: new DeleteFolder(folderDeps),
    moveRecordingToFolder: new MoveRecordingToFolder(folderDeps),
    updateSettings: new UpdateSettings(settings),
    getSetupState: new GetSetupState(settings),
    getModelStatus: new GetModelStatus(settings, models, modelPackages),
    downloadModel: new DownloadModel(settings, models, modelPackages),
    updateModel: new UpdateModel(settings, models, repository, modelPackages),
    cancelModelDownload: new CancelModelDownload(models),
    deleteModel: new DeleteModel(settings, models, repository),
    getSearchIndexStatus: new GetSearchIndexStatus({
      settings,
      index: searchIndex,
      repository,
      system: new NodeSystemResourceProbe()
    }),
    clearSearchIndex: new ClearSearchIndex(searchIndex),
    listVoiceprints: new ListVoiceprints(voiceprints),
    removeVoiceprint: new RemoveVoiceprint(voiceprints),
    clearVoiceprints: new ClearVoiceprints(voiceprints),
    appVersion,
    checkForUpdate: new CheckForUpdate({
      settings,
      releases: new GitHubReleaseFeed({ repository: RELEASE_REPOSITORY, appVersion }),
      // 前回の確認は再取得できるキャッシュなので、保存先ではなく userData に置く。
      store: new FileUpdateCheckStore(join(userData, 'update-check.json')),
      installation: new CaskroomInstallSource(),
      clock: { now: () => new Date() },
      currentVersion: appVersion
    })
  }
}
