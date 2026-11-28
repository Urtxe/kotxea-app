(function (root) {
    'use strict';

    const STATE_KEY = 'kotxeaEstado';
    const SUMMARY_KEY = 'kotxeaDatos';
    const HISTORY_KEY = 'kotxeaHistoriala';
    const VERSION = 2;
    const DEFAULT_PEOPLE = [
        { id: 'nerea', name: 'Nerea', active: true, default: true },
        { id: 'leire', name: 'Leire', active: true, default: true },
        { id: 'naroa', name: 'Naroa', active: true, default: true },
        { id: 'gorka', name: 'Gorka', active: true, default: true }
    ];

    function clone(value) { return JSON.parse(JSON.stringify(value)); }
    function makeId() {
        if (root.crypto && typeof root.crypto.randomUUID === 'function') return root.crypto.randomUUID();
        if (root.crypto && typeof root.crypto.getRandomValues === 'function') {
            const bytes = new Uint8Array(16); root.crypto.getRandomValues(bytes);
            bytes[6] = (bytes[6] & 0x0f) | 0x40; bytes[8] = (bytes[8] & 0x3f) | 0x80;
            return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('').replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5');
        }
        return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    }
    function todayString() { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
    function validId(id) { return typeof id === 'string' && id.length > 0 && id.length <= 80 && !['__proto__', 'constructor', 'prototype'].includes(id); }
    function validDate(value) { if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false; const [year, month, day] = value.split('-').map(Number); const parsed = new Date(year, month - 1, day); return parsed.getFullYear() === year && parsed.getMonth() === month - 1 && parsed.getDate() === day; }
    function number(value) { return typeof value === 'number' && Number.isFinite(value); }
    function emptyOpening() { return { gidatu: 0, bidaiak_guztira: 0, bidaiak_portzentaia: 0 }; }
    function openingBalance(opening) { return opening.gidatu - opening.bidaiak_portzentaia + (opening.balance ?? 0); }
    function setOpeningBalances(state, balances) {
        const next = clone(state);
        for (const person of next.people) {
            if (person.removed) continue;
            const value = balances[person.id];
            if (!number(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) return { error: 'Pertsona bakoitzarentzat baliozko hasierako saldo bat sartu.' };
            const opening = next.opening[person.id];
            opening.balance = value - (opening.gidatu - opening.bidaiak_portzentaia);
        }
        const openingTotal = next.people.reduce((sum, person) => sum + openingBalance(next.opening[person.id]), 0);
        if (Math.abs(openingTotal) >= 0.02) return { error: 'Hasierako saldo guztiek zero eman behar dute, taldetik ateratako pertsonen saldoak barne.' };
        return validateState(next) ? { state: next } : { error: 'Hasierako saldoak ez dira baliozkoak.' };
    }
    function resetTrips(state, clearOpening = false) {
        const next = clone(state); next.trips = [];
        if (clearOpening) next.people.forEach(person => { next.opening[person.id] = emptyOpening(); });
        return next;
    }
    function emptyState() {
        const state = { version: VERSION, people: clone(DEFAULT_PEOPLE), trips: [], opening: Object.create(null) };
        state.people.forEach(person => { state.opening[person.id] = emptyOpening(); }); return state;
    }
    function peopleMap(people) { const map = new Map(); (people || []).forEach(person => map.set(person.id, person)); return map; }
    function validatePerson(person) { return person && validId(person.id) && typeof person.name === 'string' && person.name.trim().length > 0 && person.name.trim().length <= 80 && typeof person.active === 'boolean'; }
    function validateTrip(trip, people) {
        if (!trip || !validId(trip.id) || !validDate(trip.date) || !validId(trip.driver) || !people.has(trip.driver) || !Array.isArray(trip.passengers) || trip.passengers.length === 0 || trip.passengers.length > 8) return false;
        const seen = new Set(); return trip.passengers.every(id => validId(id) && people.has(id) && !seen.has(id) && seen.add(id)) && trip.passengers.includes(trip.driver);
    }
    function validateState(state) {
        if (!state || state.version !== VERSION || !Array.isArray(state.people) || !Array.isArray(state.trips) || !state.opening) return false;
        const ids = new Set();
        const names = new Set();
        const tripIds = new Set();
        for (const person of state.people) {
            const normalizedName = person && typeof person.name === 'string' ? person.name.trim().toLocaleLowerCase() : '';
            if (!validatePerson(person) || ids.has(person.id) || names.has(normalizedName)) return false; ids.add(person.id); names.add(normalizedName);
            if (!Object.prototype.hasOwnProperty.call(state.opening, person.id)) return false;
            const opening = state.opening[person.id]; if (!opening || !Number.isSafeInteger(opening.gidatu) || opening.gidatu < 0 || !Number.isSafeInteger(opening.bidaiak_guztira) || opening.bidaiak_guztira < 0 || opening.gidatu > opening.bidaiak_guztira || !number(opening.bidaiak_portzentaia) || opening.bidaiak_portzentaia < 0 || opening.bidaiak_portzentaia > opening.bidaiak_guztira) return false;
            if (Object.prototype.hasOwnProperty.call(opening, 'balance') && (!number(opening.balance) || Math.abs(opening.balance) > Number.MAX_SAFE_INTEGER)) return false;
        }
        const people = peopleMap(state.people); return state.trips.every(trip => { if (!trip || !validateTrip(trip, people) || tripIds.has(trip.id)) return false; tripIds.add(trip.id); return true; });
    }
    function tripContribution(state) {
        const result = Object.create(null); state.people.forEach(person => { result[person.id] = emptyOpening(); });
        state.trips.forEach(trip => { result[trip.driver].gidatu += 1; const share = 1 / trip.passengers.length; trip.passengers.forEach(id => { result[id].bidaiak_guztira += 1; result[id].bidaiak_portzentaia += share; }); });
        return result;
    }
    function calculateSummary(state) {
        const result = Object.create(null); const contributions = tripContribution(state);
        state.people.forEach(person => { const opening = state.opening[person.id] || emptyOpening(); const trip = contributions[person.id]; const gidatu = opening.gidatu + trip.gidatu; const bidaiak = opening.bidaiak_guztira + trip.bidaiak_guztira; const participation = opening.bidaiak_portzentaia + trip.bidaiak_portzentaia; result[person.id] = { gidatu, bidaiak_guztira: bidaiak, bidaiak_portzentaia: participation, emaitza: openingBalance(opening) + trip.gidatu - trip.bidaiak_portzentaia }; });
        return result;
    }
    function roundedBalances(summary) {
        const entries = Object.entries(summary).map(([id, values]) => {
            const scaled = values.emaitza * 100;
            const cents = Math.sign(scaled) * Math.floor(Math.abs(scaled) + 0.5 + 1e-9);
            return { id, cents, remainder: scaled - cents };
        });
        // Ignore only sub-two-cent import/floating residue; larger ledger differences need explicit correction.
        if (Math.abs(entries.reduce((sum, entry) => sum + summary[entry.id].emaitza, 0)) < 0.02) {
            let difference = entries.reduce((sum, entry) => sum + entry.cents, 0);
            while (difference !== 0) {
                const direction = difference > 0 ? -1 : 1;
                entries.sort((a, b) => {
                    const cost = direction < 0 ? a.remainder - b.remainder : b.remainder - a.remainder;
                    if (Math.abs(cost) > 1e-9) return cost;
                    // Equal-cost corrections grow the balance's magnitude, so a legacy
                    // -0.16/+0.17 pair becomes -0.17/+0.17 regardless of IDs or float noise.
                    const growth = entry => Math.abs(entry.cents + direction) - Math.abs(entry.cents);
                    return growth(b) - growth(a) || a.id.localeCompare(b.id);
                });
                entries[0].cents += direction;
                entries[0].remainder -= direction;
                difference += direction;
            }
        }
        return Object.fromEntries(entries.map(entry => [entry.id, entry.cents / 100]));
    }
    function suggestDrivers(state, participantIds) {
        const selected = new Set(participantIds);
        const candidates = state.people.filter(person => person.active && selected.has(person.id));
        if (candidates.length < 2) return [];
        const summary = calculateSummary(state);
        const lowest = Math.min(...candidates.map(person => summary[person.id].emaitza));
        return candidates.filter(person => Math.abs(summary[person.id].emaitza - lowest) < 1e-9);
    }
    function normalizeLegacyTrip(trip, people) {
        if (!trip || (typeof trip.id !== 'string' && typeof trip.id !== 'number') || !validId(String(trip.id)) || !validDate(trip.data) || !validId(trip.gidaria) || !people.has(trip.gidaria) || !Array.isArray(trip.bidaiariak)) return null;
        const normalized = { id: String(trip.id), date: trip.data, driver: trip.gidaria, passengers: trip.bidaiariak.slice() };
        return validateTrip(normalized, people) ? normalized : null;
    }
    function migrateLegacy(summaryRaw, historyRaw, stateRaw) {
        const defaults = emptyState(); let summary = summaryRaw; let history = historyRaw;
        if (summary === null && history === null && stateRaw !== null) {
            if (!stateRaw || stateRaw.version !== 1 || !Array.isArray(stateRaw.people) || !Array.isArray(stateRaw.trips)) return { error: 'Ezin izan dira gordetako datuak egiaztatu.' };
            if (!stateRaw.people.every(person => person && typeof person === 'object') || !stateRaw.trips.every(trip => trip && typeof trip === 'object')) return { error: 'Gordetako pertsonen edo bidaien egitura ez da baliozkoa.' };
            const people = stateRaw.people.map(person => ({ id: person.id, name: person.name || person.izena, active: person.active !== false, default: Boolean(person.default) })); const ids = new Set(people.map(person => person.id));
            if (!people.every(validatePerson) || ids.size !== people.length) return { error: 'Gordetako pertsonen egitura ez da baliozkoa.' };
            const map = peopleMap(people); const trips = stateRaw.trips.map(trip => ({ id: (typeof trip.id === 'string' || typeof trip.id === 'number') ? String(trip.id) : trip.id, date: trip.date || trip.data, driver: trip.driver || trip.gidaria, passengers: trip.passengers || trip.bidaiariak }));
            const tripIds = new Set(); if (!trips.every(trip => validateTrip(trip, map) && !tripIds.has(trip.id) && tripIds.add(trip.id))) return { error: 'Gordetako bidaiaren egitura ez da baliozkoa.' };
            const migrated = { version: VERSION, people, trips, opening: Object.create(null) }; people.forEach(person => { migrated.opening[person.id] = emptyOpening(); }); if (!validateState(migrated)) return { error: 'Gordetako aplikazio-egoera ez da baliozkoa.' }; return { state: migrated, migrated: true };
        }
        if (summary === null && history === null) return { state: defaults };
        if (history === null || !Array.isArray(history) || (summary !== null && typeof summary !== 'object')) return { error: 'Gordetako datuak osatu gabe edo hondatuta daude.' };
        const people = clone(DEFAULT_PEOPLE); const map = peopleMap(people); const trips = history.map(trip => normalizeLegacyTrip(trip, map));
        const tripIds = new Set(); if (trips.some(trip => { if (!trip || tripIds.has(trip.id)) return true; tripIds.add(trip.id); return false; })) return { error: 'Historialeko bidaiaren bat ez da baliozkoa.' };
        const reconstructed = { version: VERSION, people, trips, opening: Object.create(null) }; people.forEach(person => { reconstructed.opening[person.id] = emptyOpening(); }); const contribution = tripContribution(reconstructed);
        if (summary === null) return { state: reconstructed, migrated: true };
        const epsilon = 1e-9;
        for (const person of people) {
            if (!Object.prototype.hasOwnProperty.call(summary, person.id)) return { error: 'Laburpeneko datuak ez dira baliozkoak.' };
            const old = summary[person.id];
            if (!old || !Number.isSafeInteger(old.gidatu) || old.gidatu < 0 || !Number.isSafeInteger(old.bidaiak_guztira) || old.bidaiak_guztira < 0 || old.gidatu > old.bidaiak_guztira || !number(old.bidaiak_portzentaia) || old.bidaiak_portzentaia < -epsilon || old.bidaiak_portzentaia > old.bidaiak_guztira + epsilon) return { error: 'Laburpeneko datuak ez dira baliozkoak.' };
            const residual = { gidatu: old.gidatu - contribution[person.id].gidatu, bidaiak_guztira: old.bidaiak_guztira - contribution[person.id].bidaiak_guztira, bidaiak_portzentaia: old.bidaiak_portzentaia - contribution[person.id].bidaiak_portzentaia };
            if (residual.gidatu < -epsilon || residual.bidaiak_guztira < -epsilon || residual.bidaiak_portzentaia < -epsilon || !Number.isInteger(residual.gidatu) || !Number.isInteger(residual.bidaiak_guztira)) return { error: 'Laburpenaren eta historialaren arteko datuak ez datoz bat.' };
            reconstructed.opening[person.id] = { gidatu: Math.abs(residual.gidatu) < epsilon ? 0 : residual.gidatu, bidaiak_guztira: Math.abs(residual.bidaiak_guztira) < epsilon ? 0 : residual.bidaiak_guztira, bidaiak_portzentaia: Math.abs(residual.bidaiak_portzentaia) < epsilon ? 0 : residual.bidaiak_portzentaia };
        }
        if (!validateState(reconstructed)) return { error: 'Laburpenaren eta historialaren arteko datuak ez datoz bat.' };
        return { state: reconstructed, migrated: true };
    }
    function parseStored(storage) {
        let stateRaw = null; let summaryRaw = null; let historyRaw = null; let stateText = null; let summaryText = null; let historyText = null;
        try { stateText = storage.getItem(STATE_KEY); } catch (_) { return { error: 'Gordetako datuak ezin izan dira irakurri.' }; }
        if (stateText !== null) { try { stateRaw = JSON.parse(stateText); } catch (_) { stateRaw = null; } if (stateRaw && stateRaw.version === VERSION) return validateState(stateRaw) ? { state: stateRaw } : { error: 'Gordetako aplikazio-egoera ez da baliozkoa.', raw: { stateRaw } }; if (stateRaw && stateRaw.version !== 1) return { error: 'Gordetako aplikazio-egoeraren bertsioa ez da bateragarria.', raw: { stateRaw } }; }
        try { summaryText = storage.getItem(SUMMARY_KEY); historyText = storage.getItem(HISTORY_KEY); summaryRaw = summaryText === null ? null : JSON.parse(summaryText); historyRaw = historyText === null ? null : JSON.parse(historyText); } catch (_) { return { error: 'Gordetako datuak ezin izan dira irakurri.', raw: { stateRaw, summaryRaw, historyRaw } }; }
        if ((stateText !== null && stateRaw === null) || (summaryText !== null && summaryRaw === null) || (historyText !== null && historyRaw === null)) return { error: 'Gordetako datuak hondatuta daude.', raw: { stateRaw, summaryRaw, historyRaw } };
        if (summaryText !== null && historyText === null) historyRaw = [];
        const result = migrateLegacy(summaryRaw, historyRaw, stateRaw); if (result.state && !validateState(result.state)) return { error: 'Gordetako migrazioaren emaitza ez da baliozkoa.', raw: { stateRaw, summaryRaw, historyRaw } }; return result;
    }
    function addPerson(state, name) { const clean = String(name || '').trim(); if (!clean || clean.length > 80) return { error: 'Izena beharrezkoa da.' }; if (state.people.some(person => person.name.toLocaleLowerCase() === clean.toLocaleLowerCase())) return { error: 'Pertsona hori dagoeneko badago.' }; const person = { id: makeId(), name: clean, active: true, default: false }; state.people.push(person); state.opening[person.id] = emptyOpening(); return { person }; }
    function renamePerson(state, id, name) { const clean = String(name || '').trim(); if (!clean || clean.length > 80) return { error: 'Izena beharrezkoa da (gehienez 80 karaktere).' }; const person = state.people.find(item => item.id === id); if (!person) return { error: 'Pertsona ez da aurkitu.' }; if (state.people.some(item => item.id !== id && item.name.trim().toLocaleLowerCase() === clean.toLocaleLowerCase())) return { error: 'Pertsona hori dagoeneko badago.' }; person.name = clean; return { person }; }
    function removePerson(state, id) { const person = state.people.find(item => item.id === id); if (!person) return { error: 'Pertsona ez da aurkitu.' }; const opening = state.opening[id] || emptyOpening(); const used = Boolean(person.linkedUid) || state.trips.some(trip => trip.driver === id || trip.passengers.includes(id)) || opening.gidatu > 0 || opening.bidaiak_guztira > 0 || opening.bidaiak_portzentaia > 0 || (opening.balance ?? 0) !== 0; if (used) { person.active = false; return { archived: true }; } state.people = state.people.filter(item => item.id !== id); delete state.opening[id]; return { removed: true }; }
    function restoreDefaults(state) { DEFAULT_PEOPLE.forEach(defaultPerson => { const existing = state.people.find(person => person.id === defaultPerson.id || person.name.trim().toLocaleLowerCase() === defaultPerson.name.toLocaleLowerCase()); if (existing) existing.active = true; else { state.people.push(clone(defaultPerson)); state.opening[defaultPerson.id] = emptyOpening(); } }); }

    const api = { VERSION, STATE_KEY, SUMMARY_KEY, HISTORY_KEY, DEFAULT_PEOPLE, emptyState, validateState, validateImport: validateState, calculateSummary, roundedBalances, suggestDrivers, parseStored, migrateLegacy, addPerson, renamePerson, removePerson, restoreDefaults, todayString, openingBalance, setOpeningBalances, resetTrips };
    root.KotxeaLogic = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof document === 'undefined') return;

    let state = null; let readOnly = false; let snapshot = null; let storage; let editingTripIds = []; let personEditor = null; let historyCalendarMonth = new Date();
    try { storage = root.localStorage; } catch (_) { storage = null; }
    function el(id) { return document.getElementById(id); }
    function canManageGroup() { return Boolean(root.KotxeaCloud && root.KotxeaCloud.canManageGroup()); }
    function canEditPersonName(person) {
        if (readOnly || !person || person.removed) return false;
        const cloud = root.KotxeaCloud;
        const uid = cloud?.currentUser()?.uid;
        return canManageGroup() || Boolean(person.active && uid && person.linkedUid === uid && cloud.currentMember()?.personId === person.id);
    }
    function canModifyTrip(trip) { return canManageGroup() || Boolean(trip && trip.createdBy && trip.createdBy === root.KotxeaCloud?.currentUser()?.uid); }
    function showScreen(name) {
        document.querySelectorAll('[data-screen]').forEach(screen => {
            const active = screen.dataset.screen === name;
            screen.hidden = !active;
            screen.classList.toggle('is-active', active);
        });
        document.querySelectorAll('[data-screen-target]').forEach(button => {
            const active = button.dataset.screenTarget === name;
            button.classList.toggle('is-active', active);
            if (active) button.setAttribute('aria-current', 'page');
            else button.removeAttribute('aria-current');
        });
    }
    function setStatus(message, loadFailed = false) {
        const target = el('appStatus');
        target.textContent = message || ''; target.hidden = !message;
        if (loadFailed && !el('startupWarning').hidden) el('startupWarning').textContent = 'Datuak ezin izan dira kargatu. Jarraitu beheko oharrari berreskuratzeko.';
    }
    function formatNumber(value) {
        const rounded = Number(value.toFixed(2));
        return rounded.toLocaleString('eu-ES', { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
    }
    function renderLatestTrip() {
        const target = el('latestTripNote');
        if (!target) return;
        const latestDate = state.trips.reduce((latest, trip) => trip.date > latest ? trip.date : latest, '');
        const latestTrips = state.trips.filter(trip => trip.date === latestDate);
        target.hidden = latestTrips.length === 0;
        if (!latestTrips.length) return;
        const dateLabel = new Date(latestDate + 'T00:00:00').toLocaleDateString('eu-ES');
        const people = peopleMap(state.people);
        const records = latestTrips.map(trip => {
            const driver = people.get(trip.driver)?.name || trip.driver;
            const passengers = trip.passengers.map(id => people.get(id)?.name || id).join(', ');
            return driver + ': ' + passengers;
        }).join(' · ');
        target.textContent = 'Azken bidaia eguna: ' + dateLabel + ' · ' + latestTrips.length + ' bidaia: ' + records;
    }
    function renderSummary() {
        if (!state) return;
        renderLatestTrip();
        const summary = calculateSummary(state);
        const visiblePeople = state.people.filter(person => !person.removed);
        const removedBalance = state.people.filter(person => person.removed).reduce((sum, person) => sum + summary[person.id].emaitza, 0);
        const visibleSummary = Object.fromEntries(visiblePeople.map(person => [person.id, summary[person.id]]));
        if (state.people.some(person => person.removed)) visibleSummary.__removed = { emaitza: removedBalance };
        const roundedValues = roundedBalances(visibleSummary);
        const balances = el('balanceList');
        const group = el('groupList');
        balances.replaceChildren();
        group.replaceChildren();
        const balanceCards = new Map();
        visiblePeople.forEach(person => {
            const values = summary[person.id];
            const rounded = roundedValues[person.id];
            const card = document.createElement('li');
            card.className = 'balance-card';
            card.dataset.personId = person.id;
            card.dataset.balance = rounded < 0 ? 'negative' : rounded > 0 ? 'positive' : 'balanced';
            const heading = document.createElement('div');
            heading.className = 'person-heading';
            const name = document.createElement('h3');
            name.textContent = person.name;
            heading.append(name);
            if (!person.active) {
                const archived = document.createElement('span');
                archived.className = 'archived-label';
                archived.textContent = 'Artxibatua';
                heading.append(archived);
            }
            const result = document.createElement('div');
            result.className = 'balance-result';
            const value = document.createElement('strong');
            value.className = 'balance-value';
            value.id = 'emaitza-' + person.id;
            value.textContent = formatNumber(rounded);
            const label = document.createElement('span');
            label.className = 'balance-label';
            label.textContent = rounded < 0 ? 'Gidatzea falta zaio' : rounded > 0 ? 'Dagokiona baino gehiago gidatu du' : 'Orekan';
            result.append(value, label);
            const details = document.createElement('details');
            const toggle = document.createElement('summary');
            toggle.textContent = 'Bidaien xehetasunak';
            const stats = document.createElement('dl');
            stats.className = 'trip-stats';
            [
                ['Bidaiak guztira', 'bidaiak-guztira', values.bidaiak_guztira],
                ['Gidatzen', 'gidatu', values.gidatu],
                ['Bidaiari gisa', 'passenger', values.bidaiak_guztira - values.gidatu]
            ].forEach(([text, id, count]) => {
                const item = document.createElement('div');
                const term = document.createElement('dt');
                term.textContent = text;
                const amount = document.createElement('dd');
                amount.id = id + '-' + person.id;
                amount.textContent = count;
                item.append(term, amount);
                stats.append(item);
            });
            const initial = document.createElement('p'); initial.className = 'help';
            initial.textContent = 'Hasierako saldoa: ' + formatNumber(openingBalance(state.opening[person.id])) + '. Excel-eko saldoak ez du bidaia-kontagailurik gehitzen.';
            details.append(toggle, initial, stats);
            card.append(heading, result, details);
            balanceCards.set(person.id, card);

            const member = document.createElement('li');
            const memberHeading = document.createElement('div');
            memberHeading.className = 'person-heading';
            const memberName = document.createElement('span');
            memberName.textContent = person.name;
            memberHeading.append(memberName);
            if (!person.active) memberHeading.append(heading.querySelector('.archived-label').cloneNode(true));
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'secondary-button';
            button.textContent = 'Kendu';
            button.hidden = !canManageGroup();
            button.setAttribute('aria-label', person.name + ': ' + button.textContent);
            button.dataset.personId = person.id;
            button.addEventListener('click', togglePerson);
            const actions = document.createElement('div');
            actions.className = 'person-actions';
            const editButton = document.createElement('button');
            editButton.type = 'button';
            editButton.className = 'secondary-button';
            editButton.textContent = 'Izena aldatu';
            editButton.hidden = !canEditPersonName(person);
            editButton.setAttribute('aria-label', person.name + ': izena aldatu');
            editButton.dataset.personId = person.id;
            editButton.addEventListener('click', openPersonEditor);
            actions.append(editButton, button);
            member.append(memberHeading, actions);
            group.append(member);
        });
        visiblePeople.sort((a, b) => Number(b.active) - Number(a.active)
            || summary[a.id].emaitza - summary[b.id].emaitza
            || a.name.localeCompare(b.name, 'eu'));
        visiblePeople.forEach((person, index) => {
            const card = balanceCards.get(person.id);
            if (person.active) {
                const rank = document.createElement('span');
                rank.className = 'balance-rank';
                const rankLabel = document.createElement('span');
                rankLabel.className = 'sr-only';
                rankLabel.textContent = 'Gidatzeko txanda ';
                rank.append(rankLabel, String(index + 1));
                card.prepend(rank);
            }
            balances.append(card);
        });
        if (state.people.some(person => person.removed) && roundedValues.__removed !== 0) {
            const removed = document.createElement('li');
            removed.className = 'balance-card';
            removed.dataset.balance = roundedValues.__removed < 0 ? 'negative' : roundedValues.__removed > 0 ? 'positive' : 'balanced';
            removed.textContent = 'Taldetik ateratakoen saldoa: ' + formatNumber(roundedValues.__removed);
            balances.append(removed);
        }
    }
    function tripIdField() { return el('editTripId') || el('hiddenEditTripId'); }
    function renderPeopleChoices(extraIds) {
        if (!state) return; const driver = el('nor');
        const selectedParticipants = new Set([...document.querySelectorAll('input[name="bidaiariak"]:checked')].map(input => input.value));
        const included = new Set((extraIds || editingTripIds).concat(state.people.filter(person => person.active).map(person => person.id)));
        if (driver) { const selected = driver.value; driver.innerHTML = ''; state.people.filter(person => included.has(person.id)).forEach(person => driver.add(new Option(person.name + (person.active ? '' : ' (artxibatua)'), person.id))); if ([...driver.options].some(option => option.value === selected)) driver.value = selected; }
        const container = el('bidaiariakZerrenda');
        if (container) { container.innerHTML = ''; state.people.filter(person => included.has(person.id)).forEach(person => { const label = document.createElement('label'); const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.name = 'bidaiariak'; checkbox.value = person.id; checkbox.id = 'participant-' + person.id; checkbox.checked = selectedParticipants.has(person.id); label.append(checkbox, ' ' + person.name + (person.active ? '' : ' (artxibatua)')); container.appendChild(label); }); }
        updateDriverCheckbox();
        el('formControls').disabled = readOnly || included.size === 0;
        if (included.size === 0) setStatus('Ez dago pertsona aktiborik; gehitu edo berreskuratu pertsona bat bidaia berriak sortzeko.');
    }
    function renderDriverSuggestion() {
        const target = el('driverSuggestion');
        target.hidden = Boolean(el('editTripId').value);
        if (target.hidden || !state) return;
        const selected = [...document.querySelectorAll('input[name="bidaiariak"]:checked')].map(input => input.value);
        const suggested = suggestDrivers(state, selected);
        const summary = calculateSummary(state);
        target.textContent = suggested.length
            ? 'Gidatzeko proposamena: ' + suggested.map(person => person.name + ' (' + formatNumber(summary[person.id].emaitza) + ')').join(', ') + '. Balantzerik txikiena duten parte-hartzaile aktiboak.'
            : 'Hautatu gutxienez bi pertsona gidatzeko proposamena ikusteko.';
    }
    function updateDriverCheckbox(reset = false) { const driver = el('nor'); if (!driver) return; document.querySelectorAll('input[name="bidaiariak"]').forEach(checkbox => { if (reset) checkbox.checked = false; if (checkbox.value === driver.value) checkbox.checked = true; checkbox.disabled = checkbox.value === driver.value; }); renderDriverSuggestion(); }
    function renderHistoryPeople() {
        const select = el('historyPerson');
        const selected = select.value;
        select.replaceChildren(new Option('Pertsona guztiak', ''));
        const activePeople = state.people.filter(person => person.active && !person.removed);
        activePeople.forEach(person => select.add(new Option(person.name, person.id)));
        if (activePeople.some(person => person.id === selected)) select.value = selected;
    }
    function renderHistory() {
        const body = el('historialaBody');
        if (!body || !state) return;
        body.replaceChildren();
        const period = el('historialEpea').value;
        const person = el('historyPerson').value;
        const from = el('historyFrom').value;
        const to = el('historyTo').value;
        const custom = period === 'custom';
        el('historyDateRange').hidden = !custom;
        const invalidRange = custom && ((from && !validDate(from)) || (to && !validDate(to)) || (from && to && from > to));
        renderHistoryCalendar();
        const cutoff = new Date();
        cutoff.setHours(0, 0, 0, 0);
        cutoff.setDate(cutoff.getDate() - 30);
        const trips = invalidRange ? [] : state.trips.slice().reverse()
            .sort((a, b) => b.date.localeCompare(a.date))
            .filter(trip => (!person || trip.passengers.includes(person))
                && (period !== '30' || new Date(trip.date + 'T00:00:00') >= cutoff)
                && (!custom || ((!from || trip.date >= from) && (!to || trip.date <= to))));
        const feedback = el('historyFeedback');
        feedback.textContent = invalidRange ? 'Data-tartea ez da baliozkoa. Hasiera amaiera baino lehenagokoa edo egun berekoa izan behar da.'
            : state.trips.length === 0 ? 'Oraindik ez dago bidaiarik. Gehitu lehen bidaia Bidaia atalean.'
            : trips.length === 0 ? 'Ez dago iragazki horiekin bat datorren bidaiarik. Aldatu edo garbitu iragazkiak.'
            : trips.length + ' bidaia aurkitu dira.';
        feedback.classList.toggle('empty-state', trips.length === 0);
        el('historyTable').hidden = trips.length === 0;
        const people = peopleMap(state.people);
        trips.forEach(trip => {
            const row = body.insertRow();
            [
                ['Data', new Date(trip.date + 'T00:00:00').toLocaleDateString('es-ES')],
                ['Gidaria', people.get(trip.driver)?.name || trip.driver],
                ['Bidaiariak', trip.passengers.map(id => people.get(id)?.name || id).join(', ')]
            ].forEach(([label, text]) => {
                const cell = row.insertCell();
                cell.dataset.label = label;
                cell.textContent = text;
            });
            const actionCell = row.insertCell();
            actionCell.dataset.label = 'Ekintzak';
            const actions = [['Errepikatu', event => editTrip(event, true)]];
            if (canModifyTrip(trip)) actions.push(['Editatu', editTrip], ['Ezabatu', deleteTrip]);
            actions.forEach(([label, handler]) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.textContent = label;
                button.dataset.id = trip.id;
                button.addEventListener('click', handler);
                actionCell.append(button);
            });
        });
    }
    function renderHistoryCalendar() {
        const days = el('historyCalendarDays');
        const title = el('historyCalendarTitle');
        if (!days || !title || !state) return;
        days.replaceChildren();
        const year = historyCalendarMonth.getFullYear();
        const month = historyCalendarMonth.getMonth();
        title.textContent = historyCalendarMonth.toLocaleDateString('eu-ES', { month: 'long', year: 'numeric' });
        const person = el('historyPerson').value;
        const tripsByDate = new Map();
        state.trips.forEach(trip => {
            if (person && !trip.passengers.includes(person)) return;
            tripsByDate.set(trip.date, (tripsByDate.get(trip.date) || 0) + 1);
        });
        const period = el('historialEpea').value;
        const from = el('historyFrom').value;
        const to = el('historyTo').value;
        const selectedDate = period === 'custom' && from && from === to ? from : '';
        const offset = (new Date(year, month, 1).getDay() + 6) % 7;
        for (let i = 0; i < offset; i++) {
            const spacer = document.createElement('span');
            spacer.className = 'history-calendar-spacer';
            spacer.setAttribute('aria-hidden', 'true');
            days.append(spacer);
        }
        const monthLength = new Date(year, month + 1, 0).getDate();
        for (let day = 1; day <= monthLength; day++) {
            const date = year + '-' + String(month + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0');
            const count = tripsByDate.get(date) || 0;
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'history-calendar-day' + (count ? ' has-trips' : '') + (date === selectedDate ? ' is-selected' : '');
            button.setAttribute('aria-pressed', String(date === selectedDate));
            button.setAttribute('aria-label', new Date(year, month, day).toLocaleDateString('eu-ES', { dateStyle: 'full' }) + (count ? ': ' + count + ' bidaia-erregistro' : ': bidaia-erregistrorik ez'));
            const dayNumber = document.createElement('span');
            dayNumber.textContent = String(day);
            button.append(dayNumber);
            if (count) {
                const badge = document.createElement('span');
                badge.className = 'history-calendar-count';
                badge.textContent = String(count);
                badge.setAttribute('aria-hidden', 'true');
                button.append(badge);
            }
            button.addEventListener('click', () => {
                el('historialEpea').value = 'custom';
                el('historyFrom').value = date;
                el('historyTo').value = date;
                renderHistory();
            });
            days.append(button);
        }
    }
    function renderOpeningBalances() {
        const container = el('openingBalances'); container.replaceChildren();
        state.people.filter(person => !person.removed).forEach(person => {
            const field = document.createElement('div'); field.className = 'field';
            const label = document.createElement('label'); label.htmlFor = 'opening-' + person.id;
            label.textContent = person.name + (person.active ? '' : ' (artxibatua)');
            const input = document.createElement('input'); input.id = label.htmlFor;
            input.type = 'text'; input.inputMode = 'decimal'; input.required = true;
            input.dataset.personId = person.id; input.value = String(openingBalance(state.opening[person.id])).replace('.', ',');
            input.setAttribute('aria-describedby', 'openingHelp');
            field.append(label, input); container.append(field);
        });
    }
    function saveOpeningBalances(event) {
        event.preventDefault(); if (readOnly || !canManageGroup()) return;
        const balances = Object.create(null);
        for (const input of el('openingBalances').querySelectorAll('input')) {
            const value = input.value.trim().replace(',', '.');
            if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) { setStatus('Sartu baliozko zenbaki bat; adibidez: -1,25.'); input.focus(); return; }
            balances[input.dataset.personId] = Number(value);
        }
        const result = setOpeningBalances(state, balances);
        if (result.error) { setStatus(result.error); return; }
        persist(result.state);
    }
    function renderAll() { renderSummary(); renderPeopleChoices(); renderHistoryPeople(); renderHistory(); renderOpeningBalances(); }
    async function persist(nextState, recovery = false) {
        if ((!recovery && readOnly) || !validateState(nextState)) { setStatus('Datuak ez dira baliozkoak edo ezin dira aldatu.'); return false; }
        if (root.KotxeaCloud?.currentGroup()) {
            const previous = state;
            const groupId = root.KotxeaCloud.currentGroup().id;
            const previousTripIds = new Set(previous.trips.map(trip => trip.id));
            const uid = root.KotxeaCloud.currentUser()?.uid;
            const member = root.KotxeaCloud.currentMember();
            const authorPerson = member && member.personId ? nextState.people.find(person => person.id === member.personId) : nextState.people.find(person => person.linkedUid === uid);
            nextState.trips.forEach(trip => {
                if (!previousTripIds.has(trip.id) && uid) {
                    trip.createdBy = uid;
                    if (authorPerson) trip.createdByName = authorPerson.name;
                    trip.createdAt = Date.now();
                }
            });
            setStatus('Aldaketak gordetzen…');
            const saved = await root.KotxeaCloud.persistState(previous, nextState);
            if (saved && root.KotxeaCloud.currentGroup()?.id === groupId) {
                state = nextState; renderAll();
                if (JSON.stringify(previous.people) !== JSON.stringify(nextState.people)) await root.KotxeaCloud.refreshManagement();
                setStatus(saved.pending ? 'Bidaia gailuan gorde da; konexioa berrezartzean sinkronizatuko da.' : '');
                return saved;
            }
            return false;
        }
        setStatus('Aukeratu talde bat datuak gordetzeko.');
        return false;
    }
    function resetTripForm() {
        editingTripIds = [];
        el('repeatTripNote').hidden = true;
        el('bidaiForm').reset();
        el('editTripId').value = '';
        el('cancelEditBtn').hidden = true;
        el('tripFormTitle').textContent = 'Bidaia berria';
        el('saveTripBtn').textContent = 'Bidai berria gehitu';
        el('bidaiaData').value = todayString();
        renderPeopleChoices();
        updateDriverCheckbox(true);
    }
    async function togglePerson(event) { if (readOnly || !canManageGroup()) return; const button = event.currentTarget; button.disabled = true; try { await root.KotxeaCloud.removeGroupPerson(button.dataset.personId); } finally { button.disabled = false; } }
    function openPersonEditor(event) {
        const person = state?.people.find(item => item.id === event.currentTarget.dataset.personId);
        if (!canEditPersonName(person)) return;
        personEditor = { personId: person.id, groupId: root.KotxeaCloud.currentGroup().id };
        el('editPersonName').value = person.name;
        el('editPersonFeedback').textContent = '';
        el('editPersonDialog').showModal();
        el('editPersonName').focus();
        el('editPersonName').select();
    }
    async function savePersonName(event) {
        event.preventDefault();
        const editor = personEditor;
        const submit = el('savePersonNameButton');
        if (!editor || submit.disabled) return;
        const person = state?.people.find(item => item.id === editor.personId);
        if (editor.groupId !== root.KotxeaCloud.currentGroup()?.id || !canEditPersonName(person)) {
            el('editPersonDialog').close();
            return;
        }
        const next = clone(state);
        const result = renamePerson(next, editor.personId, el('editPersonName').value);
        if (result.error) { el('editPersonFeedback').textContent = result.error; el('editPersonName').focus(); return; }
        submit.disabled = true;
        try {
            const saved = result.person.name === person.name || await persist(next);
            if (personEditor !== editor) return;
            if (saved) el('editPersonDialog').close();
            else el('editPersonFeedback').textContent = 'Ezin izan da izena gorde. Saiatu berriro.';
        } finally { submit.disabled = false; }
    }
    let tripSavedTimer;
    function showTripSaved(pending = false) {
        const dialog = el('tripSavedDialog');
        el('tripSavedTitle').textContent = pending ? 'Bidaia gailuan gordeta' : 'Bidaia gordeta!';
        el('tripSavedMessage').textContent = pending
            ? 'Bidaia gailuan gorde da. Konexioa berrezartzean sinkronizatuko da.'
            : 'Bidaia ondo gorde da.';
        clearTimeout(tripSavedTimer);
        if (!dialog.open) dialog.showModal();
        tripSavedTimer = setTimeout(() => { if (dialog.open) dialog.close(); }, 2000);
    }
    function submitTrip(event) {
        event.preventDefault(); if (readOnly) return; const date = el('bidaiaData').value; const driver = el('nor').value; const passengers = [...document.querySelectorAll('input[name="bidaiariak"]:checked')].map(input => input.value);
        const editId = tripIdField()?.value; if (!validDate(date)) { alert('Hautatu baliozko data bat.'); return; } if (passengers.length > 8) { alert('Gehienez 8 pertsona erregistra daitezke auto berean.'); return; } if (!driver || passengers.length === 0 || !passengers.includes(driver)) { alert('Gidaria bidaiarien artean hautatu behar duzu.'); return; }
        const next = clone(state); if (editId) { const trip = next.trips.find(item => String(item.id) === String(editId)); if (!trip) return; trip.date = date; trip.driver = driver; trip.passengers = passengers; } else next.trips.push({ id: makeId(), date, driver, passengers });
        persist(next).then(saved => { if (saved) { resetTripForm(); showTripSaved(Boolean(saved.pending)); } });
    }
    function editTrip(event, repeat = false) {
        const trip = state.trips.find(item => item.id === event.currentTarget.dataset.id);
        if (!trip || readOnly) return;
        const participants = repeat ? trip.passengers.filter(id => state.people.some(person => person.id === id && person.active)) : trip.passengers;
        if (participants.length === 0) { setStatus('Bidaia honetako pertsona guztiak artxibatuta daude. Aktibatu pertsona bat Taldea atalean.'); return; }
        showScreen('trip');
        editingTripIds = repeat ? [] : participants.slice(); renderPeopleChoices(editingTripIds);
        el('bidaiaData').value = repeat ? todayString() : trip.date;
        el('nor').value = participants.includes(trip.driver) ? trip.driver : participants[0];
        el('editTripId').value = repeat ? '' : trip.id;
        el('cancelEditBtn').hidden = false;
        el('tripFormTitle').textContent = repeat ? 'Bidaia errepikatu' : 'Bidaia aldatu';
        el('saveTripBtn').textContent = repeat ? 'Bidai berria gehitu' : 'Aldaketak gorde';
        el('repeatTripNote').hidden = !repeat;
        el('repeatTripNote').textContent = 'Gaurko kopia prest dago. Egiaztatu data, gidaria eta parte-hartzaileak gorde aurretik.' + (participants.length < trip.passengers.length ? ' Artxibatutako pertsonak ez dira sartu; egiaztatu gidaria ere.' : '');
        document.querySelectorAll('input[name="bidaiariak"]').forEach(input => { input.checked = participants.includes(input.value); });
        updateDriverCheckbox(); el('bidaiaData').focus();
    }
    function deleteTrip(event) {
        if (readOnly || !confirm('Ziur zaude bidaia hau ezabatu nahi duzula?')) return;
        const id = event.currentTarget.dataset.id;
        const next = clone(state); next.trips = next.trips.filter(trip => trip.id !== id);
        persist(next).then(saved => { if (saved && el('editTripId').value === id) resetTripForm(); });
    }
    function importState(event) {
        if (!canManageGroup()) { setStatus('Taldeko administratzaile batek soilik inporta ditzake datuak.'); event.target.value = ''; return; }
        const file = event.target.files[0]; event.target.value = ''; if (!file) return;
        const reader = new FileReader();
        reader.onerror = () => setStatus('Ezin izan da fitxategia irakurri.');
        reader.onload = () => {
            let imported;
            try { imported = JSON.parse(reader.result); } catch (_) { setStatus('Inportatutako fitxategia ez da JSON baliozkoa.'); return; }
            if (!validateState(imported)) { setStatus('Inportatutako datuak ez dira baliozkoak.'); return; }
            if (confirm('Inportazioak uneko datuak ordezkatuko ditu. Egin kopia bat lehenik. Jarraitu?')) persist(clone(imported), readOnly).then(saved => { if (saved) resetTripForm(); });
        };
        reader.readAsText(file);
    }
    function exportState() {
        let payload;
        try { payload = JSON.stringify(state || { raw: storage?.getItem(STATE_KEY), summary: storage?.getItem(SUMMARY_KEY), history: storage?.getItem(HISTORY_KEY) }, null, 2); }
        catch (_) { setStatus('Ezin izan dira datuak irakurri kopia egiteko.'); return; }
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([payload], { type: 'application/json' }));
        link.download = 'kotxea-' + todayString() + '.json';
        link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }
    function resetState(clearOpening = true) {
        if (!canManageGroup()) { setStatus('Taldeko administratzaile batek soilik berrezar ditzake datuak.'); return; }
        if (!clearOpening && (readOnly || !state)) return;
        const message = clearOpening
            ? 'Bidaia guztiak eta hasierako saldoak ezabatuko dira. Denak zerotik hasiko dira. Pertsonak mantenduko dira. Jarraitu?'
            : 'Aplikazioan erregistratutako bidaia guztiak ezabatuko dira eta hasierako saldoetara itzuliko zara. Pertsonak mantenduko dira. Jarraitu?';
        if (!confirm(message)) return;
        const next = resetTrips(state || emptyState(), clearOpening);
        persist(next, readOnly).then(saved => { if (saved) resetTripForm(); });
    }
    let readyListenersBound = false;
    function bindReadyListeners() {
        const manager = canManageGroup();
        el('openingForm').closest('details').hidden = !manager;
        document.querySelector('.reset-tools').hidden = !manager;
        el('importFileLabel').hidden = !manager;
        el('importFile').hidden = !manager;
        el('importFile').disabled = !manager;
        el('openingControls').disabled = false;
        el('resetToOpeningBtn').disabled = false;
        if (readyListenersBound) return;
        readyListenersBound = true;
        el('nor').addEventListener('change', () => updateDriverCheckbox());
        el('historialEpea').addEventListener('change', renderHistory);
        el('historyPerson').addEventListener('change', renderHistory);
        ['historyFrom', 'historyTo'].forEach(id => el(id).addEventListener('input', renderHistory));
        el('historyMonthPrev').addEventListener('click', () => { historyCalendarMonth = new Date(historyCalendarMonth.getFullYear(), historyCalendarMonth.getMonth() - 1, 1); renderHistoryCalendar(); });
        el('historyMonthNext').addEventListener('click', () => { historyCalendarMonth = new Date(historyCalendarMonth.getFullYear(), historyCalendarMonth.getMonth() + 1, 1); renderHistoryCalendar(); });
        el('clearHistoryFilters').addEventListener('click', () => {
            el('historialEpea').value = 'guztia';
            el('historyPerson').value = '';
            el('historyFrom').value = '';
            el('historyTo').value = '';
            renderHistory();
        });
        el('bidaiariakZerrenda').addEventListener('change', renderDriverSuggestion);
        el('bidaiForm').addEventListener('submit', submitTrip);
        el('openingForm').addEventListener('submit', saveOpeningBalances);
        el('editPersonForm').addEventListener('submit', savePersonName);
        el('editPersonDialog').addEventListener('close', () => { personEditor = null; });
        el('cancelEditBtn').addEventListener('click', resetTripForm);
    }
    function setup() {
        const themeToggle = el('themeToggle');
        function applyTheme(theme) {
            const isLight = theme === 'light';
            document.documentElement.dataset.theme = isLight ? 'light' : 'dark';
            themeToggle.setAttribute('aria-label', isLight ? 'Gai ilunera aldatu' : 'Gai argira aldatu');
            themeToggle.setAttribute('title', isLight ? 'Gai ilunera aldatu' : 'Gai argira aldatu');
            themeToggle.setAttribute('aria-pressed', String(isLight));
            el('themeIcon').textContent = isLight ? '☾' : '☀';
        }
        applyTheme(document.documentElement.dataset.theme);
        themeToggle.addEventListener('click', () => {
            const nextTheme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
            applyTheme(nextTheme);
            try { localStorage.setItem('kotxea-theme', nextTheme); } catch (_) {}
        });
        document.querySelectorAll('[data-screen-target]').forEach(button => {
            button.addEventListener('click', () => showScreen(button.dataset.screenTarget));
        });
        el('exportBtn')?.addEventListener('click', exportState); el('importFile')?.addEventListener('change', importState); el('resetBtn')?.addEventListener('click', () => resetState(true));
        el('resetToOpeningBtn').addEventListener('click', () => resetState(false));
        if (!root.KotxeaCloud) { setStatus('Ezin izan da taldea kargatu. Orria berritu eta saiatu berriro.'); return; }
        root.KotxeaCloud.start({
            onState: (nextState) => {
                state = nextState; readOnly = false;
                renderAll(); resetTripForm(); bindReadyListeners();
                el('startupWarning').hidden = true;
            },
            onStatus: setStatus
        }).catch(error => {
            console.error('Kotxea startup failed', error);
            const warning = el('startupWarning');
            warning.textContent = 'Kotxea ezin izan da abiarazi. Egiaztatu Interneteko konexioa eta saiatu berriro.';
            warning.hidden = false;
        });
    }
    root.addEventListener('DOMContentLoaded', setup);
}(typeof window !== 'undefined' ? window : globalThis));
