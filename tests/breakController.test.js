import {describe, it} from 'node:test';
import assert from 'node:assert/strict';

import {BreakController, BreakMode} from '../extension/lib/breakController.js';

describe('BreakController', () => {
    it('starts in working mode with the configured work interval and 60s tick cadence', () => {
        const controller = new BreakController({
            workMinutes: 20,
            now: () => 1_000_000,
        });

        const state = controller.getState();
        assert.equal(state.mode, 'working');
        assert.equal(state.remainingMinutes, 20);
        assert.equal(state.remainingSeconds, 1200);
        assert.equal(state.nextTickSeconds, 60);
    });

    it('counts down work minutes on tick and transitions to prompting at zero', () => {
        let nowMs = 1_000_000;
        const events = [];
        const controller = new BreakController({
            workMinutes: 2,
            now: () => nowMs,
            onStateChange: state => events.push(state),
        });

        nowMs += 60_000;
        controller.tick();
        assert.equal(events.length, 1);
        assert.equal(events[0].mode, 'working');
        assert.equal(events[0].remainingMinutes, 1);
        assert.equal(events[0].nextTickSeconds, 60);

        nowMs += 60_000;
        controller.tick();
        assert.equal(events.length, 2);
        assert.equal(events[1].mode, 'prompting');
        assert.equal(events[1].remainingMinutes, 0);
        assert.equal(events[1].remainingSeconds, 0);
        assert.equal(events[1].nextTickSeconds, null);
    });

    it('pauses and resumes without losing remaining work time', () => {
        let nowMs = 1_000_000;
        const events = [];
        const controller = new BreakController({
            workMinutes: 20,
            now: () => nowMs,
            onStateChange: state => events.push(state),
        });

        nowMs += 90_000; // 18m 30s left
        controller.togglePause();
        const paused = controller.getState();
        assert.equal(paused.mode, 'paused');
        assert.equal(paused.remainingSeconds, 1110);
        assert.equal(paused.remainingMinutes, 19);
        assert.equal(paused.nextTickSeconds, null);

        // Time passes while paused — remaining time does not decrease
        nowMs += 300_000;
        controller.tick();
        assert.equal(controller.getState().remainingSeconds, 1110);

        // Resume restores remaining time and schedules next tick to the minute boundary (30s)
        controller.togglePause();
        const resumed = controller.getState();
        assert.equal(resumed.mode, 'working');
        assert.equal(resumed.remainingSeconds, 1110);
        assert.equal(resumed.remainingMinutes, 19);
        assert.equal(resumed.nextTickSeconds, 30);
        assert.equal(events.length, 2);
    });

    it('resets back to a full work session from working, paused, or prompting', () => {
        let nowMs = 1_000_000;
        const events = [];
        const controller = new BreakController({
            workMinutes: 20,
            now: () => nowMs,
            onStateChange: state => events.push(state),
        });

        // Reset from working
        nowMs += 5 * 60_000;
        controller.reset();
        assert.equal(controller.getState().mode, BreakMode.WORKING);
        assert.equal(controller.getState().remainingMinutes, 20);

        // Reset from paused
        nowMs += 5 * 60_000;
        controller.pause();
        controller.reset();
        assert.equal(controller.getState().mode, BreakMode.WORKING);
        assert.equal(controller.getState().remainingMinutes, 20);

        // Reset from prompting
        nowMs += 20 * 60_000;
        controller.tick();
        assert.equal(controller.getState().mode, BreakMode.PROMPTING);
        controller.reset();

        const state = controller.getState();
        assert.equal(state.mode, BreakMode.WORKING);
        assert.equal(state.remainingMinutes, 20);
        assert.equal(state.remainingSeconds, 1200);
        assert.equal(state.nextTickSeconds, 60);
        assert.equal(events.at(-1).mode, BreakMode.WORKING);
    });

    it('runs a 1-second break countdown on takeBreak and starts a fresh work session when done', () => {
        let nowMs = 1_000_000;
        const events = [];
        const controller = new BreakController({
            workMinutes: 20,
            breakSeconds: 20,
            now: () => nowMs,
            onStateChange: state => events.push(state),
        });

        controller.takeBreak();
        let state = controller.getState();
        assert.equal(state.mode, 'break');
        assert.equal(state.remainingSeconds, 20);
        assert.equal(state.nextTickSeconds, 1);

        nowMs += 5_000;
        controller.tick();
        state = controller.getState();
        assert.equal(state.mode, BreakMode.BREAK);
        assert.equal(state.remainingSeconds, 15);
        assert.equal(state.nextTickSeconds, 1);

        // Calling takeBreak again during an active break does not restart it
        controller.takeBreak();
        assert.equal(controller.getState().remainingSeconds, 15);
        assert.equal(events.length, 2);

        nowMs += 15_000;
        controller.tick();
        state = controller.getState();
        assert.equal(state.mode, 'working');
        assert.equal(state.remainingMinutes, 20);
        assert.equal(state.remainingSeconds, 1200);
        assert.equal(state.nextTickSeconds, 60);
        assert.equal(events.length, 3);
    });

    it('transitions to prompting instead of stalling if pause is called after work time elapsed', () => {
        let nowMs = 1_000_000;
        const controller = new BreakController({
            workMinutes: 1,
            now: () => nowMs,
        });

        nowMs += 60_000;
        controller.pause();

        const state = controller.getState();
        assert.equal(state.mode, 'prompting');
        assert.equal(state.nextTickSeconds, null);
    });

    it('snoozes for the configured duration when dismissed from prompting', () => {
        let nowMs = 1_000_000;
        const events = [];
        const controller = new BreakController({
            workMinutes: 20,
            snoozeMinutes: 5,
            now: () => nowMs,
            onStateChange: state => events.push(state),
        });

        nowMs += 20 * 60_000;
        controller.tick();
        assert.equal(controller.getState().mode, BreakMode.PROMPTING);

        controller.snooze();
        const snoozed = controller.getState();
        assert.equal(snoozed.mode, BreakMode.WORKING);
        assert.equal(snoozed.remainingMinutes, 5);
        assert.equal(snoozed.remainingSeconds, 300);
        assert.equal(snoozed.nextTickSeconds, 60);
        assert.equal(events.at(-1).mode, BreakMode.WORKING);

        nowMs += 5 * 60_000;
        controller.tick();
        assert.equal(controller.getState().mode, BreakMode.PROMPTING);
    });

    it('snoozes when dismissed during an active break and ignores snooze while working or paused', () => {
        let nowMs = 1_000_000;
        const events = [];
        const controller = new BreakController({
            workMinutes: 20,
            breakSeconds: 20,
            snoozeMinutes: 5,
            now: () => nowMs,
            onStateChange: state => events.push(state),
        });

        // No-op while working
        controller.snooze();
        assert.equal(controller.getState().mode, BreakMode.WORKING);
        assert.equal(controller.getState().remainingMinutes, 20);
        assert.equal(events.length, 0);

        // No-op while paused
        controller.pause();
        const eventCountAfterPause = events.length;
        controller.snooze();
        assert.equal(controller.getState().mode, BreakMode.PAUSED);
        assert.equal(events.length, eventCountAfterPause);

        // Dismisses active break and snoozes for 5 minutes
        controller.takeBreak();
        assert.equal(controller.getState().mode, BreakMode.BREAK);
        controller.snooze();
        const snoozed = controller.getState();
        assert.equal(snoozed.mode, BreakMode.WORKING);
        assert.equal(snoozed.remainingMinutes, 5);
        assert.equal(snoozed.remainingSeconds, 300);
        assert.equal(snoozed.nextTickSeconds, 60);
    });

    it('pauses active work timer on idle and resets the work session when user returns', () => {
        let nowMs = 1_000_000;
        const events = [];
        const controller = new BreakController({
            workMinutes: 20,
            now: () => nowMs,
            onStateChange: state => events.push(state),
        });

        nowMs += 5 * 60_000;
        controller.onIdle();
        const paused = controller.getState();
        assert.equal(paused.mode, BreakMode.PAUSED);
        assert.equal(paused.remainingMinutes, 15);
        assert.equal(paused.remainingSeconds, 900);
        assert.equal(paused.nextTickSeconds, null);
        assert.equal(events.length, 1);

        // Returning after being idle resets to a fresh 20m work session
        nowMs += 10 * 60_000;
        controller.onUserActive();
        const resumed = controller.getState();
        assert.equal(resumed.mode, BreakMode.WORKING);
        assert.equal(resumed.remainingMinutes, 20);
        assert.equal(resumed.remainingSeconds, 1200);
        assert.equal(resumed.nextTickSeconds, 60);
        assert.equal(events.length, 2);
    });

    it('preserves manual pause, prompting, and break states across idle and active events', () => {
        let nowMs = 1_000_000;
        const events = [];
        const controller = new BreakController({
            workMinutes: 20,
            breakSeconds: 20,
            now: () => nowMs,
            onStateChange: state => events.push(state),
        });

        // onUserActive while working is a no-op
        controller.onUserActive();
        assert.equal(events.length, 0);

        // Manual pause stays paused across idle -> active
        nowMs += 5 * 60_000;
        controller.pause();
        const afterManualPause = events.length;
        controller.onIdle();
        controller.onUserActive();
        assert.equal(controller.getState().mode, BreakMode.PAUSED);
        assert.equal(controller.getState().remainingMinutes, 15);
        assert.equal(events.length, afterManualPause);

        // Manual resume clears idle flag so a later onUserActive does not reset
        controller.resume();
        controller.onIdle();
        controller.resume();
        const afterResume = events.length;
        controller.onUserActive();
        assert.equal(controller.getState().mode, BreakMode.WORKING);
        assert.equal(controller.getState().remainingMinutes, 15);
        assert.equal(events.length, afterResume);

        // Active break is not disrupted by idle -> active
        controller.takeBreak();
        const afterBreak = events.length;
        controller.onIdle();
        controller.onUserActive();
        assert.equal(controller.getState().mode, BreakMode.BREAK);
        assert.equal(events.length, afterBreak);

        // Prompting is not disrupted by idle -> active
        controller.reset();
        nowMs += 20 * 60_000;
        controller.tick();
        assert.equal(controller.getState().mode, BreakMode.PROMPTING);
        const afterPrompting = events.length;
        controller.onIdle();
        controller.onUserActive();
        assert.equal(controller.getState().mode, BreakMode.PROMPTING);
        assert.equal(events.length, afterPrompting);
    });

    it('pauses active work timer on fullscreen enter and resumes remaining time on exit', () => {
        let nowMs = 1_000_000;
        const events = [];
        const controller = new BreakController({
            workMinutes: 20,
            now: () => nowMs,
            onStateChange: state => events.push(state),
        });

        nowMs += 90_000; // 18m 30s left
        controller.onFullscreenChanged(true);
        const paused = controller.getState();
        assert.equal(paused.mode, BreakMode.PAUSED);
        assert.equal(paused.remainingSeconds, 1110);
        assert.equal(paused.remainingMinutes, 19);
        assert.equal(paused.nextTickSeconds, null);
        assert.equal(events.length, 1);

        // Time passes while fullscreen — timer stays paused and no prompt fires
        nowMs += 30 * 60_000;
        controller.tick();
        assert.equal(controller.getState().mode, BreakMode.PAUSED);
        assert.equal(controller.getState().remainingSeconds, 1110);

        // Leaving fullscreen resumes with remaining time and tick aligned to minute boundary
        controller.onFullscreenChanged(false);
        const resumed = controller.getState();
        assert.equal(resumed.mode, BreakMode.WORKING);
        assert.equal(resumed.remainingSeconds, 1110);
        assert.equal(resumed.remainingMinutes, 19);
        assert.equal(resumed.nextTickSeconds, 30);
        assert.equal(events.length, 2);
    });

    it('suppresses break prompt during fullscreen and shows it on exit', () => {
        let nowMs = 1_000_000;
        const events = [];
        const controller = new BreakController({
            workMinutes: 1,
            now: () => nowMs,
            onStateChange: state => events.push(state),
        });

        // Case 1: Enter fullscreen when work timer has already hit zero
        nowMs += 60_000;
        controller.onFullscreenChanged(true);
        assert.equal(controller.getState().mode, BreakMode.PAUSED);
        assert.equal(controller.getState().remainingSeconds, 0);
        assert.equal(controller.getState().nextTickSeconds, null);

        // Exiting fullscreen surfaces the deferred prompt instead of stalling
        controller.onFullscreenChanged(false);
        assert.equal(controller.getState().mode, BreakMode.PROMPTING);
        assert.equal(controller.getState().nextTickSeconds, null);

        // Case 2: Enter fullscreen while already prompting
        controller.onFullscreenChanged(true);
        assert.equal(controller.getState().mode, BreakMode.PAUSED);
        assert.equal(controller.getState().remainingSeconds, 0);
        controller.onFullscreenChanged(false);
        assert.equal(controller.getState().mode, BreakMode.PROMPTING);
    });

    it('preserves manual pause, idle pause, and active break states across fullscreen transitions', () => {
        let nowMs = 1_000_000;
        const events = [];
        const controller = new BreakController({
            workMinutes: 20,
            breakSeconds: 20,
            now: () => nowMs,
            onStateChange: state => events.push(state),
        });

        // Leaving fullscreen while working is a no-op
        controller.onFullscreenChanged(false);
        assert.equal(events.length, 0);

        // Manual pause stays paused across fullscreen enter -> exit
        nowMs += 5 * 60_000;
        controller.pause();
        const afterManualPause = events.length;
        controller.onFullscreenChanged(true);
        controller.onFullscreenChanged(false);
        assert.equal(controller.getState().mode, BreakMode.PAUSED);
        assert.equal(controller.getState().remainingMinutes, 15);
        assert.equal(events.length, afterManualPause);

        // Idle pause is not resumed by leaving fullscreen, and still resets on user active
        controller.resume();
        controller.onIdle();
        const afterIdle = events.length;
        controller.onFullscreenChanged(true);
        controller.onFullscreenChanged(false);
        assert.equal(controller.getState().mode, BreakMode.PAUSED);
        assert.equal(controller.getState().remainingMinutes, 15);
        assert.equal(events.length, afterIdle);
        controller.onUserActive();
        assert.equal(controller.getState().mode, BreakMode.WORKING);
        assert.equal(controller.getState().remainingMinutes, 20);

        // Manual resume clears fullscreen flag so a later exit does not emit or alter state
        controller.onFullscreenChanged(true);
        controller.resume();
        const afterResume = events.length;
        controller.onFullscreenChanged(false);
        assert.equal(controller.getState().mode, BreakMode.WORKING);
        assert.equal(events.length, afterResume);

        // Active break is not disrupted by fullscreen enter -> exit
        controller.takeBreak();
        const afterBreak = events.length;
        controller.onFullscreenChanged(true);
        controller.onFullscreenChanged(false);
        assert.equal(controller.getState().mode, BreakMode.BREAK);
        assert.equal(events.length, afterBreak);
    });

    it('keeps timer paused when returning from idle while still in fullscreen', () => {
        let nowMs = 1_000_000;
        const controller = new BreakController({
            workMinutes: 20,
            now: () => nowMs,
        });

        nowMs += 5 * 60_000;
        controller.onIdle();
        controller.onFullscreenChanged(true);

        // User moves mouse while fullscreen is still active: session resets but stays paused
        controller.onUserActive();
        assert.equal(controller.getState().mode, BreakMode.PAUSED);
        assert.equal(controller.getState().remainingMinutes, 20);
        assert.equal(controller.getState().nextTickSeconds, null);

        // Leaving fullscreen resumes the fresh work session
        controller.onFullscreenChanged(false);
        assert.equal(controller.getState().mode, BreakMode.WORKING);
        assert.equal(controller.getState().remainingMinutes, 20);
        assert.equal(controller.getState().nextTickSeconds, 60);
    });
});
