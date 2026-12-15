/**
 * 快照内容加密。
 *
 * 使用浏览器内置的 Web Crypto：PBKDF2 派生 AES-GCM 密钥，盐和 IV 随快照一起保存。
 * 加密密码本身不会写入快照，也不会写入同步设置。
 */
const CIPHER_NAME = "AES-256-GCM";
const KDF_NAME = "PBKDF2-SHA256";
const KDF_ITERATIONS = 210000;
const KEY_LENGTH = 256;
const SALT_BYTES = 16;
const IV_BYTES = 12;

function getSubtleCrypto() {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) {
        throw new Error("当前运行环境不支持快照加密");
    }
    return subtle;
}

function toBase64(bytes) {
    const values = new Uint8Array(bytes);
    let binary = "";
    for (let offset = 0; offset < values.length; offset += 0x8000) {
        binary += String.fromCharCode(...values.subarray(offset, offset + 0x8000));
    }
    return btoa(binary);
}

function fromBase64(text) {
    const binary = atob(text);
    const values = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) {
        values[index] = binary.charCodeAt(index);
    }
    return values;
}

async function deriveKey(subtle, passphrase, salt, usages) {
    const keyMaterial = await subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
    return await subtle.deriveKey(
        {
            name: "PBKDF2",
            salt,
            iterations: KDF_ITERATIONS,
            hash: "SHA-256"
        },
        keyMaterial,
        { name: "AES-GCM", length: KEY_LENGTH },
        false,
        usages
    );
}

export async function encryptSnapshotText(text, passphrase) {
    if (!passphrase) {
        throw new Error("请先填写快照加密密码");
    }
    const subtle = getSubtleCrypto();
    const salt = globalThis.crypto.getRandomValues(new Uint8Array(SALT_BYTES));
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const key = await deriveKey(subtle, passphrase, salt, ["encrypt"]);
    const encrypted = await subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(text));
    return {
        algorithm: CIPHER_NAME,
        kdf: KDF_NAME,
        iterations: KDF_ITERATIONS,
        salt: toBase64(salt),
        iv: toBase64(iv),
        payload: toBase64(encrypted)
    };
}

export async function decryptSnapshotText(cipher, passphrase) {
    if (!passphrase) {
        throw new Error("该备份已加密，请先填写快照加密密码");
    }
    if (!cipher || cipher.algorithm !== CIPHER_NAME || cipher.kdf !== KDF_NAME || cipher.iterations !== KDF_ITERATIONS) {
        throw new Error("不支持的加密备份格式");
    }
    const subtle = getSubtleCrypto();
    try {
        const key = await deriveKey(subtle, passphrase, fromBase64(cipher.salt), ["decrypt"]);
        const decrypted = await subtle.decrypt({ name: "AES-GCM", iv: fromBase64(cipher.iv) }, key, fromBase64(cipher.payload));
        return new TextDecoder().decode(decrypted);
    } catch (error) {
        throw new Error("快照加密密码不正确，或备份内容已损坏");
    }
}
