import { PLAYER_COLORS, KILL_TARGET, MAX_HEALTH } from '/shared/constants.js';
import { DEFAULT_PRIMARY, PRIMARY_OPTIONS, WEAPONS, isPrimaryId, weaponBySlot } from '/shared/weapons.js';

const $ = (id) => document.getElementById(id);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function weaponName(id) {
  const w = WEAPONS.find((x) => x.id === id);
  if (!w) return id?.toUpperCase?.() || 'UNKNOWN';
  return w.type === 'grenade' ? 'FRAG' : w.short;
}

export class UI {
  constructor() {
    this.menu = $('menu');
    this.hud = $('hud');
    this.gate = $('gate');
    this.death = $('death-overlay');
    this.result = $('result');
    this.scoreboard = $('scoreboard');
    this.phaseBanner = $('phase-banner');
    this.roundBanner = $('round-banner');
    this.roundKicker = $('round-kicker');
    this.roundTitle = $('round-title');
    this.roundCount = $('round-count');
    this.roundScore = $('round-score');
    this.waitingBanner = $('waiting-banner');
    this.roundTimer = $('round-timer');
    this.timerRound = $('timer-round');
    this.timerClock = $('timer-clock');
    this.crosshair = $('crosshair');
    this.killfeed = $('killfeed');
    this.nameInput = $('name-input');
    this.inviteChip = $('invite-chip');
    this.inviteCode = $('invite-code');
    this.deployBtn = $('deploy-btn');
    this.createBtn = $('create-btn');
    this.menuError = $('menu-error');
    this.engageBtn = $('engage-btn');
    this.leaveBtn = $('leave-btn');
    this.copyBtn = $('copy-btn');
    this.inviteUrl = $('invite-url');
    this.gateRoom = $('gate-room');
    this.gateTitle = $('gate-title');
    this.gateSub = $('gate-sub');
    this.gateEyebrow = $('gate-eyebrow');
    this.hudRoom = $('hud-room');
    this.hudName = $('hud-name');
    this.healthNum = $('hud-health');
    this.healthFill = $('health-fill');
    this.vitals = document.querySelector('.vitals');
    this.shieldLabel = $('shield-label');
    this.kdaLabel = $('kda-label');
    this.loadoutEl = $('loadout');
    this.primaryPicker = $('primary-picker');
    this.primaryId = this.loadPrimary();
    this.ammoPanel = document.querySelector('.ammo-panel');
    this.ammoCount = $('ammo-count');
    this.ammoReserve = $('ammo-reserve');
    this.weaponName = $('weapon-name');
    this.weaponSlotLabel = $('weapon-slot-label');
    this.reloadFill = $('reload-fill');
    this.reloadLabel = $('reload-label');
    this.grenadeLabel = $('grenade-label');
    this.deathBy = $('death-by');
    this.respawnCount = $('respawn-count');
    this.resultKicker = $('result-kicker');
    this.resultTitle = $('result-title');
    this.resultSub = $('result-sub');
    this.resultList = $('result-list');
    this.resultNext = $('result-next-count');
    this.boardRows = $('board-rows');
    this.boardTarget = $('board-target');
    this.muteChip = $('mute-chip');
    this.recChip = $('rec-chip');
    this.recTime = $('rec-time');
    this.recMic = $('rec-mic');
    this.recBtn = $('rec-btn');
    this.micBtn = $('mic-btn');
    this.recNote = $('rec-note');
    this.recToast = $('rec-toast');
    this.recState = { recording: false, starting: false, micEnabled: true, micActive: false };
    this.damageTint = $('damage-tint');
    this.shieldTint = $('shield-tint');
    this.flashTint = $('flash-tint');
    this.elimBanner = $('elim-banner');
    this.elimName = $('elim-name');
    this.elimKicker = $('elim-kicker');
    this.phaseBig = $('phase-big');
    this.phaseKicker = $('phase-kicker');
    this.phaseSub = $('phase-sub');
    this.boardTarget.textContent = String(KILL_TARGET);

    this.slotEls = [];
    this.menuMode = 'quick';
    this.roomCode = null;
    this.inviteLink = '';
    this.paused = true;
    this.ads = false;
    this.scoreboardVisible = false;
    this.lastPhase = null;
    this.deathVisible = false;
    this.feedTimers = new Set();
    this.lastHealth = MAX_HEALTH;
    this.hitMarkerTimer = null;
    this.elimTimer = null;
    this.liveFlashTimer = null;

    this.buildLoadoutStrip();
    this.buildPrimaryPicker();
    this.buildMenuLoadout();
  }

