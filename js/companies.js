/* ==========================================
   🏥 კომპანიები: მთავარი კლიენტები, მათი საკონტაქტო პირები და სრული ისტორია
   companies/{id}               — კომპანიის ბარათი (contacts — მასივი ბარათის შიგნით)
   companies/{id}/events/{id}   — ისტორიის ჩანაწერები (ზარი, შეხვედრა, შეთავაზება, შესყიდვა...)
   Storage companies/{id}/{uid}/ — ჩანაწერებზე მიბმული ფაილები
   ხედავს და ავსებს მთელი გუნდი; კომპანიას შლის მხოლოდ ადმინი, ჩანაწერს — ავტორი ან ადმინი (firestore.rules).
   რეალიზაცია და ლიდები აქ არ კოპირდება — გახსნისას არსებული მონაცემებიდან იკითხება (ს/კ-ით და სახელით).
   ========================================== */
const COMPANY_HEALTH = {
    good: 'კმაყოფილია',
    attention: 'ყურადღება სჭირდება',
    risk: 'დაკარგვის რისკი'
};
const COMPANY_EVENT_TYPES = {
    call: { title: 'ზარი', icon: 'phone' },
    meeting: { title: 'შეხვედრა', icon: 'user' },
    offer: { title: 'შეთავაზება', icon: 'offer', amount: true },
    purchase: { title: 'შესყიდვა', icon: 'order', amount: true },
    service: { title: 'სერვისი', icon: 'check' },
    issue: { title: 'პრობლემა', icon: 'alert' },
    greeting: { title: 'მილოცვა / საჩუქარი', icon: 'gift' },
    note: { title: 'შენიშვნა', icon: 'comment' }
};
const MONTHS_GENITIVE = ['იანვარი', 'თებერვალი', 'მარტი', 'აპრილი', 'მაისი', 'ივნისი', 'ივლისი', 'აგვისტო', 'სექტემბერი', 'ოქტომბერი', 'ნოემბერი', 'დეკემბერი'];
const BIRTHDAY_SOON_DAYS = 30;
const TIMELINE_PAGE = 30;

// ფორმის ველები: მონაცემის ველი → ელემენტის id
const COMPANY_FIELDS = {
    name: 'coName', idCode: 'coIdCode', kind: 'coKind', health: 'coHealth', owner: 'coOwner', phone: 'coPhone', email: 'coEmail',
    website: 'coWebsite', address: 'coAddress', equipment: 'coEquipment', about: 'coAbout', nextDate: 'coNextDate', nextText: 'coNextText'
};
const CONTACT_FIELDS = { name: 'ctName', position: 'ctPosition', phone: 'ctPhone', email: 'ctEmail', note: 'ctNote' };

let companies = [];
let companiesState = 'idle'; // idle | loading | ready | denied | error
let unsubscribeCompanies = null;
let companyId = null;         // გახსნილი კომპანია
let companyEvents = [];
let companyEventsState = 'idle';
let unsubscribeCompanyEvents = null;
let companyTab = 'timeline';
let timelineLimit = TIMELINE_PAGE;
let editingCompany = null;    // null — ახალი
let editingContactId = null;
let editingEvent = null;
let eventFiles = [];          // { name, path } ან { name, blob, pending }
let removedEventPaths = [];
let companySaving = false;

/* ---------- ჩატვირთვა ---------- */
function loadCompanies() {
    if (isLocalMode || unsubscribeCompanies) return;
    companiesState = 'loading';
    unsubscribeCompanies = db.collection('companies').onSnapshot(snapshot => {
        companies = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id }));
        companiesState = 'ready';
        updateNavBadges();
        renderCompaniesView();
    }, err => {
        console.error('კომპანიების ჩატვირთვა ვერ მოხერხდა:', err);
        unsubscribeCompanies = null; // გვერდის ხელახლა გახსნა ისევ ცდის
        companiesState = err && err.code === 'permission-denied' ? 'denied' : 'error';
        renderCompaniesView();
    });
}

function stopCompanyEvents() {
    if (unsubscribeCompanyEvents) unsubscribeCompanyEvents();
    unsubscribeCompanyEvents = null;
    companyEvents = [];
    companyEventsState = 'idle';
}

function stopCompanies() {
    if (unsubscribeCompanies) unsubscribeCompanies();
    unsubscribeCompanies = null;
    stopCompanyEvents();
    companies = [];
    companiesState = 'idle';
    companyId = null;
}

function renderCompaniesView() {
    if (currentView === 'companies') renderCompanies();
    else if (currentView === 'company') renderCompany();
}
// ლიდების ან რეალიზაციის განახლებისას
const refreshCompanies = debounce(renderCompaniesView, 60);

const openedCompany = () => companies.find(c => c.id === companyId) || null;
const myEmailLower = () => String(currentUser && currentUser.email || '').toLowerCase();

/* ---------- გამოთვლები ---------- */
function daysBetween(fromISO, toISO) {
    return Math.round((Date.parse(toISO) - Date.parse(fromISO)) / 86400000);
}

function agoText(iso) {
    const days = daysBetween(iso, localISODate());
    return days <= 0 ? 'დღეს' : days === 1 ? 'გუშინ' : `${days} დღის წინ`;
}

// უახლოეს დაბადების დღემდე დარჩენილი დღეები; md — "MM-DD"
function daysToBirthday(md) {
    const [month, day] = md.split('-').map(Number);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let next = new Date(now.getFullYear(), month - 1, day);
    if (next < today) next = new Date(now.getFullYear() + 1, month - 1, day);
    return Math.round((next - today) / 86400000);
}

