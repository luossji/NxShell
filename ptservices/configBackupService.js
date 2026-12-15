/**
 * 配置备份与 Gitee 代码片段同步的本地服务
 *
 * 文件读写和 HTTPS 请求放在 ptservices 进程，渲染层只负责快照内容与界面状态。
 * 这样不依赖 Gitee 的浏览器 CORS 策略，也不把 API 调用塞进 Vue 组件。
 */
const crypto = require("crypto");
const fs = require("fs");
const https = require("https");
const path = require("path");
const { URL } = require("url");
const {
    BACKUP_FILE_EXTENSION,
    BACKUP_FILE_PREFIX,
    DEFAULT_BACKUP_KEEP_COUNT,
    GIST_FILE_NAME,
    MAX_SNAPSHOT_BYTES,
    parseSnapshotEnvelope
} = require("../common/configBackup/constants");

const GITEE_API_BASE = "https://gitee.com/api/v5";
const GIST_DESCRIPTION = "NxShell 配置同步快照";
const REQUEST_TIMEOUT_MS = 20000;

function normalizeGistId(gistId) {
    const id = typeof gistId === "string" ? gistId.trim() : "";
    if (!id) {
        return "";
    }
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) {
        throw new Error("代码片段 ID 格式不正确");
    }
    return id;
}

function requireToken(accessToken) {
    if (typeof accessToken !== "string" || !accessToken.trim()) {
        throw new Error("请先填写 Gitee 访问令牌");
    }
    return accessToken.trim();
}

function contentHash(content) {
    return crypto.createHash("sha256").update(content, "utf8").digest("hex");
}

function extractGistId(value, fallback = "") {
    const target = Array.isArray(value) ? value[0] : value;
    if (!target || typeof target !== "object") {
        return fallback;
    }
    if (typeof target.id === "string" && target.id.trim()) {
        return target.id.trim();
    }
    if (typeof target.id === "number") {
        return String(target.id);
    }
    return fallback;
}

function parseGistFiles(value) {
    if (typeof value === "string") {
        try {
            value = JSON.parse(value);
        } catch (error) {
            throw new Error("代码片段文件列表格式无效");
        }
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new Error("代码片段文件列表格式无效");
    }
    return value;
}

function serializeHttpError(statusCode, text) {
    let message = "";
    try {
        const parsed = JSON.parse(text);
        message = parsed.message || parsed.error_description || "";
    } catch (error) {
        message = String(text || "").slice(0, 160);
    }
    if (statusCode === 401 || statusCode === 403) {
        return "Gitee 令牌无效、已过期或缺少代码片段权限";
    }
    if (statusCode === 404) {
        return "代码片段不存在，或当前令牌无权访问";
    }
    if (statusCode === 429) {
        return "Gitee 请求过于频繁，请稍后重试";
    }
    return `Gitee 请求失败（HTTP ${statusCode}）${message ? `：${message}` : ""}`;
}

function requestHttps(urlString, options = {}, redirectCount = 0) {
    const { method = "GET", body = null, raw = false } = options;
    return new Promise((resolve, reject) => {
        let target;
        try {
            target = new URL(urlString);
        } catch (error) {
            reject(new Error("Gitee 请求地址无效"));
            return;
        }
        if (target.protocol !== "https:") {
            reject(new Error("Gitee 请求必须使用 HTTPS"));
            return;
        }

        const payload = body === null ? null : JSON.stringify(body);
        const request = https.request(
            target,
            {
                method,
                headers: {
                    Accept: "application/json",
                    "User-Agent": "NxShell",
                    ...(payload
                        ? {
                              "Content-Type": "application/json",
                              "Content-Length": Buffer.byteLength(payload)
                          }
                        : {})
                }
            },
            (response) => {
                const statusCode = response.statusCode || 0;
                const location = response.headers.location;
                if ([301, 302, 303, 307, 308].includes(statusCode) && location) {
                    response.resume();
                    if (redirectCount >= 3) {
                        reject(new Error("Gitee 请求重定向次数过多"));
                        return;
                    }
                    requestHttps(new URL(location, urlString).toString(), { method, body, raw }, redirectCount + 1).then(resolve, reject);
                    return;
                }

                const chunks = [];
                response.on("data", (chunk) => chunks.push(chunk));
                response.on("end", () => {
                    const text = Buffer.concat(chunks).toString("utf8");
                    if (statusCode < 200 || statusCode >= 300) {
                        reject(new Error(serializeHttpError(statusCode, text)));
                        return;
                    }
                    if (raw) {
                        resolve(text);
                        return;
                    }
                    try {
                        resolve(text ? JSON.parse(text) : {});
                    } catch (error) {
                        reject(new Error("Gitee 返回的数据不是有效 JSON"));
                    }
                });
            }
        );
        request.setTimeout(REQUEST_TIMEOUT_MS, () => request.destroy(new Error("Gitee 请求超时")));
        request.on("error", (error) => reject(new Error(error.message || "Gitee 网络请求失败")));
        if (payload) {
            request.write(payload);
        }
        request.end();
    });
}

