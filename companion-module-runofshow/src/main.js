const { InstanceBase, runEntrypoint, InstanceStatus, combineRgb } = require('@companion-module/base')
const UpgradeScripts = require('./upgrades')
const UpdateActions = require('./actions')
const UpdateFeedbacks = require('./feedbacks')
const UpdateVariableDefinitions = require('./variables')
const path = require('path')
const {
	rosApiFetch,
	probeRailwayHealth,
	looksLikeTlsFailure,
	isAuthStopPollingError,
	httpStatusFromError,
} = require('./tlsFetch')
const { buildCompanionIdentityHeaders } = require('./clientIdentity')
const {
	normalizeDsmLayoutMode,
	normalizeDsmStillMode,
	normalizeDsmFrameMode,
	effectiveDsmLayoutMode,
	dsmLayoutLabel,
	dsmFrameLabel,
} = require('./dsm-layout')

function readModuleVersion() {
	try {
		const pkg = require(path.join(__dirname, '..', 'package.json'))
		return String(pkg?.version || '').trim() || 'unknown'
	} catch {
		return 'unknown'
	}
}

const MODULE_VERSION = readModuleVersion()

class RunOfShowInstance extends InstanceBase {
	constructor(internal) {
		super(internal)
		this.events = []
		this.scheduleItems = []
		this.allScheduleItems = []
		this.activeTimer = null
		this.pollInterval = null
		this.autoDisableTimeout = null
		this.timerTickInterval = null
		this.dsmCueWatchInterval = null
		this.refreshStartedAt = null
		this.syncPausedByTimer = false
		this._dsmWatchPrev = null
		this._dsmLastPress = null
		this._dsmPressInFlight = null
		this.lastDsmMode = ''
		this.lastDsmSource = '—'
		this.dsmFireCount = 0
		/** Session auto-enable when /health only works with insecure TLS. */
		this._sessionInsecureTls = false
		this._healthOk = false
		this._healthRevision = ''
		this._healthError = ''
		/** Stop sync loop after 401/429 so we do not hammer Railway quarantine. */
		this._authPollBlocked = false
		this._authPollBlockedReason = ''
		this._lastEventsFetchAt = 0
	}

	async init(config) {
		this.config = config
		this.refreshStartedAt = Date.now()
		this.updateStatus(InstanceStatus.Connecting)
		this.log('info', `Run of Show Companion module v${MODULE_VERSION}`)
		await this.probeAndPrepareRailway()
		await this.fetchData({ forceEvents: true })
		this.updateActions()
		this.updateFeedbacks()
		this.updatePresets()
		this.updateVariableDefinitions()
		this.updateVariableValues()
		this.checkAllFeedbacks()
		if (this.getSyncIntervalEnabled() && !this._authPollBlocked) this.startPolling()
		this.startTimerTick()
		this.startDsmCueLoadWatch()
		if (!this._authPollBlocked) this.updateStatus(InstanceStatus.Ok)
	}

	async destroy() {
		if (this.pollInterval) clearInterval(this.pollInterval)
		if (this.autoDisableTimeout) clearTimeout(this.autoDisableTimeout)
		if (this.timerTickInterval) clearInterval(this.timerTickInterval)
		if (this.dsmCueWatchInterval) clearInterval(this.dsmCueWatchInterval)
	}

	async configUpdated(config) {
		const prevToken = String(this.config?.apiToken || '').trim()
		this.config = config
		this.refreshStartedAt = Date.now()
		this._dsmWatchPrev = null
		this._sessionInsecureTls = false
		const nextToken = String(config?.apiToken || '').trim()
		if (nextToken !== prevToken || this.getSyncIntervalEnabled()) {
			this.clearAuthPollBlock('config updated')
		}
		this.updateStatus(InstanceStatus.Connecting)
		await this.probeAndPrepareRailway()
		await this.fetchData({ forceEvents: true })
		if (this.getSyncIntervalEnabled() && !this._authPollBlocked) this.startPolling()
		else if (this.pollInterval) {
			clearInterval(this.pollInterval)
			this.pollInterval = null
		}
		this.updateActions()
		this.updateFeedbacks()
		this.updatePresets()
		this.updateVariableDefinitions()
		this.updateVariableValues()
		this.checkAllFeedbacks()
		this.startTimerTick()
		this.startDsmCueLoadWatch()
		if (!this._authPollBlocked) this.updateStatus(InstanceStatus.Ok)
	}

	/**
	 * Probe Railway /health before schedule fetch.
	 * If the PC can reach /health only with insecure TLS (Umbrella), auto-use that for API calls this session.
	 */
	async probeAndPrepareRailway() {
		const base = this.getApiUrl()
		const health = await probeRailwayHealth(base)
		this._healthOk = !!health.ok
		this._healthRevision = health.revision || ''
		this._healthError = health.error || ''

		if (health.ok && health.insecure && !this.usesInsecureTls()) {
			this._sessionInsecureTls = true
			this.log(
				'warn',
				`Railway /health OK only with insecure TLS (revision ${health.revision || 'n/a'}). ` +
					`Using insecure TLS for API calls this session. Turn on "Allow insecure TLS" to keep it, ` +
					`or run companion-network-fix.zip → 1-start-companion-tls-fix.bat.`
			)
		} else if (health.ok) {
			this.log(
				'info',
				`Railway /health OK${health.revision ? ` (apiRevision ${health.revision})` : ''}` +
					(this.usesInsecureTls() ? ' [insecure TLS]' : '')
			)
		} else {
			this.log(
				'error',
				`Railway /health unreachable at ${base}/health — ${health.error || 'unknown'}. ` +
					`Browser check: ${base}/health. If browser works, enable Allow insecure TLS or use companion-network-fix.zip.`
			)
		}
		this.updateVariableValues()
	}

