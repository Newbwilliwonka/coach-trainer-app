// Saved drills on the Workouts page. Master Trainer tier.
// No network and no live database.
// node tests/drills-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const M = require('../model.js');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const OUT = process.env.SPEED_SHOTS || '/opt/cursor/artifacts';
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

function profile(membership, extra) {
  return Object.assign({
    id: 'allow-test',
    email: 'coach@example.com',
    membership: membership,
    intended_plan: membership,
    display_name: 'Coach Lee',
    access_approved: true
  }, extra || {});
}

function drills() {
  return [
    {
      id: A,
      name: 'Pro agility',
      unit: 'imperial',
      sort_order: 0,
      created_at: '2026-12-01T00:00:00Z',
      data: { cones: [{ n: 1 }, { n: 2 }, { n: 3 }], segments: [] }
    },
    {
      id: B,
      name: 'Flying 10',
      unit: 'metric',
      sort_order: 1,
      created_at: '2026-12-02T00:00:00Z',
      data: { cones: [{ n: 1 }, { n: 2 }], segments: [] }
    }
  ];
}

async function openTier(browser, membership, rows, extra) {
  const page = await browser.newPage();
  const errors = [];
  const dialogs = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  page.__dialogs = dialogs;
  page.__acceptDelete = false;
  page.on('dialog', function (dialog) {
    dialogs.push(dialog.message());
    if (page.__acceptDelete) dialog.accept();
    else dialog.dismiss();
  });
  await page.setViewport({ width: 412, height: 1180, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await require('./allow.js').stubAuth(page, {
    profile: profile(membership, extra),
    session: { user: { id: 'allow-test', email: (extra && extra.email) || 'coach@example.com' } }
  });
  if (rows) {
    await page.evaluateOnNewDocument(function (list, failOnce, inviteCode) {
      var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
      if (!desc || !desc.set) return;
      var prev = desc.set;
      Object.defineProperty(window, 'WBAuth', {
        configurable: true,
        enumerable: true,
        get: desc.get,
        set: function (value) {
          prev(value);
          if (!value) return;
          var loads = 0;
          var source = JSON.parse(JSON.stringify(list));
          value.drills = function () {
            loads += 1;
            window.__drillLoads = loads;
            if (failOnce && loads === 1) return Promise.reject(new Error('offline'));
            var copy = JSON.parse(JSON.stringify(source));
            if (window.__holdAllDrillLoads) {
              return new Promise(function (resolve) {
                (window.__heldDrillLoads = window.__heldDrillLoads || []).push(function () { resolve(copy); });
              });
            }
            if (window.__holdNextDrillLoad) {
              window.__holdNextDrillLoad = false;
              return new Promise(function (resolve) {
                window.__releaseDrillLoad = function () { resolve(copy); };
              });
            }
            return Promise.resolve(copy);
          };
          value.reorderDrills = function (ids) {
            window.__drillOrders = window.__drillOrders || [];
            window.__drillOrders.push(ids.slice());
            function apply() {
              var byId = {};
              source.forEach(function (row) { byId[row.id] = row; });
              ids.forEach(function (id, index) { if (byId[id]) byId[id].sort_order = index; });
            }
            if (window.__holdDrillSave) {
              return new Promise(function (resolve, reject) {
                (window.__releaseDrillSave = window.__releaseDrillSave || []).push(function (fail) {
                  if (fail) reject(new Error('Could not save that order.'));
                  else { apply(); resolve(true); }
                });
              });
            }
            apply();
            return Promise.resolve(true);
          };
          if (inviteCode) {
            value.redeemInvite = function () {
              return Promise.resolve({ message: 'Invite applied.' });
            };
          }
          value.deleteDrill = function (id) {
            window.__drillDeleted = id;
            function apply() {
              source = source.filter(function (row) { return row.id !== id; });
            }
            if (window.__holdDrillDelete) {
              return new Promise(function (resolve, reject) {
                (window.__releaseDrillDelete = window.__releaseDrillDelete || []).push(function (fail) {
                  if (fail) reject(new Error('Could not delete that drill.'));
                  else { apply(); resolve(true); }
                });
              });
            }
            apply();
            return Promise.resolve(true);
          };
        }
      });
    }, rows, !!(extra && extra.failOnce), (extra && extra.invite) || '');
  }
  if (extra && extra.invite) {
    await page.evaluateOnNewDocument(function (code) {
      sessionStorage.setItem('wb.invite', code);
      sessionStorage.setItem('wb.inviteUser', 'allow-test');
    }, extra.invite);
  }
  const seeded = M.emptyData();
  const lift = M.newWorkout('Morning lift');
  lift.items = [M.normalizeExercise(M.newExercise({
    name: 'Press', sets: 1, weight: { unit: 'lb', value: 20 },
    mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 0 }
  }))];
  seeded.workouts.push(lift);
  if (extra && extra.twoWorkouts) {
    var second = M.newWorkout('Evening lift');
    second.items = lift.items.slice();
    seeded.workouts.push(second);
  }
  await page.evaluateOnNewDocument(function (key, raw) {
    localStorage.setItem(key, raw);
  }, M.STORAGE_KEY, JSON.stringify(seeded));
  await page.goto(URL + '#/workouts');
  await page.waitForFunction(function () {
    return document.getElementById('saved-workouts-label') || document.getElementById('access-wait') || document.getElementById('level-lock');
  });
  page.__errors = errors;
  return page;
}

async function openSavedDrills(page) {
  await page.goto(URL + '#/drills');
  await page.waitForSelector('#saved-drills-label');
}

function cardInfo(page) {
  return page.evaluate(function () {
    function buttons(card) {
      var nodes = card.querySelectorAll('.actions button');
      if (!nodes.length) nodes = card.querySelectorAll('button');
      return Array.prototype.map.call(nodes, function (el) {
        var cs = getComputedStyle(el);
        var r = el.getBoundingClientRect();
        return {
          text: (el.innerText || '').replace(/\s+/g, ' ').trim(),
          label: el.getAttribute('aria-label') || '',
          disabled: !!el.disabled,
          className: el.className,
          height: r.height,
          color: cs.color,
          background: cs.backgroundColor,
          weight: cs.fontWeight,
          fontSize: cs.fontSize,
          radius: cs.borderRadius
        };
      });
    }
    var rows = Array.prototype.slice.call(document.querySelectorAll('#saved-drills .drill-row'));
    var actions = rows[0] ? rows[0].querySelector('.drill-row-actions') : null;
    var workout = document.querySelector('#saved-workouts .saved-row');
    return {
      drillsHeading: (document.getElementById('saved-drills-label') || {}).textContent || '',
      empty: (document.getElementById('saved-drills-empty') || {}).textContent || '',
      savedLine: (document.getElementById('library-status') || {}).textContent || '',
      names: rows.map(function (row) { return row.querySelector('.name').textContent; }),
      sub: rows.map(function (row) { return row.querySelector('.drill-meta').textContent; }),
      drillButtons: rows.map(buttons),
      workoutButtons: workout ? buttons(workout) : [],
      overflow: actions ? actions.scrollWidth - actions.clientWidth : 0,
      rowOverflow: rows[0] ? rows[0].scrollWidth - rows[0].clientWidth : 0,
      duplicate: !!document.querySelector('#app button'),
      menu: !!document.querySelector('#saved-drills [aria-haspopup]')
    };
  });
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const browser = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  const free = await openTier(browser, 'free_client', null);
  await free.waitForSelector('#saved-workouts .saved-row .name');
  const freeInfo = await cardInfo(free);
  assert.strictEqual(freeInfo.drillsHeading, '');
  assert.strictEqual(freeInfo.names.length, 0);
  assert.strictEqual(freeInfo.savedLine, '');
  await free.screenshot({ path: path.join(OUT, 'workouts-free-client-412.png') });
  await free.close();

  const trainer = await openTier(browser, 'trainer', null);
  await trainer.waitForSelector('#speed-skills-open');
  const trainerInfo = await cardInfo(trainer);
  assert.strictEqual(trainerInfo.drillsHeading, '');
  assert.strictEqual(trainerInfo.names.length, 0);
  assert.strictEqual(await trainer.$('#saved-drills-label'), null);
  await trainer.screenshot({ path: path.join(OUT, 'workouts-trainer-412.png') });
  await trainer.close();

  const waiting = await openTier(browser, 'none', drills(), { intended_plan: 'master_trainer', full_access: false });
  await waiting.waitForFunction(function () { return location.hash.indexOf('#/subscriptions') === 0 && !document.getElementById('access-wait'); });
  assert.strictEqual(await waiting.$('#saved-drills-label'), null);
  assert.strictEqual(await waiting.$('#drill-setup'), null);
  await waiting.close();

  const otherMaster = await openTier(browser, 'master_trainer', drills());
  await otherMaster.goto(URL + '#/drills');
  await otherMaster.waitForSelector('#saved-drills-label');
  assert.strictEqual(await otherMaster.$eval('#saved-drills-label', function (el) { return el.textContent; }), 'Saved drills');
  assert.ok(await otherMaster.$('#saved-drills'));
  await otherMaster.goto(URL + '#/workouts');
  await otherMaster.waitForSelector('#speed-skills-open .speed-soon');
  assert.strictEqual(await otherMaster.$eval('#speed-skills-open .speed-soon', function (el) { return el.textContent; }), 'Beta');
  await otherMaster.close();

  const owner = { email: 'kinisiathletics@gmail.com' };
  const master = await openTier(browser, 'master_trainer', drills(), owner);
  await master.goto(URL + '#/drills');
  await master.waitForFunction(function () {
    return document.body.innerText.indexOf('Pro agility') !== -1 && document.body.innerText.indexOf('Flying 10') !== -1;
  });
  const info = await cardInfo(master);
  assert.strictEqual(info.drillsHeading, 'Saved drills');
  assert.strictEqual(info.empty, '');
  assert.deepStrictEqual(info.names, ['Pro agility', 'Flying 10']);
  assert.deepStrictEqual(info.sub, ['3 cones', '2 cones']);
  function controlName(button) { return button.label || button.text; }
  assert.deepStrictEqual(info.drillButtons[0].map(controlName), ['Move up', 'Move down', 'Edit', 'View', 'Run', 'Delete']);
  assert.strictEqual(info.drillButtons[0][0].disabled, true);
  assert.strictEqual(info.drillButtons[1][1].disabled, true);
  assert.strictEqual(info.drillButtons[0][2].background, 'rgb(37, 99, 235)');
  assert.strictEqual(info.drillButtons[0][5].color, 'rgb(17, 24, 39)');
  assert.ok(info.overflow <= 1, 'drill actions overflow');
  assert.ok(info.rowOverflow <= 1, 'drill row overflows');
  assert.strictEqual(info.menu, false);
  const labels = await master.$$eval('#saved-workouts button', function (nodes) { return nodes.map(function (el) { return el.textContent.trim(); }); });
  assert.ok(labels.indexOf('Duplicate') === -1);
  assert.ok(labels.indexOf('Rename') === -1);
  await master.screenshot({ path: path.join(OUT, 'workouts-master-drills-412.png') });
  await master.setViewport({ width: 390, height: 1200, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  const fit390 = await master.evaluate(function () {
    var row = document.querySelector('#saved-drills .drill-row');
    var actions = document.getElementById('home-actions');
    var tiles = document.getElementById('home-tiles');
    return {
      row: row ? row.scrollWidth - row.clientWidth : 0,
      actions: actions ? actions.scrollWidth - actions.clientWidth : 0,
      tiles: tiles ? tiles.scrollWidth - tiles.clientWidth : 0
    };
  });
  assert.ok(fit390.row <= 1, 'drill row overflows at 390');
  assert.ok(fit390.actions <= 1, 'action row overflows at 390');
  assert.ok(fit390.tiles <= 1, 'link row overflows at 390');
  await master.screenshot({ path: path.join(OUT, 'saved-drills-390.png'), fullPage: true });
  await master.setViewport({ width: 412, height: 1180, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });

  await master.click('#saved-drills [data-a="drill-down"]');
  await master.waitForFunction(function () {
    var names = Array.prototype.map.call(document.querySelectorAll('#saved-drills .drill-row .name'), function (el) { return el.textContent; });
    var orders = window.__drillOrders || [];
    return names[0] === 'Flying 10' && names[1] === 'Pro agility' && orders.length === 1;
  });
  const orders = await master.evaluate(function () { return window.__drillOrders; });
  assert.deepStrictEqual(orders, [[B, A]]);

  await master.click('#saved-drills [data-a="drill-open"]');
  await master.waitForSelector('#drill-canvas');
  const setup = await master.$eval('#drill-setup', function (el) {
    return {
      text: el.textContent,
      id: el.getAttribute('data-drill-id'),
      mode: el.getAttribute('data-drill-mode'),
      hash: location.hash,
      name: window.WBDrills && WBDrills.snapshot ? WBDrills.snapshot().name : '',
      save: !!document.getElementById('drill-save'),
      saveNew: !!document.getElementById('drill-save-new')
    };
  });
  assert.ok(setup.text.indexOf('Drill name') === -1, setup.text);
  assert.ok(setup.text.indexOf('coming soon') === -1);
  assert.strictEqual(setup.id, B);
  assert.strictEqual(setup.mode, 'setup');
  assert.strictEqual(setup.hash, '#/drills/' + B + '/setup');
  assert.strictEqual(setup.name, 'Flying 10');
  assert.strictEqual(await master.$eval('#title', function (el) { return el.textContent; }), 'Flying 10✎');
  assert.strictEqual(setup.save, true);
  assert.strictEqual(setup.saveNew, true);
  assert.ok((await master.$$eval('#drill-setup button', function (nodes) {
    return nodes.map(function (el) { return (el.innerText || el.getAttribute('aria-label') || '').trim(); });
  })).indexOf('Duplicate') === -1);
  await master.screenshot({ path: path.join(OUT, 'drill-setup-412.png') });
  await master.click('#back');
  await master.waitForSelector('#saved-drills-label');

  await master.click('#saved-drills [data-a="drill-view"]');
  await master.waitForSelector('#drill-setup[data-drill-mode="view"]');
  assert.strictEqual(await master.$eval('#drill-setup', function (el) { return el.getAttribute('data-drill-mode'); }), 'view');
  assert.ok((await master.evaluate(function () { return location.hash; })).indexOf('/view') !== -1);
  assert.ok(await master.$('#drill-fit-bar'));
  assert.ok(!(await master.$('#drill-save')));
  assert.strictEqual(await master.$eval('#title', function (el) { return el.textContent; }), 'Flying 10');
  await master.click('#back');
  await master.waitForSelector('[data-a="drill-run"]');
  await master.click('[data-a="drill-run"]');
  await master.waitForSelector('#drill-run[data-drill-mode="run"]');
  assert.strictEqual(await master.$eval('#drill-run', function (el) { return el.getAttribute('data-drill-mode'); }), 'run');
  assert.strictEqual(await master.$('#ss-back'), null);
  await master.click('#back');
  await master.waitForSelector('#saved-drills-label');
  await master.waitForSelector('[data-a="drill-del"]');

  await master.click('[data-a="drill-del"]');
  assert.ok(master.__dialogs.length > 0, 'delete did not ask');
  assert.ok(master.__dialogs[0].indexOf('Delete “Flying 10”?') === 0, master.__dialogs[0]);
  assert.ok((await master.evaluate(function () { return document.body.innerText; })).indexOf('Flying 10') !== -1);
  master.__acceptDelete = true;
  await master.click('[data-a="drill-del"]');
  await master.waitForFunction(function () {
    return window.__drillDeleted && document.body.innerText.indexOf('Flying 10') === -1 && document.body.innerText.indexOf('Pro agility') !== -1;
  });
  assert.strictEqual(await master.evaluate(function () { return window.__drillDeleted; }), B);
  assert.strictEqual(master.__errors.length, 0, master.__errors.join('\n'));
  await master.close();

  const three = drills().concat([{
    id: C, name: 'Shuttle', unit: 'imperial', sort_order: 2, created_at: '2026-12-03T00:00:00Z',
    data: { cones: [{ n: 1 }], segments: [] }
  }]);

  const held = await openTier(browser, 'master_trainer', drills(), owner);
  await openSavedDrills(held);
  await held.waitForFunction(function () { return document.body.innerText.indexOf('Pro agility') !== -1; });
  await held.evaluate(function () { window.__holdDrillSave = true; });
  await held.click('#saved-drills [data-a="drill-down"]');
  await held.waitForSelector('#drill-order-wait img[src="img/spinner-face.png"]');
  assert.strictEqual(await held.$eval('#drill-order-wait .face-spin', function (el) {
    return getComputedStyle(el).borderTopColor;
  }), 'rgb(37, 99, 235)');
  const during = await held.evaluate(function () {
    return {
      orders: (window.__drillOrders || []).length,
      names: Array.prototype.map.call(document.querySelectorAll('#saved-drills .drill-row .name'), function (el) { return el.textContent; }),
      blocked: !!document.querySelector('#saved-drills [data-a="drill-down"]').disabled
    };
  });
  assert.strictEqual(during.orders, 1);
  assert.deepStrictEqual(during.names, ['Flying 10', 'Pro agility']);
  assert.strictEqual(during.blocked, true);
  await held.evaluate(function () { document.querySelector('#saved-drills [data-a="drill-up"]').click(); });
  assert.strictEqual(await held.evaluate(function () { return window.__drillOrders.length; }), 1);
  await held.evaluate(function () { window.__releaseDrillSave[0](false); });
  await held.waitForFunction(function () { return !document.getElementById('drill-order-wait'); });
  await held.close();

  const failedSave = await openTier(browser, 'master_trainer', drills(), owner);
  await openSavedDrills(failedSave);
  await failedSave.waitForFunction(function () { return document.body.innerText.indexOf('Pro agility') !== -1; });
  await failedSave.evaluate(function () { window.__holdDrillSave = true; });
  await failedSave.click('#saved-drills [data-a="drill-down"]');
  await failedSave.waitForSelector('#drill-order-wait');
  await failedSave.evaluate(function () { window.__releaseDrillSave[0](true); });
  await failedSave.waitForFunction(function () {
    var names = Array.prototype.map.call(document.querySelectorAll('#saved-drills .drill-row .name'), function (el) { return el.textContent; });
    return !document.getElementById('drill-order-wait') && names[0] === 'Pro agility' && document.getElementById('toast').textContent.indexOf('Could not save that order.') !== -1;
  });
  await failedSave.close();

  const loading = await openTier(browser, 'master_trainer', drills(), { failOnce: true, email: owner.email });
  await loading.goto(URL + '#/drills');
  await loading.waitForSelector('#saved-drills-error');
  assert.strictEqual(await loading.$eval('#saved-drills-error', function (el) { return el.textContent; }), 'Could not load drills.');
  assert.strictEqual(await loading.$('#drill-order-wait'), null);
  await loading.evaluate(function () { location.hash = '#/account'; });
  await loading.waitForFunction(function () { return location.hash.indexOf('#/account') === 0; });
  await loading.evaluate(function () { location.hash = '#/drills'; });
  await loading.waitForFunction(function () {
    return document.body.innerText.indexOf('Pro agility') !== -1 && !document.getElementById('saved-drills-error');
  });
  await loading.close();

  const deleting = await openTier(browser, 'master_trainer', drills(), owner);
  await openSavedDrills(deleting);
  await deleting.waitForFunction(function () { return document.body.innerText.indexOf('Flying 10') !== -1; });
  await deleting.evaluate(function () { window.__holdDrillDelete = true; });
  deleting.__acceptDelete = true;
  const deleteButtons = await deleting.$$('#saved-drills [data-a="drill-del"]');
  await deleteButtons[1].click();
  await deleting.waitForSelector('#drill-order-wait img[src="img/spinner-face.png"]');
  await deleting.evaluate(function () {
    var down = document.querySelector('#saved-drills [data-a="drill-down"]');
    if (down) down.click();
  });
  assert.strictEqual(await deleting.evaluate(function () { return (window.__drillOrders || []).length; }), 0);
  await deleting.evaluate(function () { window.__releaseDrillDelete[0](false); });
  await deleting.waitForFunction(function () {
    return !document.getElementById('drill-order-wait') && document.body.innerText.indexOf('Flying 10') === -1;
  });
  await deleting.close();

  const after = await openTier(browser, 'master_trainer', three, owner);
  await openSavedDrills(after);
  await after.waitForFunction(function () { return document.body.innerText.indexOf('Shuttle') !== -1; });
  after.__acceptDelete = true;
  const lastDelete = await after.$$('#saved-drills [data-a="drill-del"]');
  await lastDelete[2].click();
  await after.waitForFunction(function () {
    return !document.getElementById('drill-order-wait') && document.body.innerText.indexOf('Shuttle') === -1;
  });
  await after.click('#saved-drills [data-a="drill-down"]');
  await after.waitForFunction(function (first, second) {
    var names = Array.prototype.map.call(document.querySelectorAll('#saved-drills .drill-row .name'), function (el) { return el.textContent; });
    var orders = window.__drillOrders || [];
    return names[0] === 'Flying 10' && names[1] === 'Pro agility' && orders.length === 1 && orders[0][0] === first && orders[0][1] === second;
  }, {}, B, A);
  await after.close();

  const away = await openTier(browser, 'master_trainer', drills(), owner);
  await openSavedDrills(away);
  await away.waitForFunction(function () { return document.body.innerText.indexOf('Pro agility') !== -1; });
  await away.evaluate(function () {
    window.__holdAllDrillLoads = true;
    window.__heldDrillLoads = [];
    location.hash = '#/account';
  });
  await away.waitForFunction(function () { return location.hash.indexOf('#/account') === 0; });
  await away.evaluate(function () { location.hash = '#/drills'; });
  await away.waitForFunction(function () {
    return location.hash === '#/drills' && (window.__heldDrillLoads || []).length >= 1 && !!document.getElementById('drill-order-wait');
  });
  await away.evaluate(function () { location.hash = '#/account'; });
  await away.waitForFunction(function () { return location.hash.indexOf('#/account') === 0; });
  await away.evaluate(function () {
    var queued = window.__heldDrillLoads || [];
    if (queued.length) queued.shift()();
    window.__holdAllDrillLoads = false;
    location.hash = '#/drills';
  });
  await away.waitForFunction(function () {
    return location.hash === '#/drills' && !document.getElementById('drill-order-wait') && document.body.innerText.indexOf('Pro agility') !== -1;
  });
  await away.close();

  const invited = await openTier(browser, 'master_trainer', drills(), { invite: 'ABCD2345', email: owner.email });
  await invited.waitForFunction(function () {
    return document.body.innerText.indexOf('Invite applied.') !== -1;
  });
  await openSavedDrills(invited);
  await invited.waitForFunction(function () {
    return document.body.innerText.indexOf('Pro agility') !== -1
      && !document.getElementById('drill-order-wait');
  });
  await invited.close();

  const owned = await openTier(browser, 'master_trainer', drills(), owner);
  await openSavedDrills(owned);
  await owned.waitForFunction(function () { return document.body.innerText.indexOf('Pro agility') !== -1; });
  await owned.evaluate(function () {
    window.__holdDrillSave = true;
    window.__holdAllDrillLoads = true;
    window.__heldDrillLoads = [];
  });
  await owned.click('#saved-drills [data-a="drill-down"]');
  await owned.waitForSelector('#drill-order-wait');
  await owned.evaluate(function () { location.hash = '#/account'; });
  await owned.waitForFunction(function () { return location.hash.indexOf('#/account') === 0; });
  await owned.evaluate(function () { location.hash = '#/drills'; });
  await owned.waitForFunction(function () {
    return location.hash === '#/drills' && !!document.getElementById('drill-order-wait') && (window.__heldDrillLoads || []).length === 0;
  });
  await owned.evaluate(function () {
    window.__holdAllDrillLoads = false;
    window.__releaseDrillSave[0](false);
  });
  await owned.waitForFunction(function () {
    var names = Array.prototype.map.call(document.querySelectorAll('#saved-drills .drill-row .name'), function (el) { return el.textContent; });
    return !document.getElementById('drill-order-wait') && names[0] === 'Flying 10' && (window.__drillLoads || 0) >= 2;
  });
  await owned.close();

  const pretty = [
    {
      id: A, name: 'Shuttle', unit: 'imperial', sort_order: 0, created_at: '2026-12-01T00:00:00Z',
      data: {
        start: 'left',
        cones: [{ n: 1, x: 18, y: 18 }, { n: 2, x: 72, y: 18 }, { n: 3, x: 44, y: 34 }, { n: 4, x: 58, y: 44 }],
        segments: [
          { from: 1, to: 2, distance: 20, distanceUnit: 'yd', event: '' },
          { from: 2, to: 3, distance: 15, distanceUnit: 'yd', event: '' },
          { from: 3, to: 2, distance: 15, distanceUnit: 'yd', event: '' },
          { from: 2, to: 4, distance: 12, distanceUnit: 'yd', event: '' }
        ]
      }
    },
    {
      id: B, name: 'T-drill', unit: 'imperial', sort_order: 1, created_at: '2026-12-02T00:00:00Z',
      data: {
        start: 'left',
        cones: [{ n: 1, x: 40, y: 14 }, { n: 2, x: 40, y: 32 }, { n: 3, x: 24, y: 32 }, { n: 4, x: 56, y: 32 }],
        segments: [
          { from: 1, to: 2, distance: 10, distanceUnit: 'yd', event: '' },
          { from: 2, to: 3, distance: 10, distanceUnit: 'yd', event: '' },
          { from: 3, to: 2, distance: 10, distanceUnit: 'yd', event: '' },
          { from: 2, to: 4, distance: 10, distanceUnit: 'yd', event: '' }
        ]
      }
    },
    {
      id: C, name: '5-10-5 shuttle', unit: 'imperial', sort_order: 2, created_at: '2026-12-03T00:00:00Z',
      data: {
        start: 'left',
        cones: [{ n: 1, x: 22, y: 28 }, { n: 2, x: 42, y: 28 }, { n: 3, x: 62, y: 28 }],
        segments: [
          { from: 1, to: 2, distance: 5, distanceUnit: 'yd', event: '' },
          { from: 2, to: 3, distance: 10, distanceUnit: 'yd', event: '' },
          { from: 3, to: 2, distance: 5, distanceUnit: 'yd', event: '' }
        ]
      }
    }
  ];
  const shotPage = await openTier(browser, 'master_trainer', pretty, { twoWorkouts: true, email: owner.email });
  await shotPage.setViewport({ width: 390, height: 1100, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await openSavedDrills(shotPage);
  await shotPage.waitForFunction(function () { return document.body.innerText.indexOf('5-10-5 shuttle') !== -1; });
  const shotMeta = await shotPage.evaluate(function () {
    return {
      lines: Array.prototype.map.call(document.querySelectorAll('#saved-drills .drill-meta'), function (el) { return el.textContent; }),
      paths: document.querySelectorAll('#saved-drills .drill-thumb path[stroke]').length,
      plant: document.body.innerText.indexOf('Plant')
    };
  });
  assert.deepStrictEqual(shotMeta.lines, ['4 cones, 62 yd', '4 cones, 40 yd', '3 cones, 20 yd']);
  assert.strictEqual(shotMeta.paths, 3);
  assert.strictEqual(shotMeta.plant, -1);
  const shotFit = await shotPage.evaluate(function () {
    var row = document.querySelector('#saved-drills .drill-row');
    var actions = document.getElementById('session-home-actions');
    return {
      row: row.scrollWidth - row.clientWidth,
      actions: actions.scrollWidth - actions.clientWidth
    };
  });
  assert.ok(shotFit.row <= 1 && shotFit.actions <= 1, '390 list overflows');
  await shotPage.screenshot({ path: path.join(OUT, 'saved-drills-390.png'), fullPage: true });
  await shotPage.close();

  // Fit refreshes the lap turn labels. A revisit triangle changes the corner
  // at cone 3 when the first lap is stretched from 10 yd to 20 yd.
  const triangle = [{
    id: A,
    name: 'Triangle',
    unit: 'imperial',
    sort_order: 0,
    created_at: '2026-12-01T00:00:00Z',
    data: {
      start: 'left',
      cones: [
        { n: 1, x: 20, y: 15 },
        { n: 2, x: 30, y: 15 },
        { n: 3, x: 25, y: 15 + Math.sqrt(75) }
      ],
      segments: [
        { from: 1, to: 2, distance: 20, distanceUnit: 'yd', event: '' },
        { from: 2, to: 3, distance: null, distanceUnit: 'yd', event: '' },
        { from: 3, to: 1, distance: null, distanceUnit: 'yd', event: '' }
      ]
    }
  }];
  const fitPage = await openTier(browser, 'master_trainer', triangle, owner);
  await openSavedDrills(fitPage);
  await fitPage.waitForSelector('#saved-drills [data-a="drill-open"]');
  await fitPage.click('#saved-drills [data-a="drill-open"]');
  await fitPage.waitForSelector('#drill-fit-apply');
  await fitPage.waitForFunction(function () {
    return document.querySelectorAll('#drill-setup button.drill-turn').length === 2;
  });
  function turnChips(page) {
    return page.evaluate(function () {
      return Array.prototype.map.call(document.querySelectorAll('#drill-setup button.drill-turn'), function (el) {
        return {
          turn: el.getAttribute('data-turn'),
          text: (el.textContent || '').replace(/\s+/g, ' ').trim(),
          label: el.getAttribute('aria-label') || ''
        };
      });
    });
  }
  const beforeFit = await turnChips(fitPage);
  assert.strictEqual(beforeFit.length, 2, JSON.stringify(beforeFit));
  assert.ok(beforeFit[0].text.indexOf('120') !== -1, 'turn at cone 2 before Fit: ' + beforeFit[0].text);
  assert.ok(beforeFit[1].text.indexOf('120') !== -1, 'turn at cone 3 before Fit: ' + beforeFit[1].text);
  const distBefore = await fitPage.$eval('#drill-dist-0', function (el) { return el.value; });
  assert.strictEqual(distBefore, '20');
  await fitPage.tap('#drill-fit-apply');
  await fitPage.waitForFunction(function () {
    var snap = WBDrills.snapshot();
    if (!snap || snap.segments.length < 3) return false;
    return Math.abs(snap.segments[2].degrees - 90) < 1;
  });
  const afterFit = await turnChips(fitPage);
  const fitted = await fitPage.evaluate(function () {
    return WBDrills.snapshot().segments.map(function (seg) {
      return { from: seg.from, to: seg.to, degrees: seg.degrees, side: seg.side };
    });
  });
  assert.ok(Math.abs(fitted[1].degrees - 120) < 1, JSON.stringify(fitted));
  assert.ok(Math.abs(fitted[2].degrees - 90) < 1, JSON.stringify(fitted));
  assert.ok(afterFit[0].text.indexOf('120') !== -1, 'turn at cone 2 after Fit: ' + afterFit[0].text);
  assert.ok(afterFit[1].text.indexOf('90') !== -1, 'turn label at cone 3 stayed stale after Fit: ' + afterFit[1].text);
  assert.strictEqual(afterFit[1].label, 'Turn 90°');
  assert.strictEqual(fitPage.__errors.length, 0, fitPage.__errors.join('\n'));
  await fitPage.close();

  await browser.close();
  console.log('drills ui ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
