/**
 * 同步/备份设置的读写。
 *
 * 非敏感设置进入既有的 global profile；令牌与加密密码单独存放于本机的加密文件存储。
 */
import { getProfile, setProfile } from "@/services/globalSetting"
import Storage from "@/services/storage"
import {
    BACKUP_PROFILE_CATEGORY,
    DEFAULT_BACKUP_KEEP_COUNT,
    DEFAULT_BACKUP_SETTINGS,
    GITEE_TOKEN_STORAGE,
    SNAPSHOT_PASSPHRASE_STORAGE
} from "../../../common/configBackup/constants"

export function getBackupSettings() {
    const saved = getProfile(BACKUP_PROFILE_CATEGORY) || {}
    const settings = { ...DEFAULT_BACKUP_SETTINGS, ...saved }
    settings.localKeepCount = Math.min(50, Math.max(1, Number(settings.localKeepCount) || DEFAULT_BACKUP_KEEP_COUNT))
    return settings
}

export async function saveBackupSettings(patch = {}) {
    const settings = { ...getBackupSettings(), ...patch }
    settings.localKeepCount = Math.min(50, Math.max(1, Number(settings.localKeepCount) || DEFAULT_BACKUP_KEEP_COUNT))
    await setProfile(BACKUP_PROFILE_CATEGORY, settings)
    window.dispatchEvent(new CustomEvent("nxshell-config-backup-change"))
    return settings
}

export async function getSavedSecret(storageName) {
    const stored = await Storage.read(storageName)
    return typeof stored?.value === "string" ? stored.value : ""
}

export async function saveSecret(storageName, value) {
    await Storage.save(storageName, { value: typeof value === "string" ? value : "" })
}

export async function getGiteeToken() {
    return await getSavedSecret(GITEE_TOKEN_STORAGE)
}

export async function getSnapshotPassphrase() {
    return await getSavedSecret(SNAPSHOT_PASSPHRASE_STORAGE)
}

export {
    GITEE_TOKEN_STORAGE,
    SNAPSHOT_PASSPHRASE_STORAGE
}