	// Update timer display variables and adaptive timer feedback every second when timer is running
	startTimerTick() {
		if (this.timerTickInterval) clearInterval(this.timerTickInterval)
		const self = this
		this.timerTickInterval = setInterval(() => {
			if (self.activeTimer?.is_running === true) {
				self.updateVariableValues()
				self.checkFeedbacks('button_text_timer_adaptive')
			}
		}, 1000)
	}

	getApiUrl() {
		const url = (this.config?.apiUrl || '').trim().replace(/\/+$/, '')
		return url || 'https://ros-50-production.up.railway.app'
	}

	getAuthHeaders() {
		return buildCompanionIdentityHeaders({
			moduleId: 'runofshow',
			moduleVersion: MODULE_VERSION,
			stationLabel: this.config?.stationLabel,
			eventId: this.config?.eventId,
			apiToken: this.config?.apiToken,
		})
	}

	usesInsecureTls() {
		const v = this.config?.tlsInsecure
		return v === true || v === 'true' || this._sessionInsecureTls === true
	}

	async fetch(url, options = {}) {
		const baseUrl = this.getApiUrl()
		const fullUrl = url.startsWith('http') ? url : `${baseUrl}${url}`
		const token = (this.config?.apiToken || '').trim()
		const attempt = (insecureTls) =>
			rosApiFetch(
				fullUrl,
				{
					method: options.method || 'GET',
					headers: { 'Content-Type': 'application/json', ...this.getAuthHeaders(), ...options.headers },
					body: options.body,
				},
				{ insecureTls, hasToken: !!token }
			)
		try {
			return await attempt(this.usesInsecureTls())
		} catch (err) {
			// If secure fetch fails with TLS but /health worked (or can with insecure), retry insecure once.
			if (!this.usesInsecureTls() && looksLikeTlsFailure(err)) {
				try {
					const health = await probeRailwayHealth(baseUrl)
					if (health.ok && health.insecure) {
						this._sessionInsecureTls = true
						this._healthOk = true
						this._healthRevision = health.revision || this._healthRevision
						this.log(
							'warn',
							'API fetch failed TLS; Railway /health works with insecure TLS — retrying API insecure for this session.'
						)
						return await attempt(true)
					}
				} catch {
					/* fall through */
				}
			}
			this.log('error', `API request failed: ${err.message}`)
			throw err
		}
	}

	clearAuthPollBlock(reason = '') {
		if (!this._authPollBlocked) return
		this._authPollBlocked = false
		this._authPollBlockedReason = ''
		this.syncPausedByTimer = false
		if (reason) this.log('info', `API sync unblocked (${reason})`)
	}

	/**
	 * Stop the sync interval after auth failure / Railway quarantine.
	 * Keeps schedule/timer state; operator must fix token or re-enable sync.
	 */
	pauseSyncForAuth(err) {
		const status = httpStatusFromError(err)
		const reason =
			err?.apiMessage ||
			err?.message ||
			(status === 429
				? 'HTTP 429 — API temporarily blocked this client'
				: 'HTTP 401 — API token missing or rejected')
		this._authPollBlocked = true
		this._authPollBlockedReason = reason
		if (this.pollInterval) {
			clearInterval(this.pollInterval)
			this.pollInterval = null
		}
		if (this.autoDisableTimeout) {
			clearTimeout(this.autoDisableTimeout)
			this.autoDisableTimeout = null
		}
		this.syncPausedByTimer = true
		this.updateStatus(InstanceStatus.ConnectionFailure, reason.slice(0, 200))
		this.log(
			'error',
			`Paused Companion sync after auth/rate-limit (${status || 'n/a'}). ` +
				`Fix API Token (Admin → Integration API tokens), then save config or turn sync back on. ${reason}`
		)
		this.updateVariableValues()
		try {
			if (this.getSyncIntervalEnabled()) {
				this.saveConfig({ ...this.config, syncIntervalEnabled: false })
			}
		} catch (e) {
			this.log('warn', 'Could not disable sync in config: ' + (e && e.message))
		}
	}

	async fetchEvents({ required = false } = {}) {
		try {
			const data = await this.fetch('/api/calendar-events')
			this.events = Array.isArray(data) ? data : []
			this._lastEventsFetchAt = Date.now()
			return this.events
		} catch (err) {
			if (isAuthStopPollingError(err)) {
				this.pauseSyncForAuth(err)
				if (required) throw err
				return this.events
			}
			this.log('warn', `calendar-events unavailable (${err.message}) — keeping previous event list`)
			if (required) throw err
			return this.events
		}
	}

	async fetchRunOfShow(eventId, day = 1) {
		const data = await this.fetch(`/api/run-of-show-data/${eventId}`)
		if (!data || !data.schedule_items) {
			this.scheduleItems = []
			this.allScheduleItems = []
			return []
		}
		let items = typeof data.schedule_items === 'string' ? JSON.parse(data.schedule_items) : data.schedule_items
		if (!Array.isArray(items)) items = []
		this.allScheduleItems = items
		const dayNum = parseInt(day, 10) || 1
		this.scheduleItems = items.filter((item) => (item.day || 1) === dayNum)
		return this.scheduleItems
	}

	findScheduleItem(itemId) {
		const id = String(itemId)
		return (
			(this.allScheduleItems || []).find((s) => String(s.id) === id) ||
			(this.scheduleItems || []).find((s) => String(s.id) === id) ||
			null
		)
	}

	isDsmPublishOnCueLoad() {
		const v = this.config?.dsmPublishOnCueLoad
		return v !== false && v !== 'false'
	}