const birthdayText = c => `${+c.birthMd.slice(3)} ${MONTHS_GENITIVE[+c.birthMd.slice(0, 2) - 1]}${c.birthYear ? ', ' + c.birthYear : ''}`;
const birthdayIn = days => days === 0 ? 'დღეს' : days === 1 ? 'ხვალ' : `${days} დღეში`;

function upcomingBirthdays() {
    return companies
        .flatMap(co => (co.contacts || []).filter(c => c.birthMd).map(c => ({ company: co, contact: c, days: daysToBirthday(c.birthMd) })))
        .filter(b => b.days <= BIRTHDAY_SOON_DAYS)
        .sort((a, b) => a.days - b.days);
}

const isNextOverdue = co => !!co.nextDate && co.nextDate < localISODate();

// მენიუს მთვლელი: ვადაგასული ნაბიჯები და დღევანდელი დაბადების დღეები (მენეჯერს — თავისი და უპატრონო კომპანიები)
function companiesDueCount() {
    return companies
        .filter(co => isAdmin || !co.owner || co.owner.toLowerCase() === myEmailLower())
        .reduce((n, co) => n + (isNextOverdue(co) ? 1 : 0) + (co.contacts || []).filter(c => c.birthMd && daysToBirthday(c.birthMd) === 0).length, 0);
}

// რეალიზაციის ისტორიიდან ს/კ-ის მიხედვით
function companySales(co) {
    const code = String(co.idCode || '').trim();
    return code ? datedSales().filter(s => String(s.idCode || '').trim() === code) : [];
}

function salesSummary(sales) {
    const d = new Date();
    const yearAgo = isoOfDate(new Date(d.getFullYear() - 1, d.getMonth(), d.getDate()));
    const sum = list => list.reduce((n, s) => n + (+s.amount || 0), 0);
    return { total: sum(sales), year: sum(sales.filter(s => s.iso >= yearAgo)), last: sales.reduce((m, s) => s.iso > m ? s.iso : m, '') };
}

