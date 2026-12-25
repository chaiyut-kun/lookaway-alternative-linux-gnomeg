export const BreakMode = Object.freeze({
    WORKING: 'working',
    PAUSED: 'paused',
    PROMPTING: 'prompting',
    BREAK: 'break',
});

export class BreakController {
    constructor({
        workMinutes = 20,
        breakSeconds = 20,
        snoozeMinutes = 5,
        now = () => Date.now(),
        onStateChange = null,
    } = {}) {
        this._workMs = workMinutes * 60 * 1000;
        this._breakMs = breakSeconds * 1000;
        this._snoozeMs = snoozeMinutes * 60 * 1000;
        this._now = now;
        this._onStateChange = onStateChange;

        this._startWorkSession();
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
        if (this._mode !== BreakMode.WORKING)
            return;
        const remainingMs = Math.max(0, this._endTimeMs - this._now());
        if (remainingMs === 0) {
            this._mode = BreakMode.PROMPTING;
        } else {
            this._pausedRemainingMs = remainingMs;
            this._mode = BreakMode.PAUSED;
        }
        this._emit();
    }

    resume() {
        if (this._mode !== BreakMode.PAUSED)
            return;
        this._endTimeMs = this._now() + this._pausedRemainingMs;
        this._pausedRemainingMs = 0;
        this._pausedByIdle = false;
        this._mode = BreakMode.WORKING;
        this._emit();
    }

    onIdle() {
        if (this._mode !== BreakMode.WORKING)
            return;
        this.pause();
        if (this._mode === BreakMode.PAUSED)
            this._pausedByIdle = true;
    }

    onUserActive() {
        if (!this._pausedByIdle)
            return;
        this._startWorkSession();
        this._emit();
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
        this._pausedRemainingMs = 0;
        this._pausedByIdle = false;
        this._endTimeMs = this._now() + this._breakMs;
        this._emit();
    }

    snooze() {
        if (this._mode !== BreakMode.PROMPTING && this._mode !== BreakMode.BREAK)
            return;
        this._mode = BreakMode.WORKING;
        this._pausedRemainingMs = 0;
        this._pausedByIdle = false;
        this._endTimeMs = this._now() + this._snoozeMs;
        this._emit();
    }

    _startWorkSession() {
        this._mode = BreakMode.WORKING;
        this._pausedRemainingMs = 0;
        this._pausedByIdle = false;
        this._endTimeMs = this._now() + this._workMs;
    }

    _emit() {
        this._onStateChange?.(this.getState());
    }
}