	/**
	 * Publish DSM variables. Still presses bump dsm_fire; layout-only overrides do not
	 * (avoids Triggers re-mashing PPT/LED/VID when someone toggles 16:9 / Full).
	 */
	publishDsmMode(mode, source = 'manual', { bumpFire = true } = {}) {
		const still = normalizeDsmStillMode(mode)
		const raw = String(mode || '')
			.toLowerCase()
			.replace(/[\s:_-]+/g, '')
		let published = still
		if (!published) {
			if (raw === '16x9' || raw === '169') published = '16x9'
			else if (raw === 'full' || raw === 'fulldsm') published = 'full'
			else published = normalizeDsmLayoutMode(mode)
		}
		this.lastDsmMode = published
		this.lastDsmSource = source
		if (bumpFire) {
			this.dsmFireCount = (Number(this.dsmFireCount) || 0) + 1
		}
		this.updateVariableValues()
		this.log(
			'info',
			`DSM published: ${dsmLayoutLabel(published)} (${source}) fire=${this.dsmFireCount}${bumpFire ? '' : ' (no fire bump)'}`
		)
		return published
	}

	/** Config keys for LED / VID / PPT still buttons only. */
	dsmButtonConfigIds(mode) {
		const still = normalizeDsmStillMode(mode)
		if (!still) return null
		const key = { led: 'Led', vid: 'Vid', ppt: 'Ppt' }[still]
		return {
			page: `dsmBtn${key}Page`,
			row: `dsmBtn${key}Row`,
			column: `dsmBtn${key}Column`,
		}
	}

	/**
	 * Press the Companion still button for LED / VID / PPT (page / row / column).
	 * Full / 16:9 are layout overrides and never press here.
	 */
	async pressDsmCompanionButton(mode, { allowRepeat = false } = {}) {
		const normalized = normalizeDsmStillMode(mode)
		if (!normalized) {
			this.log('debug', `DSM press skipped — ${mode} is not a still (LED/VID/PPT)`)
			return false
		}
		const ids = this.dsmButtonConfigIds(normalized)
		if (!ids) return false
		const page = parseInt(this.config?.[ids.page], 10)
		if (!Number.isFinite(page) || page < 1) {
			this.log('debug', `DSM ${normalized}: no Companion button page set — skip press`)
			return false
		}
		const row = Math.max(0, parseInt(this.config?.[ids.row], 10) || 0)
		const column = Math.max(0, parseInt(this.config?.[ids.column], 10) || 0)
		const now = Date.now()
		const last = this._dsmLastPress
		if (
			!allowRepeat &&
			last &&
			last.mode === normalized &&
			last.page === page &&
			last.row === row &&
			last.column === column &&
			now - last.at < 2000
		) {
			this.log(
				'debug',
				`DSM ${normalized}: skip duplicate press within 2s (page ${page} row ${row} col ${column})`
			)
			return false
		}
		if (this._dsmPressInFlight) {
			this.log('debug', `DSM ${normalized}: skip press — another DSM press is in flight`)
			return false
		}
		const base = String(this.config?.companionHttpBase || 'http://127.0.0.1:8000')
			.trim()
			.replace(/\/+$/, '')
		const key = String(this.config?.companionHttpApiKey || '').trim()
		let url = `${base}/api/location/${page}/${row}/${column}/press`
		if (key) url += `?key=${encodeURIComponent(key)}`
		const headers = { Accept: 'application/json' }
		if (key) headers.Authorization = `Bearer ${key}`
		this._dsmPressInFlight = normalized
		this._dsmLastPress = { mode: normalized, page, row, column, at: now }
		try {
			const res = await fetch(url, { method: 'POST', headers })
			if (!res.ok) {
				const body = await res.text().catch(() => '')
				throw new Error(`HTTP ${res.status}${body ? `: ${body.slice(0, 120)}` : ''}`)
			}
			this.log(
				'info',
				`DSM ${dsmLayoutLabel(normalized)}: pressed Companion button page ${page} row ${row} col ${column}`
			)
			return true
		} catch (err) {
			this.log(
				'error',
				`DSM ${normalized}: Companion button press failed (page ${page}/${row}/${column}): ${err.message}`
			)
			return false
		} finally {
			this._dsmPressInFlight = null
		}
	}

	/** Manual override: DSM Clock frame only (16:9 ON or Full). Never presses still buttons. */
	async applyDsmLayoutOverride(frame, source = 'layout_override') {
		const normalized = normalizeDsmFrameMode(frame)
		const eventId = this.config?.eventId
		// API accepts full | led|vid|ppt|16x9 — full = 16:9 off; anything else = 16:9 on
		const apiMode = normalized === 'full' ? 'full' : '16x9'
		if (eventId) {
			try {
				await this.apiPost('/api/dsm-clock/layout', { event_id: eventId, mode: apiMode })
				this.log('info', `DSM Clock layout override → ${dsmFrameLabel(normalized)}`)
			} catch (err) {
				this.log('error', `DSM Clock layout override failed: ${err.message}`)
			}
		} else {
			this.log('warn', 'DSM layout override: Event ID is required')
		}
		this.publishDsmMode(normalized === 'full' ? 'full' : '16x9', source, { bumpFire: false })
		return normalized
	}

	/**
	 * Still path (LED / VID / PPT): set 16:9 clock frame + press configured Companion button.
	 * Used for manual Companion presses and (via fireDsmForLoadedItem) cue-load when DSM is checked.
	 */
	async applyDsmStill(mode, { layout = true, source = 'manual' } = {}) {
		const normalized = normalizeDsmStillMode(mode)
		if (!normalized) {
			this.log('warn', `DSM still skipped — invalid still mode: ${mode}`)
			return null
		}
		const eventId = this.config?.eventId
		if (layout && eventId) {
			try {
				// Stills always use the 16:9 DSM frame
				await this.apiPost('/api/dsm-clock/layout', { event_id: eventId, mode: '16x9' })
				this.log('info', `DSM Clock layout set to 16:9 for ${dsmLayoutLabel(normalized)}`)
			} catch (err) {
				this.log('error', `DSM Clock layout failed: ${err.message}`)
			}
		}
		this.publishDsmMode(normalized, source, { bumpFire: true })
		await this.pressDsmCompanionButton(normalized, { allowRepeat: source === 'manual' })
		return normalized
	}

