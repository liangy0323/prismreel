import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { app } from 'electron';
import { scrubLegacyModelProfiles } from './model-privacy';

/**
 * 应用本地 SQLite 数据库文件名（保存在 Electron userData 目录）
 */
const DATABASE_FILENAME = 'prismreel.db';

/**
 * 当前通用底座 Schema 版本，工坊通过注册函数管理各自的表结构
 */
const CURRENT_SCHEMA_VERSION = 1;

let databaseInstance: DatabaseSync | null = null;
const studioMigrations = new Map<string, (db: DatabaseSync) => void>();

/**
 * 在首次打开数据库前登记工坊迁移函数。迁移与底座初始化共用事务，须支持重复打开。
 */
export const registerStudioSchema = (id: string, migrate: (db: DatabaseSync) => void): void => {
  if (databaseInstance || studioMigrations.has(id))
    throw new Error('无法登记工坊 Schema：数据库已打开或工坊 ID 重复。');
  studioMigrations.set(id, migrate);
};

/**
 * 解析本地 SQLite 数据库文件绝对路径
 */
export const getDatabasePath = (): string => {
  return join(app.getPath('userData'), DATABASE_FILENAME);
};

/**
 * 读取 SQLite 内置 PRAGMA user_version 整数值
 */
const readUserVersion = (db: DatabaseSync): number => {
  const row = db.prepare('PRAGMA user_version').get() as Record<string, unknown> | undefined;
  return typeof row?.user_version === 'number' ? row.user_version : 0;
};

/**
 * 发生跨版本数据库 Schema 迁移前，将既有数据库快照备份至 userData/backups/（最多保留最近 3 份）
 *
 * 备份失败仅记录警告，不阻塞应用正常升级启动。
 */
const backupDatabaseBeforeMigration = (db: DatabaseSync, dbPath: string, fromVersion: number): void => {
  if (!existsSync(dbPath)) {
    return;
  }

  try {
    const backupsDir = join(dirname(dbPath), 'backups');
    mkdirSync(backupsDir, { recursive: true });
    const backupFile = join(backupsDir, `${DATABASE_FILENAME}.v${fromVersion}.${Date.now()}.bak`);
    // 通过 SQLite 生成一致快照，使尚在 WAL 中的已提交数据也进入备份。
    db.prepare('VACUUM INTO ?').run(backupFile);

    const existing = readdirSync(backupsDir)
      .filter((name) => name.startsWith(`${DATABASE_FILENAME}.v`) && name.endsWith('.bak'))
      .map((name) => {
        const fullPath = join(backupsDir, name);
        return { fullPath, mtimeMs: statSync(fullPath).mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);

    for (const stale of existing.slice(3)) {
      rmSync(stale.fullPath, { force: true });
    }
  } catch (error) {
    console.warn('[database] Schema 升级前自动备份失败，将继续执行幂等迁移:', error);
  }
};

/**
 * 执行幂等增量 Schema 迁移，确保冷启动与版本升级时表结构一致
 */
const applySchemaMigrations = (db: DatabaseSync, dbPath: string): void => {
  const version = readUserVersion(db);
  if (version > 0 && version < CURRENT_SCHEMA_VERSION) {
    backupDatabaseBeforeMigration(db, dbPath, version);
  }

  let redacted: boolean;
  db.exec('BEGIN IMMEDIATE');
  try {
    if (version < CURRENT_SCHEMA_VERSION) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS ai_models (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          provider TEXT NOT NULL,
          base_url TEXT NOT NULL,
          model_id TEXT NOT NULL,
          api_key_encrypted TEXT NOT NULL DEFAULT '',
          api_key_hint TEXT NOT NULL DEFAULT '',
          is_default INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
  
        CREATE INDEX IF NOT EXISTS idx_ai_models_default_updated
          ON ai_models (is_default DESC, updated_at DESC);
      `);
      db.exec(`PRAGMA user_version = ${CURRENT_SCHEMA_VERSION}`);
    }
    redacted = scrubLegacyModelProfiles(db);
    for (const migrate of studioMigrations.values()) migrate(db);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  if (redacted) db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
};

/**
 * 懒初始化并返回应用级 SQLite 数据库单例（基于 Electron 45 内置 Node 24 node:sqlite）
 */
export const getDatabase = (): DatabaseSync => {
  if (databaseInstance) {
    return databaseInstance;
  }

  const dbPath = getDatabasePath();
  mkdirSync(dirname(dbPath), { recursive: true });

  const db = new DatabaseSync(dbPath);
  try {
    db.exec('PRAGMA busy_timeout = 5000;');
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA foreign_keys = ON;');
    db.exec('PRAGMA secure_delete = ON;');
    applySchemaMigrations(db, dbPath);
  } catch (error) {
    db.close();
    throw error;
  }

  databaseInstance = db;
  return db;
};

/**
 * 应用退出前安全关闭 SQLite 连接，确保 WAL 日志落盘且不残留文件句柄
 */
export const closeDatabase = (): void => {
  if (!databaseInstance) {
    return;
  }

  try {
    databaseInstance.close();
  } finally {
    databaseInstance = null;
  }
};
