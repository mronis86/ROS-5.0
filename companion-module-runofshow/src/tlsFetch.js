/**
 * Railway HTTPS helpers for show PCs behind Cisco Umbrella / SSL inspection.
 * Native fetch() fails with "fetch failed" when Node rejects the MITM cert.
 * Optional insecure mode uses https.request({ rejectUnauthorized: false }).
 */
const https = require('https')
const http = require('http')
const { URL } = require('url')

function parseHttpErrorBody(body) {
	const text = String(body || '').trim()
	if (!text) return { message: '', stopPolling: false, retryAfterSec: 0 }
	try {
		const parsed = JSON.parse(text)
		return {
			message: String(parsed?.message || parsed?.error || '').trim(),
			stopPolling: parsed?.stopPolling === true,
			retryAfterSec: Math.max(0, Number(parsed?.retryAfterSec) || 0),
		}
	} catch {
		return { message: text.length < 200 ? text : '', stopPolling: false, retryAfterSec: 0 }
	}
}

function httpStatusFromError(err) {
	const direct = Number(err?.status || err?.statusCode || 0)
	if (direct > 0) return direct
	const msg = String(err?.message || err || '')
	const m = msg.match(/\bHTTP\s+(\d{3})\b/i)
	return m ? Number(m[1]) : 0
}

function isAuthStopPollingError(err) {
	if (!err) return false
	if (err.stopPolling === true) return true
	const status = httpStatusFromError(err)
	return status === 401 || status === 429
}

function describeFetchError(err, fullUrl, hasToken) {
	const msg = String(err?.message || err || 'unknown')
	const cause = err?.cause
	const causeCode = cause?.code || err?.code || ''
	const causeMsg = cause?.message ? String(cause.message) : ''
	const blob = `${msg} ${causeMsg} ${causeCode}`.toLowerCase()
	const status = httpStatusFromError(err)

	if (status === 401 || /401|authentication required|unauthorized/.test(blob) || msg.includes('HTTP 401')) {
		return hasToken
			? `HTTP 401 — API token rejected for ${fullUrl}`
			: `HTTP 401 — set API Token (Admin → Integration API tokens) for ${fullUrl}`
	}
	if (status === 429 || /\b429\b|too many|rate.?limit|stopPolling/i.test(blob)) {
		const hint = err?.apiMessage ? ` ${err.apiMessage}` : ''
		return `HTTP 429 — API blocked this client (auth quarantine / rate limit).${hint} Pause sync, paste a fresh API token, then re-enable. URL: ${fullUrl}`
	}
	if (
		/certificate|cert_|unable_to_verify|self.signed|ssl|tls|unabled_to_get_issuer|handshake/i.test(blob) ||
		/fetch failed/i.test(msg)
	) {
		return (
			`${msg}${causeCode ? ` (${causeCode})` : ''}. ` +
			`Likely TLS/firewall (Umbrella). Enable "Allow insecure TLS (Umbrella / firewall)" in this module, ` +
			`or download companion-network-fix.zip from OSC downloads and run 1-start-companion-tls-fix.bat. ` +
			`URL: ${fullUrl}`
		)
	}
	if (/enotfound|etimedout|econnreset|econnrefused|network/i.test(blob)) {
		return `${msg}${causeCode ? ` (${causeCode})` : ''} — cannot reach Railway (${fullUrl})`
	}
	return `${msg}${causeCode ? ` (${causeCode})` : ''} — ${fullUrl}`
}

function attachHttpErrorMeta(err, status, body) {
	const parsed = parseHttpErrorBody(body)
	err.status = status
	err.statusCode = status
	err.apiMessage = parsed.message
	err.stopPolling = parsed.stopPolling || status === 401 || status === 429
	err.retryAfterSec = parsed.retryAfterSec
	return err
}

function looksLikeTlsFailure(err) {
	const msg = String(err?.message || err || '')
	const cause = err?.cause
	const causeCode = cause?.code || err?.code || ''
	const causeMsg = cause?.message ? String(cause.message) : ''
	const blob = `${msg} ${causeMsg} ${causeCode}`.toLowerCase()
	return (
		/certificate|cert_|unable_to_verify|self.signed|ssl|tls|handshake|fetch failed/i.test(blob) ||
		/UNABLE_TO_VERIFY|CERT_|ERR_TLS/i.test(causeCode)
	)
}