	/** @deprecated Prefer applyDsmStill / applyDsmLayoutOverride. Kept for any external callers. */
	async applyDsmMode(mode, { layout = true, source = 'manual' } = {}) {
		const still = normalizeDsmStillMode(mode)
		if (still) return this.applyDsmStill(still, { layout, source })
		const asFull =
			normalizeDsmLayoutMode(mode) === 'full' || normalizeDsmFrameMode(mode) === 'full'
		return this.applyDsmLayoutOverride(asFull ? 'full' : '16x9', source === 'manual' ? 'layout_override' : source)
	}

	/**
	 * Cue load: only when the row has DSM enabled.
	 * LED/VID/PPT → press that still button. Full → layout already set by server; no still press.
	 */
	async fireDsmForLoadedItem(itemId, { force = false, mode: modeOverride } = {}) {
		const item = this.findScheduleItem(itemId)
		if (!force && item?.dsmEnabled !== true) {
			this.log('debug', `DSM publish skipped — DSM not enabled on item ${itemId}`)
			return false
		}
		const mode =
			modeOverride != null
				? normalizeDsmLayoutMode(modeOverride)
				: item
					? effectiveDsmLayoutMode(item)
					: 'led'
		const still = normalizeDsmStillMode(mode)
		if (still) {
			// Server already applied clock layout; press still only (no second layout race).
			this.publishDsmMode(still, force ? 'manual' : 'cue_load', { bumpFire: true })
			await this.pressDsmCompanionButton(still, { allowRepeat: force === true })
			return true
		}
		// Row mode Full: clock layout only (server/API); do not mash a still button.
		this.publishDsmMode('full', force ? 'layout_override' : 'cue_load', { bumpFire: false })
		this.log('info', `DSM cue ${itemId}: Full layout — no still button press`)
		return true
	}

	/** Watch active timer for cue-load changes (ROS / OSC / other clients). */
	startDsmCueLoadWatch() {
		if (this.dsmCueWatchInterval) {
			clearInterval(this.dsmCueWatchInterval)
			this.dsmCueWatchInterval = null
		}
		if (!this.isDsmPublishOnCueLoad()) return
		const self = this
		const ms = Math.max(1000, Math.min(10000, parseInt(this.config?.dsmCueWatchSeconds, 10) * 1000 || 2000))
		this.dsmCueWatchInterval = setInterval(() => {
			const eventId = self.config?.eventId
			if (!eventId) return
			self
				.fetchActiveTimer(eventId)
				.then(() => {
					self.maybePublishDsmFromActiveTimer()
					self.updateVariableValues()
					self.checkAllFeedbacks()
				})
				.catch(() => {})
		}, ms)
		this.log('info', `DSM cue-load watch every ${Math.round(ms / 1000)}s`)
	}

	maybePublishDsmFromActiveTimer() {
		if (!this.isDsmPublishOnCueLoad()) return
		const t = this.activeTimer
		if (!t || t.item_id == null) {
			// Cleared timer — next load of any cue (including same id) should be allowed to fire.
			if (this._dsmWatchPrev?.itemId) {
				this._dsmWatchPrev = { itemId: null, state: '' }
			}
			return
		}
		const itemId = String(t.item_id)
		const state = String(t.timer_state || '')
		if (state !== 'loaded' && state !== 'running') return

		const prev = this._dsmWatchPrev
		if (!prev) {
			// Arm on first sample so Companion start does not blast the current cue
			this._dsmWatchPrev = { itemId, state }
			return
		}
		// Only fire when the loaded/running cue *changes*.
		// Do NOT re-press on stop→loaded (becameLoaded) — that multi-pressed Ultrix/ATEM/etc.
		const itemChanged = String(prev.itemId || '') !== itemId
		this._dsmWatchPrev = { itemId, state }
		if (!itemChanged) return
		void this.fireDsmForLoadedItem(itemId, { force: false })
	}

	itemDurationSeconds(item) {
		if (!item) return 300
		const fromParts =
			(Number(item.durationHours) || 0) * 3600 +
			(Number(item.durationMinutes) || 0) * 60 +
			(Number(item.durationSeconds) || 0)
		if (fromParts > 0) return fromParts
		const fromSec = Number(item.duration_seconds)
		return Number.isFinite(fromSec) && fromSec > 0 ? Math.floor(fromSec) : 300
	}

	async fetchActiveTimer(eventId) {
		try {
			const data = await this.fetch(`/api/active-timers/${eventId}`)
			const row = Array.isArray(data) && data[0] ? data[0] : data
			this.activeTimer = row && row.item_id != null ? row : null
		} catch {
			this.activeTimer = null
		}
		return this.activeTimer
	}

	async fetchData({ forceEvents = false } = {}) {
		if (this._authPollBlocked) return
		const eventId = this.config?.eventId
		if (!eventId) {
			this.events = []
			this.scheduleItems = []
			this.allScheduleItems = []
			this.activeTimer = null
			return
		}
		try {
			// Event list is for dropdowns — do not hit /api/calendar-events every sync tick.
			const eventsStaleMs = 5 * 60 * 1000
			const needEvents =
				forceEvents ||
				!Array.isArray(this.events) ||
				this.events.length === 0 ||
				!this._lastEventsFetchAt ||
				Date.now() - this._lastEventsFetchAt > eventsStaleMs
			if (needEvents) {
				await this.fetchEvents({ required: false })
				if (this._authPollBlocked) return
			}
			await this.fetchRunOfShow(eventId, this.config?.day || 1)
			await this.fetchActiveTimer(eventId)
			this.maybePublishDsmFromActiveTimer()
		} catch (err) {
			if (isAuthStopPollingError(err)) {
				this.pauseSyncForAuth(err)
				return
			}
			this.log('error', `Failed to fetch data: ${err.message}`)
		}
	}

