const { InstanceStatus } = require('@companion-module/base')

module.exports = function (self) {
	const cueChoices = (self.scheduleItems || []).map((item) => {
		const cueDisplay = self.formatCueDisplay ? self.formatCueDisplay(item.customFields?.cue, item.id) : (item.customFields?.cue ?? `CUE ${item.id}`)
		const label = `${cueDisplay}: ${item.segmentName || 'Untitled'}`
		return { id: String(item.id), label }
	})

	self.setActionDefinitions({
		load_cue: {
			name: 'Load Cue',
			options: [
				{
					id: 'itemId',
					type: 'dropdown',
					label: 'Cue / Row',
					default: '',
					choices: cueChoices.length > 0 ? cueChoices : [{ id: '', label: 'No cues - configure Event ID first' }],
				},
			],
			callback: async (event) => {
				const eventId = self.config?.eventId
				const itemId = event.options.itemId
				if (!eventId || !itemId) {
					self.log('warn', 'Load Cue: Event ID and Cue are required')
					return
				}
				try {
					// Stop current RUNNING timer first so it greys as completed (same as web Load).
					// /api/cues/load also completes a prior running cue as a backup.
					await self.fetchActiveTimer(eventId)
					if (self.activeTimer?.item_id != null && self.activeTimer?.is_running === true) {
						try {
							await self.apiPost('/api/timers/stop', {
								event_id: eventId,
								item_id: parseInt(self.activeTimer.item_id),
							})
							self.log('info', 'Stopped+completed current running timer before load')
						} catch (stopErr) {
							self.log('warn', `Stop before load: ${stopErr.message}`)
						}
					}
					try {
						await self.apiPut('/api/sub-cue-timers/stop', { event_id: eventId })
					} catch (subErr) {
						self.log('warn', `Stop sub-timers before load: ${subErr.message}`)
					}
					if (self.fetchRunOfShow) {
						await self.fetchRunOfShow(eventId, self.config?.day || 1)
					}
					const item = self.scheduleItems.find((s) => String(s.id) === String(itemId))
					const cueIs = item?.customFields?.cue ?? `CUE ${itemId}`
					const dur = self.itemDurationSeconds ? self.itemDurationSeconds(item) : 300
					await self.apiPost('/api/cues/load', {
						event_id: eventId,
						item_id: parseInt(itemId),
						user_id: 'companion',
						cue_is: cueIs,
						duration_seconds: dur ?? 300,
					})
					await self.fetchActiveTimer(eventId)
					// Mark watch so the 2s poll does not double-publish; publish DSM vars if row enabled
					self._dsmWatchPrev = {
						itemId: String(itemId),
						state: String(self.activeTimer?.timer_state || 'loaded'),
					}
					if (self.fireDsmForLoadedItem) {
						await self.fireDsmForLoadedItem(itemId, { force: false })
					}
					self.updateVariableValues()
					self.updateFeedbacks()
					self.checkAllFeedbacks()
					self.log('info', `Loaded cue ${cueIs}`)
				} catch (err) {
					self.log('error', `Load Cue failed: ${err.message}`)
				}
			},
		},
		start_timer: {
			name: 'Start Timer',
			options: [],
			callback: async () => {
				const eventId = self.config?.eventId
				if (!eventId) {
					self.log('warn', 'Start Timer: Event ID is required')
					return
				}
				try {
					await self.fetchActiveTimer(eventId)
					const itemId = self.activeTimer?.item_id
					if (!itemId) {
						self.log('warn', 'Start Timer: No cue loaded. Load a cue first.')
						return
					}
					await self.apiPost('/api/timers/start', {
						event_id: eventId,
						item_id: parseInt(itemId),
						user_id: 'companion',
					})
					await self.fetchActiveTimer(eventId)
					self.updateVariableValues()
					self.updateFeedbacks()
					self.checkAllFeedbacks()
					self.log('info', 'Timer started')
				} catch (err) {
					self.log('error', `Start Timer failed: ${err.message}`)
				}
			},
		},
		stop_timer: {
			name: 'Stop Timer',
			options: [],
			callback: async () => {
				const eventId = self.config?.eventId
				if (!eventId) {
					self.log('warn', 'Stop Timer: Event ID is required')
					return
				}
				try {
					await self.fetchActiveTimer(eventId)
					const itemId = self.activeTimer?.item_id
					if (!itemId) {
						self.log('warn', 'Stop Timer: No active timer')
						return
					}
					await self.apiPost('/api/timers/stop', {
						event_id: eventId,
						item_id: parseInt(itemId),
					})
					await self.fetchActiveTimer(eventId)
					self.updateVariableValues()
					self.updateFeedbacks()
					self.checkAllFeedbacks()
					self.log('info', 'Timer stopped')
				} catch (err) {
					self.log('error', `Stop Timer failed: ${err.message}`)
				}
			},
		},
		reset_timer: {
			name: 'Reset Timer',
			options: [],
			callback: async () => {
				const eventId = self.config?.eventId
				if (!eventId) {
					self.log('warn', 'Reset Timer: Event ID is required')
					return
				}
				try {
					await self.apiPost('/api/timers/reset', { event_id: eventId })
					await self.fetchActiveTimer(eventId)
					self.updateVariableValues()
					self.updateFeedbacks()
					self.checkAllFeedbacks()
					self.log('info', 'Timer reset')
				} catch (err) {
					self.log('error', `Reset Timer failed: ${err.message}`)
				}
			},
		},
		start_subtimer: {
			name: 'Start Sub-Timer',
			options: [
				{
					id: 'itemId',
					type: 'dropdown',
					label: 'Cue / Row',
					default: '',
					choices: cueChoices.length > 0 ? cueChoices : [{ id: '', label: 'No cues - configure Event ID first' }],
				},
			],
			callback: async (event) => {
				const eventId = self.config?.eventId
				const itemId = event.options.itemId
				if (!eventId || !itemId) {
					self.log('warn', 'Start Sub-Timer: Event ID and Cue are required')
					return
				}
				try {
					const item = self.scheduleItems.find((s) => String(s.id) === String(itemId))
					if (!item) {
						self.log('warn', 'Start Sub-Timer: Cue not found')
						return
					}
					const durationSeconds = self.itemDurationSeconds ? self.itemDurationSeconds(item) : 300
					const rowNumber = self.scheduleItems.findIndex((s) => String(s.id) === String(itemId)) + 1
					const cueDisplay = item.customFields?.cue ?? `CUE ${itemId}`
					const timerId = item.timerId || `SUB${itemId}`
					await self.apiPost('/api/sub-cue-timers', {
						event_id: eventId,
						item_id: parseInt(itemId),
						user_id: 'companion',
						user_name: 'Companion',
						user_role: 'OPERATOR',
						duration_seconds: durationSeconds,
						row_number: rowNumber,
						cue_display: cueDisplay,
						timer_id: timerId,
						is_active: true,
						is_running: true,
						started_at: new Date().toISOString(),
					})
					self.updateVariableValues()
					self.updateFeedbacks()
					self.checkAllFeedbacks()
					self.log('info', `Sub-timer started: ${cueDisplay}`)
				} catch (err) {
					self.log('error', `Start Sub-Timer failed: ${err.message}`)
				}
			},
		},
		stop_subtimer: {
			name: 'Stop Sub-Timer',
			options: [
				{
					id: 'itemId',
					type: 'dropdown',
					label: 'Cue (or All)',
					default: '',
					choices: [{ id: '', label: 'All sub-timers' }, ...cueChoices],
				},
			],
			callback: async (event) => {
				const eventId = self.config?.eventId
				if (!eventId) {
					self.log('warn', 'Stop Sub-Timer: Event ID is required')
					return
				}
				try {
					const itemId = event.options.itemId
					await self.apiPut('/api/sub-cue-timers/stop', {
						event_id: eventId,
						...(itemId ? { item_id: parseInt(itemId) } : {}),
					})
					self.updateVariableValues()
					self.updateFeedbacks()
					self.checkAllFeedbacks()
					self.log('info', itemId ? 'Sub-timer stopped' : 'All sub-timers stopped')
				} catch (err) {
					self.log('error', `Stop Sub-Timer failed: ${err.message}`)
				}
			},
		},
		adjust_timer_plus_1: {
			name: 'Timer +1 min',
			options: [],
			callback: async () => {
				await adjustTimerDuration(self, 60)
			},
		},
		adjust_timer_minus_1: {
			name: 'Timer -1 min',
			options: [],
			callback: async () => {
				await adjustTimerDuration(self, -60)
			},
		},
		adjust_timer_plus_5: {
			name: 'Timer +5 min',
			options: [],
			callback: async () => {
				await adjustTimerDuration(self, 300)
			},
		},
		adjust_timer_minus_5: {
			name: 'Timer -5 min',
			options: [],
			callback: async () => {
				await adjustTimerDuration(self, -300)
			},
		},
		led_clear_output: {
			name: 'LED Clear Output',
			options: [],
			callback: async () => {
				const eventId = self.config?.eventId
				if (!eventId) {
					self.log('warn', 'LED Clear Output: Event ID is required')
					return
				}
				try {
					await self.apiPost('/api/led-output/clear', { event_id: eventId })
					self.log('info', 'LED output cleared')
				} catch (err) {
					self.log('error', `LED Clear Output failed: ${err.message}`)
				}
			},
		},
		dsm_clock_layout: {
			name: 'DSM (layout override or still)',
			options: [
				{
					id: 'mode',
					type: 'dropdown',
					label: 'Mode',
					default: 'led',
					choices: [
						{ id: '16x9', label: 'Layout · 16:9 (override only)' },
						{ id: 'full', label: 'Layout · Full (override only)' },
						{ id: 'led', label: 'Still · LED' },
						{ id: 'vid', label: 'Still · VIDEO' },
						{ id: 'ppt', label: 'Still · PPT' },
					],
				},
			],
			callback: async (event) => {
				const mode = event.options.mode || 'led'
				try {
					if (mode === '16x9' || mode === 'full') {
						await self.applyDsmLayoutOverride(mode, 'layout_override')
					} else if (self.applyDsmStill) {
						await self.applyDsmStill(mode, { layout: true, source: 'manual' })
					} else if (self.applyDsmMode) {
						await self.applyDsmMode(mode, { layout: true, source: 'manual' })
					}
				} catch (err) {
					self.log('error', `DSM Mode failed: ${err.message}`)
				}
			},
		},
		dsm_mode_led: {
			name: 'DSM · LED still (press)',
			options: [],
			callback: async () => {
				try {
					await self.applyDsmStill('led', { layout: true, source: 'manual' })
				} catch (err) {
					self.log('error', `DSM LED failed: ${err.message}`)
				}
			},
		},
		dsm_mode_vid: {
			name: 'DSM · VIDEO still (press)',
			options: [],
			callback: async () => {
				try {
					await self.applyDsmStill('vid', { layout: true, source: 'manual' })
				} catch (err) {
					self.log('error', `DSM VIDEO failed: ${err.message}`)
				}
			},
		},
		dsm_mode_ppt: {
			name: 'DSM · PPT still (press)',
			options: [],
			callback: async () => {
				try {
					await self.applyDsmStill('ppt', { layout: true, source: 'manual' })
				} catch (err) {
					self.log('error', `DSM PPT failed: ${err.message}`)
				}
			},
		},
		dsm_clock_16x9: {
			name: 'DSM · 16:9 (layout override)',
			options: [],
			callback: async () => {
				try {
					await self.applyDsmLayoutOverride('16x9', 'layout_override')
				} catch (err) {
					self.log('error', `DSM 16:9 failed: ${err.message}`)
				}
			},
		},
		dsm_clock_full: {
			name: 'DSM · Full (layout override)',
			options: [],
			callback: async () => {
				try {
					await self.applyDsmLayoutOverride('full', 'layout_override')
				} catch (err) {
					self.log('error', `DSM Full failed: ${err.message}`)
				}
			},
		},
		resume_sync: {
			name: 'Resume sync',
			options: [],
			callback: async () => {
				if (self.clearAuthPollBlock) self.clearAuthPollBlock('resume sync action')
				try {
					if (self.saveConfig) {
						self.saveConfig({ ...self.config, syncIntervalEnabled: true })
					}
				} catch (e) {
					self.log('warn', 'Could not re-enable sync in config: ' + (e && e.message))
				}
				if (self.config) self.config.syncIntervalEnabled = true
				if (self.startPolling) {
					self.startPolling()
					if (!self._authPollBlocked) self.updateStatus(InstanceStatus.Ok)
					self.updateActions()
					self.updateFeedbacks()
					self.updateVariableValues()
					self.checkAllFeedbacks()
					self.log('info', 'Sync interval resumed')
				}
			},
		},
	})
}

