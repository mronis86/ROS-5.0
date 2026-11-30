/**
 * Railway HTTPS helpers for show PCs behind Cisco Umbrella / SSL inspection.
 * Native fetch() fails with "fetch failed" when Node rejects the MITM cert.
 * Optional insecure mode uses https.request({ rejectUnauthorized: false }).
 */
const https = require('https')
const http = require('http')
const { URL } = require('url')

function describeFetchError(err, fullUrl, hasToken) {
	const msg = String(err?.message || err || 'unknown')
	const cause = err?.cause
	const causeCode = cause?.code || err?.code || ''
	const causeMsg = cause?.message ? String(cause.message) : ''
	const blob = `${msg} ${causeMsg} ${causeCode}`.toLowerCase()

	if (/401|authentication required|unauthorized/.test(blob) || msg.includes('HTTP 401')) {
		return hasToken
			? `HTTP 401 — API token rejected for ${fullUrl}`
			: `HTTP 401 — set API Token (Admin → Integration API tokens) for ${fullUrl}`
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
		req.on('error', reject)
		if (body != null) req.write(body)
		req.end()
	})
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
				const err = new Error(
					body && body.length < 200 ? `HTTP ${res.status}: ${body}` : `HTTP ${res.status}`
				)
				throw err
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
			throw new Error(body && body.length < 200 ? `HTTP ${res.status}: ${body}` : `HTTP ${res.status}`)
		}
		const text = await res.text()
		return text ? JSON.parse(text) : null
	} catch (err) {
		const wrapped = new Error(describeFetchError(err, fullUrl, hasToken))
		wrapped.cause = err
		throw wrapped
	}
}

module.exports = {
	describeFetchError,
	rosApiFetch,
}
