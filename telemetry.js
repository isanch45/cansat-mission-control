/* CanSat Mission Control: real Web Serial + MQTT/WSS transport.
   The original demo remains intact; this enhancement intentionally requires
   explicit user actions for port access and MQTT publication. */
(function () {
  'use strict';
  const originalControl = control;
  const originalLive = live;
  const originalHistory = history;
  const originalMap = map;
  const slugs = ['vallbona', 'escola-pia'];
  const rt = {
    mode: 'demo', port: null, reader: null, readerTask: null, closing: false,
    recording: false, serial: [], firstPacket: null, baud: 115200,
    serialStatus: 'Cap dispositiu connectat', mqttStatus: 'Sense connexió',
    client: null, broker: '', base: 'cansat/anoia',
    username: '', password: '', publish: false,
    remote: [[], []], archive: [], loaded: null, dbReady: false,
    lastRender: 0
  };

  let trailingRefresh = null;
  function refresh(force) {
    const now = performance.now();
    const remaining = 220 - (now - rt.lastRender);
    if (force || remaining <= 0) {
      if (trailingRefresh !== null) { clearTimeout(trailingRefresh); trailingRefresh = null; }
      rt.lastRender = now;
      render();
    } else if (trailingRefresh === null) {
      trailingRefresh = setTimeout(function () {
        trailingRefresh = null;
        rt.lastRender = performance.now();
        render();
      }, remaining + 5);
    }
  }
  function warn(message) {
    rt.serialStatus = message;
    rt.mqttStatus = rt.mqttStatus || 'Sense connexió';
    refresh(true);
  }
  function isRealSample(p) { return p && p._real === true; }
  function selectKey(obj, keys) {
    if (!obj || typeof obj !== 'object') return undefined;
    const dict = {};
    for (const k of Object.keys(obj)) {
      dict[k.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')] = obj[k];
    }
    for (const k of keys) {
      const v = dict[k];
      if (v !== undefined && v !== null && v !== '') return v;
    }
    return undefined;
  }
  function num(v) {
    if (typeof v === 'string') v = v.trim().replace(',', '.');
    const n = Number(v);
    return Number.isFinite(n) ? n : NaN;
  }
  function packet(line, previous, firstPacket) {
    let source;
    try {
      source = JSON.parse(line);
      if (Array.isArray(source) || source === null) return null;
      if (source.payload && typeof source.payload === 'object') source = source.payload;
    } catch (e) {
      const sep = line.includes(';') ? ';' : ',';
      const parts = line.split(sep).map(x => x.trim());
      if (parts.length < 4 || parts.some(x => x.length > 35)) return null;
      // CSV line order: seconds,temperature_C,pressure_hPa,altitude_m,lat,lon,vertical_speed_m_s.
      source = { t: parts[0], temp: parts[1], p: parts[2], h: parts[3],
                 lat: parts[4], lon: parts[5], v: parts[6] };
    }
    const temp = num(selectKey(source, ['temp', 'temperature', 'temperatura', 'temperature_c']));
    let p = num(selectKey(source, ['p', 'pressure', 'pressio', 'presion', 'pressure_hpa', 'pressure_pa']));
    if (p > 2000 && p < 150000) p /= 100; // common BME280 pressure in pascals
    if (!Number.isFinite(temp) || !Number.isFinite(p) || p < 200 || p > 1300) return null;
    const rawAlt = num(selectKey(source, ['h', 'alt', 'altitude', 'altitud', 'altura', 'altitude_m']));
    const estimated = !Number.isFinite(rawAlt);
    const h = estimated ? 44330 * (1 - Math.pow(p / 1013.25, 0.190294957)) : rawAlt;
    const inputTime = num(selectKey(source, ['t', 'time', 'temps', 'seconds', 'segons']));
    let t = Number.isFinite(inputTime) && inputTime >= 0 ? inputTime
          : previous ? previous.t + 1 : 0;
    if (previous && t <= previous.t) t = previous.t + 0.001;
    const rawV = num(selectKey(source, ['v', 'speed', 'velocitat', 'vertical_speed', 'velocitat_descens']));
    const v = Number.isFinite(rawV) ? rawV :
       previous ? Math.max(0, (previous.h - h) / (t - previous.t)) : 0;
    const lat = num(selectKey(source, ['lat', 'latitude', 'latitud']));
    const lon = num(selectKey(source, ['lon', 'lng', 'longitude', 'longitud']));
    return { t, temp, p, h, v, lat, lon, _real: true, _estimated: estimated };
  }
  function addPacket(s) {
    const prev = rt.serial[rt.serial.length - 1];
    const sample = packet(s, prev, rt.firstPacket);
    if (!sample) return;
    if (!rt.recording) { rt.serialStatus = 'Arriben paquets vàlids; inicia la missió per registrar-los'; return; }
    rt.serial.push(sample);
    if (rt.serial.length > 5000) rt.serial.shift();
    rt.serialStatus = 'Rebent dades reals (' + rt.serial.length + ' paquets)';
    if (rt.publish && rt.client && rt.client.connected) {
      const topic = rt.base + '/' + slugs[state.center] + '/telemetry';
      const payload = JSON.stringify({
        t: sample.t, temp: sample.temp, p: sample.p, h: sample.h, v: sample.v,
        lat: Number.isFinite(sample.lat) ? sample.lat : null,
        lon: Number.isFinite(sample.lon) ? sample.lon : null,
        estimatedAltitude: sample._estimated
      });
      rt.client.publish(topic, payload, { qos: 0, retain: false });
    }
    if (state.page === 'control') refresh(false);
  }
  async function serialConnect() {
    if (!('serial' in navigator)) {
      warn('Web Serial no està disponible. Fes servir Chrome/Edge d’escriptori i HTTPS.');
      return;
    }
    if (rt.port) return;
    rt.serialStatus = 'Selecciona el port del teu ESP32...';
    const baudInput = document.getElementById('serial-baud');
    if (baudInput) rt.baud = Number(baudInput.value) || 115200;
    // requestPort must be called directly from the actual click gesture.
    let requested;
    try { requested = await navigator.serial.requestPort(); }
    catch (e) { warn('Selecció de port cancel·lada: ' + e.message); return; }
    try {
      await requested.open({ baudRate: rt.baud });
    } catch (e) {
      warn('No s’ha pogut obrir el port: ' + e.message);
      return;
    }
    rt.port = requested;
    rt.mode = 'real'; rt.closing = false; rt.recording = false;
    rt.serial = []; state.running = false; state.connected = false;
    rt.serialStatus = 'ESP32 connectat · ' + rt.baud + ' bauds. Prem «Iniciar enregistrament».';
    refresh(true);
    rt.readerTask = readSerial(requested);
  }
  async function readSerial(port) {
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      while (port.readable && !rt.closing) {
        rt.reader = port.readable.getReader();
        try {
          while (!rt.closing) {
            const result = await rt.reader.read();
            if (result.done) break;
            buffer += decoder.decode(result.value, { stream: true });
            if (buffer.length > 100000) buffer = buffer.slice(-30000);
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() || '';
            for (const line of lines) if (line.trim()) addPacket(line.trim());
          }
        } finally {
          if (rt.reader) {
            try { rt.reader.releaseLock(); } catch (e) {}
            rt.reader = null;
          }
        }
        if (!port.readable) break;
      }
    } catch (e) {
      if (!rt.closing) rt.serialStatus = 'Error de lectura USB: ' + e.message;
    } finally {
      if (!rt.closing) {
        rt.port = null; rt.recording = false;
        rt.serialStatus = 'Connexió USB finalitzada';
        refresh(true);
      }
    }
  }
  async function serialDisconnect() {
    rt.closing = true;
    rt.recording = false; rt.publish = false;
    try { if (rt.reader) await rt.reader.cancel(); } catch (e) {}
    try { if (rt.readerTask) await rt.readerTask; } catch (e) {}
    try { if (rt.port) await rt.port.close(); } catch (e) {}
    rt.port = null; rt.reader = null; rt.readerTask = null;
    rt.serialStatus = 'ESP32 desconnectat';
    refresh(true);
  }

  function mqttSettings() {
    const b = document.getElementById('mqtt-broker');
    const top = document.getElementById('mqtt-base');
    const usr = document.getElementById('mqtt-user');
    const pwd = document.getElementById('mqtt-password');
    if (b) rt.broker = b.value.trim();
    if (top) rt.base = top.value.trim().replace(/\/+$/, '');
    if (usr) rt.username = usr.value.trim();
    if (pwd) rt.password = pwd.value;
  }
  function mqttConnect() {
    mqttSettings();
    if (!rt.broker || !/^wss:\/\/[^/]+/i.test(rt.broker)) {
      rt.mqttStatus = 'Cal indicar un broker MQTT per WebSocket segur (wss://...)';
      refresh(true); return;
    }
    if (!/^[\w/-]+$/.test(rt.base) || rt.base.includes('#') || rt.base.includes('+')) {
      rt.mqttStatus = 'Tema base MQTT no vàlid'; refresh(true); return;
    }
    if (!window.mqtt || typeof window.mqtt.connect !== 'function') {
      rt.mqttStatus = 'La llibreria MQTT.js no s’ha pogut carregar (comprova la connexió).';
      refresh(true); return;
    }
    if (rt.client) { rt.client.end(true); rt.client = null; }
    try {
      rt.client = window.mqtt.connect(rt.broker, {
        protocolVersion: 4, reconnectPeriod: 3000, connectTimeout: 12000,
        clientId: 'cansat_web_' + Math.random().toString(16).slice(2, 12),
        username: rt.username || undefined, password: rt.password || undefined,
        clean: true
      });
      rt.password = ''; // do not store passwords in persistent browser storage
      rt.mqttStatus = 'Connectant al broker...';
      rt.client.on('connect', function () {
        rt.mqttStatus = 'Broker MQTT connectat';
        rt.client.subscribe(rt.base + '/+/telemetry', { qos: 0 }, function (err) {
          if (err) rt.mqttStatus = 'Error de subscripció: ' + err.message;
          refresh(true);
        });
        refresh(true);
      });
      rt.client.on('reconnect', function () {
        rt.mqttStatus = 'Reconectant a MQTT...'; refresh(true);
      });
      rt.client.on('close', function () {
        rt.publish = false;
        rt.mqttStatus = 'MQTT desconnectat'; refresh(true);
      });
      rt.client.on('error', function (e) {
        rt.mqttStatus = 'Error MQTT: ' + e.message; refresh(true);
      });
      rt.client.on('message', function (topic, body) {
        const parts = topic.split('/');
        const slug = parts[parts.length - 2];
        const i = slugs.indexOf(slug);
        if (i < 0) return;
        const line = body.toString();
        const previous = rt.remote[i][rt.remote[i].length - 1];
        const p = packet(line, previous);
        if (!p) return;
        rt.remote[i].push(p);
        if (rt.remote[i].length > 5000) rt.remote[i].shift();
        if (state.page === 'live' && state.liveCenter === i) refresh(false);
      });
    } catch (e) { rt.mqttStatus = 'No es pot iniciar MQTT: ' + e.message; refresh(true); }
    refresh(true);
  }
  function mqttDisconnect() {
    rt.publish = false;
    if (rt.client) rt.client.end(true);
    rt.client = null;
    rt.username = ''; rt.password = '';
    rt.mqttStatus = 'MQTT desconnectat';
    refresh(true);
  }
  function brokerPanel() {
    return '<section class="panel"><h3>☁ MQTT real (WSS)</h3>' +
      '<p>Per enviar o veure vols entre ordinadors cal un broker MQTT amb WebSockets segurs, configurat per l’equip. Cap servidor s’activa automàticament.</p>' +
      '<div class="toolbar"><label>Broker WSS <input id="mqtt-broker" type="url" size="38" autocomplete="off" placeholder="wss://broker.exemple.cat:port/mqtt" value="' + esc(rt.broker) + '"></label>' +
      '<label>Tema base <input id="mqtt-base" type="text" size="22" value="' + esc(rt.base) + '"></label></div>' +
      '<div class="toolbar"><label>Usuari (opcional) <input id="mqtt-user" autocomplete="off" value="' + esc(rt.username) + '" size="16"></label>' +
      '<label>Contrasenya (opcional) <input id="mqtt-password" type="password" autocomplete="new-password" size="18"></label>' +
      btn('Connectar MQTT', 'mqtt-real-connect', 'primary') +
      btn('Desconnectar MQTT', 'mqtt-real-disconnect') +
      badge(rt.mqttStatus, !!(rt.client && rt.client.connected)) + '</div>' +
      '<p class="label">Temes: ' + esc(rt.base) + '/vallbona/telemetry i ' + esc(rt.base) + '/escola-pia/telemetry. No publiqueu dades personals ni credencials.</p></section>';
  }
  function realDashboard() {
    if (!rt.serial.length) return '<section class="panel"><h3>En espera de telemetria real</h3>' +
      '<p>Connecta l’ESP32 i inicia l’enregistrament. Envia una línia JSON per lectura amb «temp» i «p», més «h», «t», «lat», «lon» opcionals.</p>' +
      '<p class="label">Exemple: {"t":0,"temp":23.1,"p":1012.4,"h":83.2,"lat":41.58,"lon":1.62}</p></section>';
    return dashboard(rt.serial);
  }
  control = function () {
    const demo = rt.mode === 'demo';
    const status = demo ? (state.connected ? 'Simulació connectada' : 'Sense simulació') : rt.serialStatus;
    const connection = '<section class="panel"><h3>⎓ Estació terrestre · USB</h3>' +
       '<div class="toolbar">' + centerSelect() +
       '<label>Velocitat <select id="serial-baud"><option value="115200"' + (rt.baud === 115200 ? ' selected' : '') + '>115200</option><option value="9600"' + (rt.baud === 9600 ? ' selected' : '') + '>9600</option></select></label>' +
       btn('Connectar ESP32 (USB real)', 'serial-real-connect', 'primary', !!rt.port) +
       btn('Desconnectar USB', 'serial-real-disconnect', '', !rt.port) +
       btn('Mode demostració', 'serial-demo') + '</div>' +
       '<p class="label">' + esc(status) + '</p></section>';
    const running = demo ? state.running : rt.recording;
    const hasPort = demo ? state.connected : !!rt.port;
    const tools = '<div class="toolbar">' +
       (demo ? btn(state.connected ? 'Desconnectar simulació' : 'Simular connexió USB', 'connect') : '') +
       btn(demo ? '▶ Iniciar missió simulada' : '▶ Iniciar enregistrament real', 'start', 'primary', !hasPort || running) +
       btn('■ Aturar', 'stop', 'danger', !running) +
       btn(rt.publish ? 'Aturar emissió MQTT' : 'Publicar telemetria per MQTT', 'broadcast', '', demo || !rt.port || !rt.client || !rt.client.connected) +
       btn('↓ Exportar CSV', 'export', '', demo ? state.t === 0 : rt.serial.length === 0) +
       '<span class="spacer"></span>' + badge(demo ? 'DEMO' : 'DADES REALS', !demo) +
       '<b>' + (demo ? clock(state.t) : rt.serial.length + ' lectures') + '</b></div>';
    const body = demo ? dashboard(data(state.t, state.center)) : realDashboard();
    return layout(heading('Centre de control', demo ? 'Simulació educativa · sense dispositiu real' : 'ESP32 · telemetria rebuda via USB', badge(demo ? 'Simulació' : 'Web Serial real', !demo)) +
      connection + tools + body +
      (demo ? '<div class="note">Les dades, el dispositiu i l’emissió en aquest mode són simulats.</div>' :
       '<div class="note">Lectura USB real. Si no arriba altitud, s’estima des de la pressió amb atmosfera estàndard (no calibrada). El registre queda en aquesta sessió i es desa localment quan s’atura.</div>') +
      brokerPanel());
  };
  map = function (p) {
    if (!isRealSample(p)) return originalMap(p);
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) {
      return '<section class="panel"><h3>⌖ Posició GPS</h3><p class="label">No s’han rebut coordenades GPS en aquesta lectura.</p></section>';
    }
    return '<section class="panel"><h3>⌖ Coordenades GPS rebudes</h3><p>Latitud: <b>' +
      p.lat.toFixed(6) + '°</b> · Longitud: <b>' + p.lon.toFixed(6) +
      '°</b></p><p class="label">Valors rebuts de la placa; no hi ha mapa geogràfic calibrat.</p></section>';
  };
  live = function () {
    const i = state.liveCenter;
    const d = rt.remote[i];
    const actual = d.length > 0;
    const summary = '<section class="panel"><h3>Seguiment remot</h3>' +
       '<div class="toolbar"><b>' + esc(centers[i]) + '</b><span class="spacer"></span>' +
       badge(actual ? 'TELEMETRIA REMOTA REAL' : 'Demostració simulada', actual) + '</div>' +
       '<div class="toolbar">' + centers.map((name, j) =>
         btn(name, 'remote-center-' + j, i === j ? 'primary' : '')).join('') + '</div>' +
       '<p class="label">' + (actual ? d.length + ' paquets rebuts del broker.' :
        'Sense paquets reals per a aquest centre. Es mostren dades simulades, identificades com a demostració.') +
       '</p></section>';
    return layout(heading('Missions en directe', 'Subscripció MQTT en temps real o demostració', badge(actual ? 'MQTT real' : 'DEMO', actual)) +
       summary + (actual ? dashboard(d) : dashboard(data(state.liveT, i))) +
       brokerPanel());
  };
  function dbOpen() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) { reject(new Error('IndexedDB no disponible')); return; }
      const req = indexedDB.open('cansat-mission-control', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('missions', { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function archiveLoad() {
    try {
      const db = await dbOpen();
      const list = await new Promise((resolve, reject) => {
        const rq = db.transaction('missions', 'readonly').objectStore('missions').getAll();
        rq.onsuccess = () => resolve(rq.result); rq.onerror = () => reject(rq.error);
      });
      db.close();
      rt.archive = list.sort((a,b) => b.created - a.created);
    } catch (e) { /* private browsing can disable local storage */ }
  }
  async function archiveSave() {
    if (!rt.serial.length) return;
    const obj = {
      id: Date.now() + '-' + Math.random().toString(16).slice(2,7),
      created: Date.now(), center: centers[state.center],
      samples: rt.serial.slice(), count: rt.serial.length
    };
    try {
      const db = await dbOpen();
      await new Promise((resolve,reject) => {
        const tx = db.transaction('missions','readwrite');
        tx.objectStore('missions').put(obj);
        tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
      });
      db.close();
      await archiveLoad();
      rt.serialStatus = 'Missió desada localment a l’històric del navegador';
    } catch (e) { rt.serialStatus = 'No s’ha pogut desar la sessió: ' + e.message; }
    refresh(true);
  }
  history = function () {
    const links = rt.archive.slice(0, 20).map((x,i) =>
       '<button class="btn" data-act="archive-open-' + i + '">' +
       esc(new Date(x.created).toLocaleString('ca-ES')) + ' · ' + esc(x.center) +
       ' · ' + x.count + ' mesures</button>').join(' ');
    const archivePanel = '<section class="panel"><h3>Arxiu real d’aquest navegador</h3>' +
      '<p class="label">Les missions reals guardades amb IndexedDB només són accessibles en aquest navegador. No s’envien a GitHub.</p>' +
      '<div class="toolbar">' + (links || 'Encara no hi ha vols reals desats.') + '</div></section>';
    if (rt.loaded) {
      return layout(heading('Històric de missions', 'Arxiu local de telemetria real') +
          archivePanel + '<section class="panel"><div class="toolbar">' +
          btn('Tornar a la demostració', 'archive-close') +
          btn('↓ Exportar missió', 'archive-export') +
          '</div></section>' + dashboard(rt.loaded.samples));
    }
    return originalHistory().replace('<main class="content">', '<main class="content">' + archivePanel);
  };
  function saveRealCsv(samples, name) {
    if (!samples.length) return;
    const csv = ['temps,altitud,pressio,temperatura,velocitat,latitud,longitud']
       .concat(samples.map(s => [s.t,s.h,s.p,s.temp,s.v,
          Number.isFinite(s.lat) ? s.lat : '', Number.isFinite(s.lon) ? s.lon : ''
       ].join(','))).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type:'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url; anchor.download = name; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  }
  function click(e) {
    const b = e.target.closest('button[data-act]');
    if (!b || b.disabled) return;
    const act = b.dataset.act;
    let handled = true;
    if (act === 'serial-real-connect') { serialConnect(); }
    else if (act === 'serial-real-disconnect') { serialDisconnect(); }
    else if (act === 'serial-demo') {
      if (rt.port) serialDisconnect();
      rt.mode = 'demo'; rt.recording = false; rt.publish = false;
      state.connected = false; state.running = false; refresh(true);
    }
    else if (act === 'mqtt-real-connect') { mqttConnect(); }
    else if (act === 'mqtt-real-disconnect') { mqttDisconnect(); }
    else if (act.startsWith('remote-center-')) {
      state.liveCenter = Number(act.split('-').pop()); refresh(true);
    }
    else if (act === 'broadcast') {
      if (rt.mode === 'real' && rt.client && rt.client.connected) {
        rt.publish = !rt.publish; rt.mqttStatus = rt.publish ? 'Emissió en curs' : 'Emissió aturada';
        refresh(true);
      } else {
        rt.mqttStatus = 'Connecta MQTT i l’ESP32 real abans de publicar.';
        refresh(true);
      }
    }
    else if (act === 'start' && rt.mode === 'real') {
      if (!rt.port) { warn('Connecta primer l’ESP32 real.'); }
      else {
        rt.serial = []; rt.recording = true; rt.firstPacket = Date.now();
        rt.serialStatus = 'Missió iniciada. Esperant línies sèrie...'; refresh(true);
      }
    }
    else if (act === 'stop' && rt.mode === 'real') {
      rt.recording = false; rt.publish = false;
      archiveSave(); refresh(true);
    }
    else if (act === 'export' && rt.mode === 'real') {
      saveRealCsv(rt.serial, 'cansat-telemetria-real.csv');
    }
    else if (act === 'archive-close') { rt.loaded = null; refresh(true); }
    else if (act === 'archive-export') {
      if (rt.loaded) saveRealCsv(rt.loaded.samples, 'cansat-historic-real.csv');
    }
    else if (act.startsWith('archive-open-')) {
      rt.loaded = rt.archive[Number(act.split('-').pop())] || null; refresh(true);
    } else { handled = false; }
    if (handled) { e.preventDefault(); e.stopImmediatePropagation(); }
  }
  // Capture before the original demo handler; all its remaining actions stay usable.
  document.addEventListener('click', click, true);
  document.addEventListener('input', function (e) {
    if (e.target.id === 'mqtt-broker') rt.broker = e.target.value;
    if (e.target.id === 'mqtt-base') rt.base = e.target.value;
    if (e.target.id === 'mqtt-user') rt.username = e.target.value;
  }, true);
  document.addEventListener('change', function (e) {
    if (e.target.id === 'serial-baud') rt.baud = Number(e.target.value) || 115200;
  }, true);
  archiveLoad().then(() => { if (state.page === 'history') refresh(true); });
  refresh(true);
})();