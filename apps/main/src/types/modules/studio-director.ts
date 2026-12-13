import type { AgentServerMessage, DirectorProgressStage, StudioTurnRequest, StudioTurnResult } from '@prismreel/shared';

import type { ResolvedModelCredentials } from './database';
import type { BuiltInWebSearchRunner } from './tool-session';

/**
 * 单个回合可选注入的底座只读运行时能力。
 */
export interface DirectorChannelRuntime {
  /**
   * 开启联网搜索时注入的主进程代理检索函数。
   */
  webSearch?: BuiltInWebSearchRunner;
}

/**
 * 单个制作台端口的工具会话通道。重连、切工程或主动清空时丢弃协议历史。
 */
export interface DirectorToolChannel {
  /**
   * 在本轮凭据及取消范围内运行模型，工具往返经同一个端口完成。
   */
  run: (
    request: StudioTurnRequest,
    credentials: ResolvedModelCredentials,
    signal: AbortSignal,
    send: SendDirectorEvent,
    runtime?: DirectorChannelRuntime
  ) => Promise<StudioTurnResult>;
  /**
   * 接收等待中的调用结果，拒绝不匹配的编号与错误结构。
   */
  receive: (requestId: string, results: unknown) => void;
  /**
   * 端口断开时无条件清理，指定编号时只关闭匹配的会话。
   */
  close: (toolSessionId?: string) => void;
}

/**
 * 经工坊协议校验的回合请求。
 */
export type StudioRequest = StudioTurnRequest;

/**
 * 向当前导演回合的消息端口发送事件。
 */
export type SendDirectorEvent = (message: AgentServerMessage) => void;

/**
 * 报告当前执行阶段和可以直接展示的进度文案。
 */
export type ReportDirectorStage = (stage: DirectorProgressStage, message: string) => void;