	getSyncIntervalEnabled() {
		const v = this.config?.syncIntervalEnabled
		return v !== false && v !== 'false'
	}

	// Hours after which to auto-disconnect sync. 0 = never. From single "Auto-disable sync after (hours)" field.
	getAutoDisableHours() {
		const h = parseInt(this.config?.autoDisableSyncAfterHours, 10)
		if (Number.isFinite(h) && h >= 0) return Math.min(168, h)
		return 0
	}

	startPolling() {
		if (this.pollInterval) clearInterval(this.pollInterval)
		if (this.autoDisableTimeout) clearTimeout(this.autoDisableTimeout)
		this.pollInterval = null
		this.autoDisableTimeout = null
		if (this._authPollBlocked) {
			this.log('warn', `Not starting sync — still blocked: ${this._authPollBlockedReason || 'fix API token'}`)
			return
		}
		this.syncPausedByTimer = false
		if (!this.getSyncIntervalEnabled()) return
		this.refreshStartedAt = Date.now()
		const autoDisableHours = this.getAutoDisableHours()
		if (autoDisableHours > 0) {
			this.log('info', `Starting Auto Disable Sync: will turn off after ${autoDisableHours} hour(s)`)
			const self = this
			const limitMs = autoDisableHours * 60 * 60 * 1000
			this.autoDisableTimeout = setTimeout(function onAutoDisable() {
				self.autoDisableTimeout = null
				if (self.pollInterval) {
					clearInterval(self.pollInterval)
					self.pollInterval = null
				}
				self.syncPausedByTimer = true
				self.log('info', `Auto-disable sync: sync interval turned off after ${autoDisableHours} hour(s)`)
				self.updateStatus(InstanceStatus.Ok)
				self.updateVariableValues()
				try {
					self.saveConfig({ ...self.config, syncIntervalEnabled: false })
				} catch (e) {
					self.log('warn', 'Could not update config: ' + (e && e.message))
				}
			}, limitMs)
		}
		const seconds = Math.max(5, Math.min(600, parseInt(this.config?.syncIntervalSeconds, 10) || 60))
		const ms = seconds * 1000
		const self = this
		this.pollInterval = setInterval(function tick() {
			if (!self.config?.eventId || self._authPollBlocked) return
			self.fetchData().then(() => {
				if (self._authPollBlocked) return
				self.updateActions()
				self.updateFeedbacks()
				self.updatePresets()
				self.updateVariableDefinitions()
				self.updateVariableValues()
				self.checkAllFeedbacks()
			}).catch(() => {})
		}, ms)
		this.updateVariableValues()
	}

	async apiPost(path, body) {
		const baseUrl = this.getApiUrl()
		const token = (this.config?.apiToken || '').trim()
		return rosApiFetch(
			`${baseUrl}${path}`,
			{
				method: 'POST',
				headers: { 'Content-Type': 'application/json', ...this.getAuthHeaders() },
				body: JSON.stringify(body),
			},
			{ insecureTls: this.usesInsecureTls(), hasToken: !!token }
		)
	}

	async apiPut(path, body) {
		const baseUrl = this.getApiUrl()
		const token = (this.config?.apiToken || '').trim()
		return rosApiFetch(
			`${baseUrl}${path}`,
			{
				method: 'PUT',
				headers: { 'Content-Type': 'application/json', ...this.getAuthHeaders() },
				body: JSON.stringify(body),
			},
			{ insecureTls: this.usesInsecureTls(), hasToken: !!token }
		)
	}

	async apiDelete(path) {
		const baseUrl = this.getApiUrl()
		const token = (this.config?.apiToken || '').trim()
		return rosApiFetch(
			`${baseUrl}${path}`,
			{
				method: 'DELETE',
				headers: { ...this.getAuthHeaders() },
			},
			{ insecureTls: this.usesInsecureTls(), hasToken: !!token }
		)
	}

