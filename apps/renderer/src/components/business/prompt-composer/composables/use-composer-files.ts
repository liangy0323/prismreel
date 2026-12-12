import { getElectronApi } from '@/utils';
import type { ComposerAttachment, ComposerAttachmentKind, UseComposerFilesOptions, ComposerFiles } from '@/types';

/**
 * 根据 MIME 类型或文件名后缀推导附件语义分类
 */
export const classifyAttachmentKind = (name: string, mimeType = ''): ComposerAttachmentKind => {
  const mime = mimeType.toLowerCase();
  const lower = name.toLowerCase();
  if (mime.startsWith('audio/') || /\.(mp3|wav|flac|aac|ogg|m4a)$/.test(lower)) {
    return 'audio';
  }
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg)$/.test(lower)) {
    return 'image';
  }
  if (mime.startsWith('video/') || /\.(mp4|mov|webm|mkv)$/.test(lower)) {
    return 'video';
  }
  return 'other';
};

const matchesAcceptByMeta = (fileName: string, mimeType: string, rules: string[]): boolean => {
  if (rules.length === 0) {
    return true;
  }

  const lowerName = fileName.toLowerCase();
  const lowerMime = mimeType.toLowerCase();

  return rules.some((rawRule) => {
    const rule = rawRule.trim().toLowerCase();
    if (!rule) return true;
    if (rule.startsWith('.')) return lowerName.endsWith(rule);
    if (rule.endsWith('/*')) return lowerMime.startsWith(rule.slice(0, -1));
    return lowerMime === rule;
  });
};

/**
 * 格式化文件体积
 */
export const formatFileSize = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

/**
 * 管理通用创作输入框的拖拽交互、附件校验与增删队列
 */
export const useComposerFiles = (options: UseComposerFilesOptions): ComposerFiles => {
  const attachmentList = ref<ComposerAttachment[]>([]);
  const isDraggingOver = ref(false);
  const fileNotice = ref('');

  let dragDepth = 0;
  let attachmentSeq = 0;

  const addFiles = (files: FileList | File[]): ComposerAttachment[] => {
    const incoming = Array.from(files);
    if (incoming.length === 0) {
      return [];
    }

    const acceptRules = toValue(options.accept);
    const maxFiles = toValue(options.maxFiles);
    const maxFileSizeMb = toValue(options.maxFileSizeMb);
    const maxBytes = maxFileSizeMb * 1024 * 1024;

    const added: ComposerAttachment[] = [];
    const warnings: string[] = [];

    for (const file of incoming) {
      if (attachmentList.value.length + added.length >= maxFiles) {
        warnings.push(`最多附带 ${maxFiles} 个文件`);
        break;
      }

      if (!matchesAcceptByMeta(file.name, file.type, acceptRules)) {
        warnings.push(`不支持的文件格式：${file.name}`);
        continue;
      }

      if (maxBytes > 0 && file.size > maxBytes) {
        warnings.push(`${file.name} 超过 ${maxFileSizeMb} MB 上限`);
        continue;
      }

      const isDuplicate = [...attachmentList.value, ...added].some(
        (item) =>
          item.file !== null &&
          item.name === file.name &&
          item.size === file.size &&
          item.file.lastModified === file.lastModified
      );
      if (isDuplicate) continue;

      attachmentSeq += 1;
      added.push({
        id: `attachment-${Date.now()}-${attachmentSeq}`,
        name: file.name,
        kind: classifyAttachmentKind(file.name, file.type),
        size: file.size,
        mimeType: file.type,
        localPath: getElectronApi()?.file.getPathForFile(file) || null,
        file,
      });
    }

    if (added.length > 0) {
      attachmentList.value = [...attachmentList.value, ...added];
    }

    fileNotice.value = warnings[0] ?? '';
    return added;
  };

  const addConfirmedLocalPath = (localPath: string, fileName: string): ComposerAttachment | null => {
    const trimmedPath = localPath.trim();
    const displayName = fileName.trim();
    if (!trimmedPath || !displayName) {
      return null;
    }

    const maxFiles = toValue(options.maxFiles);
    if (attachmentList.value.length >= maxFiles) {
      fileNotice.value = `最多附带 ${maxFiles} 个文件`;
      return null;
    }

    const acceptRules = toValue(options.accept);
    const guessedMime = displayName.toLowerCase().endsWith('.png')
      ? 'image/png'
      : displayName.toLowerCase().endsWith('.webp')
        ? 'image/webp'
        : /\.(jpe?g)$/i.test(displayName)
          ? 'image/jpeg'
          : '';
    if (!matchesAcceptByMeta(displayName, guessedMime, acceptRules)) {
      fileNotice.value = `不支持的文件格式：${displayName}`;
      return null;
    }

    const exists = attachmentList.value.some(
      (item) => item.localPath && item.localPath.toLowerCase() === trimmedPath.toLowerCase()
    );
    if (exists) {
      fileNotice.value = '';
      return null;
    }

    attachmentSeq += 1;
    const item: ComposerAttachment = {
      id: `attachment-${Date.now()}-${attachmentSeq}`,
      name: displayName,
      kind: classifyAttachmentKind(displayName, guessedMime),
      size: 0,
      mimeType: guessedMime,
      localPath: trimmedPath,
      file: null,
    };
    attachmentList.value = [...attachmentList.value, item];
    fileNotice.value = '';
    return item;
  };

  const removeAttachment = (id: string): void => {
    attachmentList.value = attachmentList.value.filter((item) => item.id !== id);
    fileNotice.value = '';
  };

  const clearAttachments = (): void => {
    attachmentList.value = [];
    fileNotice.value = '';
  };

  const clearFileNotice = (): void => {
    fileNotice.value = '';
  };

  const hasDraggedFiles = (event: DragEvent): boolean => Boolean(event.dataTransfer?.types.includes('Files'));

  const handleDragEnter = (event: DragEvent): void => {
    if (!toValue(options.allowDrop) || !hasDraggedFiles(event)) return;
    event.preventDefault();
    dragDepth += 1;
    isDraggingOver.value = true;
  };

  const handleDragOver = (event: DragEvent): void => {
    if (!toValue(options.allowDrop) || !hasDraggedFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy';
    }
  };

  const handleDragLeave = (event: DragEvent): void => {
    if (!toValue(options.allowDrop)) return;
    event.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      isDraggingOver.value = false;
    }
  };

  const handleDrop = (event: DragEvent): ComposerAttachment[] => {
    if (!toValue(options.allowDrop)) return [];
    event.preventDefault();
    dragDepth = 0;
    isDraggingOver.value = false;

    const files = event.dataTransfer?.files;
    if (!files || files.length === 0) return [];
    return addFiles(files);
  };

  return {
    attachmentList,
    isDraggingOver,
    fileNotice,
    addFiles,
    addConfirmedLocalPath,
    removeAttachment,
    clearAttachments,
    clearFileNotice,
    handleDragEnter,
    handleDragOver,
    handleDragLeave,
    handleDrop,
  };
};
