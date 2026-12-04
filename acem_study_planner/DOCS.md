# ACEM Study Planner

Opens as **Study Planner** in the Home Assistant sidebar, so it works anywhere Home
Assistant does (including remotely through Nabu Casa and the Companion app).

## Options

- **icloud_apple_id** – the Apple ID email for your iCloud calendars.
- **icloud_app_password** – an *app-specific password* from account.apple.com →
  Sign-In and Security → App-Specific Passwords. Never your normal Apple ID password.
- **study_calendar_name** – the iCloud calendar study sessions are written into.
  Create a calendar with this exact name in Apple Calendar first (the app will also
  try to create it if missing).

Leave the Apple ID fields blank to disable writing to iCloud.

## What it does

- Stores your tracker data in this app's data folder (included in HA backups).
- Fetches your public iCloud calendar links (set in the tracker's settings) whenever the planner is open, and hourly while it stays open.
- Keeps the study calendar in iCloud matching the plan: adds, updates and removes only
  events it created itself (UIDs ending `@acem-tracker`). Your other calendars are never touched.