const normalizedClientName = s => String(s || '').toLowerCase().replace(/\(ს\/კ:.*\)/, '').replace(/შპს|სს|["'„“”«».,()-]/g, ' ').replace(/\s+/g, ' ').trim();

// მენეჯერს leadsData-ში მხოლოდ თავისი ლიდები აქვს — სხვისი აქაც არ გამოჩნდება
function companyLeads(co) {
    const name = normalizedClientName(co.name);
    const code = String(co.idCode || '').trim();
    return leadsData
        .filter(l => (code && String(l.clinic || '').includes(code)) || (name && normalizedClientName(l.clinic) === name))
        .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
}

/* ---------- სია ---------- */
function openCompanies() {
    showView('companies');
    loadCompanies();
    renderCompanies();
}

function setCompaniesLayout(layout) {
    savePref('crm_companies_layout', layout);
    renderCompanies();
}

function visibleCompanies() {
    const q = document.getElementById('companySearch').value.trim().toLowerCase();
    const filter = document.getElementById('companyFilter').value;
    return companies
        .filter(co => !q || [co.name, co.idCode, co.kind, co.address, ...(co.contacts || []).flatMap(c => [c.name, c.phone, c.email])].some(v => String(v || '').toLowerCase().includes(q)))
        .filter(co => !filter
            || (filter === 'mine' && String(co.owner || '').toLowerCase() === myEmailLower())
            || (filter === 'care' && (co.health === 'attention' || co.health === 'risk' || isNextOverdue(co))))
        .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ka'));
}

const healthHtml = co => COMPANY_HEALTH[co.health] ? `<span class="health health-${co.health}">${COMPANY_HEALTH[co.health]}</span>` : '';

function nextStepHtml(co) {
    if (!co.nextDate && !co.nextText) return '';
    return `<span class="${isNextOverdue(co) ? 'overdue-badge' : ''}">${co.nextDate ? formatDateDot(co.nextDate) + (isNextOverdue(co) ? ' (გადაცილებული)' : '') : ''}${co.nextDate && co.nextText ? ': ' : ''}${escapeHtml(co.nextText)}</span>`;
}

function companyCardHtml(co) {
    const { year } = salesSummary(companySales(co));
    const contacts = co.contacts || [];
    return `
        <button type="button" class="co-card" onclick="openCompany(${jsArg(co.id)})">
            <span class="co-card-head"><b>${escapeHtml(co.name)}</b>${healthHtml(co)}</span>
            <span class="muted">${escapeHtml([co.kind, co.idCode && 'ს/კ ' + co.idCode].filter(Boolean).join(', '))}</span>
            <dl>
                <dt>საკონტაქტო</dt><dd>${contacts.length ? escapeHtml(contacts[0].name) + (contacts.length > 1 ? ` +${contacts.length - 1}` : '') : 'არ არის'}</dd>
                <dt>ბოლო კონტაქტი</dt><dd>${co.lastEventAt ? agoText(co.lastEventAt) : 'არ არის'}</dd>
                <dt>შესყიდვა, 12 თვე</dt><dd>${formatLariInt(year)} ₾</dd>
                <dt>შემდეგი ნაბიჯი</dt><dd>${nextStepHtml(co) || 'არ არის'}</dd>
            </dl>
        </button>`;
}

function companyRowHtml(co) {
    const { year } = salesSummary(companySales(co));
    const contacts = co.contacts || [];
    return `
        <tr class="row-link" onclick="openCompany(${jsArg(co.id)})">
            <td><button type="button" class="link-btn">${escapeHtml(co.name)}</button><div class="cell-sub">${escapeHtml([co.kind, co.idCode && 'ს/კ ' + co.idCode].filter(Boolean).join(', '))}</div></td>
            <td>${healthHtml(co)}</td>
            <td>${contacts.length ? `${escapeHtml(contacts[0].name)}${contacts.length > 1 ? ` +${contacts.length - 1}` : ''}<div class="cell-sub">${escapeHtml(contacts[0].phone)}</div>` : ''}</td>
            <td>${co.lastEventAt ? agoText(co.lastEventAt) : ''}</td>
            <td>${nextStepHtml(co)}</td>
            <td class="num">${formatLariInt(year)}</td>
            <td class="muted">${escapeHtml(String(co.owner || '').split('@')[0])}</td>
        </tr>`;
}

function companiesEmptyText() {
    return companiesState === 'loading' ? 'კომპანიები იტვირთება...'
        : companiesState === 'denied' ? 'კომპანიების ბაზაზე წვდომა ჯერ არ არის გახსნილი. ადმინისტრატორმა Firebase-ში ახალი წესები (firestore.rules) უნდა გამოაქვეყნოს.'
        : companiesState === 'error' ? 'კომპანიების ჩატვირთვა ვერ მოხერხდა. შეამოწმეთ ინტერნეტი და გახსენით გვერდი თავიდან.'
        : companies.length ? 'ამ ძიებით კომპანია ვერ მოიძებნა.'
        : 'კომპანიები ჯერ არ არის. პირველი დაამატეთ ღილაკით „ახალი კომპანია“.';
}

function renderCompanies() {
    const layout = readPref('crm_companies_layout') === 'list' ? 'list' : 'cards';
    document.querySelectorAll('#companiesLayout button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.layout === layout)));

    const birthdays = upcomingBirthdays();
    const bdBox = document.getElementById('companyBirthdays');
    bdBox.style.display = birthdays.length ? '' : 'none';
    bdBox.innerHTML = birthdays.length ? `
        <div class="panel-head"><h2>უახლოესი დაბადების დღეები</h2><span>${BIRTHDAY_SOON_DAYS} დღის განმავლობაში</span></div>
        <div class="bd-list">${birthdays.map(b => `
            <button type="button" class="${b.days === 0 ? 'today' : ''}" onclick="openCompany(${jsArg(b.company.id)})">${icon('gift')}<span><b>${escapeHtml(b.contact.name)}</b><small>${escapeHtml(b.company.name)}</small></span><span class="bd-when">${birthdayIn(b.days)}</span></button>`).join('')}
        </div>` : '';

    const list = visibleCompanies();
    const box = document.getElementById('companiesList');
    if (!list.length) {
        box.innerHTML = `<p class="empty">${companiesEmptyText()}</p>`;
    } else if (layout === 'cards') {
        box.innerHTML = `<div class="co-grid">${list.map(companyCardHtml).join('')}</div>`;
    } else {
        box.innerHTML = `<div class="panel table-panel"><table class="data-table">
            <thead><tr><th>კომპანია</th><th>მდგომარეობა</th><th>საკონტაქტო</th><th>ბოლო კონტაქტი</th><th>შემდეგი ნაბიჯი</th><th class="num">12 თვე (₾)</th><th>პასუხისმგებელი</th></tr></thead>
            <tbody>${list.map(companyRowHtml).join('')}</tbody></table></div>`;
    }
}

/* ---------- კომპანიის გვერდი ---------- */
function openCompany(id) {
    if (companyId !== id) {
        stopCompanyEvents();
        companyTab = 'timeline';
        timelineLimit = TIMELINE_PAGE;
        document.getElementById('companyEventFilter').value = '';
    }
    companyId = id;
    try { sessionStorage.setItem('crm_company', id); } catch (err) { /* განახლებისას სია გაიხსნება */ }
    showView('company');
    loadCompanies();
    loadCompanyEvents();
    renderCompany();
}

// გვერდის განახლების ან „უკან“ ღილაკის შემდეგ
function reopenCompany() {
    let id = companyId;
    try { id = id || sessionStorage.getItem('crm_company'); } catch (err) { /* სია */ }
    if (id) openCompany(id); else openCompanies();
}

function loadCompanyEvents() {
    if (isLocalMode || unsubscribeCompanyEvents) return;
    companyEventsState = 'loading';
    unsubscribeCompanyEvents = db.collection('companies').doc(companyId).collection('events').onSnapshot(snapshot => {
        companyEvents = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id }));
        companyEventsState = 'ready';
        if (currentView === 'company') renderCompany();
    }, err => {
        console.error('ისტორიის ჩატვირთვა ვერ მოხერხდა:', err);
        unsubscribeCompanyEvents = null;
        companyEventsState = 'error';
        if (currentView === 'company') renderCompany();
    });
}

function setCompanyTab(tab) {
    companyTab = tab;
    renderCompany();
}

