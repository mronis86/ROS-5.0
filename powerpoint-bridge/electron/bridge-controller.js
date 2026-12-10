const ppt = require('./ppt-com');
const {
  uploadStills,
  reportLive,
  reportPlaybackLive,
  fetchPlaybackStatus,
} = require('./railway-client');

class BridgeController {
  constructor({ onStatus } = {}) {
    this.onStatus = typeof onStatus === 'function' ? onStatus : () => {};
    this.running = false;
    this.config = null;
    this.timer = null;
    this.lastSlideId = null;
    this.lastSlideCount = null;
    this.lastCommandId = null;
    this.status = this.blankStatus('Stopped');
  }

  blankStatus(message) {
    return {
      running: this.running,
      message: message || '',
      powerpoint: false,
      slideshowActive: false,
      deckName: '',
      slideCount: 0,
      currentSlideId: null,
      currentIndex: null,
      lastAction: '',
      error: '',
    };
  }

  emit(partial) {
    this.status = { ...this.status, ...partial, running: this.running };
    this.onStatus(this.status);
  }

  start(config) {
    this.stop();
    this.config = config || {};
    if (!this.config.eventId) {
      this.emit({ error: 'Pick an event first.', message: 'No event' });
      return;
    }
    this.running = true;
    this.lastSlideId = null;
    this.lastCommandId = null;
    this.emit({ message: 'Starting…', error: '' });
    this.tick();
  }

  /** Run next/prev/goto queued from the PowerPoint Show with Timers web page. */
  async drainNavCommands() {
    if (!this.config?.eventId) return;
    let playback;
    try {
      playback = await fetchPlaybackStatus(
        this.config.apiBaseUrl,
        this.config.apiToken,
        this.config.eventId
      );
    } catch {
      return;
    }
    const queued = playback?.session?.queuedCommand || null;
    if (!queued?.id || String(queued.id) === String(this.lastCommandId || '')) return;
    const action = String(queued.action || '').toLowerCase();
    if (action !== 'next' && action !== 'prev' && action !== 'goto') return;

    let result = null;
    try {
      if (action === 'next') result = await ppt.nextSlide();
      else if (action === 'prev') result = await ppt.prevSlide();
      else result = await ppt.gotoSlide(queued.slideIndex);
    } catch (err) {
      result = { ok: false, error: err?.message || String(err) };
    }

    this.lastCommandId = queued.id;
    if (!result || result.ok === false) {
      this.emit({
        error: result?.error || `Web ${action} failed`,
        lastAction: `Web ${action} failed`,
      });
    } else {
      this.emit({
        lastAction: `Web ${action}${action === 'goto' && queued.slideIndex ? ` → ${queued.slideIndex}` : ''}`,
        error: '',
        slideshowActive:
          result.slideshowActive != null ? !!result.slideshowActive : this.status.slideshowActive,
        currentIndex:
          result.slideIndex != null ? Number(result.slideIndex) : this.status.currentIndex,
        slideCount: result.slideCount != null ? Number(result.slideCount) : this.status.slideCount,
        deckName: result.deckName || this.status.deckName,
      });
    }

    try {
      await reportPlaybackLive(this.config.apiBaseUrl, this.config.apiToken, this.config.eventId, {
        helperMode: 'follow',
        lastCommandId: queued.id,
      });
    } catch {
      /* queue may retry next tick */
    }
  }

  stop() {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.emit({ message: 'Stopped', slideshowActive: false });
  }

  scheduleNext(ms) {
    if (this.timer) clearTimeout(this.timer);
    if (!this.running) return;
    this.timer = setTimeout(() => this.tick(), ms);
  }

  async tick() {
    if (!this.running) return;
    try {
      await this.drainNavCommands();
      const live = await ppt.getLive();
      // Always keep a Railway heartbeat while Show with Timers is running, even if
      // PowerPoint is closed — otherwise the kiosk looks "offline" after ~25s.
      try {
        await reportPlaybackLive(this.config.apiBaseUrl, this.config.apiToken, this.config.eventId, {
          helperMode: 'follow',
          lastCommandId: this.lastCommandId,
        });
      } catch {
        /* Launcher page can still show this bridge is in the other mode */
      }

      if (!live || live.ok === false) {
        this.emit({
          powerpoint: false,
          slideshowActive: false,
          deckName: '',
          slideCount: 0,
          currentSlideId: null,
          currentIndex: null,
          message: live?.error || 'Waiting for PowerPoint',
          error: live?.error || '',
        });
        this.scheduleNext(1500);
        return;
      }

      const slideCount = Number(live.slideCount) || 0;
      if (this.lastSlideCount != null && slideCount !== this.lastSlideCount && slideCount > 0) {
        this.captureStills().catch((err) => {
          this.emit({ error: err.message || String(err) });
        });
      }
      this.lastSlideCount = slideCount;

      const slideshowActive = !!live.slideshowActive;
      const pptSlideId = live.pptSlideId ? String(live.pptSlideId) : null;
      this.emit({
        powerpoint: true,
        slideshowActive,
        deckName: live.deckName || '',
        slideCount,
        currentSlideId: pptSlideId,
        currentIndex: live.slideIndex != null ? Number(live.slideIndex) : null,
        message: slideshowActive
          ? `Live slide ${live.slideIndex || '?'}`
          : 'PowerPoint connected — start Slideshow to fire cues',
        error: '',
      });

      const result = await reportLive(this.config.apiBaseUrl, this.config.apiToken, this.config.eventId, {
        slideshowActive,
        pptSlideId,
        slideIndex: live.slideIndex,
        deckName: live.deckName,
        slideCount,
      });
      if (result?.fired) {
        this.emit({
          lastAction: `${result.action || 'fired'} → item ${result.itemId || '?'}`,
        });
      }
      this.lastSlideId = pptSlideId;
      this.scheduleNext(slideshowActive ? 250 : 1000);
    } catch (err) {
      this.emit({ error: err.message || String(err), message: 'Bridge error' });
      this.scheduleNext(2000);
    }
  }

  async captureStills(config) {
    if (config) this.config = config;
    const snap = await ppt.captureStills();
    if (!snap || snap.ok === false) {
      throw new Error(snap?.error || 'Could not capture stills');
    }
    if (!this.config?.eventId) throw new Error('Pick an event first.');
    const uploaded = await uploadStills(this.config.apiBaseUrl, this.config.apiToken, this.config.eventId, {
      deckName: snap.deckName,
      slides: snap.slides,
    });
    this.lastSlideCount = snap.slideCount;
    this.emit({
      powerpoint: true,
      deckName: snap.deckName,
      slideCount: snap.slideCount,
      message: `Uploaded ${snap.slideCount} stills`,
      error: '',
    });
    return uploaded;
  }
}

module.exports = { BridgeController };
