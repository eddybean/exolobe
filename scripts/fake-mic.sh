#!/bin/sh
# 開発用の仮想マイク（scripts/fake-mic.swift）をビルドして起動する。
# 使い方: npm run fake-mic -- [FIFO のパス] [出力デバイス名]
# 起動すると「pid <PID>」を出すので、Exolobe を OMR_SYSTEM_AUDIO_EXCLUDE_PIDS=<PID> を付けて起動する。
set -eu
cd "$(dirname "$0")/.."
out=node_modules/.cache/fake-mic
mkdir -p "$out"
if [ ! -x "$out/fake-mic" ] || [ scripts/fake-mic.swift -nt "$out/fake-mic" ]; then
  swiftc -O scripts/fake-mic.swift -o "$out/fake-mic"
fi
exec "$out/fake-mic" "$@"
