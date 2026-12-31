/**
 * SSH 会话的共用操作：连接地址生成、剪贴板写入与 SFTP 文件传输入口。
 *
 * 快捷栏展示的地址始终隐藏密码；右键「复制连接地址（含密码）」会写入真实密码，
 * 密码等用户信息按 URI 规则转义，避免特殊字符破坏地址格式。
 */

const MASKED_PASSWORD = "****";

function normalizeHostAddress(hostAddress) {
    const host = hostAddress || "localhost";
    // IPv6 地址在 URL 中需要用方括号包起来，避免和端口分隔符混淆。
    return host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
}

function hasSavedPassword(config) {
    // 早期配置可能没有 authType，默认按密码登录处理。
    return (config?.authType || "password") === "password" && !!config?.password;
}

export function isSshSessionConfig(config) {
    return config?.protocal === "ssh" || config?.sessType === "ssh";
}

/**
 * 生成 ssh://user:password@host:port/ 格式的连接地址。
 *
 * @param {Object} config SSH 会话配置
 * @param {Object} [options]
 * @param {Boolean} [options.includePassword=false] 是否使用真实密码（默认用 **** 代替）
 * @returns {String}
 */
export function buildSshConnectionUrl(config, { includePassword = false } = {}) {
    const { hostAddress, hostPort, username } = config || {};
    const port = hostPort || 22;
    const host = normalizeHostAddress(hostAddress);
    const password = hasSavedPassword(config)
        ? includePassword ? config.password : MASKED_PASSWORD
        : "";

    try {
        // 自定义 ssh:// 协议在 URL 中按不可解析协议处理，先借 http 构造再替换协议头。
        const sessionURL = new URL(`http://${host}`);
        sessionURL.port = String(port);
        sessionURL.pathname = "/";
        sessionURL.search = "";
        sessionURL.hash = "";
        if (username) {
            sessionURL.username = username;
        }
        if (password) {
            sessionURL.password = password;
        }
        return sessionURL.href.replace(/^http:/, "ssh:");
    } catch (e) {
        // 主机名不合法时仍给出可用格式，不让复制动作静默失败。
        const credentials = username || password
            ? `${encodeURIComponent(username || "")}:${encodeURIComponent(password || "")}@`
            : "";
        return `ssh://${credentials}${host}:${port}/`;
    }
}

export function getSshConnectionCopyInfo(sessionManager, instanceId) {
    const config = sessionManager.getSessionConfigByInstanceId(instanceId)?.config;
    if (!isSshSessionConfig(config)) {
        return null;
    }
    return {
        url: buildSshConnectionUrl(config, { includePassword: true }),
        hasPassword: hasSavedPassword(config)
    };
}

/**
 * 复用已建立的 SSH 连接打开 SFTP 文件传输。
 *
 * @param {Object} sessionManager 会话管理器
 * @param {Number} instanceId SSH 会话实例 ID
 * @param {String} [initialDir] 初始目录；缺省时回落到配置的目录或家目录
 * @returns {Promise<Boolean>} 是否成功发起 SFTP 会话
 */
export async function openSftpForSession(sessionManager, instanceId, initialDir = "") {
    const sessionInstance = sessionManager.getSessionInstanceById(instanceId);
    const sessionConfig = sessionManager.getSessionConfigByInstanceId(instanceId);
    if (!sessionInstance || !isSshSessionConfig(sessionConfig?.config)) {
        return false;
    }

    try {
        const connId = await sessionInstance.getTermConnId();
        let fallback = sessionConfig.config.sftpDirt;
        // "/" 和空值都表示「不知道当前目录」，此时应落到家目录而非根目录。
        if (!fallback || fallback === "/") {
            fallback = "~";
        }
        const sftpConfig = {
            ...sessionConfig,
            config: {
                ...sessionConfig.config,
                sftpDirt: initialDir || fallback,
                connId
            }
        };
        await sessionManager.createSFTPSessionInstance(sftpConfig);
        return true;
    } catch (e) {
        console.error("open SFTP session failed", e?.message || e);
        return false;
    }
}

export async function writeClipboardText(text) {
    const powertoolsApi = typeof powertools === "undefined" ? null : powertools;
    if (powertoolsApi && typeof powertoolsApi.clipboardWriteText === "function") {
        return await powertoolsApi.clipboardWriteText(text);
    }
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        return await navigator.clipboard.writeText(text);
    }
    throw new Error("clipboard is unavailable");
}
