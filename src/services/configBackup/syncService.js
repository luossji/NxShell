/**
 * 设置页调用的同步/备份操作。
 */
import { MAX_SNAPSHOT_BYTES } from "../../../common/configBackup/constants";
import { applySnapshotContent, createSnapshotText, parseSnapshotText } from "./snapshot";
import {
    GITEE_TOKEN_STORAGE,
    SNAPSHOT_PASSPHRASE_STORAGE,
    getBackupSettings,
    getGiteeToken,
    getSnapshotPassphrase,
    saveBackupSettings,
    saveSecret
} from "./settings";
import { withConfigSyncSuppressed } from "./syncState";

function backupService() {
    return window.powertools.getService();
}

function coreService() {
    return window.powertools.getService("powertools-core");
}

function normalizeForm(form = {}) {
    return {
        ...form,
        snippetId: String(form.snippetId || "").trim(),
        localBackupDir: String(form.localBackupDir || "").trim(),
        localKeepCount: Math.min(50, Math.max(1, Number(form.localKeepCount) || 10))
    };
}

export async function persistFormSecrets(form = {}) {
    await saveSecret(GITEE_TOKEN_STORAGE, form.saveGiteeToken ? String(form.token || "") : "");
    await saveSecret(SNAPSHOT_PASSPHRASE_STORAGE, form.saveSnapshotPassphrase ? String(form.passphrase || "") : "");
}

export async function persistFormSettings(form = {}) {
    const normalized = normalizeForm(form);
    const settings = getBackupSettings();
    const patch = {
        giteeSnippetId: normalized.snippetId,
        giteeAutoUpload: Boolean(normalized.giteeAutoUpload),
        saveGiteeToken: Boolean(normalized.saveGiteeToken),
        saveSnapshotPassphrase: Boolean(normalized.saveSnapshotPassphrase),
        localBackupDir: normalized.localBackupDir,
        localAutoBackup: Boolean(normalized.localAutoBackup),
        localEncryptBackup: Boolean(normalized.localEncryptBackup),
        localKeepCount: normalized.localKeepCount
    };
    // 换用另一个代码片段时，旧片段的远端版本不能继续用于覆盖保护。
    if (settings.giteeSnippetId !== patch.giteeSnippetId) {
        patch.giteeRemoteHash = "";
    }
    return await saveBackupSettings(patch);
}

export async function resolveGiteeToken(form = {}) {
    return String(form.token || (await getGiteeToken()) || "").trim();
}

export async function resolveSnapshotPassphrase(form = {}) {
    return String(form.passphrase || (await getSnapshotPassphrase()) || "");
}

export async function testGitee(form = {}) {
    await persistFormSettings(form);
    await persistFormSecrets(form);
    const settings = getBackupSettings();
    const result = await backupService().giteeTestConfig({
        accessToken: await resolveGiteeToken(form),
        gistId: settings.giteeSnippetId
    });
    if (result.contentHash) {
        await saveBackupSettings({ giteeRemoteHash: result.contentHash });
    }
    return result;
}

export async function uploadGitee(form = {}, { automatic = false } = {}) {
    const settings = automatic ? getBackupSettings() : await persistFormSettings(form);
    if (!automatic) {
        await persistFormSecrets(form);
    }
    const [token, passphrase] = await Promise.all([resolveGiteeToken(form), resolveSnapshotPassphrase(form)]);
    if (!passphrase) {
        throw new Error("请先填写快照加密密码");
    }
    const text = await createSnapshotText({ passphrase });
    const result = await backupService().giteeUploadSnapshot({
        accessToken: token,
        gistId: settings.giteeSnippetId,
        content: text,
        expectedRemoteHash: settings.giteeRemoteHash
    });
    await saveBackupSettings({
        giteeSnippetId: result.id,
        giteeRemoteHash: result.contentHash,
        giteeLastSyncedAt: new Date().toISOString(),
        lastAutoSyncError: ""
    });
    return result;
}

export async function downloadGitee(form = {}) {
    const settings = await persistFormSettings(form);
    await persistFormSecrets(form);
    const passphrase = await resolveSnapshotPassphrase(form);
    const result = await backupService().giteeDownloadSnapshot({
        accessToken: await resolveGiteeToken(form),
        gistId: settings.giteeSnippetId
    });
    if (!result.id) {
        throw new Error("请先填写代码片段 ID");
    }
    const parsed = await parseSnapshotText(result.content, passphrase);
    await applySnapshotContent(parsed.content, withConfigSyncSuppressed);
    await saveBackupSettings({
        giteeSnippetId: result.id,
        giteeRemoteHash: result.contentHash,
        giteeLastSyncedAt: new Date().toISOString(),
        lastAutoSyncError: ""
    });
    return { ...result, appVersion: parsed.envelope.appVersion, createdAt: parsed.envelope.createdAt };
}

export async function createLocalBackup(form = {}, { automatic = false } = {}) {
    const settings = automatic ? getBackupSettings() : await persistFormSettings(form);
    const passphrase = settings.localEncryptBackup ? await resolveSnapshotPassphrase(form) : "";
    if (settings.localEncryptBackup && !passphrase) {
        throw new Error("请先填写快照加密密码，或关闭本地备份加密");
    }
    const text = await createSnapshotText({ passphrase });
    const result = await backupService().writeLocalBackup({
        directory: settings.localBackupDir,
        text,
        keepCount: settings.localKeepCount
    });
    await saveBackupSettings({ localLastBackupAt: new Date().toISOString(), lastAutoSyncError: "" });
    return result;
}

export async function listLocalBackups() {
    const settings = getBackupSettings();
    if (!settings.localBackupDir) {
        return [];
    }
    return await backupService().listLocalBackups({ directory: settings.localBackupDir });
}

export async function restoreLocalBackup(filePath, form = {}) {
    const text = await backupService().readLocalBackup({ path: filePath });
    if (new Blob([text]).size > MAX_SNAPSHOT_BYTES) {
        throw new Error("备份文件超过大小限制");
    }
    const parsed = await parseSnapshotText(text, await resolveSnapshotPassphrase(form));
    await applySnapshotContent(parsed.content, withConfigSyncSuppressed);
    await saveBackupSettings({ lastAutoSyncError: "" });
    return parsed.envelope;
}

export async function chooseBackupFile() {
    const selected = await coreService().showOpenDialog({
        title: "选择 NxShell 本地备份",
        properties: ["openFile"],
        filters: [{ name: "NxShell 备份", extensions: ["nxbackup"] }]
    });
    return selected.canceled ? "" : selected.filePaths[0];
}
