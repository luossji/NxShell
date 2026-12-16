<template>
	<div class="n-config-backup" :class="{ 'n-config-backup--embedded': embedded }">
		<div v-if="!embedded" class="n-config-backup__header">
			<div>
				<h3>{{ t(key("title")) }}</h3>
				<p>{{ t(key("description")) }}</p>
			</div>
			<el-button type="text" icon="el-icon-link" @click="openTokenGuide">{{ t(key("gitee.guide")) }}</el-button>
		</div>

		<el-alert v-if="settings.lastAutoSyncError" type="warning" :closable="false" show-icon class="n-config-backup__alert">
			{{ t(key("messages.sync-error"), { message: settings.lastAutoSyncError }) }}
		</el-alert>

		<el-tabs v-model="activeTab" type="border-card">
			<el-tab-pane name="gitee" :label="t(key('tabs.gitee'))">
				<p class="n-config-backup__description">{{ t(key("gitee.description")) }}</p>
				<el-row :gutter="40">
					<el-col :xs="24" :sm="24" :md="12" :lg="12">
						<div class="n-config-backup__field">
							<div class="n-config-backup__label-row">
								<label>{{ t(key("gitee.platform")) }}</label>
								<el-button type="text" icon="el-icon-link" class="n-config-backup__guide" @click="openTokenGuide">
									{{ t(key("gitee.guide")) }}
								</el-button>
							</div>
							<el-select v-model="form.platform" disabled>
								<el-option :label="t(key('gitee.platform-gitee'))" value="gitee" />
							</el-select>
						</div>
						<div class="n-config-backup__field">
							<label>{{ t(key("gitee.token")) }}</label>
							<el-input
								v-model="form.token"
								show-password
								clearable
								:placeholder="t(key('gitee.token-placeholder'))"
								@change="persistAll"
							/>
							<div class="n-config-backup__option">
								<el-switch v-model="form.saveGiteeToken" @change="persistAll" />
								<span>{{ t(key("gitee.save-token")) }}</span>
							</div>
							<p class="n-config-backup__hint">{{ t(key("gitee.token-help")) }}</p>
						</div>
					</el-col>
					<el-col :xs="24" :sm="24" :md="12" :lg="12">
						<div class="n-config-backup__field">
							<label>{{ t(key("gitee.snippet-id")) }}</label>
							<el-input
								v-model="form.snippetId"
								clearable
								:placeholder="t(key('gitee.snippet-id-placeholder'))"
								@change="persistAll"
							/>
						</div>
						<div class="n-config-backup__field">
							<label>{{ t(key("gitee.passphrase")) }}</label>
							<el-input
								v-model="form.passphrase"
								show-password
								clearable
								:placeholder="t(key('gitee.passphrase-placeholder'))"
								@change="persistAll"
							/>
							<div class="n-config-backup__option">
								<el-switch v-model="form.saveSnapshotPassphrase" @change="persistAll" />
								<span>{{ t(key("gitee.save-passphrase")) }}</span>
							</div>
							<p class="n-config-backup__hint">{{ t(key("gitee.passphrase-help")) }}</p>
						</div>
					</el-col>
				</el-row>
				<div class="n-config-backup__footer">
					<div class="n-config-backup__option">
						<el-switch v-model="form.giteeAutoUpload" @change="persistAll" />
						<span>{{ t(key("gitee.auto-upload")) }}</span>
					</div>
					<span class="n-config-backup__status">{{ t(key("gitee.last-sync")) }}：{{ formatTime(settings.giteeLastSyncedAt) || t(key("gitee.never")) }}</span>
					<div class="n-config-backup__actions">
						<el-button icon="el-icon-connection" :loading="busy.test" @click="handleTest">{{ t(key("gitee.test")) }}</el-button>
						<el-button type="primary" icon="el-icon-upload2" :loading="busy.upload" @click="handleUpload">{{ t(key("gitee.upload")) }}</el-button>
						<el-button icon="el-icon-download" :loading="busy.download" @click="handleDownload">{{ t(key("gitee.download")) }}</el-button>
					</div>
				</div>
			</el-tab-pane>

			<el-tab-pane name="local" :label="t(key('tabs.local'))">
				<p class="n-config-backup__description">{{ t(key("local.description")) }}</p>
				<el-row :gutter="40">
					<el-col :xs="24" :sm="24" :md="12" :lg="12">
						<div class="n-config-backup__field">
							<label>{{ t(key("local.dir")) }}</label>
							<pt-folder v-model="form.localBackupDir" :placeholder="t(key('local.dir-placeholder'))" @change="persistAll" />
						</div>
					</el-col>
					<el-col :xs="24" :sm="24" :md="12" :lg="12">
						<div class="n-config-backup__field">
							<label>{{ t(key("local.keep")) }}</label>
							<el-input-number v-model="form.localKeepCount" :min="1" :max="50" controls-position="right" @change="persistAll" />
						</div>
					</el-col>
				</el-row>
				<el-row :gutter="40">
					<el-col :xs="24" :sm="24" :md="12" :lg="12">
						<div class="n-config-backup__option">
							<el-switch v-model="form.localAutoBackup" @change="persistAll" />
							<span>{{ t(key("local.auto")) }}</span>
						</div>
					</el-col>
					<el-col :xs="24" :sm="24" :md="12" :lg="12">
						<div class="n-config-backup__option">
							<el-switch v-model="form.localEncryptBackup" @change="persistAll" />
							<span>{{ t(key("local.encrypt")) }}</span>
						</div>
					</el-col>
				</el-row>
				<p class="n-config-backup__hint">{{ t(key("local.retention-help")) }}</p>
				<p class="n-config-backup__hint">{{ t(key("local.passphrase-hint")) }}</p>

				<el-table
					:data="backups"
					highlight-current-row
					max-height="240"
					class="n-config-backup__table"
					:empty-text="t(key('local.empty'))"
					@current-change="selectedBackup = $event"
				>
					<el-table-column prop="name" :label="t(key('local.columns.name'))" min-width="240" show-overflow-tooltip />
					<el-table-column :label="t(key('local.columns.created'))" min-width="170">
						<template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
					</el-table-column>
					<el-table-column :label="t(key('local.columns.size'))" width="100">
						<template #default="{ row }">{{ formatSize(row.bytes) }}</template>
					</el-table-column>
					<el-table-column :label="t(key('local.columns.state'))" width="110">
						<template #default="{ row }">
							<el-tag :type="row.invalid ? 'danger' : row.encrypted ? 'success' : 'info'" size="mini">
								{{ t(key(row.invalid ? 'local.invalid' : row.encrypted ? 'local.encrypted' : 'local.plain')) }}
							</el-tag>
						</template>
					</el-table-column>
				</el-table>

				<div class="n-config-backup__footer">
					<span class="n-config-backup__status">{{ t(key("local.last-backup")) }}：{{ formatTime(settings.localLastBackupAt) || t(key("local.never")) }}</span>
					<div class="n-config-backup__actions">
						<el-button icon="el-icon-refresh" :loading="busy.refresh" @click="handleRefresh">{{ t(key("local.refresh")) }}</el-button>
						<el-button type="primary" icon="el-icon-folder-checked" :loading="busy.backup" @click="handleBackup">{{ t(key("local.create")) }}</el-button>
						<el-button icon="el-icon-refresh-left" :loading="busy.restore" @click="handleRestoreSelected">{{ t(key("local.restore")) }}</el-button>
						<el-button icon="el-icon-folder-opened" :loading="busy.restore" @click="handleRestoreFile">{{ t(key("local.restore-file")) }}</el-button>
					</div>
				</div>
			</el-tab-pane>

			<el-tab-pane name="storage" :label="t(key('tabs.storage'))">
				<p class="n-config-backup__description">{{ t("home.profile.system.nxconfig.description") }}</p>
				<div class="n-config-backup__field n-config-backup__storage-field">
					<label>{{ t("home.profile.system.nxconfig.title") }}</label>
					<pt-folder v-model="form.nxconfig" :placeholder="t(key('storage.placeholder'))" @change="persistAll" />
					<p class="n-config-backup__hint">{{ t(key("storage.hint")) }}</p>
				</div>
			</el-tab-pane>
		</el-tabs>
	</div>
