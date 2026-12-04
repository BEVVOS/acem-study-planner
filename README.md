# ACEM Study Planner – Home Assistant app repository

The planner page (acem_study_planner/app/public/index.html) is now the source of truth; tools/port_tracker.py made the first version from the tracker artifact and is kept for reference.

Contains one app, `acem_study_planner`, which serves the fellowship-exam study tracker
as a Home Assistant sidebar panel (ingress), pulls iCloud shift/life calendars on a
schedule, and writes planned study sessions into an iCloud "Study" calendar over CalDAV.