	getConfigFields() {
		const healthLine = this._healthOk
			? `Railway /health: OK${this._healthRevision ? ` · ${this._healthRevision}` : ''}${
					this.usesInsecureTls() ? ' · insecure TLS' : ''
				}`
			: `Railway /health: ${this._healthError || 'not checked yet'} — open ${this.getApiUrl()}/health in a browser`
		return [
			{
				type: 'static-text',
				id: 'moduleVersionInfo',
				label: 'Module version',
				width: 12,
				value: `Run of Show Companion v${MODULE_VERSION}. ${healthLine}`,
			},
			{
				type: 'textinput',
				id: 'apiUrl',
				label: 'API Base URL',
				width: 12,
				default: 'https://ros-50-production.up.railway.app',
				tooltip: 'Run of Show Railway API URL',
			},
			{
				type: 'textinput',
				id: 'apiToken',
				label: 'API Token (required on Railway)',
				width: 12,
				tooltip: 'Integration token from Admin → Integration API tokens (read + control). Required when Railway REQUIRE_API_AUTH is enabled.',
			},
			{
				type: 'textinput',
				id: 'stationLabel',
				label: 'Station nickname (for API alerts)',
				width: 12,
				default: '',
				tooltip:
					'Optional. Shown in Resend ops emails when a token fails (e.g. "FOH Companion"). Windows hostname is also sent automatically.',
			},
			{
				type: 'checkbox',
				id: 'tlsInsecure',
				label: 'Allow insecure TLS (Umbrella / firewall)',
				width: 12,
				default: false,
				tooltip:
					'Turn ON when Companion logs "fetch failed" / certificate errors reaching ros-50-production.up.railway.app but the browser can open /health. Uses rejectUnauthorized=false for Railway HTTPS only. Prefer companion-network-fix.zip bats when possible. Module also auto-retries insecure if /health only works that way.',
			},
			{
				type: 'textinput',
				id: 'eventId',
				label: 'Event ID',
				width: 12,
				tooltip: 'Paste the event ID from the Run of Show web app (Events list)',
			},
			{
				type: 'number',
				id: 'day',
				label: 'Day',
				width: 4,
				default: 1,
				min: 1,
				max: 10,
			},
			{
				type: 'checkbox',
				id: 'syncIntervalEnabled',
				label: 'Enable sync interval',
				width: 12,
				default: true,
				tooltip: 'When ON: fetch schedule/timer every "Sync interval (seconds)". When OFF: no periodic fetch (Load cue / Start timer still work). Turn back on or use "Resume sync" to sync again.',
			},
			{
				type: 'number',
				id: 'syncIntervalSeconds',
				label: 'Sync interval (seconds)',
				width: 6,
				default: 60,
				min: 5,
				max: 600,
				tooltip: 'How often to fetch from API (5–600). Used only when "Enable sync interval" is ON.',
			},
			{
				type: 'number',
				id: 'autoDisableSyncAfterHours',
				label: 'Auto-disable sync after (hours)',
				width: 6,
				default: 0,
				min: 0,
				max: 168,
				tooltip: '0 = never. 1+ = turn off sync after that many hours; use "Enable sync interval" to resume.',
			},
			{
				type: 'static-text',
				id: 'dsmLayoutHeading',
				label: 'DSM Clock · layout overrides (manual)',
				width: 12,
				value:
					'Presets DSM · 16:9 and DSM · Full are direct clock-frame overrides only. They never press PPT / LED / VIDEO still buttons. Use them from Companion anytime.',
			},
			{
				type: 'static-text',
				id: 'dsmHeading',
				label: 'DSM stills → Companion buttons (PPT / LED / VIDEO)',
				width: 12,
				value:
					'Put Ultrix / ATEM / vMix / OBS / Ross Talk on three Companion buttons (PPT, LED, VIDEO). Enter page / row / column below. Press those presets manually anytime, or auto-press when a row has the DSM checkbox and that cue is loaded. Do not put ROS DSM actions on those same buttons. Page 0 = unused.',
			},
			{
				type: 'textinput',
				id: 'companionHttpBase',
				label: 'Companion HTTP base URL',
				width: 8,
				default: 'http://127.0.0.1:8000',
				tooltip:
					'Local Companion HTTP API (Settings → HTTP Server must be enabled). Default http://127.0.0.1:8000',
			},
			{
				type: 'textinput',
				id: 'companionHttpApiKey',
				label: 'Companion HTTP API key (optional)',
				width: 4,
				default: '',
				tooltip: 'If Companion requires an API key / passphrase, paste it here.',
			},
			{
				type: 'checkbox',
				id: 'dsmPublishOnCueLoad',
				label: 'Press DSM still on cue load',
				width: 8,
				default: true,
				tooltip:
					'When ON, loading a cue with the DSM checkbox presses the Companion still button for that row mode (PPT / LED / VIDEO) once per cue change. Full rows only update clock layout (no still press). Do not also Trigger the same buttons from dsm_fire.',
			},
			{
				type: 'number',
				id: 'dsmCueWatchSeconds',
				label: 'Cue-load watch (seconds)',
				width: 4,
				default: 2,
				min: 1,
				max: 10,
				tooltip: 'How often to check for cue loads from ROS/OSC (when press on cue load is ON).',
			},
			...this.dsmButtonLocationFields('LED', 'led'),
			...this.dsmButtonLocationFields('VID', 'vid'),
			...this.dsmButtonLocationFields('PPT', 'ppt'),
		]
	}

	/** Page / row / column fields for one DSM still button (LED / VID / PPT). */
	dsmButtonLocationFields(label, mode) {
		const ids = this.dsmButtonConfigIds(mode)
		if (!ids) return []
		return [
			{
				type: 'static-text',
				id: `dsmBtn${label}Heading`,
				label: `DSM · ${label} still`,
				width: 12,
				value: `Companion location to press for ${label} still (manual or DSM-checkbox cue load).`,
			},
			{
				type: 'number',
				id: ids.page,
				label: `${label} · Page`,
				width: 4,
				default: 0,
				min: 0,
				max: 999,
				tooltip: 'Companion page number (1+). 0 = do not press.',
			},
			{
				type: 'number',
				id: ids.row,
				label: `${label} · Row`,
				width: 4,
				default: 0,
				min: 0,
				max: 99,
				tooltip: 'Companion row (usually 0-based).',
			},
			{
				type: 'number',
				id: ids.column,
				label: `${label} · Column`,
				width: 4,
				default: 0,
				min: 0,
				max: 99,
				tooltip: 'Companion column (usually 0-based).',
			},
		]
	}

	updateActions() {
		UpdateActions(this)
	}

	updateFeedbacks() {
		UpdateFeedbacks(this)
	}

	// Ask Companion to re-evaluate all feedback values (button highlight state). Call after any data refresh
	// so buttons update without the user toggling. Does not trigger API poll by itself.
	checkAllFeedbacks() {
		this.checkFeedbacks('timer_running', 'cue_loaded', 'loaded_cue_is', 'button_text_from_cue', 'button_text_timer_elapsed', 'button_text_timer_remaining', 'button_text_timer_duration', 'button_text_timer_adaptive')
	}

	// Return formatted timer display values for variables/feedbacks
	getTimerDisplayValues() {
		let elapsed = '—'
		let remaining = '—'
		let duration = '—'
		let isOvertime = false
		let overtimeFormatted = ''
		let elapsedSec = 0
		let remainingSec = 0
		let durSec = 300
		if (this.activeTimer && this.activeTimer.item_id != null) {
			durSec = this.activeTimer.duration_seconds ?? 300
			duration = this.formatTimerSeconds(durSec)
			if (this.activeTimer.is_running === true && this.activeTimer.started_at) {
				elapsedSec = Math.floor((Date.now() - new Date(this.activeTimer.started_at).getTime()) / 1000)
			} else {
				elapsedSec = this.activeTimer.elapsed_seconds ?? 0
			}
			remainingSec = durSec - elapsedSec
			elapsed = this.formatTimerSeconds(elapsedSec)
			remaining = this.formatTimerSeconds(Math.max(0, remainingSec))
			if (this.activeTimer.is_running === true && remainingSec < 0) {
				isOvertime = true
				overtimeFormatted = '+' + this.formatTimerSeconds(-remainingSec)
			}
		}
		return { elapsed, remaining, duration, isOvertime, overtimeFormatted, elapsedSec, remainingSec, durSec }
	}

