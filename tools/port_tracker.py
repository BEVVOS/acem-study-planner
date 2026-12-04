#!/usr/bin/env python3
"""Turn the tracker artifact's HTML into the Home Assistant app's index.html.

Usage: python3 port_tracker.py <tracker.html> <out index.html>

The tracker page is kept as-is apart from these patches, so a newer tracker version can be
re-ported with one command:
  1. load claude-shim.js (db + user storage on the app's server) before the page script;
  2. calendar links are fetched through the app's server instead of the desktop app's curl;
  3. sync runs whenever the planner is open (no desktop app, no permission prompt);
  4. the plan is mirrored into the iCloud study calendar by the server (pushStudy), and
     "Export" downloads an .ics in the browser as a fallback;
  5. wording that mentions the Claude desktop app is updated.
Each patch must match exactly once, or the script stops and says which one failed.
"""
import re
import sys

src, out = sys.argv[1], sys.argv[2]
s = open(src, encoding='utf-8').read()


def sub_once(label, pattern, repl, flags=re.S):
    global s
    n = len(re.findall(pattern, s, flags))
    if n != 1:
        sys.exit(f'patch "{label}" matched {n} times; the tracker changed, update this script')
    s = re.sub(pattern, lambda m: repl, s, count=1, flags=flags)


def func(name, is_async=False):
    """Regex for a whole top-level function: from its header to just before the next top-level line."""
    head = ('async ' if is_async else '') + 'function ' + name + r'\('
    return r'(?m)^' + head + r'.*?(?=^(?:async function |function |const |let |/\*|\$\())'


# 1. storage shim
sub_once('shim', r'\n<script>\n\{', '\n<script src="claude-shim.js"></script>\n<script>\n{')
sub_once('title', r'<title>Fellowship Exam Tracker</title>',
         '<title>Fellowship Exam Tracker</title>\n<meta name="apple-mobile-web-app-capable" content="yes">\n<meta name="apple-mobile-web-app-title" content="Study Planner">')

# 2. calendar links fetched by the server
sub_once('fetchCal', func('fetchCal', True), r'''async function fetchCal(url,kind){
  const u=calURL(url);
  const r=await fetch('api/fetch-ics?url='+encodeURIComponent(u),{cache:'no-store'});
  if(!r.ok){let m='';try{m=(await r.json()).error||''}catch(e){}
    throw new Error(/HTTP 40[34]/.test(m)?'The calendar link was refused. Check Public Calendar is still ticked on icloud.com.':'Couldn\'t download the calendar'+(m?' ('+m+')':'')+'.')}
  return r.text();
}
''')

# 3. always-on sync while the planner is open
sub_once('deskInit', func('deskInit', True), r'''async function deskInit(){
  desk={server:true};win=false;syncUI();
  setTimeout(autoSync,3000);setInterval(autoSync,36e5);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')autoSync()});
}
''')
sub_once('autoSync perm', r"\n  const ps=await desk\.permissions\.state\('full-access'\)\.catch\(\(\)=>'unavailable'\);if\(ps!=='granted'\)return;", '')
sub_once('autoSync gap', r"if\(Date\.now\(\)-Math\.max\(sy\.w\|\|0,sy\.l\|\|0\)<50\*6e4\)return;", "if(Date.now()-Math.max(sy.w||0,sy.l||0)<45*6e4)return;")
sub_once('sync msg', r"desk\?'Syncs when the app opens and every 2 hours while it is open\. Last synced '\+ago\(last\)\+'\.':",
         "desk?'Syncs when you open the planner and every hour while it stays open. Last synced '+ago(last)+'.':")

# 4. iCloud study calendar + browser download
sub_once('exportPlan', func('exportPlan', True), r'''function exportPlan(){
  const{text,n}=buildICS();const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([text],{type:'text/calendar'}));a.download='ACEM study plan.ics';
  document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},1000);
  $('expMsg').innerHTML='<span class="good">Downloaded '+n+' events.</span> Only needed if the iCloud study calendar is turned off.';
}
/* Mirror the plan (next 90 days + exam day) into the iCloud study calendar. The server diffs and
   only writes changed days. Waits until saved settings and calendar have loaded, so a default plan never overwrites it. */
let pushT=null,pushLast='';
function studyEvents(M){
  const ev=[];
  for(let i=Math.max(0,M.iT);i>=0&&i<M.days.length&&i<M.iT+90;i++){const x=M.days[i];const left=x.k===M.todayS?Math.max(0,x.tgt-x.done):x.tgt;if(left<0.25)continue;
    const p=phaseAt(M,i);ev.push({uid:'plan-'+icsD(x.d),date:x.k,title:'Study '+f1(left)+' h · '+tname(x.topic),description:p.n+' · '+TYPES[x.t]+(x.c.n?' ('+x.c.n+')':'')+'. Aim for at least '+p.ar+'% active recall.'})}
  ev.push({uid:'exam-'+S.set.examDate.replace(/-/g,''),date:S.set.examDate,title:'ACEM written exam',description:'Good luck.'});
  return ev;
}
function pushStudy(M){
  if(local||!db||!window.__acemLoaded||!window.__acemLoaded())return;
  const ev=studyEvents(M),sig=JSON.stringify(ev);if(sig===pushLast)return;
  clearTimeout(pushT);pushT=setTimeout(()=>{pushLast=sig;
    fetch('api/doc?key=study-events',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({value:{events:ev,at:Date.now()}})}).then(()=>setTimeout(studyStatus,4000)).catch(()=>{pushLast=''})},3000);
}
async function studyStatus(){
  try{const r=await (await fetch('api/study-sync',{cache:'no-store'})).json();const m=$('expMsg');if(m.dataset.hold)return;
    m.innerHTML=!r.configured?'<span class="warn">iCloud calendar is off.</span> Add your Apple ID and an app-specific password in Home Assistant → Settings → Apps → ACEM Study Planner → Configuration.'
      :r.status==='error'?'<span class="warn">'+esc(r.error)+'</span>'
      :r.lastSync?'<span class="good">"'+esc(r.calendarName)+'" calendar up to date</span> ('+ago(Date.parse(r.lastSync))+(r.counts?', '+r.counts.total+' days':'')+').':'Updating "'+esc(r.calendarName)+'"…'}catch(e){}
}
''')
sub_once('render hook', r'drawLog\(\);syncUI\(M\);', 'drawLog();syncUI(M);pushStudy(M);')
sub_once('export text', r'<h3>Send the plan to Apple Calendar</h3>.*?<div class="msg" id="expMsg"></div>',
         '''<h3>Study sessions in Apple Calendar</h3>
      <p class="note" style="margin:0 0 8px">Your plan for the next 90 days (hours, topic and cycle) and the exam day are kept up to date in an iCloud calendar of their own, so they show on your iPhone, iPad and Mac. It updates whenever the plan changes.</p>
      <div class="msg" id="expMsg"></div>
      <button class="sec" type="button" id="expBtn">Download as .ics instead</button>''')
sub_once('sync text', r'The tracker\'s desktop app then keeps your roster and life events up to date by itself\.',
         'The planner then keeps your roster and life events up to date by itself.')
sub_once('boot msg', r"goLocal\('Saving in this browser only\. Open this page in Claude to keep your log across devices\.'\)",
         "goLocal('Saving in this browser only. The planner server could not be reached.')")
sub_once('boot start', r'syncForm\(\);render\(\);boot\(\);deskInit\(\);', 'syncForm();render();boot();deskInit();setTimeout(studyStatus,1500);')

open(out, 'w', encoding='utf-8').write(s)
print('ported', src, '->', out)
