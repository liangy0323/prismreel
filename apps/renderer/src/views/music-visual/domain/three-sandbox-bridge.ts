import { IPC_CHANNELS, PORT_BRIDGE_TAG } from '@prismreel/shared';
import type { Custom3DProgramSpec, PortBridgeWindowMessage } from '@prismreel/shared';

import { registerThreeSandboxConnector } from '@/engine/three/three-sandbox-client';
import type { ResolveImage } from '@/types';

let registered = false;

/**
 * 在渲染端工作台或离线导出启动前，将桌面 Preload 的受控 3D 沙箱端口桥接注入纯 TS 渲染内核。
 */
export const ensureThreeSandboxConnected = (): void => {
  if (registered) return;
  if (typeof window === 'undefined' || !window.electronAPI?.musicVisual?.connect3DSandbox) return;
  registered = true;
  registerThreeSandboxConnector(
    () =>
      new Promise<MessagePort>((resolve, reject) => {
        const timer = setTimeout(() => {
          window.removeEventListener('message', onMessage);
          reject(new Error('连接隔离 3D 沙箱端口超时。'));
        }, 8_000);

        const onMessage = (event: MessageEvent): void => {
          const data = event.data as Partial<PortBridgeWindowMessage> | undefined;
          if (
            event.source !== window ||
            data?.tag !== PORT_BRIDGE_TAG ||
            data.channel !== IPC_CHANNELS.MUSIC_THREE_SANDBOX_PORT
          ) {
            return;
          }
          const [port] = event.ports;
          if (!port) return;
          clearTimeout(timer);
          window.removeEventListener('message', onMessage);
          resolve(port);
        };

        window.addEventListener('message', onMessage);
        void window.electronAPI!.musicVisual.connect3DSandbox().catch((error: unknown) => {
          clearTimeout(timer);
          window.removeEventListener('message', onMessage);
          reject(error instanceof Error ? error : new Error('启动隔离 3D 沙箱失败。'));
        });
      })
  );
};

/**
 * 解析程序化 3D 作品登记的全部受控纹理槽位图片；任何登记槽位缺失时显式抛错，绝不静默替换。
 */
export const resolveProgramSlotImages = async (
  program: Custom3DProgramSpec | undefined,
  resolveImage: ResolveImage
): Promise<Record<string, TexImageSource | null> | undefined> => {
  if (!program || !Object.keys(program.textureSlots).length) return undefined;
  const entries = await Promise.all(
    Object.entries(program.textureSlots).map(async ([slot, assetId]) => {
      const image = await resolveImage(assetId);
      if (!image) {
        throw new Error(`3D 纹理槽位「${slot}」引用的工程素材（${assetId}）不存在或未能解码，请重新关联图片。`);
      }
      return [slot, image] as const;
    })
  );
  return Object.fromEntries(entries);
};
