import type { LocalImageBinaryPayload, MusicProjectImageAssetSummary } from '@prismreel/shared';

/**
 * 工程可持久化的三种位图格式，分别为 PNG、JPEG 和 WebP。
 */
export type SupportedImageMime = 'image/png' | 'image/jpeg' | 'image/webp';

/**
 * 落盘清单单条资产元数据
 */
export interface StoredAssetManifestEntry extends MusicProjectImageAssetSummary {
  /**
   * 资产目录内由主进程分配的相对文件名
   */
  diskFileName: string;
  /**
   * 图片写入受控目录的毫秒时间戳
   */
  importedAt: number;
}

/**
 * 图像解码与尺寸规范化钩子返回结构
 */
export interface NormalizedImageOutput {
  /**
   * 经解码校验及缩放后可安全落盘的图像数据
   */
  bytes: Uint8Array;
  /**
   * 与输出字节实际编码一致的媒体类型
   */
  mimeType: SupportedImageMime;
  /**
   * 处理后的像素宽度
   */
  width: number;
  /**
   * 处理后的像素高度
   */
  height: number;
}

/**
 * 跨归属方复制受控图片资产入参（用于项目 ↔ 模板之间建立独立资产副本）
 */
export interface CopyImageAssetInput {
  /**
   * 源工程或模板标识
   */
  fromOwnerId: string;
  /**
   * 在源目录清单中查询的图片标识
   */
  assetId: string;
  /**
   * 保存独立副本的目标工程或模板标识
   */
  toOwnerId: string;
}

/**
 * 项目图片资产存储服务外部依赖（便于单元测试隔离 Electron 运行时与故障注入）
 */
export interface ProjectImageAssetStoreDeps {
  /**
   * 返回存放全部项目与模板图片资产的根目录绝对路径（如 `userData/assets`）
   */
  getAssetsRootDir: () => string;

  /**
   * 解码校验真实像素并在超限时等比缩放图片
   */
  decodeAndNormalizeImage: (
    rawBytes: Uint8Array,
    detectedMime: SupportedImageMime
  ) => Promise<NormalizedImageOutput> | NormalizedImageOutput;

  /**
   * 可选清单写入钩子（供单元测试注入写入失败故障，默认执行临时文件原子替换）
   */
  writeManifest?: (ownerDir: string, entries: StoredAssetManifestEntry[]) => Promise<void>;
}

/**
 * 内嵌二进制封面提取结果
 */
export interface ExtractedEmbeddedCover {
  /**
   * 根据文件内容检测到的图片格式
   */
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  /**
   * 从音轨元数据中提取的封面图像
   */
  bytes: Uint8Array;
}

/**
 * Openverse 搜索响应中构建封面候选所需的字段。
 */
export interface OpenverseSearchResult {
  /**
   * 搜索命中的图片和许可信息，空响应可能省略列表
   */
  results?: {
    /**
     * 图库内的资源编号
     */
    id?: string;
    /**
     * 来源页面提供的作品名称
     */
    title?: string;
    /**
     * 原始图片地址
     */
    url?: string;
    /**
     * 候选列表使用的缩略图地址
     */
    thumbnail?: string;
    /**
     * 用于许可署名的原始作品页面
     */
    foreign_landing_url?: string;
    /**
     * 创作者的公开署名
     */
    creator?: string;
    /**
     * 开放许可的简称
     */
    license?: string;
    /**
     * 对应许可的版本
     */
    license_version?: string;
    /**
     * 来源声明的像素宽度
     */
    width?: number;
    /**
     * 来源声明的像素高度
     */
    height?: number;
  }[];
}

/**
 * 维基共享资源的页面及图片授权信息，接口可以省略未命中的字段。
 */
export interface WikimediaCommonsSearchResult {
  /**
   * 查询返回的页面集合及图片说明，未命中时可以缺失
   */
  query?: {
    /**
     * 按页面标识索引的检索结果
     */
    pages?: Record<
      string,
      {
        /**
         * 共享资源页面的编号
         */
        pageid?: number;
        /**
         * 图库页面标题
         */
        title?: string;
        /**
         * 各版本图片的元数据列表
         */
        imageinfo?: {
          /**
           * 原图下载地址
           */
          url?: string;
          /**
           * 缩略图下载地址
           */
          thumburl?: string;
          /**
           * 可用于溯源的图片说明页
           */
          descriptionurl?: string;
          /**
           * 服务端声明的媒体类型
           */
          mime?: string;
          /**
           * 原图像素宽度
           */
          width?: number;
          /**
           * 原图像素高度
           */
          height?: number;
          /**
           * 包含作者和授权信息的扩展元数据
           */
          extmetadata?: {
            /**
             * 作者元数据条目
             */
            Artist?: {
              /**
               * 许可简称条目
               */
              value?: string;
            };
            /**
             * 原始作者文本，展示前需去除标记
             */
            LicenseShortName?: {
              /**
               * 需经过许可白名单校验的原始文本
               */
              value?: string;
            };
          };
        }[];
      }
    >;
  };
}

/**
 * 向封面服务注入的网络请求实现，便于测试替换真实网络。
 */
export type HttpFetcher = (url: string, init: RequestInit) => Promise<Response>;

/**
 * 工程图片资产的受控读写操作
 */
export interface ProjectImageAssetStore {
  /**
   * 校验图片并写入所属工程
   */
  importImageAsset: (rawInput: unknown) => Promise<MusicProjectImageAssetSummary>;
  /**
   * 按归属读取图片内容
   */
  readImageAsset: (rawInput: unknown) => Promise<LocalImageBinaryPayload>;
  /**
   * 跨工程或模板建立图片副本
   */
  copyImageAsset: (rawInput: CopyImageAssetInput) => Promise<MusicProjectImageAssetSummary>;
  /**
   * 列出指定工程或模板的图片
   */
  listImageAssets: (rawOwnerId: unknown) => Promise<MusicProjectImageAssetSummary[]>;
  /**
   * 清理指定归属方的图片资产
   */
  cleanupProjectAssets: (rawOwnerId: unknown) => Promise<void>;
}

/**
 * 仅供主进程使用的受控音频位置
 */
export interface LocalAudioLocation {
  /**
   * 展示用的原始文件名
   */
  fileName: string;
  /**
   * 经过工程归属校验的本地音轨路径
   */
  path: string;
}

/**
 * 从受控音轨读取的本地文件内容
 */
export interface LocalAudioFile {
  /**
   * 供解码器识别格式的音频文件名
   */
  fileName: string;
  /**
   * 按音频体积上限读取的字节
   */
  data: Buffer;
}

/**
 * 从音轨标签或文件名解析出的歌词匹配信息
 */
export interface TrackTags {
  /**
   * 曲名，缺失时从文件名推断
   */
  trackTitle: string;
  /**
   * 歌手名，无法识别时为空字符串
   */
  artist: string;
  /**
   * 标签中的专辑名
   */
  album: string | undefined;
  /**
   * 音频时长，单位为秒
   */
  duration: number | undefined;
  /**
   * 优先选用带时间戳的内嵌歌词
   */
  lyrics: string;
}

/**
 * LRCLIB 接口返回的单条候选歌词记录
 */
export interface LrclibCandidate {
  /**
   * 候选曲名
   */
  trackName?: unknown;
  /**
   * 候选歌手名
   */
  artistName?: unknown;
  /**
   * 候选曲目时长，单位为秒
   */
  duration?: unknown;
  /**
   * 带时间戳的 LRC 歌词正文
   */
  syncedLyrics?: unknown;
}
