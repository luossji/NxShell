/**
 * 配置变更后的自动同步调度状态。
 *
 * 恢复备份会写回会话配置，这里用计数式暂停避免恢复触发新一轮上传或备份。
 */
const AUTO_SYNC_DEBOUNCE_MS = 1500;

let suppressionCount = 0;
let debounceTimer = null;

export async function withConfigSyncSuppressed(task) {
    suppressionCount++;
    try {
        return await task();
    } finally {
        suppressionCount--;
    }
}

export function isConfigSyncSuppressed() {
    return suppressionCount > 0;
}

export function scheduleConfigAutoSync() {
    if (isConfigSyncSuppressed()) {
        return;
    }
    if (debounceTimer) {
        clearTimeout(debounceTimer);
    }
    debounceTimer = setTimeout(() => {
        debounceTimer = null;
        import("./autoSync")
            .then(({ runConfigAutoSync }) => runConfigAutoSync())
            .catch((error) => console.warn("[config-backup] auto sync module failed", error));
    }, AUTO_SYNC_DEBOUNCE_MS);
}