</template>

<script setup>
import { Message, MessageBox } from "element-ui"
import { onBeforeUnmount, onMounted, reactive, ref } from "vue"
import { useI18n } from "vue-i18n-bridge"
import { getProfile, setProfile } from "@/services/globalSetting"
import { getBackupSettings, getGiteeToken, getSnapshotPassphrase } from "@/services/configBackup/settings"
import {
	chooseBackupFile,
	createLocalBackup,
	downloadGitee,
	listLocalBackups,
	persistFormSecrets,
	persistFormSettings,
	restoreLocalBackup,
	testGitee,
	uploadGitee
} from "@/services/configBackup/syncService"

const base = "home.profile.system.config-backup"
const key = (path) => `${base}.${path}`
const props = defineProps({
	embedded: {
		type: Boolean,
		default: false
	}
})
const { t } = useI18n()
const activeTab = ref("gitee")
const settings = ref(getBackupSettings())
const backups = ref([])
const selectedBackup = ref(null)
const busy = reactive({ test: false, upload: false, download: false, backup: false, refresh: false, restore: false })
const form = reactive({
	platform: "gitee",
	token: "",
	snippetId: "",
	passphrase: "",
	saveGiteeToken: true,
	saveSnapshotPassphrase: false,
	giteeAutoUpload: true,
	localBackupDir: "",
	localAutoBackup: true,
	localEncryptBackup: true,
	localKeepCount: 10,
	nxconfig: ""
})