	// Format seconds as M:SS or H:MM:SS (for durations >= 1 hour)
	formatTimerSeconds(seconds) {
		const s = Math.max(0, Math.floor(Number(seconds) || 0))
		if (s >= 3600) {
			const h = Math.floor(s / 3600)
			const m = Math.floor((s % 3600) / 60)
			const sec = s % 60
			return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
		}
		const m = Math.floor(s / 60)
		const sec = s % 60
		return `${m}:${String(sec).padStart(2, '0')}`
	}

	// Ensure cue displays as "CUE 1" / "CUE 1.1" not just "1" / "1.1"
	formatCueDisplay(raw, itemId) {
		const s = String(raw ?? itemId ?? '').trim()
		if (!s) return `CUE ${itemId}`
		if (/^\d+(\.\d+)?$/.test(s)) return `CUE ${s}`
		if (/^CUE\s+/i.test(s)) return s
		return `CUE ${s}`
	}

	updatePresets() {
		const presets = {}
		const items = this.scheduleItems || []
		// Regular cues = not indented (main CUE rows). Sub-cues = indented (sub-rows under a CUE).
		const regularCues = items.filter((item) => !item.isIndented)
		const subCues = items.filter((item) => item.isIndented === true)

		// One preset per regular cue only (Load Cue + feedback)
		for (const item of regularCues) {
			const cueDisplay = this.formatCueDisplay(item.customFields?.cue, item.id)
			const fullLabel = `${cueDisplay}: ${item.segmentName || 'Untitled'}`
			presets[`cue_${item.id}`] = {
				type: 'button',
				category: 'Cues',
				name: fullLabel,
				style: {
					text: cueDisplay,
					size: 'auto',
					color: combineRgb(255, 255, 255),
					bgcolor: combineRgb(40, 40, 40),
				},
				feedbacks: [
					{
						feedbackId: 'loaded_cue_is',
						options: { itemId: String(item.id) },
						style: { bgcolor: combineRgb(50, 100, 200), color: combineRgb(255, 255, 255) },
					},
				],
				steps: [
					{
						down: [{ actionId: 'load_cue', options: { itemId: String(item.id) } }],
						up: [],
					},
				],
			}
		}

		// Resume sync (when sync was stopped by "Stop sync after X hours")
		presets.resume_sync = {
			type: 'button',
			category: 'Sync',
			name: 'Resume sync',
			style: {
				text: 'Resume sync',
				size: 'auto',
				color: combineRgb(255, 255, 255),
				bgcolor: combineRgb(80, 80, 120),
			},
			feedbacks: [],
			steps: [
				{
					down: [{ actionId: 'resume_sync', options: {} }],
					up: [],
				},
			],
		}

		// Timer control presets (Start, Stop, Reset, +/- 1 min, +/- 5 min)
		const timerPresets = {
			start_timer: { name: 'Start Timer', actionId: 'start_timer', text: 'Start', bgcolor: combineRgb(0, 120, 0) },
			stop_timer: { name: 'Stop Timer', actionId: 'stop_timer', text: 'Stop', bgcolor: combineRgb(120, 0, 0) },
			reset_timer: { name: 'Reset Timer', actionId: 'reset_timer', text: 'Reset', bgcolor: combineRgb(80, 80, 0) },
			timer_plus_1: { name: 'Timer +1 min', actionId: 'adjust_timer_plus_1', text: '+1', bgcolor: combineRgb(40, 60, 80) },
			timer_minus_1: { name: 'Timer -1 min', actionId: 'adjust_timer_minus_1', text: '-1', bgcolor: combineRgb(40, 60, 80) },
			timer_plus_5: { name: 'Timer +5 min', actionId: 'adjust_timer_plus_5', text: '+5', bgcolor: combineRgb(40, 60, 80) },
			timer_minus_5: { name: 'Timer -5 min', actionId: 'adjust_timer_minus_5', text: '-5', bgcolor: combineRgb(40, 60, 80) },
		}
		for (const [id, def] of Object.entries(timerPresets)) {
			presets[id] = {
				type: 'button',
				category: 'Timer',
				name: def.name,
				style: {
					text: def.text,
					size: 'auto',
					color: combineRgb(255, 255, 255),
					bgcolor: def.bgcolor,
				},
				feedbacks: [],
				steps: [
					{
						down: [{ actionId: def.actionId, options: {} }],
						up: [],
					},
				],
			}
		}

		// Stop all sub-timers (single preset)
		presets.stop_subtimer_all = {
			type: 'button',
			category: 'Timer',
			name: 'Stop all sub-timers',
			style: {
				text: 'Stop subs',
				size: 'auto',
				color: combineRgb(255, 255, 255),
				bgcolor: combineRgb(100, 50, 0),
			},
			feedbacks: [],
			steps: [
				{
					down: [{ actionId: 'stop_subtimer', options: { itemId: '' } }],
					up: [],
				},
			],
		}

		// Layout overrides — clock frame only (no still press)
		presets.dsm_clock_16x9 = {
			type: 'button',
			category: 'DSM',
			name: 'DSM · 16:9 (layout override)',
			style: {
				text: 'DSM\n16:9',
				size: 'auto',
				color: combineRgb(0, 0, 0),
				bgcolor: combineRgb(245, 158, 11),
			},
			feedbacks: [],
			steps: [{ down: [{ actionId: 'dsm_clock_16x9', options: {} }], up: [] }],
		}
		presets.dsm_clock_full = {
			type: 'button',
			category: 'DSM',
			name: 'DSM · Full (layout override)',
			style: {
				text: 'DSM\nFull',
				size: 'auto',
				color: combineRgb(255, 255, 255),
				bgcolor: combineRgb(51, 65, 85),
			},
			feedbacks: [],
			steps: [{ down: [{ actionId: 'dsm_clock_full', options: {} }], up: [] }],
		}
		// Still buttons — manual press or DSM-checkbox cue load
		presets.dsm_led = {
			type: 'button',
			category: 'DSM',
			name: 'DSM · LED still',
			style: {
				text: 'DSM\nLED',
				size: 'auto',
				color: combineRgb(0, 0, 0),
				bgcolor: combineRgb(52, 211, 153),
			},
			feedbacks: [],
			steps: [{ down: [{ actionId: 'dsm_mode_led', options: {} }], up: [] }],
		}
		presets.dsm_vid = {
			type: 'button',
			category: 'DSM',
			name: 'DSM · VIDEO still',
			style: {
				text: 'DSM\nVID',
				size: 'auto',
				color: combineRgb(0, 0, 0),
				bgcolor: combineRgb(56, 189, 248),
			},
			feedbacks: [],
			steps: [{ down: [{ actionId: 'dsm_mode_vid', options: {} }], up: [] }],
		}
		presets.dsm_ppt = {
			type: 'button',
			category: 'DSM',
			name: 'DSM · PPT still',
			style: {
				text: 'DSM\nPPT',
				size: 'auto',
				color: combineRgb(255, 255, 255),
				bgcolor: combineRgb(79, 70, 229),
			},
			feedbacks: [],
			steps: [{ down: [{ actionId: 'dsm_mode_ppt', options: {} }], up: [] }],
		}

		// Timer display preset: adaptive – Duration (loaded) / Remaining (running) / Overtime (over). Two-line: label (small) \n value (large)
		presets.timer_display_adaptive = {
			type: 'button',
			category: 'Timer',
			name: 'Timer (Adaptive)',
			style: {
				text: 'Duration\n—',
				size: 'auto',
				color: combineRgb(255, 255, 255),
				bgcolor: combineRgb(50, 50, 70),
			},
			feedbacks: [
				{
					feedbackId: 'button_text_timer_adaptive',
					options: { overtimeColor: 'red', labelStyle: 'short' },
					style: {},
				},
			],
			steps: [{ down: [], up: [] }],
		}

		// One preset per sub-cue only for Start Sub-Timer
		for (const item of subCues) {
			const cueDisplay = this.formatCueDisplay(item.customFields?.cue, item.id)
			const fullLabel = `Sub: ${cueDisplay} – ${item.segmentName || 'Untitled'}`
			presets[`sub_${item.id}`] = {
				type: 'button',
				category: 'Sub-Timers',
				name: fullLabel,
				style: {
					text: `Sub ${cueDisplay}`,
					size: 'auto',
					color: combineRgb(255, 255, 255),
					bgcolor: combineRgb(60, 40, 80),
				},
				feedbacks: [],
				steps: [
					{
						down: [{ actionId: 'start_subtimer', options: { itemId: String(item.id) } }],
						up: [],
					},
				],
			}
		}

		this.setPresetDefinitions(presets)
	}

