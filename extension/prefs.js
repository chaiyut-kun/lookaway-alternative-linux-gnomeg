import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const COVER_PAGE_KEYS = [
    'enable-cover-page',
    'cover-title',
    'cover-subtitle',
    'cover-bg-color',
    'cover-bg-opacity',
    'cover-bg-image',
];

function rgbaToHex(rgba) {
    const toByte = channel => Math.min(255, Math.max(0, Math.round(channel * 255)));
    const r = toByte(rgba.red).toString(16).padStart(2, '0');
    const g = toByte(rgba.green).toString(16).padStart(2, '0');
    const b = toByte(rgba.blue).toString(16).padStart(2, '0');
    return `#${r}${g}${b}`;
}

function parseGdkColor(hex) {
    const rgba = new Gdk.RGBA();
    if (!rgba.parse(hex))
        rgba.parse('#1e1e22');
    return rgba;
}

function createSpinRow(settings, {key, title, subtitle, min, max, step = 1}) {
    const row = new Adw.SpinRow({
        title,
        subtitle,
        adjustment: new Gtk.Adjustment({
            lower: min,
            upper: max,
            step_increment: step,
            page_increment: step * 5,
            value: settings.get_int(key),
        }),
    });
    settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

function createColorRow(settings, {key, title, subtitle}, signalIds) {
    const dialog = new Gtk.ColorDialog({with_alpha: false});
    const button = new Gtk.ColorDialogButton({
        dialog,
        rgba: parseGdkColor(settings.get_string(key)),
        valign: Gtk.Align.CENTER,
    });

    let syncingFromSettings = false;
    button.connect('notify::rgba', () => {
        if (syncingFromSettings)
            return;
        const hex = rgbaToHex(button.get_rgba());
        if (settings.get_string(key).toLowerCase() !== hex)
            settings.set_string(key, hex);
    });

    const id = settings.connect(`changed::${key}`, () => {
        syncingFromSettings = true;
        try {
            button.set_rgba(parseGdkColor(settings.get_string(key)));
        } finally {
            syncingFromSettings = false;
        }
    });
    signalIds.push(id);

    const row = new Adw.ActionRow({title, subtitle});
    row.add_suffix(button);
    row.set_activatable_widget(button);
    return row;
}

function createOpacityRow(settings, {key, title, subtitle}) {
    const adjustment = new Gtk.Adjustment({
        lower: 0,
        upper: 100,
        step_increment: 1,
        page_increment: 10,
        value: settings.get_int(key),
    });

    const scale = new Gtk.Scale({
        orientation: Gtk.Orientation.HORIZONTAL,
        adjustment,
        draw_value: false,
        digits: 0,
        hexpand: true,
        width_request: 160,
        valign: Gtk.Align.CENTER,
    });

    const valueLabel = new Gtk.Label({
        label: `${settings.get_int(key)}%`,
        width_chars: 4,
        xalign: 1,
        valign: Gtk.Align.CENTER,
    });

    adjustment.connect('value-changed', () => {
        valueLabel.label = `${Math.round(adjustment.get_value())}%`;
    });

    settings.bind(key, adjustment, 'value', Gio.SettingsBindFlags.DEFAULT);

    const box = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 8,
        valign: Gtk.Align.CENTER,
    });
    box.append(scale);
    box.append(valueLabel);

    const row = new Adw.ActionRow({title, subtitle});
    row.add_suffix(box);
    return row;
}

function createImageRow(window, settings, {key, title}, signalIds) {
    const row = new Adw.ActionRow({title});

    const chooseButton = new Gtk.Button({
        label: 'Choose…',
        valign: Gtk.Align.CENTER,
    });

    const clearButton = new Gtk.Button({
        label: 'Clear',
        valign: Gtk.Align.CENTER,
    });

    const updateRow = () => {
        const path = settings.get_string(key).trim();
        row.subtitle = path ? GLib.path_get_basename(path) : 'None';
        clearButton.sensitive = path.length > 0;
    };

    chooseButton.connect('clicked', () => {
        const filter = new Gtk.FileFilter();
        filter.set_name('Images');
        filter.add_mime_type('image/*');

        const filters = new Gio.ListStore({item_type: Gtk.FileFilter.$gtype});
        filters.append(filter);

        const dialog = new Gtk.FileDialog({
            title: 'Select Background Image',
            filters,
            default_filter: filter,
        });

        dialog.open(window, null, (source, res) => {
            try {
                const file = source.open_finish(res);
                const path = file?.get_path();
                if (path)
                    settings.set_string(key, path);
            } catch {
                // Dialog cancelled or failed to open; leave current value unchanged.
            }
        });
    });

    clearButton.connect('clicked', () => {
        settings.set_string(key, '');
    });

    const id = settings.connect(`changed::${key}`, updateRow);
    signalIds.push(id);
    updateRow();

    const box = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 6,
        valign: Gtk.Align.CENTER,
    });
    box.append(chooseButton);
    box.append(clearButton);

    row.add_suffix(box);
    return row;
}

