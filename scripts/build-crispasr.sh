#!/usr/bin/env bash
# 配布用に macOS の crispasr（CrispASR の CLI）をビルドして resources/bin へ配置する（ADR-051）。
# npm run build:crispasr（scripts/build-crispasr.mjs）から呼ぶ。Windows のビルドはそちらにある。
#
# Cohere Transcribe 2.0 の GGUF を Metal で動かすのに使う。CrispASR は whisper.cpp の派生で、
# macOS 向けの CLI バイナリを配布していないので、whisper-cli と同じくパッケージ作成時にビルドして同梱する。
# 無くてもアプリは動き、文字起こしのエンジンに Cohere を選んだときの文字起こしだけが crispasrNotFound で止まる。
set -euo pipefail

# タグは付け替えられうるので、取得したものがこのコミットであることを確かめる（第三者の派生を同梱するため）。
# 版とコミットは build-crispasr.mjs が macOS と Windows の両方のために 1 か所で固定し、ここへ渡す。
CRISPASR_VERSION="${CRISPASR_VERSION:?npm run build:crispasr から呼んでください（版は build-crispasr.mjs が渡す）}"
CRISPASR_COMMIT="${CRISPASR_COMMIT:?npm run build:crispasr から呼んでください（コミットは build-crispasr.mjs が渡す）}"
BUILD_DIR="${TMPDIR:-/tmp}/omr-crispasr-build"
OUT_DIR="$(cd "$(dirname "$0")/.." && pwd)/resources/bin"

if [ "$(uname)" != "Darwin" ]; then
  echo "[build-crispasr] macOS 以外では作りません（Windows は build-crispasr.mjs が作る、ADR-051）。"
  exit 0
fi

source "$(dirname "$0")/min-macos.sh"

if [ -x "$OUT_DIR/crispasr" ] && [ "${FORCE:-0}" != "1" ] && built_for_min_macos "$OUT_DIR/crispasr"; then
  echo "[build-crispasr] resources/bin/crispasr は既にあります（FORCE=1 で再ビルド）。"
  exit 0
fi

for tool in git cmake; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "エラー: $tool が必要です。'xcode-select --install' と 'brew install cmake' を実行してください。" >&2
    exit 1
  fi
done

echo "[build-crispasr] CrispASR ${CRISPASR_VERSION} を取得しています..."
rm -rf "$BUILD_DIR"
git clone --depth 1 --branch "$CRISPASR_VERSION" https://github.com/CrispStrobe/CrispASR "$BUILD_DIR"
actual="$(git -C "$BUILD_DIR" rev-parse HEAD^{commit})"
if [ "$actual" != "$CRISPASR_COMMIT" ]; then
  echo "エラー: ${CRISPASR_VERSION} のコミットが想定（${CRISPASR_COMMIT}）と違います: ${actual}" >&2
  exit 1
fi
# ggml と c2pa-audio はサブモジュールで、版は上のコミットが固定している。C2PA の署名は使わないが、
# CLI が c2pa-audio の SHA-256 のヘッダを読むので、取らないと構成の段階で止まる。
git -C "$BUILD_DIR" submodule update --init --depth 1 ggml third_party/c2pa-audio

# Metal のシェーダはライブラリに埋め込み、単体で動くバイナリにする（whisper-cli と同じ）。
# サーバ・テスト・C2PA の取得は使わないので作らない（C2PA はビルド中にネットワークへ出る）。
echo "[build-crispasr] Metal 有効でビルドしています..."
cmake -S "$BUILD_DIR" -B "$BUILD_DIR/build" \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_OSX_DEPLOYMENT_TARGET="$MIN_MACOS" \
  -DGGML_METAL=ON \
  -DGGML_METAL_EMBED_LIBRARY=ON \
  -DBUILD_SHARED_LIBS=OFF \
  -DCRISPASR_BUILD_TESTS=OFF \
  -DCRISPASR_BUILD_SERVER=OFF \
  -DCRISPASR_C2PA_FETCH=OFF

cmake --build "$BUILD_DIR/build" --config Release --target crispasr-cli -j "$(sysctl -n hw.ncpu)"

mkdir -p "$OUT_DIR"
cp "$BUILD_DIR/build/bin/crispasr" "$OUT_DIR/crispasr"
chmod +x "$OUT_DIR/crispasr"
rm -rf "$BUILD_DIR"

echo "[build-crispasr] 完了: $OUT_DIR/crispasr"
"$OUT_DIR/crispasr" --help >/dev/null 2>&1 && echo "[build-crispasr] 動作確認 OK"
