// Account landing, profile menu, and Account settings across every tier.
// node tests/account-menu-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const pp = require('puppeteer-core');
const stubAuth = require('./allow.js').stubAuth;

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const OUT = '/opt/cursor/artifacts';

function profile(membership, extra) {
  return Object.assign({
    id: '11111111-1111-4111-8111-111111111111',
    email: 'ada@example.com',
    membership: membership,
    intended_plan: membership === 'free_client' ? null : membership,
    access_approved: true,
    profileReady: true,
    display_name: 'Ada Coach',
    complimentary: false,
    billing_status: null,
    stripe_customer_id: null
  }, extra || {});
}

const paid = {
  enthusiast: { billing_status: 'active', stripe_customer_id: 'cus_ent', complimentary: false },
  trainer: { billing_status: 'active', stripe_customer_id: 'cus_tr', complimentary: false },
  master_trainer: { billing_status: 'active', stripe_customer_id: 'cus_mt', complimentary: false }
};
const prices = { enthusiast: '$9.99 / month', trainer: '$19.99 / month', master_trainer: '$29.99 / month' };
const names = { free_client: 'Free Client', enthusiast: 'Enthusiast', trainer: 'Trainer', master_trainer: 'Master Trainer' };

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errs = [];

  async function open(row, hash) {
    const page = await browser.newPage();
    page.on('pageerror', function (err) { errs.push(String(err)); });
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    await stubAuth(page, {
      session: { user: { id: '11111111-1111-4111-8111-111111111111', email: 'ada@example.com' } },
      profile: row
    });
    await page.evaluateOnNewDocument(function () {
      var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
      var prevSet = desc && desc.set;
      var prevGet = desc && desc.get;
      Object.defineProperty(window, 'WBAuth', {
        configurable: true,
        enumerable: true,
        get: function () { return prevGet ? prevGet() : undefined; },
        set: function (v) {
          if (prevSet) prevSet(v);
          var api = prevGet ? prevGet() : v;
          if (!api) return;
          api.myConnection = function () { return Promise.resolve(null); };
          api.roster = function () { return Promise.resolve({ role: null, clients: [], invites: [] }); };
          api.clientInfo = function () { return Promise.resolve(null); };
          api.biometrics = function () { return Promise.resolve(null); };
          api.freshSession = function () { return api.session(); };
          api.accountImport = function () { return Promise.resolve([]); };
          api.accountPush = function () { return Promise.resolve({}); };
          api.workoutCopies = function () { return Promise.resolve([]); };
          api.signOut = function () {
            try { sessionStorage.setItem('wb.testSignedOut', '1'); } catch (e) {}
            return Promise.resolve();
          };
        }
      });
    });
    await page.goto(URL + (hash || ''), { waitUntil: 'domcontentloaded' });
    return page;
  }

  async function waitAccount(page) {
    await page.waitForFunction(function () {
      var menu = document.getElementById('account-menu');
      return location.hash === '#/account'
        && document.getElementById('title').textContent === 'Account'
        && document.getElementById('account-card')
        && !document.getElementById('your-plan')
        && document.getElementById('account-signout').hidden
        && (!menu || menu.hidden);
    });
  }

  const roots = ['', '#', '#/'];
  for (let i = 0; i < roots.length; i++) {
    const page = await open(profile('trainer', paid.trainer), roots[i]);
    await waitAccount(page);
    await page.close();
  }

  const PAID_PLANS = ['Enthusiast', 'Trainer', 'Master Trainer'];
  async function menuUpgradeLabel(page) {
    await page.click('#account-me');
    await page.waitForSelector('#account-menu:not([hidden]) [data-menu="upgrade"]');
    const label = await page.$eval('[data-menu="upgrade"]', function (el) {
      return el.textContent.replace(/\s+/g, ' ').trim();
    });
    await page.keyboard.press('Escape');
    await page.waitForFunction(function () { return document.getElementById('account-menu').hidden; });
    return label;
  }
  async function assertChangePage(page, label) {
    await page.evaluate(function () { location.hash = '#/subscriptions'; });
    await page.waitForFunction(function () {
      return location.hash.indexOf('#/subscriptions') === 0
        && document.getElementById('title').textContent === 'Change subscription'
        && document.body.innerText.indexOf('Choose how you want to train') !== -1
        && document.querySelectorAll('#app article.plan h3').length === 4;
    });
    const namesOnPage = await page.$$eval('#app article.plan h3', function (els) {
      return els.map(function (el) { return el.textContent; });
    });
    assert.deepStrictEqual(namesOnPage, ['Free Client'].concat(PAID_PLANS), label);
  }

  const tiers = ['free_client', 'enthusiast', 'trainer', 'master_trainer'];
  for (let i = 0; i < tiers.length; i++) {
    const id = tiers[i];
    const page = await open(profile(id, id === 'free_client' ? {} : paid[id]));
    await waitAccount(page);
    assert.ok((await page.$eval('#account-card', function (el) { return el.innerText; })).toUpperCase().indexOf(names[id].toUpperCase()) !== -1, id);
    await page.evaluate(function () { location.hash = '#/workouts'; });
    await page.waitForSelector('[data-a=new]');
    assert.strictEqual(await page.$eval('#title', function (el) { return el.textContent; }), 'Workouts');
    assert.strictEqual(await page.evaluate(function () { return location.hash; }), '#/workouts');
    assert.strictEqual(await menuUpgradeLabel(page), 'Change subscription', id + ' menu');
    await page.evaluate(function () { location.hash = '#/tracking'; });
    await page.waitForFunction(function () { return location.hash.indexOf('#/tracking') === 0; });
    await page.evaluate(function () { location.hash = '#/messages'; });
    await page.waitForFunction(function () { return location.hash.indexOf('#/messages') === 0; });
    await page.evaluate(function () { location.hash = '#/hub'; });
    await page.waitForFunction(function () { return location.hash.indexOf('#/hub') === 0; });
    await assertChangePage(page, id);
    await page.close();
  }

  const menuPage = await open(profile('trainer', paid.trainer), '#/workouts');
  await menuPage.waitForSelector('[data-a=new]');
  const trigger = await menuPage.$eval('#account-me', function (el) {
    return {
      popup: el.getAttribute('aria-haspopup'),
      expanded: el.getAttribute('aria-expanded'),
      controls: el.getAttribute('aria-controls')
    };
  });
  assert.strictEqual(trigger.popup, 'menu');
  assert.strictEqual(trigger.expanded, 'false');
  assert.strictEqual(trigger.controls, 'account-menu');
  await menuPage.click('#account-me');
  await menuPage.waitForSelector('#account-menu:not([hidden])');
  const opened = await menuPage.evaluate(function () {
    var menu = document.getElementById('account-menu');
    var btn = document.getElementById('account-me');
    var items = Array.prototype.map.call(menu.querySelectorAll('[role="menuitem"]'), function (el) {
      return el.textContent.replace(/\s+/g, ' ').trim();
    });
    var menuBox = menu.getBoundingClientRect();
    var btnBox = btn.getBoundingClientRect();
    var rule = menu.querySelector('[role="separator"]');
    var out = document.getElementById('menu-signout');
    return {
      expanded: btn.getAttribute('aria-expanded'),
      items: items,
      below: menuBox.top >= btnBox.bottom - 1,
      right: Math.abs(menuBox.right - btnBox.right) < 12,
      radius: getComputedStyle(menu).borderRadius,
      bg: getComputedStyle(menu).backgroundColor,
      z: Number(getComputedStyle(menu).zIndex),
      rule: rule ? getComputedStyle(rule).backgroundColor : '',
      outColor: getComputedStyle(out).color,
      roles: Array.prototype.map.call(menu.querySelectorAll('[role="menuitem"]'), function (el) { return el.getAttribute('role'); })
    };
  });
  assert.strictEqual(opened.expanded, 'true');
  assert.deepStrictEqual(opened.items, ['Account', 'Account settings', 'Change subscription', 'Sign out']);
  assert.strictEqual(opened.below, true);
  assert.strictEqual(opened.right, true);
  assert.strictEqual(opened.radius, '14px');
  assert.strictEqual(opened.bg, 'rgb(255, 255, 255)');
  assert.ok(opened.z >= 5);
  assert.strictEqual(opened.rule, 'rgb(229, 231, 235)');
  assert.strictEqual(opened.outColor, 'rgb(220, 38, 38)');
  assert.deepStrictEqual(opened.roles, ['menuitem', 'menuitem', 'menuitem', 'menuitem']);
  await menuPage.click('#account-me');
  await menuPage.waitForFunction(function () { return document.getElementById('account-menu').hidden && document.getElementById('account-me').getAttribute('aria-expanded') === 'false'; });
  await menuPage.click('#account-me');
  await menuPage.waitForSelector('#account-menu:not([hidden])');
  await menuPage.keyboard.press('Escape');
  await menuPage.waitForFunction(function () { return document.getElementById('account-menu').hidden; });
  await menuPage.click('#account-me');
  await menuPage.waitForSelector('#account-menu:not([hidden])');
  await menuPage.click('#title');
  await menuPage.waitForFunction(function () { return document.getElementById('account-menu').hidden; });
  await menuPage.click('#account-me');
  await menuPage.waitForSelector('#account-menu:not([hidden])');
  await menuPage.click('[data-menu="account"]');
  await menuPage.waitForFunction(function () {
    return location.hash === '#/account' && document.getElementById('account-card') && document.getElementById('account-menu').hidden;
  });
  await menuPage.click('#account-me');
  await menuPage.click('[data-menu="settings"]');
  await menuPage.waitForFunction(function () {
    return location.hash === '#/account/settings'
      && document.getElementById('title').textContent === 'Account settings'
      && document.getElementById('account-menu').hidden
      && document.getElementById('back') && !document.getElementById('back').hidden
      && document.getElementById('account-signout').hidden
      && !document.getElementById('nav-links').hidden;
  });
  await menuPage.click('#back');
  await menuPage.waitForFunction(function () { return location.hash === '#/account' && document.getElementById('account-card'); });
  await menuPage.click('#account-me');
  await menuPage.click('[data-menu="upgrade"]');
  await menuPage.waitForFunction(function () {
    return location.hash === '#/subscriptions'
      && document.getElementById('account-menu').hidden
      && document.getElementById('title').textContent === 'Change subscription';
  });
  assert.deepStrictEqual(await menuPage.$$eval('#app article.plan h3', function (els) {
    return els.map(function (el) { return el.textContent; });
  }), ['Free Client', 'Enthusiast', 'Trainer', 'Master Trainer']);
  assert.strictEqual(await menuPage.evaluate(function () {
    return document.body.classList.contains('r5-page') && document.body.classList.contains('r5-subs') && !!document.getElementById('r5-bg')
      && !document.body.classList.contains('r5-settings');
  }), true);
  await menuPage.click('#account-me');
  await menuPage.click('#menu-signout');
  await menuPage.waitForFunction(function () {
    return location.hash === '#/signin' && sessionStorage.getItem('wb.testSignedOut') === '1';
  });
  await menuPage.close();

  async function settingsOf(row) {
    const page = await open(row, '#/account/settings');
    await page.waitForSelector('#account-settings');
    return page;
  }
  async function readSettings(page) {
    return page.evaluate(function () {
      var rows = Array.prototype.map.call(document.querySelectorAll('#account-settings > .settings-row'), function (el) {
        var ico = el.querySelector('.settings-ico');
        var svg = ico && ico.querySelector('svg');
        var box = ico ? ico.getBoundingClientRect() : null;
        var style = ico ? getComputedStyle(ico) : null;
        return {
          id: el.id,
          tag: el.tagName,
          title: el.querySelector('.name').textContent,
          line: el.querySelector('.mute').textContent,
          soon: !!(el.querySelector('.settings-soon')),
          soonTag: el.querySelector('.settings-soon') ? el.querySelector('.settings-soon').tagName : '',
          icoBg: style ? style.backgroundColor : '',
          icoW: box ? Math.round(box.width) : 0,
          icoH: box ? Math.round(box.height) : 0,
          svgW: svg ? Number(svg.getAttribute('width')) : 0,
          icoColor: style ? style.color : ''
        };
      });
      var link = document.getElementById('settings-upgrade');
      var linkStyle = getComputedStyle(link);
      var linkBox = link.getBoundingClientRect();
      return {
        rows: rows,
        upgrade: link.textContent,
        href: link.getAttribute('href'),
        weight: linkStyle.fontWeight,
        deco: linkStyle.textDecorationLine,
        color: linkStyle.color,
        oneLine: link.scrollWidth <= link.clientWidth + 1 && linkBox.height < 28,
        headerOut: document.getElementById('account-signout').hidden
      };
    });
  }

  const free = await settingsOf(profile('free_client'));
  const freeView = await readSettings(free);
  assert.deepStrictEqual(freeView.rows.map(function (row) { return row.id; }), ['settings-plan', 'settings-appearance', 'settings-rules', 'settings-download', 'settings-delete']);
  assert.strictEqual(freeView.rows[0].line, 'Free Client · Free');
  assert.strictEqual(freeView.upgrade, 'Change subscription');
  assert.strictEqual(freeView.href, '#/subscriptions');
  assert.ok(freeView.weight === '500' || freeView.weight === '500');
  assert.strictEqual(freeView.deco, 'none');
  assert.strictEqual(freeView.color, 'rgb(37, 99, 235)');
  assert.strictEqual(freeView.oneLine, true);
  assert.strictEqual(freeView.headerOut, true);
  freeView.rows.forEach(function (row) {
    assert.strictEqual(row.icoBg, 'rgba(0, 0, 0, 0)');
    assert.strictEqual(row.icoW, 22);
    assert.strictEqual(row.icoH, 22);
    assert.strictEqual(row.svgW, 22);
    if (row.id !== 'settings-delete') assert.strictEqual(row.icoColor, 'rgb(100, 116, 139)');
  });
  assert.strictEqual(freeView.rows[4].icoColor, 'rgb(248, 113, 113)');
  const freeLook = await free.evaluate(function () {
    var row = document.getElementById('settings-plan');
    var soon = document.querySelector('.settings-soon');
    var mute = row.querySelector('.mute');
    var style = getComputedStyle(row);
    return {
      r5: document.body.classList.contains('r5-page') && document.body.classList.contains('r5-settings') && !!document.getElementById('r5-bg'),
      radius: style.borderRadius,
      bg: style.backgroundColor,
      shadow: style.boxShadow,
      mute: getComputedStyle(mute).color,
      soon: soon ? getComputedStyle(soon).color : '',
      soonRadius: soon ? getComputedStyle(soon).borderRadius : '',
      billing: !!document.getElementById('account-billing')
    };
  });
  assert.strictEqual(freeLook.r5, true);
  assert.strictEqual(freeLook.radius, '4px');
  assert.ok(freeLook.bg.indexOf('243, 244, 246') !== -1);
  assert.ok(freeLook.shadow.indexOf('inset') !== -1);
  assert.strictEqual(freeLook.mute, 'rgb(55, 65, 81)');
  assert.strictEqual(freeLook.soon, 'rgb(55, 65, 81)');
  assert.strictEqual(freeLook.soonRadius, '4px');
  assert.strictEqual(freeLook.billing, false);
  assert.strictEqual(freeView.rows[1].soonTag, 'SPAN');
  assert.strictEqual(freeView.rows[2].tag, 'A');
  assert.strictEqual(freeView.rows[2].title, 'Community Rules');
  assert.strictEqual(freeView.rows[2].line, 'Rules for Trainer Hub and Messages');
  assert.strictEqual(await free.$eval('#settings-rules', function (el) { return el.getAttribute('href'); }), 'guidelines.html');
  assert.strictEqual(freeView.rows[3].tag, 'BUTTON');
  assert.strictEqual(freeView.rows[3].soon, false);
  assert.strictEqual(freeView.rows[3].line, 'Export a copy of your account and training data');
  await free.setViewport({ width: 320, height: 700, isMobile: true });
  const narrow = await free.$eval('#settings-upgrade', function (el) {
    var box = el.getBoundingClientRect();
    return el.scrollWidth <= el.clientWidth + 1 && box.height < 28 && box.right <= window.innerWidth - 8;
  });
  assert.strictEqual(narrow, true);
  await free.screenshot({ path: OUT + '/account-settings-free.png' });
  await free.close();

  for (let i = 0; i < ['enthusiast', 'trainer', 'master_trainer'].length; i++) {
    const id = ['enthusiast', 'trainer', 'master_trainer'][i];
    const comp = await settingsOf(profile(id, { complimentary: true }));
    await comp.waitForSelector('#settings-plan-line');
    assert.strictEqual(await comp.$eval('#settings-plan-line', function (el) { return el.textContent; }), names[id] + ' · Complimentary');
    assert.strictEqual(await comp.$('#account-billing'), null);
    assert.strictEqual(await comp.$eval('#settings-upgrade', function (el) { return el.textContent.trim(); }), 'Change subscription');
    assert.strictEqual(await comp.$eval('#settings-upgrade', function (el) { return el.getAttribute('href'); }), '#/subscriptions');
    assert.strictEqual(await menuUpgradeLabel(comp), 'Change subscription', id + ' complimentary menu');
    await assertChangePage(comp, id + ' complimentary');
    await comp.close();

    const bill = await settingsOf(profile(id, paid[id]));
    await bill.waitForSelector('#account-billing');
    const order = await bill.$$eval('#account-settings > .settings-row', function (els) { return els.map(function (el) { return el.id; }); });
    assert.deepStrictEqual(order, ['settings-plan', 'settings-appearance', 'account-billing', 'settings-rules', 'settings-download', 'settings-delete']);
    assert.strictEqual(await bill.$eval('#settings-plan-line', function (el) { return el.textContent; }), names[id] + ' · ' + prices[id]);
    assert.strictEqual(await bill.$eval('#settings-upgrade', function (el) { return el.textContent.trim(); }), 'Change subscription');
    assert.strictEqual(await bill.$eval('#account-billing .mute', function (el) { return el.textContent; }), 'Payment method, invoices, and plan billing');
    const billingIco = await bill.$eval('#account-billing', function (el) {
      var svg = el.querySelector('.settings-ico svg');
      var ext = el.querySelector('.settings-ext svg');
      return {
        r5: document.body.classList.contains('r5-page') && document.body.classList.contains('r5-settings') && !!document.getElementById('r5-bg'),
        card: !!(svg && svg.querySelector('rect')),
        dollar: svg ? svg.innerHTML.indexOf('M12 4.2v15.6') !== -1 : true,
        svgW: svg ? Number(svg.getAttribute('width')) : 0,
        ext: !!(ext && ext.getAttribute('width') === '16'),
        icoW: Math.round(el.querySelector('.settings-ico').getBoundingClientRect().width)
      };
    });
    assert.strictEqual(billingIco.r5, true, id);
    assert.strictEqual(billingIco.card, true, id);
    assert.strictEqual(billingIco.dollar, false, id);
    assert.strictEqual(billingIco.svgW, 22, id);
    assert.strictEqual(billingIco.ext, true, id);
    assert.strictEqual(billingIco.icoW, 22, id);
    await bill.close();
  }

  const ending = await settingsOf(profile('trainer', Object.assign({ cancel_at: '2099-12-27T12:00:00.000Z' }, paid.trainer)));
  await ending.waitForSelector('#settings-plan-line');
  assert.strictEqual(await ending.$eval('#settings-plan-line', function (el) { return el.textContent; }), 'Trainer · $19.99 / month · Ends Dec 27');
  await ending.screenshot({ path: OUT + '/account-settings-trainer.png' });
  await ending.close();

  const locked = await open(profile('enthusiast', { display_name: '', profileReady: true }), '#/workouts');
  await locked.waitForSelector('#profile-sheet[data-required="1"]');
  const gate = await locked.evaluate(function () {
    return {
      sign: document.getElementById('account-signout').hidden,
      cancel: !!document.getElementById('profile-cancel'),
      backHidden: document.getElementById('back').hidden,
      titleRole: document.getElementById('title').getAttribute('role'),
      me: document.getElementById('account-me').getAttribute('aria-disabled'),
      hash: location.hash
    };
  });
  assert.strictEqual(gate.sign, false);
  assert.strictEqual(gate.cancel, false);
  assert.strictEqual(gate.backHidden, true);
  assert.strictEqual(gate.titleRole, null);
  assert.strictEqual(gate.me, 'true');
  assert.strictEqual(gate.hash, '#/account');
  await locked.click('#account-signout');
  await locked.waitForFunction(function () { return sessionStorage.getItem('wb.testSignedOut') === '1' && location.hash === '#/signin'; });
  await locked.close();

  const signedOut = await browser.newPage();
  signedOut.on('pageerror', function (err) { errs.push(String(err)); });
  await stubAuth(signedOut, { session: null, profile: null });
  await signedOut.goto(URL + '#/', { waitUntil: 'domcontentloaded' });
  await signedOut.waitForFunction(function () {
    var landing = document.getElementById('landing');
    return (location.hash === '' || location.hash === '#')
      && landing && getComputedStyle(landing).display !== 'none'
      && document.body.innerText.indexOf('Simple Plans for Every Coach') !== -1;
  });
  await signedOut.goto(URL, { waitUntil: 'domcontentloaded' });
  await signedOut.waitForFunction(function () {
    var landing = document.getElementById('landing');
    return (location.hash === '' || location.hash === '#') && landing && getComputedStyle(landing).display !== 'none';
  });
  await signedOut.close();

  assert.deepStrictEqual(errs, []);
  await browser.close();
  console.log('ACCOUNT MENU UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
