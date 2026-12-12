const queues = new Map<string, Promise<void>>();

/**
 * 串行化同一归属目录的导入、复制与删除，保证删除清理排在已受理的写操作之后。
 */
export const withOwnerAssets = async <T>(id: string, action: () => Promise<T>): Promise<T> => {
  const key = id.toLowerCase();
  const previous = queues.get(key) ?? Promise.resolve();
  const result = previous.then(action);
  const tail = result.then(
    () => {},
    () => {}
  );
  queues.set(key, tail);
  try {
    return await result;
  } finally {
    if (queues.get(key) === tail) queues.delete(key);
  }
};
