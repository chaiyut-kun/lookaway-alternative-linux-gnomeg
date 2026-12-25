import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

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

export default class LookAwayPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const page = new Adw.PreferencesPage({
            title: 'General',
            icon_name: 'preferences-system-symbolic',
        });

        const group = new Adw.PreferencesGroup({
            title: 'Break Schedule',
            description: 'Changes apply dynamically without reloading GNOME Shell.',
        });

        group.add(createSpinRow(settings, {
            key: 'work-interval-minutes',
            title: 'Work interval',
            subtitle: 'Minutes between break reminders',
            min: 1,
            max: 180,
            step: 1,
        }));

        group.add(createSpinRow(settings, {
            key: 'break-duration-seconds',
            title: 'Break duration',
            subtitle: 'Seconds for each guided break countdown',
            min: 5,
            max: 300,
            step: 5,
        }));

        group.add(createSpinRow(settings, {
            key: 'idle-threshold-minutes',
            title: 'Idle pause threshold',
            subtitle: 'Minutes of inactivity before pausing automatically',
            min: 1,
            max: 60,
            step: 1,
        }));

        group.add(createSpinRow(settings, {
            key: 'snooze-duration-minutes',
            title: 'Snooze duration',
            subtitle: 'Minutes to wait after clicking Continue Working',
            min: 1,
            max: 60,
            step: 1,
        }));

        page.add(group);
        window.add(page);
    }
}
