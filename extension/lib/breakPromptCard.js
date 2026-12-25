import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {BreakMode} from './breakController.js';

const DEFAULT_BG_RGB = Object.freeze({r: 30, g: 30, b: 34});

const DEFAULT_COVER_CONFIG = Object.freeze({
    enabled: true,
    title: "It's time to stop, look away",
    subtitle: 'Look at something 20 feet away for 20 seconds.',
    bgColor: '#1e1e22',
    bgOpacity: 25,
    bgImage: '',
});

function normalizeCoverConfig(config = {}) {
    const rawOpacity = Number(config.bgOpacity ?? DEFAULT_COVER_CONFIG.bgOpacity);
    const bgOpacity = Number.isFinite(rawOpacity)
        ? Math.min(100, Math.max(0, Math.round(rawOpacity)))
        : DEFAULT_COVER_CONFIG.bgOpacity;

    return {
        enabled: config.enabled ?? DEFAULT_COVER_CONFIG.enabled,
        title: typeof config.title === 'string' ? config.title : DEFAULT_COVER_CONFIG.title,
        subtitle: typeof config.subtitle === 'string' ? config.subtitle : DEFAULT_COVER_CONFIG.subtitle,
        bgColor: typeof config.bgColor === 'string' ? config.bgColor : DEFAULT_COVER_CONFIG.bgColor,
        bgOpacity,
        bgImage: typeof config.bgImage === 'string' ? config.bgImage : DEFAULT_COVER_CONFIG.bgImage,
    };
}