function renderCompany() {
    const co = openedCompany();
    document.getElementById('companyBody').style.display = co ? '' : 'none';
    document.getElementById('companyMissing').style.display = co ? 'none' : '';
    if (!co) {
        document.getElementById('companyMissing').innerText = companiesState === 'ready' ? 'ეს კომპანია აღარ არსებობს.' : companiesEmptyText();
        return;
    }
    const sales = companySales(co);
    const summary = salesSummary(sales);
    const leads = companyLeads(co);

    document.getElementById('viewTitle').innerText = co.name;
    document.getElementById('companyHead').innerHTML = `
        <div class="co-title"><h2>${escapeHtml(co.name)}</h2>${healthHtml(co)}</div>
        <p>${escapeHtml([co.kind, co.idCode && 'ს/კ ' + co.idCode, co.owner && 'პასუხისმგებელი: ' + co.owner].filter(Boolean).join(', '))}</p>`;

    const figure = (label, value, note = '') => `<div class="figure"><div class="figure-label">${label}</div><div class="figure-value">${value}</div><div class="figure-note">${note}</div></div>`;
    document.getElementById('companyFigures').innerHTML =
        figure('შესყიდვა, 12 თვე', formatLariInt(summary.year) + ' ₾', `სულ: ${formatLariInt(summary.total)} ₾`) +
        figure('ბოლო შესყიდვა', summary.last ? formatDateDot(summary.last) : '-', summary.last ? agoText(summary.last) : co.idCode ? 'რეალიზაციაში ჩანაწერი არ არის' : 'მიუთითეთ ს/კ') +
        figure('ბოლო კონტაქტი', co.lastEventAt ? formatDateDot(co.lastEventAt) : '-', co.lastEventAt ? agoText(co.lastEventAt) : 'ჩანაწერი არ არის') +
        figure('აქტიური ლიდები', leads.filter(l => !isClosedStage(l.stage)).length, `სულ: ${leads.length}`);

    renderCompanyCare(co);
    document.querySelectorAll('#companyTabs button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tab === companyTab)));
    document.getElementById('companyTimelineTools').style.display = companyTab === 'timeline' ? '' : 'none';
    document.getElementById('companyTabBody').innerHTML = companyTab === 'timeline' ? timelineHtml(sales)
        : companyTab === 'purchases' ? purchasesHtml(co, sales) : companyLeadsHtml(leads);
    renderCompanyContacts(co);
    renderCompanyInfo(co);
}

function renderCompanyCare(co) {
    const has = co.nextDate || co.nextText;
    document.getElementById('companyNext').innerHTML = `
        <div class="panel-head"><h2>შემდეგი ნაბიჯი</h2>${has ? '<button type="button" class="link-btn" onclick="completeNextStep()">შესრულდა</button>' : ''}</div>
        ${has ? `<p class="co-next">${nextStepHtml(co)}</p>` : '<p class="muted">დაგეგმეთ შემდეგი ზარი ან ვიზიტი, რომ კლიენტი არ დაგავიწყდეთ.</p>'}
        <button type="button" class="link-btn" onclick="openCompanyForm(${jsArg(co.id)}, 'coNextDate')">${has ? 'შეცვლა' : 'დაგეგმვა'}</button>`;
}

/* ---------- ისტორია ---------- */
// რეალიზაცია დღეების მიხედვით ერთ ჩანაწერად ჯგუფდება
function salesTimelineItems(sales) {
    const byDay = new Map();
    sales.filter(s => s.iso).forEach(s => { if (!byDay.has(s.iso)) byDay.set(s.iso, []); byDay.get(s.iso).push(s); });
    return [...byDay].map(([date, items]) => ({ type: 'sale', date, items, amount: items.reduce((n, s) => n + (+s.amount || 0), 0) }));
}

function timelineHtml(sales) {
    const filter = document.getElementById('companyEventFilter').value;
    let items = [...companyEvents, ...salesTimelineItems(sales)];
    if (filter === 'purchase') items = items.filter(i => i.type === 'purchase' || i.type === 'sale');
    else if (filter) items = items.filter(i => i.type === filter);
    items.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

    if (!items.length) {
        return `<p class="empty">${companyEventsState === 'loading' ? 'ისტორია იტვირთება...' : companyEventsState === 'error' ? 'ისტორიის ჩატვირთვა ვერ მოხერხდა. გახსენით გვერდი თავიდან.'
            : filter ? 'ამ ტიპის ჩანაწერი არ არის.' : 'ისტორია ჯერ ცარიელია. ჩაწერეთ პირველი ზარი ან შეხვედრა.'}</p>`;
    }
    const more = items.length - timelineLimit;
    return `<ol class="timeline">${items.slice(0, timelineLimit).map(i => i.type === 'sale' ? saleItemHtml(i) : eventItemHtml(i)).join('')}</ol>
        ${more > 0 ? `<button type="button" class="btn btn-ghost" onclick="timelineLimit += TIMELINE_PAGE; renderCompany()">კიდევ ${more} ჩანაწერი</button>` : ''}`;
}

function eventItemHtml(e) {
    const type = COMPANY_EVENT_TYPES[e.type] || COMPANY_EVENT_TYPES.note;
    const files = (e.files || []).map(f => `<a href="#" class="file-link" onclick="openStoredFile(event, ${jsArg(f.path)})">${icon('clip')}${escapeHtml(f.name)}</a>`).join('');
    return `
        <li class="tl-${COMPANY_EVENT_TYPES[e.type] ? e.type : 'note'}">
            <span class="tl-icon">${icon(type.icon)}</span>
            <div class="tl-body">
                <div class="tl-head"><b>${escapeHtml(e.title || type.title)}</b>${e.amount > 0 ? `<span class="tl-amount">${formatLariInt(e.amount)} ₾</span>` : ''}<time>${formatDateDot(e.date)}</time></div>
                ${e.text ? `<p>${escapeHtml(e.text)}</p>` : ''}
                ${files ? `<div class="tl-files">${files}</div>` : ''}
                <div class="tl-meta">${e.title ? type.title + ', ' : ''}${escapeHtml(String(e.author || '').split('@')[0])}${canEditEvent(e) ? ` <button type="button" class="link-btn" onclick="openEventForm(null, ${jsArg(e.id)})">შეცვლა</button>` : ''}</div>
            </div>
        </li>`;
}

function saleItemHtml(s) {
    const shown = s.items.slice(0, 4);
    return `
        <li class="tl-sale">
            <span class="tl-icon">${icon('order')}</span>
            <div class="tl-body">
                <div class="tl-head"><b>რეალიზაცია</b><span class="tl-amount">${formatLariInt(s.amount)} ₾</span><time>${formatDateDot(s.date)}</time></div>
                <p>${shown.map(i => `${escapeHtml(i.name)} (${escapeHtml(i.qty)} ც)`).join('\n')}${s.items.length > 4 ? `\nდა კიდევ ${s.items.length - 4}` : ''}</p>
                <div class="tl-meta">რეალიზაციის ისტორიიდან</div>
            </div>
        </li>`;
}

/* ---------- შესყიდვები და ლიდები ---------- */
function purchasesHtml(co, sales) {
    const manual = companyEvents.filter(e => e.type === 'purchase').sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const products = new Map();
    sales.forEach(s => {
        const key = String(s.code || s.name);
        const p = products.get(key) || { name: s.name, code: s.code, qty: 0, amount: 0, last: '' };
        p.qty += +s.qty || 0;
        p.amount += +s.amount || 0;
        if (s.iso > p.last) p.last = s.iso;
        products.set(key, p);
    });
    const rows = [...products.values()].sort((a, b) => b.amount - a.amount);
    const salesPart = rows.length ? `
        <table class="data-table compact">
            <thead><tr><th>პროდუქტი</th><th class="num">რაოდ.</th><th class="num">ბოლოს</th><th class="num">თანხა (₾)</th></tr></thead>
            <tbody>${rows.map(p => `<tr><td>${escapeHtml(p.name)}<div class="cell-sub">${escapeHtml(p.code)}</div></td><td class="num">${p.qty}</td><td class="num">${p.last ? formatDateDot(p.last) : ''}</td><td class="num"><b>${formatLariInt(p.amount)}</b></td></tr>`).join('')}</tbody>
        </table>`
        : `<p class="empty">${co.idCode ? 'ამ ს/კ-ით რეალიზაციის ისტორიაში შესყიდვა ვერ მოიძებნა.' : 'მიუთითეთ კომპანიის ს/კ და შესყიდვები რეალიზაციის ისტორიიდან ავტომატურად გამოჩნდება.'}</p>`;
    return salesPart + (manual.length ? `<h3 class="co-sub">ხელით დამატებული შესყიდვები</h3><ol class="timeline">${manual.map(eventItemHtml).join('')}</ol>` : '');
}

function companyLeadsHtml(leads) {
    if (!leads.length) return '<p class="empty">ამ კომპანიის ლიდი ვერ მოიძებნა. ლიდი აქ ჩნდება, როცა მისი კლინიკის სახელი ან ს/კ კომპანიისას ემთხვევა.</p>';
    return `<table class="data-table compact">
        <thead><tr><th>ინტერესი</th><th>სტატუსი</th><th class="num">ფაილები</th><th class="num">თანხა (₾)</th></tr></thead>
        <tbody>${leads.map(l => `<tr><td><button type="button" class="link-btn" onclick="openLeadModal(${jsArg(l.id)})">${escapeHtml(l.product || 'ლიდი')}</button><div class="cell-sub">${escapeHtml(String(l.userEmail || '').split('@')[0])}</div></td><td>${escapeHtml(plainTitle((STAGES[l.stage] || {}).title))}</td><td class="num">${(l.files || []).length || ''}</td><td class="num"><b>${formatLariInt(+l.amount || 0)}</b></td></tr>`).join('')}</tbody>
    </table>`;
}

/* ---------- საკონტაქტო პირები და ინფორმაცია ---------- */
const telHref = phone => 'tel:' + String(phone).replace(/[^\d+]/g, '');
function websiteLink(url) {
    const s = String(url || '').trim();
    const href = /^https?:\/\//i.test(s) ? s : 'https://' + s;
    return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(s)}</a>`;
}

function renderCompanyContacts(co) {
    const contacts = co.contacts || [];
    document.getElementById('companyContacts').innerHTML = contacts.map(c => {
        const days = c.birthMd ? daysToBirthday(c.birthMd) : null;
        return `
        <li>
            <div class="ct-head"><b>${escapeHtml(c.name)}</b><button type="button" class="link-btn" onclick="openContactForm(${jsArg(c.id)})">შეცვლა</button></div>
            ${c.position ? `<div class="muted">${escapeHtml(c.position)}</div>` : ''}
            ${c.phone ? `<div>${icon('phone')}<a href="${escapeHtml(telHref(c.phone))}">${escapeHtml(c.phone)}</a></div>` : ''}
            ${c.email ? `<div>${icon('comment')}<a href="mailto:${escapeHtml(encodeURI(c.email))}">${escapeHtml(c.email)}</a></div>` : ''}
            ${c.birthMd ? `<div class="${days <= 7 ? 'bd-soon' : ''}">${icon('gift')}${birthdayText(c)}${days <= BIRTHDAY_SOON_DAYS ? ` (${birthdayIn(days)})` : ''}</div>` : ''}
            ${c.note ? `<p>${escapeHtml(c.note)}</p>` : ''}
        </li>`;
    }).join('') || '<li class="muted">დაამატეთ ექიმი, მენეჯერი ან შესყიდვებზე პასუხისმგებელი პირი.</li>';
}

function renderCompanyInfo(co) {
    const rows = [
        ['ტელეფონი', co.phone && `<a href="${escapeHtml(telHref(co.phone))}">${escapeHtml(co.phone)}</a>`],
        ['ელ-ფოსტა', co.email && `<a href="mailto:${escapeHtml(encodeURI(co.email))}">${escapeHtml(co.email)}</a>`],
        ['ვებ-გვერდი', co.website && websiteLink(co.website)],
        ['მისამართი', escapeHtml(co.address)],
        ['აპარატურა კლიენტთან', escapeHtml(co.equipment)],
        ['დამატებით', escapeHtml(co.about)]
    ].filter(([, v]) => v);
    document.getElementById('companyInfo').innerHTML = rows.length
        ? rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')
        : '<dd class="muted">დაამატეთ ტელეფონი, მისამართი და კლიენტთან არსებული აპარატურა.</dd>';
}

/* ---------- შენახვის საერთო ნაწილი ---------- */
// ღილაკი იბლოკება, შეცდომისას ფორმა ღია რჩება
async function runCompanySave(btnId, what, action) {
    if (companySaving) return;
    const btn = document.getElementById(btnId);
    const label = btn.innerText;
    companySaving = true;
    btn.disabled = true;
    btn.innerText = 'ინახება...';
    try {
        await action();
    } catch (err) {
        console.error(`${what} ვერ შეინახა:`, err);
        alert(`${what} ვერ შეინახა: ` + (err && err.code === 'permission-denied' ? 'ბაზაში ჩაწერის უფლება არ არის.' : err && err.message ? err.message : err) + '\n\nშეყვანილი ინფორმაცია ფორმაში დარჩა.');
    } finally {
        companySaving = false;
        btn.disabled = false;
        btn.innerText = label;
    }
}

const readFields = fields => Object.fromEntries(Object.entries(fields).map(([k, elId]) => [k, document.getElementById(elId).value.trim()]));
const isEmail = s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const touched = () => ({ updatedAt: new Date().toISOString(), updatedBy: currentUser.email });

/* ---------- კომპანიის ფორმა ---------- */
function openCompanyForm(id = null, focusId = 'coName') {
    editingCompany = id ? companies.find(c => c.id === id) || null : null;
    if (id && !editingCompany) return;
    Object.entries(COMPANY_FIELDS).forEach(([field, elId]) => { document.getElementById(elId).value = editingCompany ? editingCompany[field] || '' : ''; });
    if (!editingCompany) {
        document.getElementById('coHealth').value = 'good';
        document.getElementById('coOwner').value = currentUser.email;
    }
    document.getElementById('companyFormTitle').innerText = editingCompany ? 'კომპანიის რედაქტირება' : 'ახალი კომპანია';
    document.getElementById('companyDeleteBtn').style.display = editingCompany && isAdmin ? '' : 'none';
    document.getElementById('companyFormModal').style.display = 'flex';
    document.getElementById(focusId).focus();
}

function closeCompanyForm() { document.getElementById('companyFormModal').style.display = 'none'; }

// კონტრაგენტის არჩევისას „სახელი (ს/კ: 123)“ ორ ველად იყოფა
function splitCompanyName() {
    const el = document.getElementById('coName');
    const match = el.value.match(/^(.*)\s\(ს\/კ:\s(.*)\)$/);
    if (!match) return;
    el.value = match[1].trim();
    document.getElementById('coIdCode').value = match[2].trim();
}

function saveCompany() {
    splitCompanyName();
    const data = readFields(COMPANY_FIELDS);
    if (!data.name) { alert('ჩაწერეთ კომპანიის სახელი.'); document.getElementById('coName').focus(); return; }
    if (data.owner && !isEmail(data.owner)) { alert('პასუხისმგებელი მენეჯერის ელ-ფოსტა არასწორია.'); return; }
    const same = data.idCode && companies.find(c => c.idCode === data.idCode && (!editingCompany || c.id !== editingCompany.id));
    if (same) { alert(`ამ ს/კ-ით კომპანია უკვე არსებობს: ${same.name}`); return; }
    return runCompanySave('companySaveBtn', 'კომპანია', async () => {
        const collection = db.collection('companies');
        if (editingCompany) {
            await collection.doc(editingCompany.id).update({ ...data, ...touched() });
            closeCompanyForm();
        } else {
            const ref = collection.doc();
            await ref.set({ ...data, contacts: [], lastEventAt: '', createdAt: new Date().toISOString(), createdBy: currentUser.email, ...touched() });
            closeCompanyForm();
            openCompany(ref.id);
        }
    });
}

async function deleteCompany() {
    const co = editingCompany;
    if (!isAdmin || !co || companySaving) return;
    if (!confirm(`წაიშალოს „${co.name}“ მთელი ისტორიით, საკონტაქტო პირებით და ფაილებით?\n\nწაშლის შემდეგ აღდგენა შეუძლებელია.`)) return;
    companySaving = true;
    try {
        const ref = db.collection('companies').doc(co.id);
        const events = (await ref.collection('events').get()).docs;
        const paths = events.flatMap(d => (d.data().files || []).map(f => f.path).filter(Boolean));
        for (let i = 0; i < events.length; i += 400) {
            const batch = db.batch();
            events.slice(i, i + 400).forEach(d => batch.delete(d.ref));
            await batch.commit();
        }
        await ref.delete();
        deleteStoredFiles(paths);
        closeCompanyForm();
        stopCompanyEvents();
        companyId = null;
        try { sessionStorage.removeItem('crm_company'); } catch (err) { /* არ ინახება */ }
        openCompanies();
    } catch (err) {
        console.error('კომპანიის წაშლა ვერ მოხერხდა:', err);
        alert('კომპანია ვერ წაიშალა: ' + (err && err.message ? err.message : err));
    } finally {
        companySaving = false;
    }
}

function completeNextStep() {
    const co = openedCompany();
    if (!co) return;
    // შესრულებული ნაბიჯი ისტორიაში ჩაიწერება; ბარათიდან შენახვის შემდეგ იშლება
    openEventForm('call', null, { title: co.nextText, clearNext: true });
}

/* ---------- საკონტაქტო პირის ფორმა ---------- */
function openContactForm(id = null) {
    const co = openedCompany();
    const contact = id && co ? (co.contacts || []).find(c => c.id === id) : null;
    if (!co || (id && !contact)) return;
    editingContactId = id;
    Object.entries(CONTACT_FIELDS).forEach(([field, elId]) => { document.getElementById(elId).value = contact ? contact[field] || '' : ''; });
    document.getElementById('ctBirthDay').value = contact && contact.birthMd ? +contact.birthMd.slice(3) : '';
    document.getElementById('ctBirthMonth').value = contact && contact.birthMd ? contact.birthMd.slice(0, 2) : '';
    document.getElementById('ctBirthYear').value = contact && contact.birthYear || '';
    document.getElementById('contactFormTitle').innerText = contact ? 'საკონტაქტო პირის რედაქტირება' : 'ახალი საკონტაქტო პირი';
    document.getElementById('contactDeleteBtn').style.display = contact ? '' : 'none';
    document.getElementById('contactFormModal').style.display = 'flex';
    document.getElementById('ctName').focus();
}

function closeContactForm() { document.getElementById('contactFormModal').style.display = 'none'; }

// სხვა თანამშრომლის პარალელური ცვლილება რომ არ დაიკარგოს, სია ტრანზაქციაში ახლდება
function updateContacts(change) {
    const ref = db.collection('companies').doc(companyId);
    return db.runTransaction(async tx => {
        const doc = await tx.get(ref);
        tx.update(ref, { contacts: change(doc.data().contacts || []), ...touched() });
    });
}

function saveContact() {
    const data = readFields(CONTACT_FIELDS);
    if (!data.name) { alert('ჩაწერეთ სახელი და გვარი.'); document.getElementById('ctName').focus(); return; }
    const day = parseInt(document.getElementById('ctBirthDay').value, 10) || 0;
    const month = parseInt(document.getElementById('ctBirthMonth').value, 10) || 0;
    const year = parseInt(document.getElementById('ctBirthYear').value, 10) || null;
    if (day || month || year) {
        // 2024 ნაკიანია — 29 თებერვალიც სწორი თარიღია
        const date = new Date(year || 2024, month - 1, day);
        if (!day || !month || date.getMonth() !== month - 1 || (year && (year < 1900 || year > new Date().getFullYear()))) {
            alert('დაბადების დღე არასწორია. მიუთითეთ დღე და თვე; წელი სავალდებულო არ არის.');
            return;
        }
    }
    data.birthMd = day && month ? `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` : '';
    data.birthYear = year;
    data.id = editingContactId || 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    return runCompanySave('contactSaveBtn', 'საკონტაქტო პირი', async () => {
        await updateContacts(list => list.some(c => c.id === data.id) ? list.map(c => c.id === data.id ? data : c) : [...list, data]);
        closeContactForm();
    });
}

function deleteContact() {
    const id = editingContactId;
    if (!id || !confirm('წაიშალოს ეს საკონტაქტო პირი?\n\nწაშლის შემდეგ აღდგენა შეუძლებელია.')) return;
    return runCompanySave('contactSaveBtn', 'ცვლილება', async () => {
        await updateContacts(list => list.filter(c => c.id !== id));
        closeContactForm();
    });
}

/* ---------- ისტორიის ჩანაწერის ფორმა ---------- */
const canEditEvent = e => isAdmin || String(e.author || '').toLowerCase() === myEmailLower();
let eventClearsNext = false;

function openEventForm(type, id = null, preset = {}) {
    editingEvent = id ? companyEvents.find(e => e.id === id) || null : null;
    if (id && !editingEvent) return;
    const e = editingEvent || { type, date: localISODate(), title: preset.title || '' };
    eventClearsNext = !!preset.clearNext;
    document.getElementById('evType').value = e.type;
    document.getElementById('evDate').value = e.date;
    document.getElementById('evTitle').value = e.title || '';
    document.getElementById('evText').value = e.text || '';
    document.getElementById('evAmount').value = e.amount || '';
    eventFiles = [...(e.files || [])];
    removedEventPaths = [];
    syncEventAmount();
    renderEventFiles();
    document.getElementById('eventFormTitle').innerText = editingEvent ? 'ჩანაწერის რედაქტირება' : 'ახალი ჩანაწერი';
    document.getElementById('eventDeleteBtn').style.display = editingEvent ? '' : 'none';
    document.getElementById('eventFormModal').style.display = 'flex';
    document.getElementById('evTitle').focus();
}

function closeEventForm() {
    document.getElementById('eventFormModal').style.display = 'none';
    eventFiles = [];
}

function syncEventAmount() {
    const type = COMPANY_EVENT_TYPES[document.getElementById('evType').value];
    document.getElementById('evAmountBox').style.display = type && type.amount ? '' : 'none';
}

function handleEventFile(event) {
    const files = [...event.target.files];
    event.target.value = '';
    files.forEach(file => {
        if (file.size >= MAX_STORAGE_UPLOAD_BYTES) {
            alert(`ფაილი ძალიან დიდია: ${file.name}. მაქსიმალური ზომაა ${MAX_STORAGE_UPLOAD_BYTES / 1048576} MB.`);
            return;
        }
        eventFiles.push({ name: file.name, blob: file, pending: true });
    });
    renderEventFiles();
}

function removeEventFile(index) {
    const [file] = eventFiles.splice(index, 1);
    if (file && file.path) removedEventPaths.push(file.path);
    renderEventFiles();
}

function renderEventFiles() {
    document.getElementById('evFiles').innerHTML = eventFiles.length ? renderFileBadges(eventFiles, 'removeEventFile') : '';
}

// „ბოლო კონტაქტი“ ბარათზე: უახლესი ჩანაწერი, მომავლის თარიღების გარეშე
function lastEventDate(events) {
    const today = localISODate();
    return events.reduce((max, e) => e.date <= today && e.date > max ? e.date : max, '');
}

function saveCompanyEvent() {
    const type = document.getElementById('evType').value;
    const data = {
        type,
        date: document.getElementById('evDate').value,
        title: document.getElementById('evTitle').value.trim(),
        text: document.getElementById('evText').value.trim(),
        amount: COMPANY_EVENT_TYPES[type].amount ? Math.max(0, parseFloat(document.getElementById('evAmount').value) || 0) : 0
    };
    if (!data.date) { alert('აირჩიეთ თარიღი.'); return; }
    if (!data.title && !data.text && !eventFiles.length) { alert('ჩაწერეთ სათაური ან აღწერა, ან მიამაგრეთ ფაილი.'); document.getElementById('evTitle').focus(); return; }
    const id = companyId, event = editingEvent, removed = [...removedEventPaths];
    return runCompanySave('eventSaveBtn', 'ჩანაწერი', async () => {
        const company = db.collection('companies').doc(id);
        const ref = event ? company.collection('events').doc(event.id) : company.collection('events').doc();
        const uploaded = await uploadPendingFiles(`companies/${id}/${currentUser.uid}`, eventFiles);
        try {
            data.files = uploaded.files;
            const batch = db.batch();
            if (event) batch.update(ref, { ...data, ...touched() });
            else batch.set(ref, { ...data, author: currentUser.email, createdAt: new Date().toISOString() });
            const others = companyEvents.filter(e => !event || e.id !== event.id);
            batch.update(company, { lastEventAt: lastEventDate([...others, data]), ...(eventClearsNext ? { nextDate: '', nextText: '' } : {}), ...touched() });
            await batch.commit();
        } catch (err) {
            deleteStoredFiles(uploaded.uploadedPaths);
            throw err;
        }
        deleteStoredFiles(removed);
        closeEventForm();
    });
}

function deleteCompanyEvent() {
    const event = editingEvent;
    if (!event || !confirm('წაიშალოს ეს ჩანაწერი ისტორიიდან?\n\nწაშლის შემდეგ აღდგენა შეუძლებელია.')) return;
    const id = companyId;
    return runCompanySave('eventSaveBtn', 'ცვლილება', async () => {
        const company = db.collection('companies').doc(id);
        const batch = db.batch();
        batch.delete(company.collection('events').doc(event.id));
        batch.update(company, { lastEventAt: lastEventDate(companyEvents.filter(e => e.id !== event.id)), ...touched() });
        await batch.commit();
        deleteStoredFiles((event.files || []).map(f => f.path).filter(Boolean));
        closeEventForm();
    });
}

/* ---------- ჩამოსაშლელი სიები ---------- */
document.getElementById('coHealth').innerHTML = Object.entries(COMPANY_HEALTH).map(([id, title]) => `<option value="${id}">${title}</option>`).join('');
document.getElementById('evType').innerHTML = Object.entries(COMPANY_EVENT_TYPES).map(([id, t]) => `<option value="${id}">${t.title}</option>`).join('');
document.getElementById('companyEventFilter').innerHTML = '<option value="">ყველა ჩანაწერი</option>' + Object.entries(COMPANY_EVENT_TYPES).map(([id, t]) => `<option value="${id}">${t.title}</option>`).join('');
document.getElementById('companyQuickAdd').innerHTML = Object.entries(COMPANY_EVENT_TYPES).map(([id, t]) => `<button type="button" onclick="openEventForm('${id}')">${icon(t.icon)}${t.title}</button>`).join('');
document.getElementById('ctBirthMonth').innerHTML = '<option value="">თვე</option>' + MONTHS_GENITIVE.map((m, i) => `<option value="${String(i + 1).padStart(2, '0')}">${m}</option>`).join('');
