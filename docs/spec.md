# LookAway for GNOME — v1 Spec

## Goal
A lightweight, battery-friendly **LookAway alternative** built as a pure **GNOME Shell extension (GJS)** for **GNOME Shell 50.6 (Wayland)**—no background daemon, no D-Bus IPC, single folder.

## Architecture & Performance Budget
- **Runtime:** Pure GJS ES modules (GNOME Shell 50+).
- **Wakeups:** Single `GLib.timeout_add_seconds` tick **once per minute** during work; 1-second tick only while the break countdown is actively running.
- **Idle detection:** Event-driven `Mutter IdleMonitor` (`global.backend.get_core_idle_monitor()` using `add_idle_watch` / `add_user_active_watch`). Zero polling.
- **Fullscreen Smart Pause:** Window signals only (auto-pause when a fullscreen app is active). Zero polling.
- **GPU cost:** Translucent dimmed backdrop (`rgba(...)`). No live `Clutter.BlurEffect` loop.
- **Memory & teardown:** Overlay actors are created only when a break triggers and destroyed immediately on dismiss/finish. All timers, idle watches, and signals are cleaned up in `disable()`.
- **State recovery (optional/minimal):** Write a tiny state snapshot (mode + target end timestamp) only on state transitions (not every second) so a GNOME Shell restart doesn't lose progress.

## UX & Core Flow
1. **Top bar widget:**
   - Placeholder icon (designed to be swapped with a custom icon later).
   - Remaining minutes label (e.g. `19m`), updated **once per minute**.
   - Dropdown menu: *Take a Break*, *Pause / Resume*, *Reset*, *Preferences*.
2. **When work timer hits 0 (Do Not Disturb does NOT suppress it):**
   - Non-locking, compact centered card (not a fullscreen overlay; note: you mentioned "40×40 px", which is very small for text and buttons—proposal: ~360×180 px card centered on screen, adjustable later).
   - Shows **"It's time to stop, look away"** with two clear choices plus a close/dismiss option (`Escape` or close button):
     - **Take a Break** — starts the 20-second break countdown.
     - **Continue Working** — dismisses the card so you can keep working (resets/snoozes timer).
3. **During the break:**
   - Live 20-second countdown.
   - Overlay destroys itself automatically when the countdown finishes and starts the next work session.
4. **When idle:**
   - `Meta.IdleMonitor` pauses the timer when the user steps away and resets the work session naturally when they return.

## Preferences (`prefs.js`, Libadwaita)
- Work interval (default: `20` min)
- Break duration (default: `20` sec)
- Idle pause threshold (default: `3` min)
- Continue Working snooze duration (default: `5` min)

## Out of Scope for v1
- Separate Rust daemon / D-Bus bridge
- Live dynamic blur effect
- Mic/camera/meeting call detection
- Stats dashboard / Screen Score / iOS companion