export default class LookAwayPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const signalIds = [];

        window.connect('close-request', () => {
            for (const id of signalIds)
                settings.disconnect(id);
            signalIds.length = 0;
            return false;
        });

        const generalPage = new Adw.PreferencesPage({
            title: 'General',
            icon_name: 'preferences-system-symbolic',
        });

        const scheduleGroup = new Adw.PreferencesGroup({
            title: 'Break Schedule',
            description: 'Changes apply dynamically without reloading GNOME Shell.',
        });

        scheduleGroup.add(createSpinRow(settings, {
            key: 'work-interval-minutes',
            title: 'Work interval',
            subtitle: 'Minutes between break reminders',
            min: 1,
            max: 180,
            step: 1,
        }));

        scheduleGroup.add(createSpinRow(settings, {
            key: 'break-duration-seconds',
            title: 'Break duration',
            subtitle: 'Seconds for each guided break countdown',
            min: 5,
            max: 300,
            step: 5,
        }));

        scheduleGroup.add(createSpinRow(settings, {
            key: 'idle-threshold-minutes',
            title: 'Idle pause threshold',
            subtitle: 'Minutes of inactivity before pausing automatically',
            min: 1,
            max: 60,
            step: 1,
        }));

        const enableSnoozeRow = new Adw.SwitchRow({
            title: 'Enable snooze',
            subtitle: 'Use a custom snooze duration when dismissing; when off, uses the work interval',
        });
        settings.bind('enable-snooze', enableSnoozeRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        scheduleGroup.add(enableSnoozeRow);

        const snoozeDurationRow = createSpinRow(settings, {
            key: 'snooze-duration-minutes',
            title: 'Snooze duration',
            subtitle: 'Minutes to wait after clicking Continue Working',
            min: 1,
            max: 60,
            step: 1,
        });
        settings.bind('enable-snooze', snoozeDurationRow, 'sensitive', Gio.SettingsBindFlags.GET);
        scheduleGroup.add(snoozeDurationRow);

        generalPage.add(scheduleGroup);
        window.add(generalPage);

        const coverPage = new Adw.PreferencesPage({
            title: 'Cover Page',
            icon_name: 'preferences-desktop-appearance-symbolic',
        });

        const appearanceGroup = new Adw.PreferencesGroup({
            title: 'Appearance',
            description: 'Customize the full-screen break cover page shown across all monitors.',
        });

        const enableRow = new Adw.SwitchRow({
            title: 'Enable cover page',
            subtitle: 'Show a translucent full-screen backdrop behind the prompt card',
        });
        settings.bind('enable-cover-page', enableRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        appearanceGroup.add(enableRow);

        const titleRow = new Adw.EntryRow({
            title: 'Title',
        });
        settings.bind('cover-title', titleRow, 'text', Gio.SettingsBindFlags.DEFAULT);
        appearanceGroup.add(titleRow);

        const subtitleRow = new Adw.EntryRow({
            title: 'Subtitle',
        });
        settings.bind('cover-subtitle', subtitleRow, 'text', Gio.SettingsBindFlags.DEFAULT);
        appearanceGroup.add(subtitleRow);

        appearanceGroup.add(createColorRow(settings, {
            key: 'cover-bg-color',
            title: 'Background color',
            subtitle: 'Backdrop color or tint layered over the background image',
        }, signalIds));

        appearanceGroup.add(createOpacityRow(settings, {
            key: 'cover-bg-opacity',
            title: 'Background opacity',
            subtitle: 'Strength of the background dimming overlay (0–100%)',
        }));

        appearanceGroup.add(createImageRow(window, settings, {
            key: 'cover-bg-image',
            title: 'Background image',
        }, signalIds));

        coverPage.add(appearanceGroup);

        const resetGroup = new Adw.PreferencesGroup();
        const resetRow = new Adw.ActionRow({
            title: 'Reset cover page settings',
            subtitle: 'Restore default text, color, opacity, and background image without changing timer intervals',
        });
        const resetButton = new Gtk.Button({
            label: 'Reset to Defaults',
            valign: Gtk.Align.CENTER,
            css_classes: ['destructive-action'],
        });
        resetButton.connect('clicked', () => {
            for (const key of COVER_PAGE_KEYS)
                settings.reset(key);
        });
        resetRow.add_suffix(resetButton);
        resetRow.set_activatable_widget(resetButton);
        resetGroup.add(resetRow);

        coverPage.add(resetGroup);
        window.add(coverPage);
    }
}
