// 開発用の仮想マイク。仮想オーディオデバイス（既定は BlackHole 2ch）の出力へ、FIFO で受けた
// 指示どおりに音を流し続ける。入力側を既定のマイクにしておけば、Exolobe の「自分」のトラックに入る。
//
// 1 つのプロセスで流し続けるのは、Exolobe のシステム音声（プロセスタップ）から PID で除くため。
// タップは出力先のデバイスを問わずプロセスの音を拾うので、`say -a` のように発話ごとに別プロセスが
// 鳴らすと除けず、「自分」の声が「相手」のトラックにも重複して入る。
//
// 使い方: scripts/fake-mic.sh を参照。FIFO に 1 行ずつ書く。
//   say <文>        … `say -o` でファイルに合成してから流す（say 自身は鳴らさない）
//   play <パス>     … 音声ファイルを流す
// 指示は届いた順に、前の音が終わってから流す。

import AVFoundation
import CoreAudio
import Foundation

let args = CommandLine.arguments
let fifoPath = args.count > 1 ? args[1] : NSTemporaryDirectory() + "omr-fake-mic"
let deviceName = args.count > 2 ? args[2] : "BlackHole 2ch"

func fail(_ message: String) -> Never {
  FileHandle.standardError.write(Data("fake-mic: \(message)\n".utf8))
  exit(1)
}

func outputDevice(named name: String) -> AudioDeviceID? {
  var address = AudioObjectPropertyAddress(
    mSelector: kAudioHardwarePropertyDevices,
    mScope: kAudioObjectPropertyScopeGlobal,
    mElement: kAudioObjectPropertyElementMain)
  var size: UInt32 = 0
  guard AudioObjectGetPropertyDataSize(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size) == noErr
  else { return nil }
  var ids = [AudioDeviceID](repeating: 0, count: Int(size) / MemoryLayout<AudioDeviceID>.size)
  guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size, &ids) == noErr
  else { return nil }
  for id in ids {
    var nameAddress = AudioObjectPropertyAddress(
      mSelector: kAudioObjectPropertyName,
      mScope: kAudioObjectPropertyScopeGlobal,
      mElement: kAudioObjectPropertyElementMain)
    var cfName: Unmanaged<CFString>?
    var nameSize = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
    guard AudioObjectGetPropertyData(id, &nameAddress, 0, nil, &nameSize, &cfName) == noErr,
      let value = cfName?.takeRetainedValue()
    else { continue }
    if (value as String) == name { return id }
  }
  return nil
}

guard var device = outputDevice(named: deviceName) else { fail("出力デバイス「\(deviceName)」が見つからない") }

let engine = AVAudioEngine()
let player = AVAudioPlayerNode()
guard let format = AVAudioFormat(standardFormatWithSampleRate: 48_000, channels: 1) else { fail("形式を作れない") }
guard let outputUnit = engine.outputNode.audioUnit else { fail("出力の AudioUnit が無い") }
let status = AudioUnitSetProperty(
  outputUnit, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0, &device,
  UInt32(MemoryLayout<AudioDeviceID>.size))
guard status == noErr else { fail("出力デバイスを切り替えられない（\(status)）") }
engine.attach(player)
engine.connect(player, to: engine.mainMixerNode, format: format)
do { try engine.start() } catch { fail("エンジンを起動できない: \(error)") }
player.play()

/// どの形式のファイルも、プレイヤーにつないだ形式（48kHz モノラル）へ変換して読む。
func load(_ url: URL) throws -> AVAudioPCMBuffer? {
  let file = try AVAudioFile(forReading: url)
  guard let input = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length))
  else { return nil }
  try file.read(into: input)
  guard let converter = AVAudioConverter(from: file.processingFormat, to: format) else { return nil }
  let ratio = format.sampleRate / file.processingFormat.sampleRate
  guard let output = AVAudioPCMBuffer(
    pcmFormat: format, frameCapacity: AVAudioFrameCount(Double(input.frameLength) * ratio) + 1024)
  else { return nil }
  var consumed = false
  var error: NSError?
  converter.convert(to: output, error: &error) { _, inputStatus in
    if consumed {
      inputStatus.pointee = .endOfStream
      return nil
    }
    consumed = true
    inputStatus.pointee = .haveData
    return input
  }
  if let error { throw error }
  return output
}

func synthesize(_ text: String) -> URL? {
  let url = URL(fileURLWithPath: NSTemporaryDirectory() + "omr-fake-mic-\(UUID().uuidString).aiff")
  let say = Process()
  say.executableURL = URL(fileURLWithPath: "/usr/bin/say")
  say.arguments = ["-o", url.path, text]
  do { try say.run() } catch { return nil }
  say.waitUntilExit()
  return say.terminationStatus == 0 ? url : nil
}

/// 前の音が終わってから次を流す（scheduleBuffer は予約順に鳴る）。終わるまで待つのは、
/// 書き手が「流し終えた」ことを知る手段を持たないため、鳴らし終えたら標準出力に知らせる。
func handle(_ line: String) {
  let parts = line.split(separator: " ", maxSplits: 1).map(String.init)
  guard let command = parts.first, parts.count == 2, let argument = parts.last else { return }
  let url: URL?
  var temporary = false
  switch command {
  case "say":
    url = synthesize(argument)
    temporary = true
  case "play":
    url = URL(fileURLWithPath: argument)
  default:
    FileHandle.standardError.write(Data("fake-mic: 知らない指示: \(line)\n".utf8))
    return
  }
  guard let url else { return }
  defer { if temporary { try? FileManager.default.removeItem(at: url) } }
  do {
    guard let buffer = try load(url) else { return }
    let done = DispatchSemaphore(value: 0)
    player.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack) { _ in done.signal() }
    done.wait()
    print("played \(line)")
  } catch {
    FileHandle.standardError.write(Data("fake-mic: 読めない: \(url.path): \(error)\n".utf8))
  }
}

unlink(fifoPath)
guard mkfifo(fifoPath, 0o600) == 0 else { fail("FIFO を作れない: \(fifoPath)") }
signal(SIGINT) { _ in
  unlink(fifoPath)
  exit(0)
}
signal(SIGTERM) { _ in
  unlink(fifoPath)
  exit(0)
}
setvbuf(stdout, nil, _IOLBF, 0)
print("pid \(getpid())")
print("fifo \(fifoPath)")

// 書き手が閉じるたびに EOF になるので、開き直して次の書き手を待つ。
while true {
  guard let stream = fopen(fifoPath, "r") else { fail("FIFO を開けない: \(fifoPath)") }
  var line: UnsafeMutablePointer<CChar>?
  var capacity = 0
  while getline(&line, &capacity, stream) > 0 {
    if let line {
      let text = String(cString: line).trimmingCharacters(in: .whitespacesAndNewlines)
      if !text.isEmpty { handle(text) }
    }
  }
  free(line)
  fclose(stream)
}
