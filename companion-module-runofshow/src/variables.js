module.exports = function (self) {
	const base = [
		{ variableId: 'module_version', name: 'ROS Companion module version' },
		{ variableId: 'api_health', name: 'Railway /health (OK/FAIL)' },
		{ variableId: 'api_health_revision', name: 'Railway apiRevision from /health' },
		{ variableId: 'api_tls_insecure', name: 'Using insecure TLS for Railway (Yes/No)' },
		{ variableId: 'sync_active', name: 'Sync active (Yes/No)' },
		{ variableId: 'current_cue', name: 'Current Cue' },
		{ variableId: 'current_segment', name: 'Current Segment Name' },
		{ variableId: 'loaded_cue_value', name: 'Loaded Cue Value' },
		{ variableId: 'timer_running', name: 'Timer Running (Yes/No)' },
		{ variableId: 'timer_elapsed', name: 'Timer Elapsed (M:SS)' },
		{ variableId: 'timer_remaining', name: 'Timer Remaining (M:SS)' },
		{ variableId: 'timer_duration', name: 'Timer Duration (M:SS)' },
		{ variableId: 'event_name', name: 'Event Name' },
		{ variableId: 'dsm_mode', name: 'Last DSM mode (led/vid/ppt/full/16x9)' },
		{ variableId: 'dsm_mode_label', name: 'Last DSM mode label' },
		{ variableId: 'dsm_fire', name: 'DSM fire counter (bumps on still presses — not layout overrides)' },
		{ variableId: 'dsm_source', name: 'DSM source (manual / cue_load / layout_override)' },
	]
	// Per-cue variables: use $(runofshow:cue_<itemId>_label) and $(runofshow:cue_<itemId>_value) in button text
	// so each button can show the cue name/value for the cue selected in that button's Load Cue dropdown
	const items = self.scheduleItems || []
	const perCue = items.flatMap((item) => {
		const cueDisplay = self.formatCueDisplay ? self.formatCueDisplay(item.customFields?.cue, item.id) : (item.customFields?.cue ?? `CUE ${item.id}`)
		const label = `${cueDisplay}: ${item.segmentName || 'Untitled'}`
		return [
			{ variableId: `cue_${item.id}_label`, name: `${label} (label)` },
			{ variableId: `cue_${item.id}_value`, name: `${label} (value)` },
		]
	})
	self.setVariableDefinitions([...base, ...perCue])
}
