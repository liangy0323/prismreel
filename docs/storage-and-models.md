# 本地存储与模型配置

工程、模板和模型配置由 Electron 主进程保管。以下路径均相对于 `app.getPath('userData')`。导出的 MP4 写入用户选定或平台推荐的成片目录。[数据库入口](../apps/main/src/core/database-service.ts) · [导出目录规则](../apps/main/src/core/export-dir-resolver.ts)

| 位置                 | 保存内容                                                         | 使用方式                                                                |
| -------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `config.json`        | 桌面主题、强调色、窗口位置与最大化状态、自定义导出目录、更新偏好 | electron-store 读写，例如窗口创建前先读主题，使首帧背景与上次设置一致。 |
| `prismreel.db`       | 模型记录、工程舞台、歌词与裁剪区域、模板、导演消息与快照         | 主进程按需打开 `node:sqlite` 的 DatabaseSync 单例。                     |
| `assets/<归属编号>/` | 工程或模板的受控图片、清单和音轨目录                             | 渲染端通过工坊 API 凭编号导入、列出和重读。                             |
| `backups/`           | 通用数据库跨版本迁移前生成的数据库快照                           | 快照涵盖 SQLite 中已提交的数据。图片、音频和系统凭据依赖单独保存。      |

## 数据库和迁移

通用底座当前使用 `PRAGMA user_version = 1`。音乐工坊在首次打开数据库前，以 `registerStudioSchema` 注册幂等的建表函数，以 `registerStudioIpc` 注册请求处理器。首次使用时开启 WAL、外键、5 秒锁等待和安全删除。通用建表、旧模型配置清洗与各工坊迁移在一个 `BEGIN IMMEDIATE` 事务内执行，失败时回滚。工坊表的创建不单独占用一个通用库版本。[通用建库与迁移](../apps/main/src/core/database-service.ts) · [音乐工坊注册](../apps/main/src/studios/music-visual/index.ts)

| 表                            | 记录与关联                                                                                                                                                                       |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ai_models`                   | 供应商、端点、远端模型 ID、密钥密文与掩码、默认标记及时间戳。设置页用本地记录 ID 选择模型。                                                                                      |
| `music_projects`              | 提示词、画幅、模型引用、当前舞台 JSON（含开放声场 `audioDsp` 与版本化程序化 3D `custom3dProgram`，旧工程无损兼容）、激活版本、音轨编号、歌词和裁剪范围。最近作品按更新时间排序。 |
| `music_templates`             | 模板标题、序列化模板记录及创建时间。模板拥有独立的资产归属。                                                                                                                     |
| `music_director_messages`     | 按工程与消息编号保存对话、版本快照和动作轨迹。删除工程会级联删除对应消息。                                                                                                       |
| `music_pending_asset_cleanup` | 记录需要回收的资产归属，使文件回收可在中断后重试。                                                                                                                               |

`commitMusicDirectorTurn` 在同一事务中写入本轮消息、舞台及激活版本。工程和模板的文件操作经各自归属队列串行执行。复制模板资产时先准备独立副本再提交，删除时保留待清理记录，恢复流程完成文件回收后清除标记。[音乐工坊表定义](../apps/main/src/studios/music-visual/schema.ts) · [工程与模板事务](../apps/main/src/studios/music-visual/project-service.ts)

当数据库已有正数版本且低于新的通用版本时，迁移前用 `VACUUM INTO` 在 `backups/` 创建一致性快照，按时间保留最近三份。库版本为 0 的首次初始化直接建表。备份整套工作区时，退出应用后另行保存 `assets/` 和 `config.json`。在另一台设备上使用模型前，应准备好重新录入凭据。[快照规则](../apps/main/src/core/database-service.ts) · [偏好键](../apps/main/src/core/store-service.ts)

## BYOK 模型密钥

写入模型时，主进程先校验 HTTP(S) 接口地址，拒绝含账号、密码或已识别凭据参数的端点。非空 API Key 经 `safeStorage.encryptStringAsync` 加密，再将密文字节编码为 Base64 保存于 `api_key_encrypted`。系统安全存储不可用或 Linux 选用 `basic_text` 后端时，应用拒绝保存非空密钥。[端点与旧记录清洗](../apps/main/src/core/model-privacy.ts) · [加密实现](../apps/main/src/core/secret-service.ts)

模型列表提供 `hasApiKey` 与 `apiKeyHint`。长度不超过八个字符的密钥全部掩码。普通更新沿用已有密文，只有明确清除操作或提供新密钥才会修改该列。导演请求选定模型时才解密。系统提示应轮换时，主进程按原密文条件写回新的加密结果。旧记录中可识别的 URL 凭据及不安全的短提示会在开库时清洗。[模型读写与默认项](../apps/main/src/core/model-service.ts) · [导演运行机制](./director.md)

## 音轨和受控图片

音轨导入支持 WAV、MP3、FLAC、M4A、AAC 与 OGG，单文件上限为 150 MiB。主进程先在临时目录写入 `track.<扩展名>` 和 `info.json`，有原始路径时还会读取同名 LRC 及可用的同目录封面，随后把完整目录改名为工程下的 `audio-<UUID>`。重开时根据工程编号和音轨编号读取副本。[音轨导入与定位](../apps/main/src/studios/music-visual/audio-service.ts)

图片入口检查 PNG、JPEG 或 WebP 的字节签名及实际解码结果，原始文件上限 50 MiB。最长边超过 2560 像素时等比缩小。主进程生成资产编号与磁盘文件名，验证归属目录和文件路径。归属目录内的 `manifest.json` 记录显示文件名、实际 MIME、尺寸、字节数及可用署名。新清单先写同目录临时文件，再原子替换。提交清单失败会回滚本次新增的图片。模板复制时使用 `tpl-<模板编号>` 作为独立归属。[图片规范化](../apps/main/src/studios/music-visual/asset-service.ts) · [资产导入](../apps/main/src/studios/music-visual/asset-store.ts) · [清单与路径规则](../apps/main/src/studios/music-visual/asset-manifest.ts)

## 歌词来源

随音轨指定的歌词优先。未指定时先读内嵌标签，再查找同名文件。默认不联网检索歌词。手动点击匹配或开启导入时在线匹配后，本地无结果时可向 [LRCLIB](https://lrclib.net/docs) 发送歌名、歌手、专辑与时长。不会上传音频或本地路径。[元数据解析与搜索](../apps/main/src/studios/music-visual/lyrics.ts)

## 三级免 Key 封面检索

1. **本地音轨。** 优先读取内嵌封面，例如 MP3 的 APIC、FLAC 的 PICTURE、M4A 的 covr，再检查同目录已有图片。
2. **开放图库。** Openverse 与 Wikimedia Commons 检索意境词。在线候选仅接受明确匹配的 CC0、PDM、CC BY、CC BY-SA 标记，过滤缺失、未知或受限的许可。选用图片时保留可用的标题、作者、许可及来源页，供发布者核对署名和许可条件。
3. **无匹配结果。** 主进程返回空候选与提示，制作台保留现有画面。用户可换用本地图片或调整关键词。关闭联网检索时仅执行本地查找。

[检索顺序](../apps/main/src/studios/music-visual/cover-service.ts) · [许可识别与下载](../apps/main/src/studios/music-visual/cover-request.ts) · [制作台选图](../apps/renderer/src/views/music-visual/composables/use-music-cover.ts)