	updateVariableDefinitions() {
		UpdateVariableDefinitions(this)
	}

	updateVariableValues() {
		const syncActive = this.pollInterval != null ? 'Yes' : 'No'
		const healthVars = {
			module_version: MODULE_VERSION,
			api_health: this._healthOk ? 'OK' : 'FAIL',
			api_health_revision: this._healthRevision || '—',
			api_tls_insecure: this.usesInsecureTls() ? 'Yes' : 'No',
		}
		const eventId = this.config?.eventId
		if (!eventId) {
			this.setVariableValues({ sync_active: syncActive, ...healthVars })
			return
		}

		const event = this.events.find((e) => String(e.id) === String(eventId))
		const currentItem = this.scheduleItems.find((s) => String(s.id) === String(this.activeTimer?.item_id))
		const cueLabel = currentItem ? this.formatCueDisplay(currentItem.customFields?.cue ?? this.activeTimer?.cue_is, currentItem.id) : (this.activeTimer?.cue_is ?? '—')
		const segmentName = currentItem?.segmentName ?? '—'
		const loadedCueValue = currentItem?.customFields?.value ?? segmentName ?? '—'
		const timerRunning = this.activeTimer?.is_running === true
		const timerDisplay = this.getTimerDisplayValues()

		const values = {
			...healthVars,
			sync_active: syncActive,
			current_cue: cueLabel,
			current_segment: segmentName,
			loaded_cue_value: loadedCueValue,
			timer_running: timerRunning ? 'Yes' : 'No',
			timer_elapsed: timerDisplay.elapsed,
			timer_remaining: timerDisplay.remaining,
			timer_duration: timerDisplay.duration,
			event_name: event?.name ?? '—',
			dsm_mode: this.lastDsmMode || '—',
			dsm_mode_label: this.lastDsmMode ? dsmLayoutLabel(this.lastDsmMode) : '—',
			dsm_fire: String(this.dsmFireCount || 0),
			dsm_source: this.lastDsmSource || '—',
		}

		// Per-cue variables: label shows CUE 1 / CUE 1.1 not just 1
		for (const item of this.scheduleItems) {
			values[`cue_${item.id}_label`] = this.formatCueDisplay(item.customFields?.cue, item.id)
			values[`cue_${item.id}_value`] = item.customFields?.value ?? item.segmentName ?? '—'
		}

		this.setVariableValues(values)
	}
}

runEntrypoint(RunOfShowInstance, UpgradeScripts)
