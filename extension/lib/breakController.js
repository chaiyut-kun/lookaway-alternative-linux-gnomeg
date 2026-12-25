export const BreakMode = Object.freeze({
    WORKING: 'working',
    PAUSED: 'paused',
    PROMPTING: 'prompting',
    BREAK: 'break',
});

const PauseReason = Object.freeze({
    NONE: 'none',
    MANUAL: 'manual',
    IDLE: 'idle',
    FULLSCREEN: 'fullscreen',
});

const ACTIVE_PAUSE_REASONS = new Set([
    PauseReason.MANUAL,
    PauseReason.IDLE,
    PauseReason.FULLSCREEN,
]);

export class BreakController {
    constructor({
        workMinutes = 20,
        breakSeconds = 20,
        snoozeMinutes = 5,
        enableSnooze = true,
        now = () => Date.now(),
        onStateChange = null,
        onSnapshot = null,
        initialSnapshot = null,
    } = {}) {
        this.updateConfig({workMinutes, breakSeconds, snoozeMinutes, enableSnooze});
        this._now = now;
        this._onStateChange = onStateChange;
        this._onSnapshot = onSnapshot;
        this._isFullscreen = false;

        if (!this._restoreFromSnapshot(initialSnapshot))
            this._startWorkSession();
        this._lastSnapshotKey = JSON.stringify(this.getSnapshot());
    }

    getSnapshot() {
        const isCounting = this._mode === BreakMode.WORKING || this._mode === BreakMode.BREAK;
        const isPaused = this._mode === BreakMode.PAUSED;
        return {
            mode: this._mode,
            endTimeMs: isCounting ? this._endTimeMs : null,
            pausedRemainingMs: isPaused ? this._pausedRemainingMs : 0,
            pauseReason: isPaused ? this._pauseReason : PauseReason.NONE,
        };
    }

    updateConfig({workMinutes, breakSeconds, snoozeMinutes, enableSnooze} = {}) {
        if (workMinutes !== undefined)
            this._workMs = workMinutes * 60 * 1000;
        if (breakSeconds !== undefined)
            this._breakMs = breakSeconds * 1000;
        if (snoozeMinutes !== undefined)
            this._snoozeMs = snoozeMinutes * 60 * 1000;
        if (enableSnooze !== undefined)
            this._enableSnooze = Boolean(enableSnooze);
    }

    getState() {
        if (this._mode === BreakMode.PROMPTING) {
            return {
                mode: BreakMode.PROMPTING,
                remainingSeconds: 0,
                remainingMinutes: 0,
                nextTickSeconds: null,
            };
        }

        if (this._mode === BreakMode.PAUSED) {
            const remainingSeconds = Math.ceil(this._pausedRemainingMs / 1000);
            return {
                mode: BreakMode.PAUSED,
                remainingSeconds,
                remainingMinutes: Math.ceil(remainingSeconds / 60),
                nextTickSeconds: null,
            };
        }

        const remainingMs = Math.max(0, this._endTimeMs - this._now());
        const remainingSeconds = Math.ceil(remainingMs / 1000);
        const remainingMinutes = Math.ceil(remainingSeconds / 60);

        let nextTickSeconds = null;
        if (this._mode === BreakMode.BREAK) {
            nextTickSeconds = remainingSeconds === 0 ? null : 1;
        } else if (remainingSeconds > 0) {
            const mod = remainingSeconds % 60;
            nextTickSeconds = mod === 0 ? 60 : mod;
        }

        return {
            mode: this._mode,
            remainingSeconds,
            remainingMinutes,
            nextTickSeconds,
        };
    }

    tick() {
        if (this._mode === BreakMode.WORKING) {
            if (this._now() >= this._endTimeMs)
                this._mode = BreakMode.PROMPTING;
            this._emit();
        } else if (this._mode === BreakMode.BREAK) {
            if (this._now() >= this._endTimeMs)
                this._startWorkSession();
            this._emit();
        }
    }

    pause() {
        this._pause(PauseReason.MANUAL);
    }

    resume() {
        if (this._mode !== BreakMode.PAUSED)
            return;
        const remainingMs = this._pausedRemainingMs;
        this._clearPauseState();
        if (remainingMs === 0) {
            this._mode = BreakMode.PROMPTING;
        } else {
            this._endTimeMs = this._now() + remainingMs;
            this._mode = BreakMode.WORKING;
        }
        this._emit();
    }

