/**
 * The script every extension worker starts with. It is sent in front of the extension's own script by
 * GET /api/extensions/:id/worker.js, together with a Content-Security-Policy header that forbids network access
 * (connect-src 'none') and loading more code (no importScripts, no import()). Taking the globals away here is a second layer.
 * What an extension may do goes through `builder`, and the page checks every call against the permissions the user granted.
 */
export const WORKER_PRELUDE = String.raw`'use strict';
(function () {
  var post = self.postMessage.bind(self);
  var listen = self.addEventListener.bind(self);
  ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'indexedDB', 'caches', 'BroadcastChannel', 'Worker', 'SharedWorker', 'WebTransport', 'RTCPeerConnection'].forEach(function (k) {
    try { Object.defineProperty(self, k, { value: undefined, writable: false, configurable: false }); } catch (e) {}
  });
  var seq = 0, pending = new Map(), commands = new Map(), providers = new Map();
  function call(method, args) {
    return new Promise(function (resolve, reject) {
      var id = ++seq;
      pending.set(id, { resolve: resolve, reject: reject });
      post({ t: 'call', id: id, method: method, args: args });
    });
  }
  var api = Object.freeze({
    api: 1,
    commands: Object.freeze({
      register: function (id, fn) {
        if (typeof fn !== 'function') throw new TypeError('builder.commands.register: the second argument must be a function');
        commands.set(String(id), fn);
      },
    }),
    scene: Object.freeze({
      read: function () { return call('scene.read'); },
      tool: function (name, args) { return call('scene.tool', { name: String(name), args: args || {} }); },
    }),
    ui: Object.freeze({
      notify: function (text, kind) { return call('ui.notify', { text: String(text), kind: kind === 'error' ? 'error' : 'info' }); },
      prompt: function (o) { return call('ui.prompt', o || {}); },
      confirm: function (o) { return call('ui.confirm', o || {}); },
    }),
    render: Object.freeze({
      registerProvider: function (id, fn) {
        if (typeof fn !== 'function') throw new TypeError('builder.render.registerProvider: the second argument must be a function');
        providers.set(String(id), fn);
      },
    }),
    net: Object.freeze({
      fetch: function (url, init) { return call('net.fetch', { url: String(url), init: init || {} }); },
    }),
  });
  Object.defineProperty(self, 'builder', { value: api, writable: false, configurable: false });
  listen('message', function (e) {
    var m = e.data;
    if (!m || typeof m !== 'object') return;
    if (m.t === 'result') {
      var p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error)); else p.resolve(m.value);
    } else if (m.t === 'run') {
      var fn = (m.kind === 'command' ? commands : providers).get(m.id);
      Promise.resolve().then(function () {
        if (!fn) throw new Error('Not registered: ' + m.id);
        return fn(m.arg);
      }).then(function (value) { post({ t: 'done', id: m.runId, value: value }); },
        function (err) { post({ t: 'done', id: m.runId, error: String((err && err.message) || err) }); });
    }
  });
  post({ t: 'ready' });
})();
`
