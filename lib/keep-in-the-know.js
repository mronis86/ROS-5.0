/**
 * Keep in the Know — campaign gate + per-user acknowledgements.
 * Master switch + campaign id live on app_settings; confirms in keep_in_the_know_acks.
 */

const DEFAULT_CAMPAIGN_ID = 'schedule-views-v1';

const ACKS_DDL = `
  CREATE TABLE IF NOT EXISTS public.keep_in_the_know_acks (
    user_id TEXT NOT NULL,
    campaign_id TEXT NOT NULL,
    email TEXT,
    confirmed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, campaign_id)
  );
  CREATE INDEX IF NOT EXISTS keep_in_the_know_acks_campaign_idx
    ON public.keep_in_the_know_acks (campaign_id);
`;

function isMissingTableError(err) {
  const msg = err?.message || '';
  return err?.code === '42P01' || (msg.includes('keep_in_the_know_acks') && msg.includes('does not exist'));
}

async function ensureAcksTable(pool) {
  await pool.query(ACKS_DDL);
}

function authUserId(auth) {
  if (!auth) return '';
  if (auth.type !== 'user' && auth.type !== 'neon_user') return '';
  return String(auth.userId || auth.id || '').trim();
}

function authEmail(auth) {
  return auth?.email ? String(auth.email).trim().toLowerCase() : null;
}

function registerKeepInTheKnowRoutes(app, pool, { requireAdminAccess, getCampaignConfig }) {
  app.get('/api/keep-in-the-know/status', async (req, res) => {
    try {
      const cfg = await getCampaignConfig();
      const enabled = !!cfg.enabled;
      const campaignId = cfg.campaignId || DEFAULT_CAMPAIGN_ID;
      const userId = authUserId(req.auth);

      if (!enabled) {
        return res.json({
          enabled: false,
          campaignId,
          shouldShow: false,
          confirmed: false,
        });
      }

      if (!userId) {
        return res.json({
          enabled: true,
          campaignId,
          shouldShow: false,
          confirmed: false,
          reason: 'sign_in_required',
        });
      }

      let confirmed = false;
      try {
        const r = await pool.query(
          `SELECT 1 FROM public.keep_in_the_know_acks
           WHERE user_id = $1 AND campaign_id = $2
           LIMIT 1`,
          [userId, campaignId]
        );
        confirmed = r.rows.length > 0;
      } catch (err) {
        if (isMissingTableError(err)) {
          await ensureAcksTable(pool);
          confirmed = false;
        } else {
          throw err;
        }
      }

      res.json({
        enabled: true,
        campaignId,
        shouldShow: !confirmed,
        confirmed,
      });
    } catch (err) {
      console.error('[keep-in-the-know status]', err);
      res.status(500).json({ error: err.message || 'Failed to load Keep in the Know status' });
    }
  });

  app.post('/api/keep-in-the-know/confirm', async (req, res) => {
    const userId = authUserId(req.auth);
    if (!userId) {
      return res.status(401).json({ error: 'Sign in required to confirm Keep in the Know' });
    }
    try {
      const cfg = await getCampaignConfig();
      const campaignId =
        (req.body?.campaignId && String(req.body.campaignId).trim()) ||
        cfg.campaignId ||
        DEFAULT_CAMPAIGN_ID;

      try {
        await pool.query(
          `INSERT INTO public.keep_in_the_know_acks (user_id, campaign_id, email, confirmed_at)
           VALUES ($1, $2, $3, NOW())
           ON CONFLICT (user_id, campaign_id) DO UPDATE
           SET email = COALESCE(EXCLUDED.email, keep_in_the_know_acks.email),
               confirmed_at = NOW()`,
          [userId, campaignId, authEmail(req.auth)]
        );
      } catch (err) {
        if (isMissingTableError(err)) {
          await ensureAcksTable(pool);
          await pool.query(
            `INSERT INTO public.keep_in_the_know_acks (user_id, campaign_id, email, confirmed_at)
             VALUES ($1, $2, $3, NOW())
             ON CONFLICT (user_id, campaign_id) DO UPDATE
             SET email = COALESCE(EXCLUDED.email, keep_in_the_know_acks.email),
                 confirmed_at = NOW()`,
            [userId, campaignId, authEmail(req.auth)]
          );
        } else {
          throw err;
        }
      }

      res.json({ ok: true, campaignId, confirmed: true });
    } catch (err) {
      console.error('[keep-in-the-know confirm]', err);
      res.status(500).json({ error: err.message || 'Failed to confirm Keep in the Know' });
    }
  });

  app.get('/api/admin/keep-in-the-know/stats', async (req, res) => {
    if (!requireAdminAccess(req, res)) return;
    try {
      const cfg = await getCampaignConfig();
      const campaignId = cfg.campaignId || DEFAULT_CAMPAIGN_ID;
      let ackCount = 0;
      try {
        const r = await pool.query(
          `SELECT COUNT(*)::int AS n FROM public.keep_in_the_know_acks WHERE campaign_id = $1`,
          [campaignId]
        );
        ackCount = r.rows[0]?.n || 0;
      } catch (err) {
        if (isMissingTableError(err)) {
          await ensureAcksTable(pool);
        } else {
          throw err;
        }
      }
      res.json({
        enabled: !!cfg.enabled,
        campaignId,
        confirmedCount: ackCount,
      });
    } catch (err) {
      console.error('[keep-in-the-know admin stats]', err);
      res.status(500).json({ error: err.message || 'Failed to load Keep in the Know stats' });
    }
  });
}

module.exports = {
  DEFAULT_CAMPAIGN_ID,
  ensureAcksTable,
  registerKeepInTheKnowRoutes,
};
