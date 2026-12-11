#!/usr/bin/env bash
set -euo pipefail

# 源码版本与校验值同时固定，构建产物的 README 记录实际使用的下载地址。
ffmpeg_source='https://ffmpeg.org/releases/ffmpeg-6.1.7.tar.xz'
ffmpeg_sha256='bda602e66efa78163a8c6d3280b984f75e680d6fe4d521761fa8d72c816e2e08'
x264_source='https://deb.debian.org/debian/pool/main/x/x264/x264_0.165.3223+git20250910.0480cb0.orig.tar.xz'
x264_sha256='de68ca43d0c6e09baeb86a38ed5cde86b0a84a21d6babcc569804201dc9df133'

work_dir="$1"
output="$2"
prefix="$work_dir/install"
build_jobs="$(sysctl -n hw.logicalcpu)"
export MACOSX_DEPLOYMENT_TARGET=12.0

if ! command -v pkg-config >/dev/null; then
  printf '%s\n' '构建 macOS ARM64 的 FFmpeg 需要 pkg-config，可通过 brew install pkgconf 安装。' >&2
  exit 1
fi

# 先核对下载的源码，再解开到独立目录，避免使用任何已解包的历史产物。
extract_source() {
  local url="$1" sha256="$2" destination="$3"
  local archive="$destination.tar.xz"
  curl --fail --silent --show-error --location --retry 3 --connect-timeout 15 --max-time 180 --output "$archive" "$url"
  printf '%s  %s\n' "$sha256" "$archive" | shasum -a 256 -c -
  mkdir -p "$destination"
  tar -xf "$archive" -C "$destination" --strip-components 1
}

extract_source "$x264_source" "$x264_sha256" "$work_dir/x264"
extract_source "$ffmpeg_source" "$ffmpeg_sha256" "$work_dir/ffmpeg"

# 软件回退依赖静态 libx264，不随应用额外携带 Homebrew 动态库。
(
  cd "$work_dir/x264"
  ./configure --prefix="$prefix" --enable-static --enable-pic --disable-cli --disable-opencl
  make -j "$build_jobs"
  make install-lib-static
)

# 禁用隐式第三方依赖，同时保留软件 H.264 和系统 VideoToolbox 编码。
(
  cd "$work_dir/ffmpeg"
  PKG_CONFIG_PATH='' PKG_CONFIG_LIBDIR="$prefix/lib/pkgconfig" ./configure \
    --arch=arm64 --disable-autodetect --enable-static --disable-shared \
    --enable-gpl --disable-nonfree --enable-libx264 --enable-videotoolbox \
    --disable-ffplay --disable-ffprobe --disable-doc --disable-debug \
    --pkg-config-flags=--static
  make -j "$build_jobs" ffmpeg
  otool -L ffmpeg | awk 'NR > 1 && $1 !~ /^\/(System\/Library|usr\/lib)\// { print $1; failed = 1 } END { exit failed }'
  install -m 755 ffmpeg "$output"
  install -m 644 COPYING.GPLv2 "$output.LICENSE"
)

cat > "$output.README" <<EOF
PrismReel builds this macOS ARM64 FFmpeg binary from unmodified FFmpeg and x264 source archives.
The binary is GPL version 2 or later. FFmpeg uses libx264 for software H.264 and VideoToolbox for hardware encoding.

FFmpeg source: $ffmpeg_source
FFmpeg source SHA-256: $ffmpeg_sha256
x264 source: $x264_source
x264 source SHA-256: $x264_sha256
Build recipe: scripts/build-macos-arm64-ffmpeg.sh in the PrismReel source release.
EOF
