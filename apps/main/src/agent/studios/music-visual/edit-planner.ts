import {
  MUSIC_EDIT_TOOLS,
  MUSIC_FOREGROUND_LABELS,
  MUSIC_FOREGROUND_LAYERS,
  MUSIC_VISUAL_OPERATIONS,
  parseMusicEditPlan,
  stripLocalPathsFromText,
} from '@prismreel/shared';
import type { StudioTaskDefinition } from '@/types';
import { parseDirectorJson } from '../../modules/director-parser';
import { isPlainRecord } from '../../modules/director-values';
import { musicTools } from './tools';

const rules = [
  '你只负责解析音乐舞台的本轮编辑意图。返回一个 JSON 对象，不输出代码、解释或工具调用。',
  '必填 visual，从 ' +
    MUSIC_VISUAL_OPERATIONS.join('、') +
    ' 中选一个。keep 只改参数，image 只编辑图片，overlay 在实图上生成或更改光效，shader 创作二维全屏画面，scene-3d 制作三维主体，original 未指定形式的全新创作，preset 从现有舞台中挑选并应用（包括首次选景），answer 纯问答，clarify 目标有歧义。',
  'photos 按 images 数组的原顺序逐一标注 background 或 reference，最多一张背景。尊重已经指定的 role。仅有图片不等于用作背景。主画面为图片时默认保留它，只有明确要求替换主画面才返回 replace:true。',
  '只在需要改变图片时写 frame。fitMode 是 contain 或 cover。完整显示用 contain 和 zoom:1。zoom 是绝对倍率 0.25 到 3，scaleBy 是相对倍率，两者互斥。overlayOpacity 是光效强度 0 到 0.45。可选 dim、blur、focalX、focalY、drift、beatZoom、panParallax。不要用图片缩放修改歌词或光效。',
  '根据用户原话判断是否需要跟拍。默认不加节拍，动效或配乐本身不等于跟拍。需要律动时修改对应场景或光效，只有用户希望镜头跟拍时才用 beatZoom。',
  '只有用户指定画幅时写 aspectRatio，值为 16:9、9:16、1:1。tools 为需要额外编辑的参数组名称数组，仅从 ' +
    MUSIC_EDIT_TOOLS.join('、') +
    ' 选择。不要授权未要求的操作。只调相机选 keep 和 patch_3d_camera。',
  'scene.foreground 是独立前景层。仅修改其可见性时用 keep 和 set_foreground_visibility。' +
    musicTools.set_foreground_visibility.description,
  '根据当前真实舞台、上次生效操作和上下文解析省略的主语。有多个可能对象而无法区分时用 clarify。不要臆造图片内容。',
].join('\n');

/**
 * 旧工程使用布尔开关。若制作台提供了实际可见性，也只读取已注册图层的状态，不接受外部说明文字。
 */
const foregroundSummary = (raw: unknown) => {
  if (!isPlainRecord(raw)) return;
  const layers: Record<string, unknown> = {};
  for (const key of MUSIC_FOREGROUND_LAYERS) {
    const layer = raw[key];
    if (typeof layer === 'boolean') layers[key] = layer;
    else if (isPlainRecord(layer) && typeof layer.enabled === 'boolean' && typeof layer.visible === 'boolean') {
      layers[key] = { enabled: layer.enabled, visible: layer.visible, label: MUSIC_FOREGROUND_LABELS[key] };
    }
  }
  return layers;
};

/**
 * 解析目标时只提供结构摘要，不传场景源码、图片字节、路径与模型凭据。
 */
export const planMusicEdit: StudioTaskDefinition = {
  run: async (payload, { streamLlm, signal }) => {
    if (typeof payload.prompt !== 'string' || !payload.prompt.trim()) return null;
    const images = Array.isArray(payload.images)
      ? payload.images.filter(isPlainRecord).map(({ name, role }) => ({
          name: typeof name === 'string' ? name.split(/[\\/]/).pop() : undefined,
          role: role === 'background' || role === 'reference' ? role : 'auto',
        }))
      : [];
    const scene = isPlainRecord(payload.scene) ? payload.scene : {};
    const summary = {
      prompt: stripLocalPathsFromText(payload.prompt),
      images,
      visualIntent: payload.visualIntent,
      scene: {
        mode: scene.mode,
        aspectRatio: scene.aspectRatio,
        hasImage: scene.hasImage,
        hasOverlay: scene.hasOverlay,
        foreground: foregroundSummary(scene.foreground),
        zoom: scene.zoom,
        fitMode: scene.fitMode,
      },
      lastEdits: Array.isArray(payload.lastEdits)
        ? payload.lastEdits.filter((item) => typeof item === 'string').slice(-12)
        : [],
      history: Array.isArray(payload.history)
        ? payload.history
            .filter((item): item is string => typeof item === 'string')
            .slice(-3)
            .map((text) => stripLocalPathsFromText(text).slice(0, 320))
        : [],
    };
    const requestPlan = async (retry: boolean) => {
      const result = await streamLlm([
        {
          role: 'system',
          content: retry
            ? rules +
              '\n上次没有得到有效计划。仅返回单个 JSON 对象，只保留 visual 和本轮必要的合法字段。主画面操作由 visual 指定，不能填入 tools。'
            : rules,
        },
        { role: 'user', content: JSON.stringify(summary) },
      ]);
      signal.throwIfAborted();
      if (result.finishReason === 'length') return null;
      // 只接收一份计划，避免从多份候选里任意挑一份执行。允许围栏外有简短说明。
      const parts = result.text.trim().split('```');
      const text =
        parts.length === 3 && !/[{}]/.test(parts[0] + parts[2])
          ? parts[1].trim().replace(/^json\s*/i, '')
          : result.text;
      try {
        const raw = parseDirectorJson(text);
        if (!isPlainRecord(raw)) return null;
        // 一些模型显式输出未填写的可选项。仅省略协议声明过的空值，未知字段仍由共享校验拒绝。
        for (const key of ['photos', 'tools', 'frame', 'replace', 'aspectRatio']) {
          if (raw[key] === null) delete raw[key];
        }
        return parseMusicEditPlan(raw) ?? null;
      } catch {
        return null;
      }
    };
    const plan = await requestPlan(false);
    // 图片已有本地构图回退。纯文本或音频没有可安全推断的操作，仅对格式失败重试一次。
    if (plan || images.length) return plan;
    signal.throwIfAborted();
    return requestPlan(true);
  },
};