const showError = (error) => {
	const reason = error?.message || String(error)
	if (reason === "cancel" || reason === "close") return
	Message.error(t(key("messages.error"), { message: reason }))
}
const formatTime = (value) => {
	if (!value) return ""
	const date = new Date(value)
	return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString()
}
const formatSize = (bytes) => `${Math.max(1, Math.round(Number(bytes || 0) / 1024))} KB`

const syncSettings = () => {
	settings.value = getBackupSettings()
}

const onBackupSettingsChange = (event) => {
	syncSettings()
	if (event.detail?.refreshBackups) {
		refreshBackups()
	}
}

const persistAll = async () => {
	try {
		await persistFormSettings(form)
		await persistFormSecrets(form)
		await setProfile("xterm", { ...(getProfile("xterm") || {}), nxconfig: form.nxconfig })
		syncSettings()
	} catch (error) {
		showError(error)
	}
}

const execute = async (name, task) => {
	if (busy[name]) return
	busy[name] = true
	try {
		return await task()
	} catch (error) {
		showError(error)
		return null
	} finally {
		busy[name] = false
		syncSettings()
	}
}

const refreshBackups = async () => {
	try {
		backups.value = await listLocalBackups()
		selectedBackup.value = null
	} catch (error) {
		showError(error)
	}
}

const openTokenGuide = () => window.powertools.openExterUrl("https://gitee.com/profile/personal_access_tokens")

const handleTest = () =>
	execute("test", async () => {
		const result = await testGitee(form)
		Message.success(`${t(key("messages.test-success"))}${result.user ? `：${result.user}` : ""}`)
	})

const handleUpload = () =>
	execute("upload", async () => {
		const result = await uploadGitee(form)
		form.snippetId = result.id
		await persistFormSettings(form)
		Message.success(t(key("messages.upload-success")))
	})

const handleDownload = () =>
	execute("download", async () => {
		await MessageBox.confirm(t(key("gitee.download-confirm")), t(key("gitee.confirm-title")), { type: "warning" })
		await downloadGitee(form)
		Message.success(t(key("messages.download-success")))
	})

const handleBackup = () =>
	execute("backup", async () => {
		await createLocalBackup(form)
		await refreshBackups()
		Message.success(t(key("messages.backup-success")))
	})

