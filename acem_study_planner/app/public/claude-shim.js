// Stand-in for the Claude artifact runtime (db + user) backed by this app's server,
// so the tracker page runs unchanged on its storage code. All devices share one data set.
(function () {
  const api = (p) => p; // relative URLs only (Home Assistant ingress)
  const json = async (r) => { if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { code: r.status }); return r.json(); };
  const getDoc = (key) => fetch(api('api/doc?key=' + encodeURIComponent(key)), { cache: 'no-store' }).then(json).then((x) => x.value);
  const putDoc = (key, value) => fetch(api('api/doc?key=' + encodeURIComponent(key)), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value }) }).then(json);
  const delDoc = (key) => fetch(api('api/doc?key=' + encodeURIComponent(key)), { method: 'DELETE' }).then(json);
  const listDocs = (prefix) => fetch(api('api/docs?prefix=' + encodeURIComponent(prefix)), { cache: 'no-store' }).then(json);

  // Snapshot listeners re-poll every 20 s, when the page comes back into view, and right after a local write.
  const watchers = new Set();
  const poke = () => watchers.forEach((w) => w());
  setInterval(() => { if (document.visibilityState === 'visible') poke(); }, 20000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') poke(); });
  const after = (p) => p.then((v) => { setTimeout(poke, 50); return v; });

  function watch(load, cb, err) {
    let last = null;
    const run = () => load().then((snap) => { const sig = JSON.stringify(snap.sig); if (sig !== last) { last = sig; cb(snap); } }).catch((e) => err && err(e));
    watchers.add(run); run();
    return () => watchers.delete(run);
  }
  const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  // The page only mirrors the plan to iCloud once the saved settings and calendar have loaded.
  const loaded = new Set();
  window.__acemLoaded = () => ['settings', 'calendar'].every((k) => [...loaded].some((x) => x.endsWith('/' + k)));

  function doc(key) {
    return {
      id: key.split('/').pop(),
      set: (v) => after(putDoc(key, v)),
      delete: () => after(delDoc(key)),
      get: () => getDoc(key).then((v) => ({ exists: v != null, id: key.split('/').pop(), data: () => v })),
      onSnapshot: (cb, err) => watch(() => getDoc(key).then((v) => (loaded.add(key), { sig: v, exists: v != null, id: key.split('/').pop(), data: () => v })), cb, err),
      collection: (name) => collection(key + '/' + name),
    };
  }
  function collection(prefix) {
    return {
      doc: (id) => doc(prefix + '/' + (id || rid())),
      onSnapshot: (cb, err) => watch(() => listDocs(prefix + '/').then((rows) => {
        rows = rows.filter((r) => !r.key.slice(prefix.length + 1).includes('/'));
        return { sig: rows, docs: rows.map((r) => ({ id: r.key.slice(prefix.length + 1), data: () => r.value })) };
      }), cb, err),
    };
  }
  const db = { doc };
  // One shared profile: every Home Assistant user and device sees the same plan.
  const user = { id: async () => 'me', name: async () => null };
  window.claude = { use: async (name) => (name === 'db' ? db : name === 'user' ? user : null) };
})();