function parseHexColor(color) {
    const raw = (color ?? '').trim();
    const shortMatch = raw.match(/^#([0-9a-f]{3})$/i);
    if (shortMatch) {
        const [r, g, b] = shortMatch[1].split('').map(ch => parseInt(ch + ch, 16));
        return {r, g, b};
    }

    const longMatch = raw.match(/^#([0-9a-f]{6})$/i);
    if (longMatch) {
        const hex = longMatch[1];
        return {
            r: parseInt(hex.slice(0, 2), 16),
            g: parseInt(hex.slice(2, 4), 16),
            b: parseInt(hex.slice(4, 6), 16),
        };
    }

    return DEFAULT_BG_RGB;
}

function getReadableImageUri(path) {
    const trimmed = (path ?? '').trim();
    if (!trimmed || !GLib.file_test(trimmed, GLib.FileTest.IS_REGULAR))
        return null;

    try {
        const file = Gio.File.new_for_path(trimmed);
        const stream = file.read(null);
        stream.close(null);
        return file.get_uri().replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    } catch {
        return null;
    }
}

export class BreakPromptCard {
    constructor({onTakeBreak, onDismiss, config}) {
        this._onTakeBreak = onTakeBreak;
        this._onDismiss = onDismiss;
        this._config = normalizeCoverConfig(config);
        this._cachedImageUri = getReadableImageUri(this._config.bgImage);
        this._backdrops = [];
        this._destroyed = false;

        this._actor = new St.BoxLayout({
            vertical: true,
            reactive: true,
            can_focus: true,
            style_class: 'lookaway-prompt-card',
        });

        this._actor.connectObject('key-press-event', (_actor, event) => {
            if (event.get_key_symbol() === Clutter.KEY_Escape) {
                this._onDismiss?.();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        }, this._actor);

        this._actor.connectObject(
            'button-press-event',
            () => Clutter.EVENT_STOP,
            'button-release-event',
            () => Clutter.EVENT_STOP,
            this._actor
        );

        const header = new St.BoxLayout({
            x_expand: true,
            style_class: 'lookaway-prompt-header',
        });

        const spacer = new St.Widget({x_expand: true});
        const closeButton = new St.Button({
            style_class: 'lookaway-prompt-close',
            accessible_name: 'Close break prompt',
            can_focus: true,
            child: new St.Icon({
                icon_name: 'window-close-symbolic',
                icon_size: 16,
            }),
        });
        closeButton.connectObject('clicked', () => this._onDismiss?.(), this._actor);

        header.add_child(spacer);
        header.add_child(closeButton);
        this._actor.add_child(header);

        this._titleLabel = new St.Label({
            text: '',
            style_class: 'lookaway-prompt-title',
            x_align: Clutter.ActorAlign.CENTER,
        });
        this._titleLabel.clutter_text.line_wrap = true;
        this._actor.add_child(this._titleLabel);

        this._subtitleLabel = new St.Label({
            text: '',
            style_class: 'lookaway-prompt-subtitle',
            x_align: Clutter.ActorAlign.CENTER,
            visible: false,
        });
        this._subtitleLabel.clutter_text.line_wrap = true;
        this._actor.add_child(this._subtitleLabel);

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

        const takeBreakButton = new St.Button({
            label: 'Take a Break',
            style_class: 'button lookaway-prompt-button lookaway-prompt-button-primary',
            can_focus: true,
        });
        takeBreakButton.connectObject('clicked', () => this._onTakeBreak?.(), this._actor);

        const continueButton = new St.Button({
            label: 'Continue Working',
            style_class: 'button lookaway-prompt-button',
            can_focus: true,
        });
        continueButton.connectObject('clicked', () => this._onDismiss?.(), this._actor);

        this._actionsBox.add_child(takeBreakButton);
        this._actionsBox.add_child(continueButton);
        this._actor.add_child(this._actionsBox);

        this._rebuildBackdrops();

        Main.layoutManager.addTopChrome(this._actor, {
            affectsStruts: false,
            trackFullscreen: false,
        });

        Main.layoutManager.connectObject(
            'monitors-changed',
            () => this._onMonitorsChanged(),
            this._actor
        );

        this._applyTextConfig();
        this._centerOnMonitor();
        this._actor.grab_key_focus();
    }

    updateState(state) {
        if (this._destroyed)
            return;

        const isBreak = state.mode === BreakMode.BREAK;
        const modeChanged = this._actionsBox.visible === isBreak;
        this._actionsBox.visible = !isBreak;
        this._countdownLabel.visible = isBreak;

        if (isBreak) {
            this._countdownLabel.text = `${state.remainingSeconds}s`;
            if (modeChanged)
                this._actor.grab_key_focus();
        }

        this._centerOnMonitor();
    }

    updateConfig(config) {
        if (this._destroyed)
            return;

        const nextConfig = normalizeCoverConfig(config);
        if (nextConfig.bgImage !== this._config.bgImage)
            this._cachedImageUri = getReadableImageUri(nextConfig.bgImage);

        this._config = nextConfig;
        this._applyTextConfig();
        this._rebuildBackdrops();
        this._raiseCard();
        this._centerOnMonitor();
    }

    _applyTextConfig() {
        this._titleLabel.text = this._config.title;

        const trimmedSubtitle = this._config.subtitle.trim();
        this._subtitleLabel.text = trimmedSubtitle;
        this._subtitleLabel.visible = trimmedSubtitle.length > 0;
    }

    _onMonitorsChanged() {
        if (this._destroyed)
            return;

        this._rebuildBackdrops();
        this._raiseCard();
        this._centerOnMonitor();
    }

    _rebuildBackdrops() {
        this._destroyBackdrops();

        if (!this._config.enabled)
            return;

        const monitors = Main.layoutManager.monitors ?? [];
        if (monitors.length === 0)
            return;

        const {r, g, b} = parseHexColor(this._config.bgColor);
        const alpha = (this._config.bgOpacity / 100).toFixed(3);
        const tintStyle = `background-color: rgba(${r}, ${g}, ${b}, ${alpha});`;
        const imageUri = this._cachedImageUri;

        for (const monitor of monitors) {
            const backdrop = new St.Widget({
                style_class: 'lookaway-cover-backdrop',
                layout_manager: new Clutter.BinLayout(),
                reactive: true,
                x: monitor.x,
                y: monitor.y,
                width: monitor.width,
                height: monitor.height,
            });

            if (imageUri) {
                const imageLayer = new St.Widget({
                    style_class: 'lookaway-cover-image',
                    style: `background-image: url("${imageUri}");`,
                    x_expand: true,
                    y_expand: true,
                });
                const tintLayer = new St.Widget({
                    style_class: 'lookaway-cover-tint',
                    style: tintStyle,
                    x_expand: true,
                    y_expand: true,
                });
                backdrop.add_child(imageLayer);
                backdrop.add_child(tintLayer);
            } else {
                backdrop.style = tintStyle;
            }

            backdrop.connectObject('button-press-event', () => {
                this._onDismiss?.();
                return Clutter.EVENT_STOP;
            }, backdrop);

            Main.layoutManager.addTopChrome(backdrop, {
                affectsStruts: false,
                trackFullscreen: false,
            });
            this._backdrops.push(backdrop);
        }
    }

    _raiseCard() {
        if (!this._actor || !this._actor.get_parent())
            return;

        const parent = this._actor.get_parent();
        parent.set_child_above_sibling(this._actor, null);
    }

    _destroyBackdrops() {
        for (const backdrop of this._backdrops) {
            Main.layoutManager.removeChrome(backdrop);
            backdrop.destroy();
        }
        this._backdrops = [];
    }

    _centerOnMonitor() {
        if (this._destroyed)
            return;

        const monitor = Main.layoutManager.primaryMonitor ?? Main.layoutManager.currentMonitor;
        if (!monitor)
            return;

        const [, natWidth] = this._actor.get_preferred_width(-1);
        const [, natHeight] = this._actor.get_preferred_height(natWidth);

        const x = monitor.x + Math.round((monitor.width - natWidth) / 2);
        const y = monitor.y + Math.round((monitor.height - natHeight) / 2);
        this._actor.set_position(x, y);
    }

    destroy() {
        if (this._destroyed)
            return;
        this._destroyed = true;

        Main.layoutManager.disconnectObject(this._actor);
        this._destroyBackdrops();

        Main.layoutManager.removeChrome(this._actor);
        this._actor.destroy();
        this._actor = null;
        this._titleLabel = null;
        this._subtitleLabel = null;
        this._countdownLabel = null;
        this._actionsBox = null;
    }
}
