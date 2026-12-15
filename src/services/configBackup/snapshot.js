/**
 * 生成、解析和恢复 NxShell 配置快照。
 */
import Storage from "@/services/storage"
import sessionManager from "@/services/sessionMgr"
import { getProfile, loadGlobalProfile, setProfile } from "@/services/globalSetting"
import * as EventBus from "@/services/eventbus"
import {
    GLOBAL_PROFILE_STORAGE_NAME,
    MAX_SNAPSHOT_BYTES,
    SNAPSHOT_FORMAT,
    SNAPSHOT_VERSION,
    SESSION_STORAGE_NAME,
    parseSnapshotEnvelope,
    sanitizeSnapshotContent
} from "../../../common/configBackup/constants"
import { decryptSnapshotText, encryptSnapshotText } from "./crypto"

function getAppVersion() {
    try {
        return String(window.powertools?.getVersion?.() || "")
    } catch (error) {
        return ""
    }
}

export async function buildSnapshotContent() {
    let sessions = null
    try {
        sessions = await Storage.read(SESSION_STORAGE_NAME)
    } catch (error) {
        sessions = null
    }
    if (!Array.isArray(sessions)) {
        sessions = sessionManager.getSessionConfigs().map((config) => config.toJSONObject(true, false))
    }
    let profile = null
    try {
        profile = await Storage.read(GLOBAL_PROFILE_STORAGE_NAME)
    } catch (error) {
        profile = null
    }
    if (!profile || typeof profile !== "object") {
        profile = {
            xterm: getProfile("xterm") || {},
            storage: getProfile("storage") || {}
        }
    }
    return sanitizeSnapshotContent({ sessions, profile })
}

export async function createSnapshotText({ passphrase = "", content = null } = {}) {
    const snapshotContent = content || (await buildSnapshotContent())
    const serialized = JSON.stringify(sanitizeSnapshotContent(snapshotContent))
    if (new Blob([serialized]).size > MAX_SNAPSHOT_BYTES) {
        throw new Error("配置快照超过大小限制")
    }
    const envelope = {
        format: SNAPSHOT_FORMAT,
        version: SNAPSHOT_VERSION,
        app: "NxShell",
        appVersion: getAppVersion(),
        createdAt: new Date().toISOString(),
        encrypted: Boolean(passphrase)
    }
    if (passphrase) {
        envelope.cipher = await encryptSnapshotText(serialized, passphrase)
    } else {
        envelope.content = snapshotContent
    }
    const text = JSON.stringify(envelope)
    if (new Blob([text]).size > MAX_SNAPSHOT_BYTES) {
        throw new Error("配置快照超过大小限制")
    }
    return text
}

export async function parseSnapshotText(text, passphrase = "") {
    const envelope = parseSnapshotEnvelope(text)
    let content = envelope.content
    if (envelope.encrypted) {
        try {
            content = JSON.parse(await decryptSnapshotText(envelope.cipher, passphrase))
        } catch (error) {
            if (error instanceof SyntaxError) {
                throw new Error("加密快照内容已损坏")
            }
            throw error
        }
    }
    return {
        envelope,
        content: sanitizeSnapshotContent(content)
    }
}

export async function applySnapshotContent(content, applyWithSyncSuppressed = null) {
    const sanitized = sanitizeSnapshotContent(content)
    const apply = async () => {
        await Storage.save(SESSION_STORAGE_NAME, sanitized.sessions)
        const xterm = { ...(getProfile("xterm") || {}), ...sanitized.profile.xterm }
        const storage = { ...(getProfile("storage") || {}) }
        delete storage.configSessionChangeHook
        Object.assign(storage, sanitized.profile.storage)
        delete storage.configSessionChangeHook
        await setProfile("xterm", xterm)
        await setProfile("storage", storage)
        sessionManager.resetSessionConfigs()
        await sessionManager.loadSessionConfigs()
        await loadGlobalProfile()
        EventBus.publish("refresh-session-tree")
    }
    if (typeof applyWithSyncSuppressed === "function") {
        return await applyWithSyncSuppressed(apply)
    }
    return await apply()
}