  buildLoadoutStrip() {
    this.loadoutEl.replaceChildren();
    this.slotEls = [];
    WEAPONS.forEach((w, i) => {
      const item = el('div', 'slot-item');
      item.dataset.slot = String(i);
      const key = el('span', 'slot-key', String(i + 1));
      const meta = el('span', 'slot-meta');
      meta.append(el('span', 'slot-role', w.slotName), el('span', 'slot-weapon', w.short));
      item.append(key, meta);
      this.loadoutEl.append(item);
      this.slotEls.push(item);
    });
  }

  loadPrimary() {
    try {
      const saved = localStorage.getItem('nullpoint.primary');
      if (isPrimaryId(saved)) return saved;
    } catch { /* storage unavailable */ }
    return DEFAULT_PRIMARY;
  }

  getPrimary() {
    return this.primaryId;
  }

  setPrimary(primaryId) {
    if (!isPrimaryId(primaryId)) return;
    this.primaryId = primaryId;
    try { localStorage.setItem('nullpoint.primary', primaryId); } catch { /* ignore */ }
    this.refreshPrimaryUI();
  }

  buildPrimaryPicker() {
    if (!this.primaryPicker) return;
    this.primaryPicker.replaceChildren();
    this.primaryButtons = [];
    const notes = {
      ar9: 'AUTO · 12 DMG · 20/100 · 0.10s',
      br3: 'BURST ×3 · 20 DMG · 12/60 · 0.60s',
    };
    PRIMARY_OPTIONS.forEach((w) => {
      const btn = el('button', 'primary-option');
      btn.type = 'button';
      btn.setAttribute('role', 'radio');
      btn.dataset.primary = w.id;
      btn.append(el('b', null, w.short), el('span', null, notes[w.id] || ''));
      btn.addEventListener('click', () => {
        this.setPrimary(w.id);
        this.onPrimaryChange?.(w.id);
      });
      this.primaryPicker.append(btn);
      this.primaryButtons.push(btn);
    });
    this.refreshPrimaryUI();
  }

  refreshPrimaryUI() {
    if (this.primaryButtons) {
      for (const btn of this.primaryButtons) {
        const on = btn.dataset.primary === this.primaryId;
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-checked', String(on));
      }
    }
    this.buildMenuLoadout();
    if (this.slotEls?.[0]) {
      const label = this.slotEls[0].querySelector('.slot-weapon');
      if (label) label.textContent = weaponBySlot(0, this.primaryId).short;
    }
  }

  buildMenuLoadout() {
    const wrap = $('menu-loadout');
    if (!wrap) return;
    wrap.replaceChildren();
    const primary = weaponBySlot(0, this.primaryId);
    const p9 = weaponBySlot(1);
    const stats = [
      `${primary.burst ? `BURST ×${primary.burst}` : 'AUTO'} · ${primary.mag}/${primary.reserve}`,
      `SEMI · ${p9.mag}/${p9.reserve}`,
      'FISTS · 30 DMG',
      '2 × FRAG',
    ];
    const list = [primary, p9, weaponBySlot(2), weaponBySlot(3)];
    list.forEach((w, i) => {
      const card = el('div', 'lp-card');
      const top = el('div', 'lp-top');
      top.append(el('span', null, `0${i + 1}`), el('b', null, w.slotName));
      card.append(top, el('div', 'lp-name', w.name), el('div', 'lp-stat', stats[i]));
      wrap.append(card);
    });
  }

