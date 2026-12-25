# Mutter IdleMonitor (`Meta.IdleMonitor`)

- **What Mutter is:** Mutter is GNOME's window manager and Wayland compositor. It manages windows, workspaces, rendering, and input events (mouse/keyboard).
- **What `IdleMonitor` does:** Built into Mutter, it tracks how long the user has been inactive (no keyboard or mouse input).
- **Why we use it (battery & performance):** Instead of running a loop every second to ask "is the user still there?", we register an event-driven watch. GNOME wakes our code *only* when the idle threshold is crossed.
- **How to use it in a GNOME Shell extension (GJS):**
  - Get the monitor: `const idleMonitor = global.backend.get_core_idle_monitor();`
  - Watch for going idle: `const watchId = idleMonitor.add_idle_watch(intervalMs, () => { ... });`
  - Watch for coming back active: `idleMonitor.add_user_active_watch(() => { ... });`
  - **Cleanup is required in `disable()`:** call `idleMonitor.remove_watch(watchId)` and reset `watchId = 0` so there are no leaks or leftover callbacks.
- **How it fits our app:**
  - If the user steps away from the desk naturally, we pause the break timer and count that idle time as a completed break.

## Keeping State Across GNOME Shell Restarts/Crashes

- A **GNOME Shell restart/crash** is different from a full laptop reboot—your apps stay open, only the desktop shell restarts.
- To recover the timer state without wasting battery or CPU, write a tiny state snapshot (current mode + target end timestamp) to disk or GSettings **only on state changes** (start break, pause, skip, snooze), never every second.
- Resource cost: virtually zero.
