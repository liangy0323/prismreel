import { queryFreeCcMoodCovers } from './cover-online';
import { queryItunesCover } from './cover-itunes';
import type { HttpFetcher } from './cover-request';
import { performHttpFetch, buildMoodSearchQuery } from './cover-request';
import { validateLocalAudioPath, tryReadEmbeddedCoverFromFile, tryReadSiblingCover } from './cover-local';
import type {
  MusicCoverCandidate,
  ResolvedMusicCoverResult,
  ResolveMusicCoverInput,
  SearchMusicCoverInput,
} from '@prismreel/shared';

/**
 * 执行 4 级零 Key 智能封面解析瀑布流（由用户主动开启智能封面后调用）：
 * 1. 离线秒读本地音频内嵌封面（MP3 APIC / FLAC PICTURE / M4A covr）与同目录封面图；
 * 2. 若允许联网且未命中本地封面，检索免 Key iTunes 曲库高清封面（防串歌时长校验）；
 * 3. 若为无曲库记录的 Demo 小样或仍无封面，自动用英文摄影意境词检索免 Key Openverse CC 候选图；
 * 4. 全部未命中时返回 `source: 'none'`，由渲染内核无感降级为离线艺术封套兜底。
 *
 * @param rawInput 音频路径、歌名、歌手、时长与意境关键词
 */
export const resolveMusicCover = async (rawInput: unknown): Promise<ResolvedMusicCoverResult> => {
  const input = rawInput && typeof rawInput === 'object' ? (rawInput as ResolveMusicCoverInput) : {};
  const allowOnline = input.allowOnline !== false;
  const trackTitle = typeof input.trackTitle === 'string' ? input.trackTitle.trim() : '';
  const artist = typeof input.artist === 'string' ? input.artist.trim() : '';
  const durationSec =
    typeof input.durationSec === 'number' && Number.isFinite(input.durationSec) ? input.durationSec : 0;
  const moodKeywords = typeof input.moodKeywords === 'string' ? input.moodKeywords.trim() : '';
  const searchQuery = buildMoodSearchQuery(moodKeywords, trackTitle, artist);

  const candidates: MusicCoverCandidate[] = [];
  const safePath = validateLocalAudioPath(input.localPath);

  // 第 1 级：本地离线秒读（音频内嵌封面 + 同目录封面图）
  if (safePath) {
    const embedded = await tryReadEmbeddedCoverFromFile(safePath);
    if (embedded) {
      candidates.push(embedded);
    }

    const sibling = await tryReadSiblingCover(safePath);
    if (sibling) {
      candidates.push(sibling);
    }

    if (candidates.length > 0) {
      const primary = candidates[0]!;
      return {
        primary,
        candidates,
        source: primary.source,
        searchQuery,
        message: primary.source === 'embedded' ? '已离线提取音频内嵌专辑封面' : `已加载${primary.title}`,
      };
    }
  }

  // 第 2 级：正规歌曲免 Key iTunes 高清专辑封面
  if (allowOnline && trackTitle) {
    const itunesCover = await queryItunesCover(trackTitle, artist, durationSec);
    if (itunesCover) {
      candidates.push(itunesCover);
      return {
        primary: itunesCover,
        candidates,
        source: 'itunes',
        searchQuery,
        message: '已从曲库匹配高清专辑封面（可随时切换意境图或本地换图）',
      };
    }
  }

  // 第 3 级：Demo 小样 / 非曲库曲目免 Key 开源 CC 意境图并行检索（Openverse + Wikimedia Commons）
  if (allowOnline) {
    // 自动封面仍可降级为本地艺术封套；显式搜图则向导演回传真实的联网失败。
    const moodList = await queryFreeCcMoodCovers(searchQuery, 4).catch(() => []);
    if (moodList.length > 0) {
      const primary = moodList[0]!;
      return {
        primary,
        candidates: moodList,
        source: primary.source,
        searchQuery,
        message: `未命中专辑曲库，已按「${searchQuery}」精选 ${moodList.length} 张开源 CC 意境候选图`,
      };
    }
  }

  return {
    primary: null,
    candidates: [],
    source: 'none',
    searchQuery,
    message: '未找到可用封面，可上传本地图片或搜索意境词。',
  };
};

/**
 * 响应用户手动输入关键词，从免 Key Openverse 与 Wikimedia Commons 开源 CC 图库检索 4~6 张意境候选图
 *
 * @param rawInput 检索关键词、可选歌名与数量上限
 * @param deps 可选 HTTP 请求注入（供单元测试隔离外部网络并验证许可筛选）
 */
export const searchMusicCover = async (
  rawInput: unknown,
  deps?: { fetcher?: HttpFetcher }
): Promise<ResolvedMusicCoverResult> => {
  const input = rawInput && typeof rawInput === 'object' ? (rawInput as Partial<SearchMusicCoverInput>) : {};
  const rawQuery = typeof input.query === 'string' ? input.query.trim() : '';
  const trackTitle = typeof input.trackTitle === 'string' ? input.trackTitle.trim() : '';
  const artist = typeof input.artist === 'string' ? input.artist.trim() : '';
  const limit = typeof input.limit === 'number' && Number.isFinite(input.limit) ? input.limit : 4;

  const searchQuery = buildMoodSearchQuery(rawQuery, trackTitle, artist);
  const freeCcList = await queryFreeCcMoodCovers(searchQuery, limit, deps?.fetcher ?? performHttpFetch);

  if (freeCcList.length > 0) {
    const primary = freeCcList[0]!;
    return {
      primary,
      candidates: freeCcList,
      source: primary.source,
      searchQuery,
      message: `已按「${searchQuery}」找到 ${freeCcList.length} 张开源 CC 意境候选图`,
    };
  }

  return {
    primary: null,
    candidates: [],
    source: 'none',
    searchQuery,
    message: `未找到「${rawQuery || searchQuery}」对应的开源 CC 意境图，可换个关键词或直接选本地图片`,
  };
};