function giteeApiRequest(method, pathname, query, body) {
    const url = new URL(`${GITEE_API_BASE}${pathname}`);
    Object.entries(query || {}).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== "") {
            url.searchParams.set(key, String(value));
        }
    });
    return requestHttps(url.toString(), { method, body });
}

async function fetchGistSnapshot(accessToken, gistId) {
    const token = requireToken(accessToken);
    const id = normalizeGistId(gistId);
    if (!id) {
        throw new Error("请先填写代码片段 ID");
    }
    const gist = await giteeApiRequest("GET", `/gists/${encodeURIComponent(id)}`, { access_token: token });
    const files = gist && gist.files ? parseGistFiles(gist.files) : null;
    const file = files ? files[GIST_FILE_NAME] : null;
    if (!file) {
        throw new Error(`代码片段中没有 ${GIST_FILE_NAME}`);
    }

    // Gitee 对较大文件可能只返回截断内容，此时必须从 raw_url 读取完整快照。
    let content = !file.truncated && typeof file.content === "string" ? file.content : "";
    if (!content && typeof file.raw_url === "string") {
        const rawUrl = new URL(file.raw_url);
        if (rawUrl.protocol === "https:" && (rawUrl.hostname === "gitee.com" || rawUrl.hostname.endsWith(".gitee.com"))) {
            content = await requestHttps(rawUrl.toString(), { raw: true });
        }
    }
    if (!content) {
        throw new Error("代码片段中的同步快照为空");
    }
    if (Buffer.byteLength(content, "utf8") > MAX_SNAPSHOT_BYTES) {
        throw new Error("远端同步快照超过大小限制");
    }
    return {
        id: extractGistId(gist, id),
        htmlUrl: gist.html_url || "",
        description: gist.description || "",
        updatedAt: gist.updated_at || gist.created_at || "",
        public: Boolean(gist.public),
        content,
        contentHash: contentHash(content)
    };
}

async function giteeTestConfig({ accessToken, gistId } = {}) {
    const token = requireToken(accessToken);
    const user = await giteeApiRequest("GET", "/user", { access_token: token });
    const snapshot = normalizeGistId(gistId) ? await fetchGistSnapshot(token, gistId) : null;
    return {
        user: user.login || user.name || "",
        gistId: snapshot?.id || "",
        contentHash: snapshot?.contentHash || "",
        updatedAt: snapshot?.updatedAt || ""
    };
}

async function giteeUploadSnapshot({ accessToken, gistId, content, expectedRemoteHash } = {}) {
    const token = requireToken(accessToken);
    if (typeof content !== "string" || !content) {
        throw new Error("同步快照内容为空");
    }
    if (Buffer.byteLength(content, "utf8") > MAX_SNAPSHOT_BYTES) {
        throw new Error("同步快照超过大小限制");
    }

    const id = normalizeGistId(gistId);
    if (id) {
        // 上传前核对上次同步时记录的远端版本，避免旧设备覆盖其他设备的更新。
        const remote = await fetchGistSnapshot(token, id);
        const expected = typeof expectedRemoteHash === "string" ? expectedRemoteHash.trim().toLowerCase() : "";
        if (!expected) {
            throw new Error("本机尚未记录远端版本，请先下载并确认最新快照后再上传");
        }
        if (remote.contentHash !== expected) {
            throw new Error("远端快照已被其他设备更新，请先备份本机修改并下载最新快照");
        }
    }

    const body = {
        files: { [GIST_FILE_NAME]: { content } },
        description: GIST_DESCRIPTION,
        public: false
    };
    const gist = await giteeApiRequest(id ? "PATCH" : "POST", id ? `/gists/${encodeURIComponent(id)}` : "/gists", { access_token: token }, body);
    const createdId = extractGistId(gist, id);
    if (!createdId) {
        throw new Error("Gitee 未返回代码片段 ID");
    }
    return {
        id: createdId,
        htmlUrl: gist.html_url || "",
        updatedAt: gist.updated_at || gist.created_at || "",
        created: !id,
        contentHash: contentHash(content)
    };
}

async function giteeDownloadSnapshot({ accessToken, gistId } = {}) {
    return await fetchGistSnapshot(accessToken, gistId);
}

