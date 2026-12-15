/**
 * 会话配置保存后的内置自动同步流程，替代旧的外部命令回调。
 */
import { getBackupSettings, getGiteeToken, getSnapshotPassphrase, saveBackupSettings } from "./settings";
import { scheduleConfigAutoSync } from "./syncState";

let running = false;
let pending = false;

export async function runConfigAutoSync() {
    if (running) {
        pending = true;
        return;
    }
    running = true;
    const errors = [];
    try {
        const settings = getBackupSettings();
        if (settings.localAutoBackup && settings.localBackupDir) {
            try {
                const { createLocalBackup } = await import("./syncService");
                await createLocalBackup({}, { automatic: true });
                window.dispatchEvent(new CustomEvent("nxshell-config-backup-change", { detail: { refreshBackups: true } }));
            } catch (error) {
                errors.push(`本地备份：${error.message || error}`);
            }
        }
        if (settings.giteeAutoUpload && settings.giteeSnippetId) {
            const [token, passphrase] = await Promise.all([getGiteeToken(), getSnapshotPassphrase()]);
            if (token && passphrase) {
                try {
                    const { uploadGitee } = await import("./syncService");
                    await uploadGitee({}, { automatic: true });
                } catch (error) {
                    errors.push(`Gitee 同步：${error.message || error}`);
                }
            }
        }
        await saveBackupSettings({ lastAutoSyncError: errors.join("；") });
    } finally {
        running = false;
        if (pending) {
            pending = false;
            scheduleConfigAutoSync();
        }
    }
}