  getCallsign() {
    return (this.nameInput.value || '').trim().slice(0, 14) || 'ROOK';
  }

  setCallsign(name) {
    this.nameInput.value = name;
  }

  configureMenu(inviteCode = null) {
    this.menuMode = inviteCode ? 'join' : 'quick';
    if (inviteCode) {
      this.inviteChip.hidden = false;
      this.inviteCode.textContent = inviteCode;
      this.deployBtn.textContent = `JOIN ROOM ${inviteCode}`;
      this.createBtn.textContent = 'QUICK MATCH INSTEAD';
    } else {
      this.inviteChip.hidden = true;
      this.deployBtn.textContent = 'QUICK MATCH';
      this.createBtn.textContent = 'CREATE PRIVATE ROOM';
    }
  }

  showMenuError(message) {
    this.menuError.textContent = message || '';
  }

  setBusy(busy) {
    if (busy && !this._deployLabel) this._deployLabel = this.deployBtn.textContent;
    this.deployBtn.disabled = busy;
    this.createBtn.disabled = busy;
    this.deployBtn.textContent = busy ? 'CONNECTING…' : (this._deployLabel || this.deployBtn.textContent);
    if (!busy) this._deployLabel = null;
  }

  showMenu() {
    this.menu.hidden = false;
    this.hud.hidden = true;
    this.gate.hidden = true;
    this.death.hidden = true;
    this.paused = true;
  }

  showGame() {
    this.menu.hidden = true;
    this.hud.hidden = false;
    this.paused = false;
  }

  setRoom(roomCode) {
    this.roomCode = roomCode;
    this.inviteLink = `${location.origin}${location.pathname}?room=${encodeURIComponent(roomCode)}`;
    this.hudRoom.textContent = roomCode;
    this.gateRoom.textContent = roomCode;
    this.inviteUrl.textContent = this.inviteLink;
    const url = new URL(location.href);
    url.searchParams.set('room', roomCode);
    history.replaceState(null, '', url);
  }

  showGate({ title = 'ENTER THE ARENA', sub = '', eyebrow = 'CONNECTED' } = {}) {
    this.gate.hidden = false;
    this.gateTitle.textContent = title;
    this.gateSub.textContent = sub || 'Mouse is captured for aiming. Press ESC at any time to release it.';
    this.gateEyebrow.textContent = eyebrow;
    this.paused = true;
    this.crosshair.classList.add('hidden');
  }

  hideGate() {
    this.gate.hidden = true;
    this.paused = false;
  }

  // ---- recorder UI -------------------------------------------------------
  setRecording(state) {
    const prev = this.recState;
    this.recState = { ...prev, ...state };
    const st = this.recState;
    const active = st.recording || st.starting;
    this.recChip.hidden = !st.recording;
    this.recChip.classList.toggle('no-mic', !st.micActive);
    if (st.recording) {
      this.recMic.textContent = st.micActive ? '· MIC' : '';
      this.updateRecordingClock(st.elapsed || 0);
    }
    if (this.recBtn) {
      this.recBtn.classList.toggle('recording', !!st.recording);
      this.recBtn.textContent = st.starting
        ? 'WAITING FOR SHARE…'
        : (st.recording ? '■ STOP RECORDING [V]' : '● START RECORDING [V]');
      this.recBtn.disabled = !!st.starting;
    }
    if (this.micBtn) {
      this.micBtn.textContent = st.micEnabled ? 'MIC ON' : 'MIC OFF';
      this.micBtn.classList.toggle('off', !st.micEnabled);
      this.micBtn.setAttribute('aria-pressed', String(!!st.micEnabled));
    }
    if (this.recNote) {
      if (st.error === 'unsupported') {
        this.recNote.textContent = 'RECORDING IS NOT SUPPORTED IN THIS BROWSER. TRY CHROME OR EDGE ON DESKTOP.';
      } else if (st.recording) {
        this.recNote.textContent = st.tabCapture
          ? 'RECORDING THIS TAB. PRESS V OR CLICK BELOW TO STOP AND SAVE THE CLIP.'
          : 'RECORDING THE GAME VIEW (NO HUD IN THIS BROWSER). PRESS V TO STOP AND SAVE.';
      } else if (!active) {
        this.recNote.textContent = 'RECORDS THIS TAB WITH THE HUD, GAME AUDIO AND YOUR MIC, THEN SAVES A .WEBM FILE TO YOUR DOWNLOADS';
      }
    }
  }