    onIdle() {
        this._pause(PauseReason.IDLE);
    }

    onUserActive() {
        if (this._pauseReason !== PauseReason.IDLE)
            return;
        this._startWorkSession();
        if (this._isFullscreen)
            this._pause(PauseReason.FULLSCREEN);
        else
            this._emit();
    }

    onFullscreenChanged(isFullscreen) {
        this._isFullscreen = Boolean(isFullscreen);
        if (this._isFullscreen) {
            this._pause(PauseReason.FULLSCREEN);
            return;
        }
        if (this._pauseReason !== PauseReason.FULLSCREEN)
            return;
        this.resume();
    }

    _pause(reason) {
        const isFullscreenPause = reason === PauseReason.FULLSCREEN;
        let remainingMs;
        if (this._mode === BreakMode.PROMPTING && isFullscreenPause)
            remainingMs = 0;
        else if (this._mode === BreakMode.WORKING)
            remainingMs = Math.max(0, this._endTimeMs - this._now());
        else
            return;

        if (remainingMs === 0 && !isFullscreenPause) {
            this._mode = BreakMode.PROMPTING;
        } else {
            this._pausedRemainingMs = remainingMs;
            this._pauseReason = reason;
            this._mode = BreakMode.PAUSED;
        }
        this._emit();
    }

    _clearPauseState() {
        this._pausedRemainingMs = 0;
        this._pauseReason = PauseReason.NONE;
    }

    togglePause() {
        if (this._mode === BreakMode.WORKING)
            this.pause();
        else if (this._mode === BreakMode.PAUSED)
            this.resume();
    }

    reset() {
        this._startWorkSession();
        this._emit();
    }

    takeBreak() {
        if (this._mode === BreakMode.BREAK)
            return;
        this._mode = BreakMode.BREAK;
        this._clearPauseState();
        this._endTimeMs = this._now() + this._breakMs;
        this._emit();
    }

    snooze() {
        if (this._mode !== BreakMode.PROMPTING && this._mode !== BreakMode.BREAK)
            return;
        this._mode = BreakMode.WORKING;
        this._clearPauseState();
        this._endTimeMs = this._now() + (this._enableSnooze ? this._snoozeMs : this._workMs);
        this._emit();
    }

    _startWorkSession() {
        this._mode = BreakMode.WORKING;
        this._clearPauseState();
        this._endTimeMs = this._now() + this._workMs;
    }

    _restoreFromSnapshot(snapshot) {
        if (!snapshot || typeof snapshot !== 'object')
            return false;

        switch (snapshot.mode) {
        case BreakMode.WORKING:
            if (!Number.isFinite(snapshot.endTimeMs))
                return false;
            this._clearPauseState();
            if (this._now() >= snapshot.endTimeMs) {
                this._mode = BreakMode.PROMPTING;
            } else {
                this._mode = BreakMode.WORKING;
                this._endTimeMs = snapshot.endTimeMs;
            }
            return true;
        case BreakMode.BREAK:
            if (!Number.isFinite(snapshot.endTimeMs))
                return false;
            if (this._now() >= snapshot.endTimeMs)
                this._startWorkSession();
            else {
                this._clearPauseState();
                this._mode = BreakMode.BREAK;
                this._endTimeMs = snapshot.endTimeMs;
            }
            return true;
        case BreakMode.PAUSED:
            if (!Number.isFinite(snapshot.pausedRemainingMs) || snapshot.pausedRemainingMs < 0)
                return false;
            this._mode = BreakMode.PAUSED;
            this._pausedRemainingMs = snapshot.pausedRemainingMs;
            this._pauseReason = ACTIVE_PAUSE_REASONS.has(snapshot.pauseReason)
                ? snapshot.pauseReason
                : PauseReason.MANUAL;
            return true;
        case BreakMode.PROMPTING:
            this._clearPauseState();
            this._mode = BreakMode.PROMPTING;
            return true;
        default:
            return false;
        }
    }

    _emit() {
        this._emitSnapshotIfChanged();
        this._onStateChange?.(this.getState());
    }

    _emitSnapshotIfChanged() {
        const snapshot = this.getSnapshot();
        const key = JSON.stringify(snapshot);
        if (key === this._lastSnapshotKey)
            return;
        this._lastSnapshotKey = key;
        this._onSnapshot?.(snapshot);
    }
}