const handleRefresh = () =>
	execute("refresh", async () => {
		await refreshBackups()
	})

const handleRestoreSelected = () =>
	execute("restore", async () => {
		const backup = selectedBackup.value
		if (!backup || backup.invalid) {
			Message.warning(t(key("local.no-selection")))
			return
		}
		await MessageBox.confirm(t(key("local.restore-confirm")), t(key("gitee.confirm-title")), { type: "warning" })
		await restoreLocalBackup(backup.path, form)
		await refreshBackups()
		Message.success(t(key("messages.restore-success")))
	})

const handleRestoreFile = () =>
	execute("restore", async () => {
		const filePath = await chooseBackupFile()
		if (!filePath) return
		await MessageBox.confirm(t(key("local.restore-confirm")), t(key("gitee.confirm-title")), { type: "warning" })
		await restoreLocalBackup(filePath, form)
		await refreshBackups()
		Message.success(t(key("messages.restore-success")))
	})

onMounted(async () => {
	window.addEventListener("nxshell-config-backup-change", onBackupSettingsChange)
	const saved = getBackupSettings()
	Object.assign(form, {
		snippetId: saved.giteeSnippetId,
		saveGiteeToken: saved.saveGiteeToken,
		saveSnapshotPassphrase: saved.saveSnapshotPassphrase,
		giteeAutoUpload: saved.giteeAutoUpload,
		localBackupDir: saved.localBackupDir,
		localAutoBackup: saved.localAutoBackup,
		localEncryptBackup: saved.localEncryptBackup,
		localKeepCount: saved.localKeepCount,
		nxconfig: getProfile("xterm")?.nxconfig || ""
	})
	const [token, passphrase] = await Promise.all([
		saved.saveGiteeToken ? getGiteeToken() : Promise.resolve(""),
		saved.saveSnapshotPassphrase ? getSnapshotPassphrase() : Promise.resolve("")
	])
	form.token = token
	form.passphrase = passphrase
	syncSettings()
	await refreshBackups()
})

onBeforeUnmount(() => window.removeEventListener("nxshell-config-backup-change", onBackupSettingsChange))
</script>

<style lang="scss" scoped>
.n-config-backup {
	margin: 10px 0 24px;
	color: var(--n-text-color-base);

	&--embedded {
		margin: 0;
	}

	&__header {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 16px;
		margin-bottom: 16px;

		h3 {
			margin: 0 0 4px;
			font-size: 18px;
			font-weight: 700;
		}

		p {
			margin: 0;
			color: var(--n-text-color-light);
			font-size: 13px;
		}
	}

	&__description {
		margin: 4px 0 18px;
		color: var(--n-text-color-light);
		font-size: 13px;
		line-height: 1.6;
	}

	&__alert {
		margin-bottom: 18px;
	}

	&__field {
		margin-bottom: 18px;

		> label {
			display: block;
			margin-bottom: 8px;
			font-size: 13px;
			font-weight: 600;
		}
	}

	&__label-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 8px;

		> label {
			font-size: 13px;
			font-weight: 600;
		}
	}

	&__guide {
		padding: 0;
		font-size: 12px;
	}

	&__option {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-top: 10px;
		font-size: 13px;
	}

	&__hint {
		margin: 8px 0 0;
		color: var(--n-disabled-color);
		font-size: 12px;
		line-height: 1.6;
	}

	&__table {
		margin-top: 18px;
		border: 1px solid var(--n-bg-color-light);
		border-radius: 6px;
		overflow: hidden;
	}

	&__storage-field {
		max-width: 480px;
	}

	&__footer {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 14px;
		margin-top: 18px;
	}

	&__status {
		color: var(--n-text-color-light);
		font-size: 12px;
	}

	&__actions {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 8px;
		margin-left: auto;
	}

	::v-deep .el-tabs--border-card {
		border-radius: 8px;
	}

	::v-deep .el-tabs__content {
		padding: 20px;
	}

	::v-deep .el-table {
		background-color: transparent;
	}
}
</style>
