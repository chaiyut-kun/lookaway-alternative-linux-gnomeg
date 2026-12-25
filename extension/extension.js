import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {BreakController, BreakMode} from './lib/breakController.js';
import {BreakPromptCard} from './lib/breakPromptCard.js';

const DEFAULT_IDLE_TIMEOUT_MS = 3 * 60 * 1000;

function formatIndicatorLabel(state) {
    switch (state.mode) {
    case BreakMode.PAUSED:
        return 'Paused';
    case BreakMode.PROMPTING:
        return 'Break';
    case BreakMode.BREAK:
        return `${state.remainingSeconds}s`;
    case BreakMode.WORKING:
    default:
        return `${state.remainingMinutes}m`;
    }
}

class LookAwayIndicator extends PanelMenu.Button {
    static {
        GObject.registerClass(this);
    }

    constructor(extensionPath, callbacks) {
        super(0.5, 'LookAway');

        const box = new St.BoxLayout({
            style_class: 'panel-status-menu-box lookaway-indicator-box',
        });

        const iconPath = `${extensionPath}/icons/lookaway-symbolic.svg`;
        const iconProps = {
            style_class: 'system-status-icon lookaway-indicator-icon',
        };
        if (GLib.file_test(iconPath, GLib.FileTest.EXISTS))
            iconProps.gicon = Gio.icon_new_for_string(iconPath);
        else
            iconProps.icon_name = 'view-reveal-symbolic';

        this._icon = new St.Icon(iconProps);
        this._label = new St.Label({
            text: '',
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'lookaway-indicator-label',
        });

        box.add_child(this._icon);
        box.add_child(this._label);
        this.add_child(box);

        this._takeBreakItem = new PopupMenu.PopupMenuItem('Take a Break');
        this._takeBreakItem.connectObject('activate', () => callbacks.onTakeBreak(), this);
        this.menu.addMenuItem(this._takeBreakItem);

        this._pauseResumeItem = new PopupMenu.PopupMenuItem('Pause');
        this._pauseResumeItem.connectObject('activate', () => callbacks.onTogglePause(), this);
        this.menu.addMenuItem(this._pauseResumeItem);

        this._resetItem = new PopupMenu.PopupMenuItem('Reset');
        this._resetItem.connectObject('activate', () => callbacks.onReset(), this);
        this.menu.addMenuItem(this._resetItem);
    }

    updateState(state) {
        this._label.text = formatIndicatorLabel(state);

        if (state.mode === BreakMode.PAUSED)
            this.add_style_class_name('lookaway-indicator-paused');
        else
            this.remove_style_class_name('lookaway-indicator-paused');

        const canTogglePause = state.mode === BreakMode.WORKING || state.mode === BreakMode.PAUSED;
        this._pauseResumeItem.label.text = state.mode === BreakMode.PAUSED ? 'Resume' : 'Pause';
        this._pauseResumeItem.setSensitive(canTogglePause);
        this._takeBreakItem.setSensitive(state.mode !== BreakMode.BREAK);
    }
}

export default class LookAwayExtension extends Extension {
    enable() {
        this._timerId = null;
        this._promptCard = null;
        this._idleMonitor = null;
        this._idleWatchId = null;
        this._userActiveWatchId = null;
        this._fullscreenSignalId = null;

        this._controller = new BreakController({
            onStateChange: state => this._onStateChange(state),
        });

        this._indicator = new LookAwayIndicator(this.path, {
            onTakeBreak: () => this._controller?.takeBreak(),
            onTogglePause: () => this._controller?.togglePause(),
            onReset: () => this._controller?.reset(),
        });

        Main.panel.addToStatusArea(this.uuid, this._indicator);
        this._setupIdleMonitor();
        this._setupFullscreenMonitor();
        this._onFullscreenChanged();
        this._onStateChange(this._controller.getState());
    }

    disable() {
        this._clearTimer();
        this._teardownIdleMonitor();
        this._teardownFullscreenMonitor();
        this._destroyPromptCard();

        this._indicator?.destroy();
        this._indicator = null;
        this._controller = null;
    }

    _setupFullscreenMonitor() {
        this._fullscreenSignalId = global.display.connect(
            'in-fullscreen-changed',
            () => this._onFullscreenChanged()
        );
    }

    _onFullscreenChanged() {
        this._controller?.onFullscreenChanged(this._isAnyMonitorFullscreen());
    }

    _isAnyMonitorFullscreen() {
        const nMonitors = global.display.get_n_monitors();
        for (let i = 0; i < nMonitors; i++) {
            if (global.display.get_monitor_in_fullscreen(i))
                return true;
        }
        return false;
    }

    _teardownFullscreenMonitor() {
        if (this._fullscreenSignalId !== null) {
            global.display.disconnect(this._fullscreenSignalId);
            this._fullscreenSignalId = null;
        }
    }

    _setupIdleMonitor() {
        this._idleMonitor = global.backend.get_core_idle_monitor();
        this._idleWatchId = this._idleMonitor.add_idle_watch(
            DEFAULT_IDLE_TIMEOUT_MS,
            () => this._onIdle()
        );
    }

    _onIdle() {
        this._controller?.onIdle();
        if (!this._idleMonitor)
            return;

        if (this._userActiveWatchId !== null) {
            this._idleMonitor.remove_watch(this._userActiveWatchId);
            this._userActiveWatchId = null;
        }

        this._userActiveWatchId = this._idleMonitor.add_user_active_watch(() => {
            this._userActiveWatchId = null;
            this._controller?.onUserActive();
        });
    }

    _teardownIdleMonitor() {
        if (this._idleMonitor) {
            if (this._idleWatchId !== null)
                this._idleMonitor.remove_watch(this._idleWatchId);
            if (this._userActiveWatchId !== null)
                this._idleMonitor.remove_watch(this._userActiveWatchId);
        }
        this._idleWatchId = null;
        this._userActiveWatchId = null;
        this._idleMonitor = null;
    }

    _onStateChange(state) {
        this._indicator?.updateState(state);
        this._syncPromptCard(state);
        this._scheduleNextTick(state.nextTickSeconds);
    }

    _syncPromptCard(state) {
        const shouldShow = state.mode === BreakMode.PROMPTING || state.mode === BreakMode.BREAK;
        if (!shouldShow) {
            this._destroyPromptCard();
            return;
        }

        if (!this._promptCard) {
            this._promptCard = new BreakPromptCard({
                onTakeBreak: () => this._controller?.takeBreak(),
                onDismiss: () => this._controller?.snooze(),
            });
        }
        this._promptCard.updateState(state);
    }

    _destroyPromptCard() {
        this._promptCard?.destroy();
        this._promptCard = null;
    }

    _scheduleNextTick(delaySeconds) {
        this._clearTimer();

        if (delaySeconds === null || delaySeconds === undefined)
            return;

        this._timerId = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT,
            delaySeconds,
            () => {
                this._timerId = null;
                this._controller?.tick();
                return GLib.SOURCE_REMOVE;
            }
        );
    }

    _clearTimer() {
        if (this._timerId !== null) {
            GLib.Source.remove(this._timerId);
            this._timerId = null;
        }
    }
}
