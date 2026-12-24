/* CleanFrame Lite: an LG webOS home screen that is set up from a GitHub repo.
 * The TV reads config.json and custom.css from the repo below, keeps the last
 * good copy, and works from that copy when it is offline. */
(function () {
  'use strict';

  var REPO = 'deepkghosh05/CleanFrame-webos-improved';
  var BRANCH = 'main';
  var RAW = 'https://raw.githubusercontent.com/' + REPO + '/' + BRANCH + '/';
  var SYNC_MS = 60 * 1000;
  var TILES_IN_VIEW = 1696;
  var COLUMNS = 6;

  // App ids to try when the TV will not give us its app list.
  var KNOWN = {
    netflix: ['netflix'], hulu: ['hulu'], youtube: ['youtube.leanback.v4'],
    disneyplus: ['com.disney.disneyplus-prod', 'com.disney.disneyplus'],
    primevideo: ['amazon', 'com.amazon.amazonvideo.lite'],
    hbomax: ['com.wbd.stream'], appletv: ['com.apple.appletv'],
    applemusic: ['com.apple.applemusic'], spotify: ['spotify-beehive'],
    homebrewchannel: ['org.webosbrew.hbchannel'],
    webbrowser: ['com.webos.app.browser', 'com.webos.app.enactbrowser']
  };
  var ALIAS = { max: 'hbomax', amazonprimevideo: 'primevideo', appletvplus: 'appletv' };
  var ICONS = ['netflix', 'hulu', 'youtube', 'youtubetv', 'youtubemusic', 'disneyplus', 'primevideo', 'appletv',
    'applemusic', 'hbomax', 'paramountplus', 'spotify', 'tubi', 'twitch', 'crunchyroll', 'stremio', 'plex',
    'jellyfin', 'emby', 'fubo', 'starz', 'playstation', 'xbox', 'nintendo_switch', 'steam'];
  var BUTTONS = {
    inputs: ['Inputs', 'device-hdmi', openInputs],
    screensaver: ['Screensaver', 'art', function () { setIdle(true); }],
    apps: ['All apps', 'apps', openAll],
    settings: ['Settings', 'settings', function () { launch(['com.palm.app.settings'], 'Settings'); }],
    home: ['LG Home', 'home', function () { launch(['com.webos.app.home'], 'LG Home'); }]
  };

  var config = null, configText = '', badText = '', installed = [], tiles = [], buttons = [], inputs = [];
  var LG_HOME = { id: 'com.webos.app.home', name: 'LG Home', icon: '' };
  var grid = [LG_HOME]; // All apps: LG's own home screen first, then everything installed
  var zone = 'dock', dockAt = 0, buttonAt = 0, gridAt = 0, inputAt = 0, idle = false, idleSince = 0;
  var idleTimer, syncTimer, clockTimer, toastTimer, wallTimer, wallAt = 0, wallShown = '', weatherAt = 0;

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  }
  function clamp(n, max) { return Math.max(0, Math.min(n, max)); }
  function key(name) {
    var k = String(name).toLowerCase().replace(/\+/g, 'plus').replace(/[^a-z0-9]/g, '');
    return ALIAS[k] || k;
  }
  function load(name) { try { return localStorage.getItem(name); } catch (e) { return null; } }
  function save(name, value) { try { localStorage.setItem(name, value); } catch (e) { /* storage is optional */ } }
  function toast(text) {
    $('toast').textContent = text;
    $('toast').className = 'on';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { $('toast').className = ''; }, 4000);
  }

  // ---------------------------------------------------------------- webOS
  function luna(uri, params, done) {
    var settled = false, bridge;
    var timer = setTimeout(function () { finish({ errorText: 'No answer from the TV' }); }, 8000);
    function finish(res) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      done(res);
    }
    try {
      bridge = new window.PalmServiceBridge();
      bridge.onservicecallback = function (msg) {
        try { finish(JSON.parse(msg)); } catch (e) { finish({ errorText: 'Unreadable answer from the TV' }); }
      };
      bridge.call('luna://' + uri, JSON.stringify(params));
    } catch (e) { finish({ errorText: 'This is not an LG TV' }); }
  }

  /* The same call through Homebrew Channel, which has root. Used only when webOS
   * refuses the direct call. Parameters are limited to plain app ids. */
  function lunaAsRoot(uri, params, done) {
    luna('org.webosbrew.hbchannel.service/exec',
      { command: "luna-send -n 1 'luna://" + uri + "' '" + JSON.stringify(params) + "'" },
      function (res) {
        try { done(JSON.parse(res.stdoutString)); } catch (e) { done({ errorText: res.errorText || 'Refused by the TV' }); }
      });
  }

  function launch(ids, name) {
    ids = ids.filter(function (id) { return /^[\w.\-]+$/.test(id); });
    if (!ids.length) { toast(name + ' is not installed on this TV'); return; }
    (function attempt(i) {
      var last = i >= ids.length;
      (last ? lunaAsRoot : luna)('com.webos.applicationManager/launch', { id: ids[last ? 0 : i] }, function (res) {
        if (res.returnValue === true) return;
        if (last) toast('Could not open ' + name + '. Is it installed?');
        else attempt(i + 1);
      });
    })(0);
  }

  function readInstalled() {
    function use(res) {
      if (!res || !Array.isArray(res.apps) || !res.apps.length) return false;
      installed = res.apps.filter(function (a) { return a && a.id && a.title && a.visible !== false; })
        .map(function (a) {
          var icon = a.largeIcon || a.icon || '';
          if (icon && !/^(\/|https?:|file:)/.test(icon)) icon = (a.folderPath || '') + '/' + icon;
          return { id: a.id, name: a.title, icon: icon.charAt(0) === '/' ? 'file://' + icon : icon };
        })
        .sort(function (a, b) { return a.name.localeCompare(b.name, 'en'); });
      grid = [LG_HOME].concat(installed.filter(function (a) { return a.id !== LG_HOME.id; }));
      drawDock();
      if (zone === 'all') drawAll();
      return true;
    }
    luna('com.webos.applicationManager/listApps', {}, function (res) {
      if (!use(res)) lunaAsRoot('com.webos.applicationManager/listApps', {}, use);
    });
  }

  // ---------------------------------------------------------------- tiles
  /* An entry in "apps" is a name, or { "app": name, "name": label, "icon": icon, "id": webOS id }. */
  function toTile(entry) {
    var o = typeof entry === 'string' ? { app: entry } : entry;
    var wanted = String(o.app || o.name || o.id), k = key(wanted), hdmi = /^hdmi([1-4])$/.exec(k);
    var ids = KNOWN[k] || [], found = null;
    function pick(test) { if (!found) found = installed.filter(test)[0] || null; }
    if (o.id) ids = [String(o.id)];
    else if (hdmi) ids = ['com.webos.app.hdmi' + hdmi[1]];
    pick(function (a) { return o.id ? a.id === o.id : key(a.name) === k; });
    pick(function (a) { return ids.indexOf(a.id) >= 0; });
    if (!o.id && !hdmi && k.length > 3) pick(function (a) { return key(a.name).indexOf(k) === 0; });
    if (found) ids = [found.id];
    return {
      name: String(o.name || wanted), ids: ids,
      icon: o.icon ? String(o.icon) : k === 'nintendoswitch' ? 'nintendo_switch' : ICONS.indexOf(k) >= 0 ? k : hdmi ? 'device-hdmi' : '',
      own: found ? found.icon : ''
    };
  }

  function art(tile) {
    var box = el('div', 'art'), img = el('img');
    var words = tile.name.split(/\s+/), letters = words.length > 1 ? words[0].charAt(0) + words[1].charAt(0) : tile.name.slice(0, 2);
    var tries = [];
    if (tile.icon) {
      if (/^https:/.test(tile.icon)) tries.push([tile.icon, 'full']);
      else if (tile.icon.indexOf('.') > 0) tries.push([RAW + encodeURI(tile.icon), 'full']);
      else tries.push(['icons/' + encodeURIComponent(tile.icon) + '.svg', 'mono']);
    }
    if (tile.own) tries.push([tile.own, 'full']);
    function next() {
      var t = tries.shift();
      if (!t) { box.textContent = ''; box.appendChild(el('span', 'letters', letters)); return; }
      img.className = t[1];
      img.src = t[0];
    }
    img.onerror = next;
    box.appendChild(img);
    next();
    return box;
  }

  function tileNode(tile, onFocus, onOk) {
    var node = el('div', 'tile');
    node.appendChild(art(tile));
    node.appendChild(el('div', 'name', tile.name));
    node.onmouseenter = onFocus;
    node.onclick = onOk;
    return node;
  }

  function drawDock() {
    var track = $('track');
    tiles = config.apps.map(toTile);
    while (track.children.length > 1) track.removeChild(track.lastChild);
    tiles.forEach(function (tile, i) {
      track.appendChild(tileNode(tile, function () { zone = 'dock'; dockAt = i; focus(true); }, press));
    });
    dockAt = clamp(dockAt, tiles.length - 1);
    focus();
  }

  function drawButtons() {
    var box = $('buttons');
    box.textContent = '';
    buttons = config.buttons;
    buttons.forEach(function (id, i) {
      var node = el('div'), img = el('img', 'mono');
      img.src = 'icons/' + BUTTONS[id][1] + '.svg';
      node.appendChild(img);
      node.appendChild(el('span', '', BUTTONS[id][0]));
      node.onmouseenter = function () { zone = 'buttons'; buttonAt = i; focus(); };
      node.onclick = press;
      box.appendChild(node);
    });
    buttonAt = clamp(buttonAt, buttons.length - 1);
  }

  function drawAll() {
    var box = $('grid');
    box.textContent = '';
    grid.forEach(function (a, i) {
      box.appendChild(tileNode(toTile({ app: a.name, id: a.id, icon: a === LG_HOME ? 'home' : '' }),
        function () { gridAt = i; focus(true); }, press));
    });
    gridAt = clamp(gridAt, grid.length - 1);
    focus();
  }

  function openAll() {
    zone = 'all';
    gridAt = 0;
    document.body.classList.add('show-all');
    drawAll();
    if (!installed.length) readInstalled();
  }
  function closeAll() {
    zone = buttons.length ? 'buttons' : 'dock';
    document.body.classList.remove('show-all');
    focus();
  }

  /* The TV's HDMI ports. A port that has a tile in the dock keeps that name and icon. */
  function openInputs() {
    zone = 'inputs';
    inputAt = 0;
    document.body.classList.add('show-inputs');
    drawInputs({});
    function use(res) {
      if (!res || !Array.isArray(res.devices) || !res.devices.length) return false;
      var state = {};
      res.devices.forEach(function (d) {
        var m = /^HDMI_?([1-4])$/i.exec(d && d.id);
        if (m) state[m[1]] = d.connected === true ? 'Connected' : 'Nothing connected';
      });
      if (zone === 'inputs') drawInputs(state);
      return true;
    }
    luna('com.webos.service.eim/getAllInputStatus', {}, function (res) {
      if (!use(res)) lunaAsRoot('com.webos.service.eim/getAllInputStatus', {}, use);
    });
  }

  function drawInputs(state) {
    var box = $('inputs'), known = Object.keys(state).length > 0;
    box.textContent = '';
    inputs = ['1', '2', '3', '4'].filter(function (n) { return !known || state[n]; }).map(function (n) {
      var port = 'HDMI ' + n, id = 'com.webos.app.hdmi' + n;
      var tile = tiles.filter(function (t) { return t.ids[0] === id; })[0] || toTile(port);
      return { ids: [id], name: tile.name, icon: tile.icon, own: '', note: tile.name === port ? state[n] || '' : state[n] ? port + ' · ' + state[n] : port };
    });
    inputs.forEach(function (input, i) {
      var row = el('div');
      row.appendChild(art(input).firstChild);
      row.appendChild(el('span', '', input.name));
      row.appendChild(el('small', '', input.note));
      row.onmouseenter = function () { inputAt = i; focus(); };
      row.onclick = press;
      box.appendChild(row);
    });
    inputAt = clamp(inputAt, inputs.length - 1);
    focus();
  }

  function closeInputs() {
    zone = buttons.length ? 'buttons' : 'dock';
    document.body.classList.remove('show-inputs');
    focus();
  }

  // ---------------------------------------------------------------- focus and keys
  function mark(box, at) {
    for (var i = 0; i < box.children.length; i++) box.children[i].classList.toggle('on', i === at);
  }

  /* byPointer: the pointer chose this tile, so do not scroll it from under the pointer. */
  function focus(byPointer) {
    var track = $('track'), first = track.children[1], width, scroll, row, box;
    mark($('buttons'), zone === 'buttons' ? buttonAt : -1);
    mark($('inputs'), zone === 'inputs' ? inputAt : -1);
    track.className = zone === 'dock' && tiles.length ? '' : 'off';
    if (first && zone !== 'all') {
      width = first.offsetWidth;
      $('focus').style.width = width + 'px';
      $('focus').style.transform = 'translateX(' + dockAt * width + 'px)';
      if (!byPointer) {
        scroll = track.scroll || 0;
        scroll = Math.min(scroll, dockAt * width);
        scroll = Math.max(scroll, (dockAt + 1) * width - TILES_IN_VIEW, 0);
        scroll = Math.min(scroll, Math.max(0, tiles.length * width - TILES_IN_VIEW)); // the list may have got shorter
        track.scroll = scroll;
        track.style.transform = 'translateX(' + -scroll + 'px)';
      }
    }
    if (zone === 'all') {
      box = $('grid');
      mark(box, gridAt);
      if (!byPointer) {
        row = Math.floor(gridAt / COLUMNS);
        box.row = Math.max(Math.min(box.row || 0, row), row - 3);
        box.style.transform = 'translateY(' + -box.row * 200 + 'px)';
      }
      $('hint').textContent = grid[gridAt] === LG_HOME ? 'The original LG home screen'
        : 'To put this on the home screen, add "' + grid[gridAt].name + '" to config.json';
    }
  }

  function press() {
    if (zone === 'dock' && tiles[dockAt]) launch(tiles[dockAt].ids, tiles[dockAt].name);
    else if (zone === 'buttons' && buttons[buttonAt]) BUTTONS[buttons[buttonAt]][2]();
    else if (zone === 'inputs' && inputs[inputAt]) { launch(inputs[inputAt].ids, inputs[inputAt].name); closeInputs(); }
    else if (zone === 'all' && grid[gridAt]) launch([grid[gridAt].id], grid[gridAt].name);
  }

  function move(dx, dy) {
    var target;
    if (zone === 'dock') {
      if (dy < 0 && buttons.length) zone = 'buttons';
      dockAt = clamp(dockAt + dx, tiles.length - 1);
    } else if (zone === 'buttons') {
      if (dy > 0) zone = 'dock';
      buttonAt = clamp(buttonAt + dx, buttons.length - 1);
    } else if (zone === 'inputs') {
      if (dx || inputAt + dy < 0) { closeInputs(); return; }
      inputAt = clamp(inputAt + dy, inputs.length - 1);
    } else {
      target = gridAt + dx + dy * COLUMNS;
      if (dy > 0 && target >= grid.length && Math.floor(gridAt / COLUMNS) < Math.floor((grid.length - 1) / COLUMNS)) target = grid.length - 1;
      if (target >= 0 && target < grid.length) gridAt = target;
    }
    focus();
  }

  document.addEventListener('keydown', function (e) {
    var code = e.keyCode;
    if (code === 461 || code === 27 || code === 8 || (code >= 37 && code <= 40) || code === 13) e.preventDefault();
    if (awake()) return;
    if (code === 37) move(-1, 0);
    else if (code === 39) move(1, 0);
    else if (code === 38) move(0, -1);
    else if (code === 40) move(0, 1);
    else if (code === 13 && !e.repeat) press();
    else if ((code === 461 || code === 27 || code === 8) && zone === 'all') closeAll();
    else if ((code === 461 || code === 27 || code === 8) && zone === 'inputs') closeInputs();
  });
  // The Home button while CleanFrame is already open: go back to the dock.
  document.addEventListener('webOSRelaunch', function () {
    if (zone === 'all') closeAll();
    if (zone === 'inputs') closeInputs();
    zone = 'dock';
    dockAt = 0;
    setIdle(false);
    focus();
  });
  document.addEventListener('mousemove', awake);
  document.addEventListener('click', function (e) { if (awake()) e.stopPropagation(); }, true);
  document.addEventListener('wheel', function (e) {
    if (awake()) return;
    var step = e.deltaY > 0 ? 1 : -1;
    if (zone === 'all' || zone === 'inputs') move(0, step); else if (zone === 'dock') move(step, 0);
  });

  // ---------------------------------------------------------------- idle screen
  function setIdle(on) {
    idle = on;
    idleSince = Date.now();
    document.body.classList.toggle('is-idle', on);
    clearTimeout(idleTimer);
    if (on) tick();
    else if (config.idleMinutes) idleTimer = setTimeout(function () { setIdle(true); }, config.idleMinutes * 60000);
  }
  /* Returns true when this key or pointer move only woke the screen. */
  function awake() {
    var was = idle;
    if (was && Date.now() - idleSince < 500) return true; // the pointer still settling after "Screensaver"
    setIdle(false);
    return was;
  }

  // ---------------------------------------------------------------- clock, wallpaper, weather
  function tick() {
    var now = new Date(), h = now.getHours(), m = ('0' + now.getMinutes()).slice(-2);
    var text = config.clock24h ? ('0' + h).slice(-2) + ':' + m : (h % 12 || 12) + ':' + m;
    $('clock').textContent = text;
    $('idleClock').textContent = text;
    if (idle) $('idleClock').style.transform = 'translate(' + Math.round(Math.random() * 1500 + 40) + 'px,' + Math.round(Math.random() * 850 + 40) + 'px)';
    clearTimeout(clockTimer);
    clockTimer = setTimeout(tick, 60000 - now.getSeconds() * 1000 - now.getMilliseconds() + 20);
    if (config.weather && Date.now() - weatherAt > 30 * 60000) readWeather();
  }

  function showWall(path, fallback) {
    var img = new Image(), src = fallback ? 'wallpaper.jpg' : /^https:/.test(path) ? path : RAW + encodeURI(path);
    img.onload = function () {
      var g = $('glass').getContext('2d'), s = Math.max(240 / img.width, 135 / img.height);
      wallShown = path;
      $('wall').style.backgroundImage = 'url("' + src + '")';
      g.filter = 'blur(7px)';
      // Drawn slightly oversized so the blur has no dark edge.
      g.drawImage(img, (240 - img.width * s) / 2 - 12, (135 - img.height * s) / 2 - 7, img.width * s + 24, img.height * s + 14);
    };
    img.onerror = function () {
      if (fallback) return;
      if (!wallShown) showWall(path, true);
      else toast('Could not load ' + path);
    };
    img.src = src;
  }
  function startWalls() {
    var list = config.wallpaper;
    clearInterval(wallTimer);
    wallAt = wallAt % list.length;
    if (list[wallAt] !== wallShown) showWall(list[wallAt]);
    if (list.length > 1 && config.wallpaperMinutes) {
      wallTimer = setInterval(function () { wallAt = (wallAt + 1) % list.length; showWall(list[wallAt]); }, config.wallpaperMinutes * 60000);
    }
  }

  function readWeather() {
    var w = config.weather;
    weatherAt = Date.now();
    fetch('https://api.open-meteo.com/v1/forecast?latitude=' + w.latitude + '&longitude=' + w.longitude +
      '&current=temperature_2m,weather_code&temperature_unit=' + (w.celsius ? 'celsius' : 'fahrenheit'))
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var c = d.current.weather_code;
        var sky = c === 0 ? 'Clear' : c < 3 ? 'Partly cloudy' : c === 3 ? 'Cloudy' : c < 50 ? 'Fog' :
          c < 70 || (c >= 80 && c < 83) ? 'Rain' : c < 80 || c < 90 ? 'Snow' : 'Storms';
        if (config.weather) $('weather').textContent = Math.round(d.current.temperature_2m) + '° ' + sky;
      })
      .catch(function () { weatherAt = Date.now() - 25 * 60000; });
  }

  // ---------------------------------------------------------------- config from GitHub
  function minutes(value, fallback) { return typeof value === 'number' && value >= 0 && value <= 1440 ? value : fallback; }

  function parse(text) {
    var c = JSON.parse(text), w = c.weather;
    if (!c || !Array.isArray(c.apps)) throw new Error('"apps" is missing');
    var walls = (Array.isArray(c.wallpaper) ? c.wallpaper : [c.wallpaper]).filter(function (p) { return p && typeof p === 'string'; });
    return {
      apps: c.apps.filter(function (a) { return a && (typeof a === 'string' || a.app || a.name || a.id); }),
      wallpaper: walls.length ? walls : ['wallpapers/misty.jpg'],
      wallpaperMinutes: minutes(c.wallpaperMinutes, 0),
      idleMinutes: minutes(c.idleMinutes, 10),
      clock24h: c.clock24h === true,
      showLabels: c.showLabels !== false,
      buttons: (Array.isArray(c.buttons) ? c.buttons : ['inputs', 'apps', 'settings', 'screensaver'])
        .filter(function (b) { return Object.prototype.hasOwnProperty.call(BUTTONS, b); }),
      weather: w && typeof w.latitude === 'number' && typeof w.longitude === 'number' ? w : null
    };
  }

  function apply(text) {
    config = parse(text);
    configText = text;
    document.body.classList.toggle('no-labels', !config.showLabels);
    if (!config.weather) $('weather').textContent = '';
    weatherAt = 0;
    if (zone === 'buttons' && !config.buttons.length) zone = 'dock';
    drawButtons();
    if (zone === 'inputs') closeInputs();
    drawDock();
    startWalls();
    tick();
    if (!idle) setIdle(false);
  }

  function read(file) {
    return fetch(RAW + file + '?t=' + Date.now(), { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    });
  }

  function sync() {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(sync, SYNC_MS);
    read('config.json').then(function (text) {
      if (text === configText || text === badText) return;
      try { parse(text); } catch (e) {
        badText = text;
        toast('config.json has a mistake, keeping the last version: ' + e.message.slice(0, 60));
        return;
      }
      apply(text);
      save('config', text);
      toast('Updated from GitHub');
    }).catch(function () { /* offline: keep the last good copy */ });
    read('custom.css').then(function (css) {
      if (css === $('custom').textContent) return;
      $('custom').textContent = css;
      save('css', css);
      focus();
    }).catch(function () {});
  }

  document.addEventListener('visibilitychange', function () {
    clearTimeout(syncTimer);
    clearTimeout(clockTimer);
    clearTimeout(idleTimer);
    clearInterval(wallTimer);
    if (document.hidden) return; // nothing runs while another app is in front
    setIdle(false);
    tick();
    startWalls();
    sync();
    readInstalled();
  });

  // ---------------------------------------------------------------- start
  function start(packaged) {
    $('custom').textContent = load('css') || '';
    try { apply(load('config') || packaged); } catch (e) { apply(packaged); }
    readInstalled();
    sync();
  }
  start(window.PACKAGED_CONFIG || '{"apps":[]}');
})();
