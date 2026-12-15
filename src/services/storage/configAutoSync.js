/**
 * Storage 层到配置备份模块的轻量桥接。
 * syncState 不依赖 Storage，实际同步服务只在定时触发后才动态加载。
 */
import { SESSION_STORAGE_NAME } from "../../../common/configBackup/constants";
import { isConfigSyncSuppressed, scheduleConfigAutoSync } from "@/services/configBackup/syncState";

export function triggerConfigAutoSync(storageName) {
    if (storageName !== SESSION_STORAGE_NAME) {
        return;
    }
    if (isConfigSyncSuppressed()) {
        return;
    }
    scheduleConfigAutoSync();
}