function isBackupFileName(fileName) {
    return fileName.startsWith(BACKUP_FILE_PREFIX) && fileName.endsWith(BACKUP_FILE_EXTENSION);
}

function resolveBackupDirectory(directory, create = false) {
    if (typeof directory !== "string" || !directory.trim()) {
        throw new Error("请先选择本地备份目录");
    }
    const absolute = path.resolve(directory.trim());
    if (create) {
        fs.mkdirSync(absolute, { recursive: true });
    }
    return absolute;
}

function createBackupFileName(date = new Date()) {
    const pad = (value, width = 2) => String(value).padStart(width, "0");
    return `${BACKUP_FILE_PREFIX}${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}-${pad(date.getMilliseconds(), 3)}${BACKUP_FILE_EXTENSION}`;
}

function describeBackupFile(directory, fileName, stat) {
    const item = {
        name: fileName,
        path: path.join(directory, fileName),
        bytes: stat.size,
        createdAt: new Date(stat.mtimeMs).toISOString(),
        appVersion: "",
        encrypted: false,
        invalid: stat.size > MAX_SNAPSHOT_BYTES
    };
    if (item.invalid) {
        return item;
    }
    try {
        const envelope = parseSnapshotEnvelope(fs.readFileSync(item.path, "utf8"));
        item.createdAt = typeof envelope.createdAt === "string" ? envelope.createdAt : item.createdAt;
        item.appVersion = String(envelope.appVersion || "");
        item.encrypted = Boolean(envelope.encrypted);
    } catch (error) {
        item.invalid = true;
    }
    return item;
}

function listBackupFilesInDirectory(directory) {
    let entries;
    try {
        entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch (error) {
        return [];
    }
    return entries
        .filter((entry) => entry.isFile() && isBackupFileName(entry.name))
        .map((entry) => {
            try {
                return describeBackupFile(directory, entry.name, fs.statSync(path.join(directory, entry.name)));
            } catch (error) {
                return null;
            }
        })
        .filter(Boolean)
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)) || b.name.localeCompare(a.name));
}

async function listLocalBackups({ directory } = {}) {
    if (typeof directory !== "string" || !directory.trim()) {
        return [];
    }
    return listBackupFilesInDirectory(path.resolve(directory.trim()));
}

async function writeLocalBackup({ directory, text, keepCount } = {}) {
    if (typeof text !== "string" || Buffer.byteLength(text, "utf8") > MAX_SNAPSHOT_BYTES) {
        throw new Error("配置快照为空或超过大小限制");
    }
    parseSnapshotEnvelope(text);
    const absoluteDirectory = resolveBackupDirectory(directory, true);
    const fileName = createBackupFileName();
    const finalPath = path.join(absoluteDirectory, fileName);
    const temporaryPath = path.join(absoluteDirectory, `.${fileName}.${crypto.randomBytes(6).toString("hex")}.tmp`);
    try {
        fs.writeFileSync(temporaryPath, text, { encoding: "utf8", mode: 0o600 });
        fs.renameSync(temporaryPath, finalPath);
    } catch (error) {
        try {
            fs.unlinkSync(temporaryPath);
        } catch (cleanupError) {
            // 临时文件不存在时无需处理
        }
        throw new Error(`写入本地备份失败：${error.message}`);
    }

    const limit = Math.min(50, Math.max(1, Number(keepCount) || DEFAULT_BACKUP_KEEP_COUNT));
    const files = listBackupFilesInDirectory(absoluteDirectory);
    files.slice(limit).forEach((item) => {
        try {
            fs.unlinkSync(item.path);
        } catch (error) {
            console.warn("[config-backup] remove old backup failed", error.message);
        }
    });
    return files.find((item) => item.name === fileName) || { name: fileName, path: finalPath, bytes: Buffer.byteLength(text, "utf8") };
}

async function readLocalBackup({ path: filePath } = {}) {
    if (typeof filePath !== "string" || !filePath.trim()) {
        throw new Error("请选择要恢复的备份文件");
    }
    const absolute = path.resolve(filePath.trim());
    if (!isBackupFileName(path.basename(absolute))) {
        throw new Error("请选择 .nxbackup 格式的 NxShell 备份文件");
    }
    const stat = fs.statSync(absolute);
    if (stat.size > MAX_SNAPSHOT_BYTES) {
        throw new Error("备份文件超过大小限制");
    }
    return fs.readFileSync(absolute, "utf8");
}

module.exports = {
    listLocalBackups,
    writeLocalBackup,
    readLocalBackup,
    giteeTestConfig,
    giteeUploadSnapshot,
    giteeDownloadSnapshot
};
