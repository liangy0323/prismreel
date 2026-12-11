/**
 * 将多声道 PCM 分到时间桶。按每桶峰值描画，相对整轨最大峰值归一化。
 */
export const measureWaveformPeaks = (channels: readonly Float32Array[], bucketCount = 240): number[] => {
  const length = channels[0]?.length ?? 0;
  const count = Math.min(length, bucketCount);
  if (count < 1) return [];

  const peaks = Array.from({ length: count }, () => 0);
  let largest = 0;
  for (let bucket = 0; bucket < count; bucket += 1) {
    const start = Math.floor((bucket * length) / count);
    const end = Math.floor(((bucket + 1) * length) / count);
    const stride = Math.max(1, Math.floor((end - start) / 256));
    let peak = 0;
    for (const channel of channels) {
      for (let offset = start; offset < end; offset += stride) {
        peak = Math.max(peak, Math.abs(channel[offset] ?? 0));
      }
    }
    peaks[bucket] = peak;
    largest = Math.max(largest, peak);
  }
  return largest > 0 ? peaks.map((peak) => peak / largest) : peaks;
};

/**
 * 独立解码低采样率波形预览，保持原播放器、音质和时间轴不受影响。
 */
export const readWaveformPeaks = async (file: File, signal: AbortSignal): Promise<number[]> => {
  const bytes = await file.arrayBuffer();
  signal.throwIfAborted();
  const decoder = new OfflineAudioContext(1, 1, 12000);
  const decoded = await decoder.decodeAudioData(bytes);
  signal.throwIfAborted();
  const channels = Array.from({ length: decoded.numberOfChannels }, (_, index) => decoded.getChannelData(index));
  return measureWaveformPeaks(channels);
};
