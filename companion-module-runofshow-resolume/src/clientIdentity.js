const os = require('os')

/**
 * Headers so Railway ops alerts can name the PC even when egress is CDN/VPN.
 * Always include User-Agent + hostname; optional station nickname + configured event.
 */
function safeHostname() {
	try {
		return String(os.hostname() || '')
			.trim()
			.slice(0, 64)
	} catch {
		return ''
	}
}

function normalizeEventId(raw) {
	const s = String(raw || '').trim()
	if (!s) return ''
	const uuid = s.match(
		/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
	)
	if (uuid) return uuid[0]
	try {
		const u = new URL(s)
		const q = u.searchParams.get('eventId') || u.searchParams.get('event_id')
		if (q) return normalizeEventId(q)
	} catch {
		/* not a URL */
	}
	return s.slice(0, 64)
}

function buildCompanionIdentityHeaders({
	moduleId = 'runofshow',
	moduleVersion = '0.0.0',
	stationLabel = '',
	eventId = '',
	apiToken = '',
} = {}) {
	const headers = {
		'User-Agent': `ROS-Companion/${moduleId}/${moduleVersion}`,
		'X-ROS-Companion-Module': String(moduleId || 'runofshow').slice(0, 40),
	}
	const host = safeHostname()
	if (host) headers['X-ROS-Companion-Host'] = host
	const label = String(stationLabel || '')
		.trim()
		.slice(0, 64)
	if (label) headers['X-ROS-Display-Label'] = label
	const eid = normalizeEventId(eventId)
	if (eid) headers['X-ROS-Event-Id'] = eid
	const token = String(apiToken || '').trim()
	if (token) headers.Authorization = `Bearer ${token}`
	return headers
}

module.exports = {
	buildCompanionIdentityHeaders,
	normalizeEventId,
	safeHostname,
}
