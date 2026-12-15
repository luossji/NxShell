/**
 * 配置快照协议
 *
 * 本地备份与 Gitee 代码片段共用同一份数据结构，便于互相恢复。
 * 这里只放纯数据常量和校验，避免渲染进程与 ptservices 各自维护一套格式。
 */
const SNAPSHOT_FORMAT = "nxshell-config-snapshot";
const SNAPSHOT_VERSION = 1;
const GIST_FILE_NAME = "nxshell-sync.json";
const BACKUP_FILE_PREFIX = "nxshell-";
const BACKUP_FILE_EXTENSION = ".nxbackup";
const BACKUP_PROFILE_CATEGORY = "backup";
const GITEE_TOKEN_STORAGE = "__NXSHELL_GITEE_TOKEN__";
const SNAPSHOT_PASSPHRASE_STORAGE = "__NXSHELL_SNAPSHOT_PASSPHRASE__";
const SESSION_STORAGE_NAME = "SESSIONS";
const GLOBAL_PROFILE_STORAGE_NAME = "__GLOBAL_PROFILE__";
const MAX_SNAPSHOT_BYTES = 8 * 1024 * 1024;
const DEFAULT_BACKUP_KEEP_COUNT = 10;

const DEFAULT_BACKUP_SETTINGS = {
    giteeSnippetId: "",
    giteeRemoteHash: "",
    giteeLastSyncedAt: "",
    giteeAutoUpload: true,
    saveGiteeToken: true,
    saveSnapshotPassphrase: false,
    localBackupDir: "",
    localAutoBackup: true,
    localEncryptBackup: true,
    localKeepCount: DEFAULT_BACKUP_KEEP_COUNT,
    localLastBackupAt: "",
    lastAutoSyncError: ""
};

function isPlainObject(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function omitMachineSpecificSettings(category, value) {
    const result = isPlainObject(value) ? { ...value } : {};
    if (category === "xterm") {
        delete result.nxconfig;
    }
    if (category === "storage") {
        delete result.configSessionChangeHook;
    }
    delete result.backup;
    return result;
}

/**
 * 只保留可迁移的会话树与用户偏好。
 * 令牌、加密密码、同步版本、机器上的配置目录等不进入快照。
 */
function sanitizeSnapshotContent(content) {
    if (!isPlainObject(content) || !Array.isArray(content.sessions)) {
        throw new Error("配置快照缺少有效的会话数据");
    }
    const profile = isPlainObject(content.profile) ? content.profile : {};
    return {
        sessions: content.sessions,
        profile: {
            xterm: omitMachineSpecificSettings("xterm", profile.xterm),
            storage: omitMachineSpecificSettings("storage", profile.storage)
        }
    };
}

function parseSnapshotEnvelope(text) {
    let envelope;
    try {
        envelope = JSON.parse(text);
    } catch (error) {
        throw new Error("备份文件不是有效的 JSON");
    }
    if (!isPlainObject(envelope) || envelope.format !== SNAPSHOT_FORMAT) {
        throw new Error("不是 NxShell 配置备份文件");
    }
    if (envelope.version !== SNAPSHOT_VERSION) {
        throw new Error(`不支持的配置备份版本（${envelope.version}）`);
    }
    if (envelope.encrypted) {
        if (!isPlainObject(envelope.cipher)) {
            throw new Error("加密备份缺少解密信息");
        }
    } else if (!isPlainObject(envelope.content)) {
        throw new Error("配置备份内容无效");
    }
    return envelope;
}

module.exports = {
    SNAPSHOT_FORMAT,
    SNAPSHOT_VERSION,
    GIST_FILE_NAME,
    BACKUP_FILE_PREFIX,
    BACKUP_FILE_EXTENSION,
    BACKUP_PROFILE_CATEGORY,
    GITEE_TOKEN_STORAGE,
    SNAPSHOT_PASSPHRASE_STORAGE,
    SESSION_STORAGE_NAME,
    GLOBAL_PROFILE_STORAGE_NAME,
    MAX_SNAPSHOT_BYTES,
    DEFAULT_BACKUP_KEEP_COUNT,
    DEFAULT_BACKUP_SETTINGS,
    isPlainObject,
    sanitizeSnapshotContent,
    parseSnapshotEnvelope
};
