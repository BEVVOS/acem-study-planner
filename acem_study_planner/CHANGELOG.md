# Changelog

## 0.8.0
- Every rostered day now gets its fixed target (day off 5 h, day shift 2 h, evening 3 h, and so on) instead of being scaled to the goal. Only weeks not yet rostered (TBD) flex to cover the rest of the goal.
- Study-friendly shifts can have a maximum study hours per shift; St Andrews defaults to 5 h. QXR stays at 80% of the shift with no cap.

## 0.7.3
- Oncall shifts are ignored in both calendars: the other shift rostered that day sets the study target. Oncall removed from the study-friendly list and its percentage setting.

## 0.7.2
- Oncall shifts ("Oncall", "On call", "On-call") are study-friendly shifts, not nights. 50% of the shift length counts as study by default (changeable). Added to existing settings automatically.

## 0.7.1
- The Topics section (topic blocks, weights and confidence) is now Topic blocks and weights, collapsed by default and placed after the Topic checklist.

## 0.7.0
- Print study plan (Topic checklist section): a printer-friendly plan with the schedule of study blocks by date and cycle, the leave, then every topic in study order (ABG/ECG focus, Expert, High, General) numbered, with boxes for done, notes, flash cards and CRACKCast. Option to leave out finished topics. Printing from the browser menu prints the same plan.

## 0.6.0
- Each study-friendly shift name (e.g. QXR, St Andrews) has its own percentage of the shift that counts as study (default 80%), under Your calendar. Changes apply straight away, no re-sync needed.

## 0.5.1
- Day and week views list items earliest first: a study session before a shift now appears above the shift. Logged sessions are listed oldest first.

## 0.5.0
- Calendar has Month, Week and Day views (the choice is remembered on each device).
- Week view: seven day cards with the shift and its times, the study window or hours, life commitments and the topic block, plus the week total.
- Day view: a timeline (05:00 to 23:00) with the shift and the study session, the day details, the next checklist topics, what was logged, and Log a session / Edit day buttons.
- Shift end times are kept from the roster. Shift names from the roster are no longer cleared when the personal calendar syncs.

## 0.4.0
- QXR / St Andrews (study-friendly) shifts count 80% of their length as study, from either the roster or the personal calendar. Previously they counted as busy time in the personal calendar.
- Weeks past the last rostered shift no longer assume a usual week. Each shows a weekly study target marked TBD; the day-by-day plan fills in once the roster is synced.
- TBD weeks go to iCloud as one week-long all-day event with the weekly target.

## 0.3.1
- Before the December leave, study focuses on ABG interpretation and ECG: calendar days from the start until the first December leave day, and 31 checklist topics shown first.
- Each study-guide topic has Notes written, Flash cards made and CRACKCast listened to ticks; all three ticks the topic off.

## 0.3.0
- Topic checklist: all 1,074 topics from the ACEM Medical Expertise study guide (2017 v03), Expert level first, then High, then General. Tick off topics as you cover them; ticks sync across devices.
- Next study session block: shows when the next session is and the next topic(s) to cover, with a Mark done button.
- The next study day in the iCloud calendar lists the next topics.

## 0.2.2
- Plan start set to 5 December 2026 (plans still on the old 1 December default move).
- Any week (Mon to Sun) with leave in it has no study planned; the hours move to other weeks.

## 0.2.1
- Exam date set to 19 November 2027 (2027.2 sitting). Plans still on the old 1 November default move to 19 November.

## 0.2.0
- Shift start times set the day type: 07:00 early shift (no study), 08:00 day shift (2 h, ending 30 min before work), 13:30 evening shift (3 h, ending 30 min before work).
- Teaching shifts ("T" or "teaching"): 5 h of study.
- First night shift of a run: 3 h of study in the day before it.
- Block out leave and breaks by date range (Your calendar → Leave and breaks).
- Day and evening study sessions appear in the iCloud calendar at their actual times.

## 0.1.0
- First version: tracker as a Home Assistant sidebar panel, shared data, calendar link sync, iCloud study calendar.
