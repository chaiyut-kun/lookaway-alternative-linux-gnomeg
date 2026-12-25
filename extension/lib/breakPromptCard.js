import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {BreakMode} from './breakController.js';

export class BreakPromptCard {
    constructor({onTakeBreak, onDismiss}) {
        this._onTakeBreak = onTakeBreak;
        this._onDismiss = onDismiss;
        this._destroyed = false;

        this._actor = new St.BoxLayout({
            vertical: true,
            reactive: true,
            can_focus: true,
            style_class: 'lookaway-prompt-card',
        });

        this._handleKeyPress = (_actor, event) => {
            if (event.get_key_symbol() === Clutter.KEY_Escape) {
                this._onDismiss?.();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        };
        this._actor.connectObject('key-press-event', this._handleKeyPress, this._actor);

        const header = new St.BoxLayout({
            x_expand: true,
            style_class: 'lookaway-prompt-header',
        });

        const spacer = new St.Widget({x_expand: true});
        this._closeButton = new St.Button({
            style_class: 'lookaway-prompt-close',
            accessible_name: 'Close break prompt',
            can_focus: true,
            child: new St.Icon({
                icon_name: 'window-close-symbolic',
                icon_size: 16,
            }),
        });
        this._closeButton.connectObject('clicked', () => this._onDismiss?.(), this._actor);
        this._closeButton.connectObject('key-press-event', this._handleKeyPress, this._actor);

        header.add_child(spacer);
        header.add_child(this._closeButton);
        this._actor.add_child(header);

        this._titleLabel = new St.Label({
            text: "It's time to stop, look away",
            style_class: 'lookaway-prompt-title',
            x_align: Clutter.ActorAlign.CENTER,
        });
        this._titleLabel.clutter_text.line_wrap = true;
        this._actor.add_child(this._titleLabel);

        this._countdownLabel = new St.Label({
            text: '',
            style_class: 'lookaway-prompt-countdown',
            x_align: Clutter.ActorAlign.CENTER,
            visible: false,
        });
        this._actor.add_child(this._countdownLabel);

        this._actionsBox = new St.BoxLayout({
            style_class: 'lookaway-prompt-actions',
            x_align: Clutter.ActorAlign.CENTER,
        });

        this._takeBreakButton = new St.Button({
            label: 'Take a Break',
            style_class: 'button lookaway-prompt-button lookaway-prompt-button-primary',
            can_focus: true,
        });
        this._takeBreakButton.connectObject('clicked', () => this._onTakeBreak?.(), this._actor);
        this._takeBreakButton.connectObject('key-press-event', this._handleKeyPress, this._actor);

        this._continueButton = new St.Button({
            label: 'Continue Working',
            style_class: 'button lookaway-prompt-button',
            can_focus: true,
        });
        this._continueButton.connectObject('clicked', () => this._onDismiss?.(), this._actor);
        this._continueButton.connectObject('key-press-event', this._handleKeyPress, this._actor);

        this._actionsBox.add_child(this._takeBreakButton);
        this._actionsBox.add_child(this._continueButton);
        this._actor.add_child(this._actionsBox);

        this._actor.connectObject('notify::allocation', () => this._centerOnMonitor(), this._actor);

        Main.layoutManager.addTopChrome(this._actor, {
            affectsStruts: false,
            trackFullscreen: false,
        });
        this._centerOnMonitor();
    }

    updateState(state) {
        if (this._destroyed)
            return;

        const isBreak = state.mode === BreakMode.BREAK;
        this._actionsBox.visible = !isBreak;
        this._countdownLabel.visible = isBreak;

        if (isBreak)
            this._countdownLabel.text = `${state.remainingSeconds}s`;

        this._centerOnMonitor();
    }

    _centerOnMonitor() {
        if (this._destroyed)
            return;

        const monitor = Main.layoutManager.primaryMonitor ?? Main.layoutManager.currentMonitor;
        if (!monitor)
            return;

        const [, natWidth] = this._actor.get_preferred_width(-1);
        const [, natHeight] = this._actor.get_preferred_height(natWidth);
        const width = this._actor.width > 0 ? this._actor.width : natWidth;
        const height = this._actor.height > 0 ? this._actor.height : natHeight;

        const x = monitor.x + Math.round((monitor.width - width) / 2);
        const y = monitor.y + Math.round((monitor.height - height) / 2);
        this._actor.set_position(x, y);
    }

    destroy() {
        if (this._destroyed)
            return;
        this._destroyed = true;

        Main.layoutManager.removeChrome(this._actor);
        this._actor.destroy();
        this._actor = null;
        this._closeButton = null;
        this._titleLabel = null;
        this._countdownLabel = null;
        this._actionsBox = null;
        this._takeBreakButton = null;
        this._continueButton = null;
    }
}
