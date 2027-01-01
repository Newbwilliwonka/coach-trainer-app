/* Place search for profile pins and Near me. Leaflet + OpenStreetMap.
   Nominatim is queried on submit or after the pin stops moving, at most once
   a second. No key. Browser: window.WBPlaces. Node: require. */
(function (root) {
  'use strict';

  var NOMINATIM = 'https://nominatim.openstreetmap.org';
  var TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  var MIN_GAP = 1100;
  var REVERSE_WAIT = 1000;
  var PRIVACY_NOTE = 'Your exact pin is private. It is only used so clients can find you in the Trainer Hub search. Only your city and state are shown publicly.';
  var NEAR_NOTE = 'Your location is used only for this search and is not saved.';

  var tail = Promise.resolve();
  var lastStart = 0;
  var pinToken = 0;
  var profileMap = null;
  var reverseTimer = null;
  var profilePinSavedFlag = false;
  var profilePinReadyFlag = true;
  var profilePinUnconfirmedFlag = false;
  var profilePinWait = Promise.resolve();
  var profilePinSettle = null;
  var pendingPinDraft = null;
  var savedPinKey = '';
  var savedPinSnapshot = null;

  function clean(s) {
    return String(s == null ? '' : s).replace(/^\s+|\s+$/g, '').replace(/\s+/g, ' ');
  }
  function finite(n) {
    return typeof n === 'number' && isFinite(n);
  }
  function placeFromAddress(address) {
    address = address || {};
    var city = clean(address.city || address.town || address.village || address.hamlet || address.municipality || address.city_district);
    var region = clean(address.state || address.region || address.state_district || address.province || address.county);
    var country = clean(address.country);
    return { city: city, region: region, country: country, ok: !!(city && region && country) };
  }
  function publicLabel(city, region) {
    var c = clean(city);
    var r = clean(region);
    if (c && r) return c + ', ' + r;
    return c || r;
  }
  // First call can go out immediately. The next waits so we stay under
  // Nominatim's one-request-per-second limit.
  function gate() {
    var job = tail.then(function () {
      var wait = Math.max(0, lastStart + MIN_GAP - Date.now());
      return new Promise(function (resolve) {
        setTimeout(function () {
          lastStart = Date.now();
          resolve();
        }, wait);
      });
    });
    tail = job.then(function () { return null; }, function () { return null; });
    return job;
  }
  function nominatim(path) {
    var fetchFn = root.fetch;
    if (!fetchFn) return Promise.reject(new Error('Place search is not available.'));
    return gate().then(function () {
      return fetchFn(NOMINATIM + path, {
        method: 'GET',
        headers: { Accept: 'application/json', 'Accept-Language': 'en' }
      });
    }).then(function (res) {
      if (!res || !res.ok) throw new Error('Place search is busy. Try again in a moment.');
      return res.json();
    });
  }
  function readHit(hit) {
    if (!hit) throw new Error('No place found. Try a city or address.');
    var lat = Number(hit.lat);
    var lng = Number(hit.lon);
    if (!finite(lat) || !finite(lng)) throw new Error('No place found. Try a city or address.');
    var place = placeFromAddress(hit.address);
    return {
      latitude: lat,
      longitude: lng,
      city: place.city,
      region: place.region,
      country: place.country,
      ok: place.ok
    };
  }
  function searchPlace(query) {
    var q = clean(query);
    if (q.length < 2) return Promise.reject(new Error('Enter a city or address.'));
    var path = '/search?format=jsonv2&addressdetails=1&limit=1&q=' + encodeURIComponent(q);
    return nominatim(path).then(function (rows) {
      if (rows && rows.error) throw new Error('No place found. Try a city or address.');
      return readHit(rows && rows[0]);
    });
  }
  function reversePlace(lat, lng) {
    if (!finite(Number(lat)) || !finite(Number(lng))) {
      return Promise.reject(new Error('Drop a pin on the map.'));
    }
    var path = '/reverse?format=jsonv2&addressdetails=1&lat=' + encodeURIComponent(lat) + '&lon=' + encodeURIComponent(lng);
    return nominatim(path).then(function (hit) {
      if (hit && hit.error) throw new Error('That spot has no city and state. Try another.');
      return readHit(hit);
    });
  }
  function cancelReverse() {
    if (reverseTimer) {
      clearTimeout(reverseTimer);
      reverseTimer = null;
    }
  }
  function scheduleReverse(token, lat, lng) {
    cancelReverse();
    return new Promise(function (resolve, reject) {
      reverseTimer = setTimeout(function () {
        reverseTimer = null;
        if (token !== pinToken) return;
        reversePlace(lat, lng).then(resolve, reject);
      }, REVERSE_WAIT);
    });
  }
  function pinKey(pin) {
    if (!pin || !clean(pin.city) || !clean(pin.region) || !clean(pin.country)) return '';
    var lat = Number(pin.latitude);
    var lng = Number(pin.longitude);
    if (!finite(lat) || !finite(lng)) return '';
    return lat.toFixed(5) + '|' + lng.toFixed(5) + '|' + clean(pin.city) + '|' + clean(pin.region) + '|' + clean(pin.country);
  }
  function finishPinLoad() {
    profilePinReadyFlag = true;
    if (profilePinSettle) {
      var done = profilePinSettle;
      profilePinSettle = null;
      done();
    }
  }
  function publishPinState() {
    var section = root.document && root.document.getElementById('profile-pin');
    if (!section || typeof root.CustomEvent !== 'function') return;
    try { section.dispatchEvent(new root.CustomEvent('wb-pin-state', { bubbles: true })); } catch (e) {}
  }
  function invalidateProfilePin() {
    function kick() {
      if (!profileMap) return;
      try { profileMap.invalidateSize(); } catch (e) {}
    }
    kick();
    if (root.requestAnimationFrame) root.requestAnimationFrame(function () { kick(); });
    setTimeout(kick, 60);
  }
  function destroyProfilePin() {
    pinToken += 1;
    cancelReverse();
    if (profileMap) {
      try { profileMap.remove(); } catch (e) {}
      profileMap = null;
    }
    profilePinSavedFlag = false;
    profilePinUnconfirmedFlag = false;
    pendingPinDraft = null;
    savedPinKey = '';
    savedPinSnapshot = null;
    finishPinLoad();
  }
  function bindProfilePin() {
    destroyProfilePin();
    var token = pinToken;
    var mapEl = root.document && root.document.getElementById('pin-map');
    var form = root.document && root.document.getElementById('pin-search');
    if (!mapEl) return;
    profilePinSavedFlag = false;
    profilePinReadyFlag = false;
    profilePinUnconfirmedFlag = false;
    profilePinWait = new Promise(function (resolve) { profilePinSettle = resolve; });
    var L = root.L;
    var draft = null;
    var marker = null;
    var touched = false;
    var editSeq = 0;

    function el(id) { return root.document.getElementById(id); }
    function clientPin() {
      var section = el('profile-pin');
      return !!(section && section.getAttribute('data-pin-kind') === 'client');
    }
    function missingPinMessage() {
      return clientPin()
        ? 'Location is not available yet. Apply the client pin SQL in the Supabase SQL editor.'
        : 'Service location is not available yet. Apply the near-me SQL in the Supabase SQL editor.';
    }
    function setPlace(city, region) {
      var node = el('pin-place');
      if (!node) return;
      node.value = publicLabel(city, region);
      if (node.value) {
        node.classList.remove('is-empty');
        node.removeAttribute('aria-invalid');
        try { node.dispatchEvent(new CustomEvent('wb-pin-filled')); } catch (err) {}
      }
    }
    function setSaved(on) {
      profilePinSavedFlag = !!on;
      if (on) profilePinUnconfirmedFlag = false;
      var section = el('profile-pin');
      if (section) section.setAttribute('data-pin-saved', on ? '1' : '0');
      setRemoveVisible(!!on);
      if (on) {
        var need = el('pin-need');
        if (need) need.hidden = true;
      }
      publishPinState();
    }
    var placeInput = el('pin-place');
    if (placeInput) {
      placeInput.readOnly = true;
      placeInput.tabIndex = -1;
      placeInput.addEventListener('focus', function () {
        try { placeInput.blur(); } catch (err) {}
      });
      placeInput.addEventListener('keydown', function (e) { e.preventDefault(); });
      placeInput.addEventListener('beforeinput', function (e) { e.preventDefault(); });
    }
    function setError(msg) {
      var node = el('pin-error');
      if (!node) return;
      if (!msg) {
        node.hidden = true;
        node.textContent = '';
        return;
      }
      node.hidden = false;
      node.textContent = msg;
    }
    function setRemoveVisible(on) {
      var button = el('pin-remove');
      if (!button) return;
      button.hidden = !on;
    }
    if (!L || !L.map) {
      setError('The map could not load.');
      finishPinLoad();
      publishPinState();
      return;
    }
    var map = L.map(mapEl, { scrollWheelZoom: false, attributionControl: true }).setView([39.8, -98.6], 4);
    profileMap = map;
    L.tileLayer(TILES, {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(map);

    function showMarker(lat, lng, zoom) {
      if (!profileMap) return;
      if (!marker) {
        marker = L.circleMarker([lat, lng], {
          radius: 9,
          color: '#1e3a8a',
          weight: 2,
          fillColor: '#2563eb',
          fillOpacity: 1
        }).addTo(profileMap);
      } else {
        marker.setLatLng([lat, lng]);
      }
      if (zoom) profileMap.setView([lat, lng], zoom);
      else profileMap.panTo([lat, lng]);
    }
    function applyHit(hit, zoom) {
      draft = {
        latitude: hit.latitude,
        longitude: hit.longitude,
        city: hit.city,
        region: hit.region,
        country: hit.country
      };
      pendingPinDraft = draft;
      showMarker(hit.latitude, hit.longitude, zoom || 0);
      setRemoveVisible(true);
      if (!hit.ok) {
        setPlace('', '');
        setError('That spot has no city and state. Try another.');
        return;
      }
      setPlace(hit.city, hit.region);
      setError('');
    }

    function pinStillLoading() {
      var node = el('pin-loading');
      return !!(node && !node.hidden);
    }
    function setPinBusy(on) {
      var section = el('profile-pin');
      if (section) section.classList.toggle('is-loading', !!on);
      var loading = el('pin-loading');
      if (loading) loading.hidden = !on;
      var query = el('pin-query');
      var go = el('pin-go');
      var remove = el('pin-remove');
      if (query) query.disabled = !!on;
      if (go) go.disabled = !!on;
      if (remove) remove.disabled = !!on;
    }
    map.on('click', function (e) {
      if (pinStillLoading()) return;
      if (!e || !e.latlng || token !== pinToken) return;
      var mine = ++editSeq;
      touched = true;
      var lat = e.latlng.lat;
      var lng = e.latlng.lng;
      showMarker(lat, lng, 0);
      setRemoveVisible(true);
      setError('');
      setPlace('', '');
      scheduleReverse(token, lat, lng).then(function (hit) {
        if (token !== pinToken || mine !== editSeq) return;
        applyHit(hit, 0);
      }, function (err) {
        if (token !== pinToken || mine !== editSeq) return;
        setError((err && err.message) || 'Could not find a city and state for that pin.');
      });
    });

    if (form) form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (pinStillLoading()) return;
      var mine = ++editSeq;
      touched = true;
      cancelReverse();
      var input = el('pin-query');
      var button = el('pin-go');
      if (!input || token !== pinToken) return;
      if (button) button.disabled = true;
      setError('');
      searchPlace(input.value).then(function (hit) {
        if (token !== pinToken || mine !== editSeq) return null;
        if (hit.ok) {
          applyHit(hit, 13);
          return null;
        }
        return reversePlace(hit.latitude, hit.longitude);
      }).then(function (again) {
        if (token !== pinToken || mine !== editSeq) return;
        if (again) applyHit(again, 13);
      }, function (err) {
        if (token !== pinToken || mine !== editSeq) return;
        setError((err && err.message) || 'No place found. Try a city or address.');
      }).finally(function () {
        if (token !== pinToken) return;
        var go = el('pin-go');
        if (go) go.disabled = false;
      });
    });

    function clearUnsavedPin() {
      cancelReverse();
      draft = null;
      pendingPinDraft = null;
      if (marker && profileMap) {
        profileMap.removeLayer(marker);
        marker = null;
      }
      if (savedPinSnapshot) {
        draft = {
          latitude: savedPinSnapshot.latitude,
          longitude: savedPinSnapshot.longitude,
          city: savedPinSnapshot.city,
          region: savedPinSnapshot.region,
          country: savedPinSnapshot.country
        };
        pendingPinDraft = draft;
        showMarker(draft.latitude, draft.longitude, 12);
        setPlace(draft.city, draft.region);
        setSaved(true);
        setError('');
        return;
      }
      savedPinKey = '';
      setSaved(false);
      setPlace('', '');
      setError('');
    }
    var removeBtn = el('pin-remove');
    if (removeBtn) removeBtn.addEventListener('click', function () {
      if (pinStillLoading()) return;
      var auth = root.WBAuth;
      var mine = ++editSeq;
      touched = true;
      if (!savedPinKey) {
        clearUnsavedPin();
        return;
      }
      cancelReverse();
      var remove = auth && (clientPin() ? auth.removeClientLocation : auth.removeServiceLocation);
      if (!remove) {
        setError(missingPinMessage());
        return;
      }
      removeBtn.disabled = true;
      remove().then(function () {
        if (token !== pinToken || mine !== editSeq) return;
        draft = null;
        if (marker && profileMap) {
          profileMap.removeLayer(marker);
          marker = null;
        }
        pendingPinDraft = null;
        savedPinKey = '';
        savedPinSnapshot = null;
        setSaved(false);
        setPlace('', '');
        setError('');
      }, function (err) {
        if (token !== pinToken || mine !== editSeq) return;
        setError((err && err.message) || 'Could not remove that pin.');
      }).finally(function () {
        if (token !== pinToken) return;
        var again = el('pin-remove');
        if (again) again.disabled = false;
      });
    });

    setTimeout(function () {
      if (profileMap && token === pinToken) profileMap.invalidateSize();
    }, 60);

    var auth = root.WBAuth;
    var load = auth && (clientPin() ? auth.myClientLocation : auth.myServiceLocations);
    if (!load) {
      setError(missingPinMessage());
      finishPinLoad();
      return;
    }
    setPinBusy(true);
    load().then(function (rows) {
      if (token !== pinToken) return;
      var pin = null;
      if (Array.isArray(rows)) {
        rows.forEach(function (row) {
          if (!row) return;
          if (!pin || Number(row.slot || 1) < Number(pin.slot || 1)) pin = row;
        });
      } else if (rows && typeof rows === 'object') {
        pin = rows;
      }
      var lat = pin ? Number(pin.latitude) : NaN;
      var lng = pin ? Number(pin.longitude) : NaN;
      if (pin && finite(lat) && finite(lng)) {
        var loaded = {
          latitude: lat,
          longitude: lng,
          city: clean(pin.city),
          region: clean(pin.region || pin.state),
          country: clean(pin.country)
        };
        savedPinKey = pinKey(loaded);
        savedPinSnapshot = loaded;
        if (!touched) {
          draft = loaded;
          pendingPinDraft = draft;
          showMarker(lat, lng, 12);
          setPlace(draft.city, draft.region);
          setTimeout(function () {
            if (profileMap && token === pinToken) profileMap.invalidateSize();
          }, 60);
        }
        setSaved(true);
        return;
      }
      if (!touched && !profilePinSavedFlag) setSaved(false);
    }, function (err) {
      if (token !== pinToken) return;
      if (!profilePinSavedFlag) profilePinUnconfirmedFlag = true;
      if (touched) return;
      var msg = (err && err.message) || '';
      if (/not available yet/i.test(msg)) setError(msg);
    }).then(function () {
      if (token !== pinToken) return;
      setPinBusy(false);
      finishPinLoad();
      publishPinState();
    }, function () {
      if (token !== pinToken) return;
      setPinBusy(false);
      finishPinLoad();
      publishPinState();
    });
  }

  var api = {
    MIN_GAP: MIN_GAP,
    REVERSE_WAIT: REVERSE_WAIT,
    PRIVACY_NOTE: PRIVACY_NOTE,
    NEAR_NOTE: NEAR_NOTE,
    NOMINATIM: NOMINATIM,
    TILES: TILES,
    placeFromAddress: placeFromAddress,
    publicLabel: publicLabel,
    searchPlace: searchPlace,
    reversePlace: reversePlace,
    bindProfilePin: bindProfilePin,
    savePendingProfilePin: function () {
      var token = pinToken;
      var draft = pendingPinDraft;
      if (!draft || pinKey(draft) === '' || pinKey(draft) === savedPinKey) return Promise.resolve(null);
      var auth = root.WBAuth;
      var section = root.document && root.document.getElementById('profile-pin');
      var client = !!(section && section.getAttribute('data-pin-kind') === 'client');
      var save = auth && (client ? auth.saveClientLocation : auth.saveServiceLocation);
      if (!save) {
        return Promise.reject(new Error(client
          ? 'Location is not available yet. Apply the client pin SQL in the Supabase SQL editor.'
          : 'Service location is not available yet. Apply the near-me SQL in the Supabase SQL editor.'));
      }
      var saving = {
        latitude: draft.latitude,
        longitude: draft.longitude,
        city: draft.city,
        region: draft.region,
        country: draft.country
      };
      return Promise.resolve().then(function () { return save(saving); }).then(function (row) {
        if (token !== pinToken) return row || saving;
        if (row && row.city) {
          draft.city = clean(row.city);
          draft.region = clean(row.region || draft.region);
          draft.country = clean(row.country || draft.country);
          var node = root.document && root.document.getElementById('pin-place');
          if (node) node.value = publicLabel(draft.city, draft.region);
        }
        savedPinKey = pinKey(draft);
        savedPinSnapshot = {
          latitude: draft.latitude,
          longitude: draft.longitude,
          city: draft.city,
          region: draft.region,
          country: draft.country
        };
        profilePinSavedFlag = true;
        profilePinUnconfirmedFlag = false;
        var sectionNow = root.document && root.document.getElementById('profile-pin');
        if (sectionNow) sectionNow.setAttribute('data-pin-saved', '1');
        var remove = root.document && root.document.getElementById('pin-remove');
        if (remove) remove.hidden = false;
        publishPinState();
        return row || saving;
      });
    },
    hasSavedProfilePin: function () { return profilePinSavedFlag; },
    profilePinUnconfirmed: function () { return profilePinUnconfirmedFlag; },
    profilePinReady: function () { return profilePinReadyFlag; },
    whenProfilePin: function () { return profilePinWait; },
    invalidateProfilePin: invalidateProfilePin,
    destroyProfilePin: destroyProfilePin
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.WBPlaces = api;
})(typeof window !== 'undefined' ? window : globalThis);