function requestOnce(fullUrl, options = {}, { insecure = false } = {}) {
	return new Promise((resolve, reject) => {
		let u
		try {
			u = new URL(fullUrl)
		} catch (e) {
			reject(e)
			return
		}
		const isHttps = u.protocol === 'https:'
		const lib = isHttps ? https : http
		const headers = { ...(options.headers || {}) }
		const body = options.body != null ? String(options.body) : null
		if (body != null && headers['Content-Length'] == null && headers['content-length'] == null) {
			headers['Content-Length'] = Buffer.byteLength(body)
		}
		const req = lib.request(
			{
				protocol: u.protocol,
				hostname: u.hostname,
				port: u.port || (isHttps ? 443 : 80),
				path: `${u.pathname}${u.search}`,
				method: options.method || 'GET',
				headers,
				rejectUnauthorized: insecure ? false : undefined,
				timeout: options.timeoutMs || 12000,
			},
			(res) => {
				const chunks = []
				res.on('data', (c) => chunks.push(c))
				res.on('end', () => {
					const buf = Buffer.concat(chunks)
					const text = buf.toString('utf8')
					resolve({
						ok: res.statusCode >= 200 && res.statusCode < 300,
						status: res.statusCode || 0,
						text: async () => text,
						json: async () => (text ? JSON.parse(text) : null),
					})
				})
			}
		)
		req.on('timeout', () => {
			req.destroy(new Error('Request timed out'))
		})
		req.on('error', reject)
		if (body != null) req.write(body)
		req.end()
	})
}

/**
 * Probe Railway `/health` (no auth). Tries secure first, then insecure TLS.
 * @returns {{ ok: boolean, insecure: boolean, status: number, revision: string, error: string }}
 */
async function probeRailwayHealth(apiBaseUrl) {
	const base = String(apiBaseUrl || '').trim().replace(/\/+$/, '') || 'https://ros-50-production.up.railway.app'
	const healthUrl = `${base}/health`
	const empty = { ok: false, insecure: false, status: 0, revision: '', error: '' }

	const tryOnce = async (insecure) => {
		try {
			const res = await requestOnce(
				healthUrl,
				{ method: 'GET', headers: { Accept: 'application/json' }, timeoutMs: 10000 },
				{ insecure }
			)
			const text = await res.text()
			let revision = ''
			try {
				const body = text ? JSON.parse(text) : null
				revision = String(body?.apiRevision || body?.revision || body?.version || '').trim()
			} catch {
				/* ignore */
			}
			if (!res.ok) {
				return {
					ok: false,
					insecure,
					status: res.status,
					revision,
					error: `HTTP ${res.status}`,
				}
			}
			return { ok: true, insecure, status: res.status, revision, error: '' }
		} catch (err) {
			return {
				ok: false,
				insecure,
				status: 0,
				revision: '',
				error: String(err?.message || err || 'health probe failed'),
			}
		}
	}

	const secure = await tryOnce(false)
	if (secure.ok) return secure

	const insecure = await tryOnce(true)
	if (insecure.ok) return insecure

	return {
		...empty,
		error: secure.error || insecure.error || 'health unreachable',
		status: secure.status || insecure.status,
	}
}

/**
 * @param {string} fullUrl
 * @param {{ method?: string, headers?: Record<string,string>, body?: string }} options
 * @param {{ insecureTls?: boolean, hasToken?: boolean }} flags
 */
async function rosApiFetch(fullUrl, options = {}, flags = {}) {
	const insecure = !!flags.insecureTls
	const hasToken = !!flags.hasToken
	try {
		if (insecure) {
			const res = await requestOnce(fullUrl, options, { insecure: true })
			if (!res.ok) {
				const body = await res.text().catch(() => '')
				throw attachHttpErrorMeta(
					new Error(body && body.length < 200 ? `HTTP ${res.status}: ${body}` : `HTTP ${res.status}`),
					res.status,
					body
				)
			}
			const text = await res.text()
			return text ? JSON.parse(text) : null
		}
		const res = await fetch(fullUrl, {
			method: options.method || 'GET',
			headers: options.headers,
			body: options.body,
		})
		if (!res.ok) {
			const body = await res.text().catch(() => '')
			throw attachHttpErrorMeta(
				new Error(body && body.length < 200 ? `HTTP ${res.status}: ${body}` : `HTTP ${res.status}`),
				res.status,
				body
			)
		}
		const text = await res.text()
		return text ? JSON.parse(text) : null
	} catch (err) {
		const wrapped = new Error(describeFetchError(err, fullUrl, hasToken))
		wrapped.cause = err
		wrapped.status = err?.status || httpStatusFromError(err)
		wrapped.statusCode = wrapped.status
		wrapped.stopPolling = err?.stopPolling === true || isAuthStopPollingError(err)
		wrapped.retryAfterSec = Number(err?.retryAfterSec) || 0
		wrapped.apiMessage = err?.apiMessage || ''
		throw wrapped
	}
}

module.exports = {
	describeFetchError,
	looksLikeTlsFailure,
	isAuthStopPollingError,
	httpStatusFromError,
	probeRailwayHealth,
	rosApiFetch,
}