  updateRecordingClock(seconds) {
    const s = Math.max(0, Math.floor(seconds));
    this.recTime.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  notify(text, { tone = 'info', duration = 4200 } = {}) {
    if (!this.recToast) return;
    clearTimeout(this._toastTimer);
    this.recToast.textContent = text;
    this.recToast.dataset.tone = tone;
    this.recToast.hidden = false;
    this.recToast.classList.remove('pop');
    void this.recToast.offsetWidth;
    this.recToast.classList.add('pop');
    this._toastTimer = setTimeout(() => { this.recToast.hidden = true; }, duration);
  }

  setPaused(paused) {
    this.paused = paused;
    if (paused) this.crosshair.classList.add('hidden');
    else this.crosshair.classList.remove('hidden');
  }

  setAds(ads) {
    this.ads = ads;
    this.crosshair.classList.toggle('ads', ads);
  }

  setWeaponCrosshair(slot) {
    this.crosshair.classList.toggle('knife', slot === 2);
  }

  setCrosshairGap(px) {
    this.crosshair.style.setProperty('--gap', `${px}px`);
  }

  setScoreboard(visible) {
    this.scoreboardVisible = visible;
    this.scoreboard.hidden = !visible;
  }

  setMuted(muted) {
    this.muteChip.hidden = !muted;
  }

  damageFlash(intensity = 1) {
    this.damageTint.animate(
      [{ opacity: Math.min(1, 0.9 * intensity) }, { opacity: 0 }],
      { duration: 420, easing: 'ease-out' },
    );
  }

  shieldFlash() {
    this.shieldTint.animate([{ opacity: 0.8 }, { opacity: 0 }], { duration: 360, easing: 'ease-out' });
  }

  hitmarker(kind = 'body') {
    const ch = this.crosshair;
    ch.classList.remove('hm-head', 'hm-kill', 'hm-shield');
    if (kind === 'head') ch.classList.add('hm-head');
    else if (kind === 'kill') ch.classList.add('hm-kill');
    else if (kind === 'shield') ch.classList.add('hm-shield');
    // Force a reflow so a rapid follow-up hit restarts the animation.
    void ch.offsetWidth;
    for (const marker of ch.querySelectorAll('.hitmarker')) {
      marker.animate(
        [{ opacity: 1, offset: 0 }, { opacity: 1, offset: 0.5 }, { opacity: 0, offset: 1 }],
        { duration: 230, easing: 'ease-out' },
      );
    }
  }

  showElim(name, headshot = false) {
    this.elimKicker.textContent = headshot ? 'HEADSHOT // TARGET DOWN' : 'TARGET DOWN';
    this.elimName.textContent = name;
    this.elimBanner.hidden = false;
    this.elimBanner.style.animation = 'none';
    void this.elimBanner.offsetWidth;
    this.elimBanner.style.animation = '';
    clearTimeout(this.elimTimer);
    this.elimTimer = setTimeout(() => { this.elimBanner.hidden = true; }, 1700);
  }

  addFeed({ killer, victim, weapon, headshot = false, killerColor = '#55e6ff', mine = false, system = false, text = '' }) {
    const item = el('div', 'feed-item');
    if (mine) item.classList.add('mine');
    if (system) {
      item.classList.add('system');
      item.append(el('b', null, text));
    } else {
      const killerEl = el('span', 'feed-killer', killer);
      killerEl.style.color = killerColor;
      item.append(killerEl, el('span', 'feed-verb', '▸'));
      if (headshot) item.append(el('span', 'feed-tag', 'HS'));
      item.append(el('span', 'feed-weapon', weapon), el('span', 'feed-victim', victim));
      item.style.borderLeftColor = killerColor;
    }
    this.killfeed.append(item);
    while (this.killfeed.children.length > 5) this.killfeed.firstElementChild?.remove();
    const timer = setTimeout(() => {
      item.classList.add('out');
      setTimeout(() => item.remove(), 360);
      this.feedTimers.delete(timer);
    }, 6200);
    this.feedTimers.add(timer);
  }

  clearFeed() {
    this.killfeed.replaceChildren();
  }

  announceLive() {
    clearTimeout(this.liveFlashTimer);
    this.phaseBanner.hidden = false;
    this.phaseKicker.textContent = 'MATCH LIVE';
    this.phaseBig.textContent = 'ENGAGE';
    this.phaseBig.classList.add('go');
    this.phaseSub.textContent = `FIRST TO ${KILL_TARGET} ELIMINATIONS`;
    this.phaseBanner.classList.remove('pop');
    void this.phaseBanner.offsetWidth;
    this.phaseBanner.classList.add('pop');
    this.liveFlashTimer = setTimeout(() => {
      this.phaseBanner.hidden = true;
      this.phaseBig.classList.remove('go');
      this.liveFlashTimer = null;
    }, 1200);
  }

  setDeath({ visible, killer = '', respawn = 0 }) {
    this.deathVisible = visible;
    this.death.hidden = !visible;
    if (visible) {
      this.deathBy.textContent = killer ? `BY ${killer}` : 'SIGNAL TERMINATED';
      this.respawnCount.textContent = Math.max(0, respawn).toFixed(1);
    }
  }

  update(snapshot, youId) {
    const me = snapshot.players.find((p) => p.id === youId);
    if (!me) return;
    const state = snapshot.state;

    // HUD identity / status
    this.hudName.textContent = me.name;
    this.hud.classList.toggle('is-dead', !me.alive);
    this.kdaLabel.textContent = `${me.kills} K · ${me.deaths} D`;

    // Health
    const health = Math.max(0, Math.min(MAX_HEALTH, me.health));
    this.healthNum.textContent = String(health);
    this.healthFill.style.transform = `scaleX(${health / MAX_HEALTH})`;
    this.vitals.classList.toggle('low', health <= MAX_HEALTH * 0.3);
    this.vitals.classList.toggle('mid', health > MAX_HEALTH * 0.3 && health <= MAX_HEALTH * 0.6);
    this.vitals.classList.toggle('shielded', !!me.protected);
    this.shieldLabel.textContent = me.protected ? 'SPAWN SHIELD' : 'SPAWN SHIELD';

    // Weapon + ammo
    const w = weaponBySlot(me.slot, me.primaryId);
    this.setWeaponCrosshair(me.slot);
    const primaryShort = weaponBySlot(0, me.primaryId).short;
    this.slotEls.forEach((item, i) => {
      item.classList.toggle('active', i === me.slot);
      const empty = i < 2 && (me.ammoLeft?.[i] ?? 1) === 0;
      item.classList.toggle('empty', empty);
      if (i === 0) {
        const label = item.querySelector('.slot-weapon');
        if (label && label.textContent !== primaryShort) label.textContent = primaryShort;
      }
    });
    if (w.type === 'gun') {
      const reserve = Math.max(0, me.reserve ?? 0);
      const total = me.ammo + reserve;
      this.ammoCount.textContent = String(me.ammo);
      this.ammoReserve.textContent = `/ ${reserve}`;
      this.weaponSlotLabel.textContent = w.slotName;
      this.weaponName.textContent = w.name;
      this.ammoPanel.classList.toggle('low', me.ammo > 0 && me.ammo <= Math.ceil(w.mag * 0.25));
      this.ammoPanel.classList.toggle('empty', total === 0);
    } else if (w.type === 'melee') {
      this.ammoCount.textContent = '∞';
      this.ammoReserve.textContent = '';
      this.weaponSlotLabel.textContent = w.slotName;
      this.weaponName.textContent = w.name;
      this.ammoPanel.classList.remove('low', 'empty');
    } else {
      this.ammoCount.textContent = '∞';
      this.ammoReserve.textContent = 'UNLIMITED';
      this.weaponSlotLabel.textContent = w.slotName;
      this.weaponName.textContent = w.name;
      this.ammoPanel.classList.remove('low', 'empty');
    }
    const reloading = !!me.reloading && me.reloadTotal > 0;
    const grenadeCd = Math.ceil(me.grenadeCooldown || 0);
    this.grenadeLabel.textContent = grenadeCd > 0 ? `FRAG · ${grenadeCd}s` : 'FRAG · READY';
    const coolingFrag = w.type === 'grenade' && grenadeCd > 0;
    this.ammoPanel.classList.toggle('reloading', reloading);
    this.ammoPanel.classList.toggle('cooling', coolingFrag);
    if (reloading) {
      const progress = 1 - Math.max(0, me.reloadLeft) / me.reloadTotal;
      this.reloadFill.style.width = `${Math.max(0, Math.min(1, progress)) * 100}%`;
      this.reloadLabel.textContent = 'RELOADING';
    } else {
      this.reloadFill.style.width = '0%';
      if (w.type === 'melee') this.reloadLabel.textContent = 'DOUBLE JUMP READY';
      else if (w.type === 'grenade') {
        this.reloadLabel.textContent = grenadeCd > 0 ? `COOLDOWN ${grenadeCd}s` : 'FRAG READY';
      } else if (me.ammo + Math.max(0, me.reserve ?? 0) === 0) this.reloadLabel.textContent = 'OUT OF AMMO';
      else if (me.ammo === 0) this.reloadLabel.textContent = 'EMPTY · RELOAD';
      else this.reloadLabel.textContent = 'READY';
    }

    // Crosshair / ads / dead
    this.crosshair.classList.toggle('hidden', !me.alive || this.paused || state === 'countdown' || state === 'ended' || state === 'roundEnd');
    this.setWeaponCrosshair(me.slot);

    // Round clock.
    if (state === 'live' || state === 'roundEnd') {
      this.roundTimer.hidden = false;
      this.timerRound.textContent = `ROUND ${snapshot.roundNumber ?? 1}`;
      const left = state === 'roundEnd' ? 0 : Math.max(0, snapshot.roundTimeLeft ?? 0);
      const secs = Math.ceil(left);
      this.timerClock.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
      this.roundTimer.classList.toggle('low', left <= 15);
    } else {
      this.roundTimer.hidden = true;
      this.roundTimer.classList.remove('low');
    }

    // Waiting / phase banners
    this.waitingBanner.hidden = state !== 'waiting';
    if (state === 'countdown') {
      this.phaseBanner.hidden = false;
      this.phaseKicker.textContent = 'MATCH STARTING';
      const count = Math.max(1, Math.ceil(snapshot.phaseLeft));
      if (this.phaseBig.textContent !== String(count)) {
        this.phaseBig.textContent = String(count);
        this.phaseBig.classList.toggle('go', count <= 1);
        this.phaseBanner.classList.remove('pop');
        void this.phaseBanner.offsetWidth;
        this.phaseBanner.classList.add('pop');
      }
      this.phaseSub.textContent = `FIRST TO ${snapshot.targetKills} ELIMINATIONS · RELAY-9`;
    } else if (state === 'live' && this.lastPhase === 'countdown') {
      this.announceLive();
    } else if (state !== 'live') {
      this.phaseBanner.hidden = true;
    }

    // Round-end banner (an elimination ends the round; both players reset to spawn next).
    if (state === 'roundEnd') {
      this.roundBanner.hidden = false;
      const won = snapshot.roundWinnerId === youId;
      this.roundBanner.classList.toggle('win', won);
      const rn = snapshot.roundNumber ?? 1;
      if (snapshot.roundEndReason === 'time') {
        this.roundKicker.textContent = snapshot.roundTiebreak
          ? 'TIME UP · HEALTH TIED · RANDOM WINNER'
          : `TIME UP · MORE HEALTH WINS · ROUND ${rn}`;
      } else {
        this.roundKicker.textContent = `ROUND ${rn} COMPLETE`;
      }
      this.roundTitle.textContent = won ? 'ROUND WON' : 'ROUND LOST';
      this.roundCount.textContent = Math.max(0, snapshot.phaseLeft ?? 0).toFixed(1);
      const other = snapshot.players.find((p) => p.id !== youId);
      this.roundScore.textContent = `YOU ${me.kills} — ${other?.kills ?? 0} RIVAL · FIRST TO ${snapshot.targetKills}`;
    } else {
      this.roundBanner.hidden = true;
      this.roundBanner.classList.remove('win');
    }

    // Result screen
    if (state === 'ended') {
      this.result.hidden = false;
      const winner = snapshot.players.find((p) => p.id === snapshot.winnerId);
      const won = snapshot.winnerId === youId;
      this.result.classList.toggle('win', won);
      this.resultKicker.textContent = `MATCH COMPLETE // FIRST TO ${snapshot.targetKills}`;
      this.resultTitle.textContent = won ? 'VICTORY' : 'DEFEAT';
      this.resultSub.textContent = won
        ? 'YOU TOOK THE RELAY'
        : winner ? `${winner.name} TOOK THE RELAY` : 'THE RELAY WENT DARK';
      this.resultList.replaceChildren();
      const sorted = [...snapshot.players].sort((a, b) => (b.kills - a.kills) || (a.deaths - b.deaths) || a.name.localeCompare(b.name));
      sorted.forEach((p, i) => {
        const li = el('li', p.id === youId ? 'you' : '');
        const color = (PLAYER_COLORS[p.color] || PLAYER_COLORS[0]).hex;
        const name = el('span', 'rname');
        const swatch = el('span', 'swatch');
        swatch.style.color = color;
        name.append(swatch, el('span', null, p.name));
        li.append(el('span', 'rank', `0${i + 1}`), name, el('span', 'rk', `${p.kills} K`), el('span', 'rd', `${p.deaths} D`));
        this.resultList.append(li);
      });
      this.resultNext.textContent = String(Math.max(1, Math.ceil(snapshot.phaseLeft)));
    } else {
      this.result.hidden = true;
      this.result.classList.remove('win');
    }

    // Death overlay
    if (!me.alive && state === 'live') {
      this.death.hidden = false;
      this.deathVisible = true;
      this.respawnCount.textContent = Math.max(0, me.respawnIn).toFixed(1);
    } else {
      this.death.hidden = true;
      this.deathVisible = false;
    }

    // Scoreboard (built only when visible)
    if (this.scoreboardVisible) {
      this.boardRows.replaceChildren();
      const sorted = [...snapshot.players].sort((a, b) => (b.kills - a.kills) || (a.deaths - b.deaths) || a.name.localeCompare(b.name));
      for (const p of sorted) {
        const row = el('div', 'score-row');
        if (p.id === youId) row.classList.add('you');
        const name = el('span', 's-name');
        const swatch = el('span', 'swatch');
        swatch.style.color = (PLAYER_COLORS[p.color] || PLAYER_COLORS[0]).hex;
        name.append(swatch, el('span', null, p.name));
        const status = el('span', `s-status${p.alive ? ' alive' : ''}`, p.alive ? 'ACTIVE' : 'DOWN');
        row.append(name, el('span', 's-k', String(p.kills)), el('span', 's-d', String(p.deaths)), status);
        this.boardRows.append(row);
      }
    }

    this.lastHealth = health;
    this.lastPhase = state;
  }

  flashScreen() {
    this.flashTint.animate([{ opacity: 0.55 }, { opacity: 0 }], { duration: 240, easing: 'ease-out' });
  }
}