async function adjustTimerDuration(self, secondsDelta) {
	const eventId = self.config?.eventId
	if (!eventId) {
		self.log('warn', 'Timer adjust: Event ID is required')
		return
	}
	try {
		await self.fetchActiveTimer(eventId)
		const itemId = self.activeTimer?.item_id
		if (!itemId) {
			self.log('warn', 'Timer adjust: No active timer loaded')
			return
		}
		const currentDur = self.activeTimer.duration_seconds ?? 300
		const item = self.scheduleItems.find((s) => String(s.id) === String(itemId))
		const fallbackDur = self.itemDurationSeconds ? self.itemDurationSeconds(item) : 300
		const currentValue = Number(currentDur)
		const fallbackValue = Number(fallbackDur)
		const current = Number.isFinite(currentValue)
			? currentValue
			: Number.isFinite(fallbackValue)
				? fallbackValue
				: 300
		const newDur = Math.max(1, Math.floor(current + secondsDelta))
		await self.apiPut(`/api/active-timers/${eventId}/${itemId}/duration`, {
			duration_seconds: newDur,
		})
		await self.fetchActiveTimer(eventId)
		self.updateVariableValues()
		self.updateFeedbacks()
		self.checkAllFeedbacks()
		const sign = secondsDelta > 0 ? '+' : ''
		self.log('info', `Timer adjusted ${sign}${Math.abs(secondsDelta / 60)} min`)
	} catch (err) {
		self.log('error', `Timer adjust failed: ${err.message}`)
	}
}
