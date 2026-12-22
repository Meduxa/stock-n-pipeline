/* ==========================================
   📊 დეშბორდი (მთავარი გვერდი)
   მხოლოდ კითხულობს უკვე ჩატვირთულ მონაცემებს, ბაზაში არაფერს წერს:
     • HISTORY_DATA — რეალური გაყიდვები (რეალიზაციის ისტორიის Excel)
     • DATA         — სტოკი
     • leadsData / tasksData — ლიდები და ტასკები (არაადმინი მხოლოდ საკუთარს ხედავს)
   ========================================== */
const MONTHS_SHORT = ['იან', 'თებ', 'მარ', 'აპრ', 'მაი', 'ივნ', 'ივლ', 'აგვ', 'სექ', 'ოქტ', 'ნოე', 'დეკ'];
const PERIOD_LABELS = { month: 'ეს თვე', quarter: 'ეს კვარტალი', year: 'ეს წელი' };
const LOW_STOCK_QTY = 2;
let dashboardPeriod = PERIOD_LABELS[readPref('crm_dash_period')] ? readPref('crm_dash_period') : 'month';
let dashSalesChart = null;

function openDashboard() {
    showView('dashboard');
    renderDashboard();
}

function setDashboardPeriod(period) {
    dashboardPeriod = period;
    savePref('crm_dash_period', period);
    renderDashboard();
}

// მონაცემის ნებისმიერი განახლებისას გამოიძახება; ზედიზედ მოსული განახლებები ერთხელ იხატება
const refreshDashboard = debounce(() => { if (isModalOpen('dashboardView')) renderDashboard(); }, 60);

/* ---------- თარიღები ---------- */
const isoOf = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const isoOfDate = date => isoOf(date.getFullYear(), date.getMonth() + 1, date.getDate());

// ისტორიის Excel-ში თარიღი ხან ტექსტია (31.12.2026, 31/12/2026, 2026-12-31), ხან Excel-ის რიცხვი (46387)
function saleISODate(raw) {
    const s = String(raw ?? '').trim();
    if (/^\d{5}(\.\d+)?$/.test(s)) return new Date((Math.floor(+s) - 25569) * 86400000).toISOString().slice(0, 10);
    let m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
    if (m) return isoOf(m[1], +m[2], +m[3]);
    m = s.match(/^(\d{1,2})[-./](\d{1,2})[-./](\d{4}|\d{2})/);
    if (!m) return '';
    const year = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    const [day, month] = +m[2] > 12 ? [+m[2], +m[1]] : [+m[1], +m[2]];
    return month >= 1 && month <= 12 ? isoOf(year, month, day) : '';
}

// თარიღების დამუშავება ერთხელ ხდება, HISTORY_DATA-ს შეცვლამდე
let salesSource = null;
let salesCache = [];
function datedSales() {
    if (salesSource !== HISTORY_DATA) {
        salesSource = HISTORY_DATA;
        salesCache = HISTORY_DATA.map(h => ({ ...h, iso: saleISODate(h.date) }));
    }
    return salesCache;
}

// პერიოდი და წინა პერიოდი იმავე დღემდე (რომ ნახევარი თვე სრულ თვეს არ შედარდეს)
function periodRange(period) {
    const now = new Date();
    const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
    const startMonth = period === 'year' ? 0 : period === 'quarter' ? m - m % 3 : m;
    const back = period === 'year' ? 12 : period === 'quarter' ? 3 : 1;
    const prevMonthDays = new Date(y, m - back + 1, 0).getDate();
    return {
        from: isoOfDate(new Date(y, startMonth, 1)),
        to: isoOfDate(now),
        prevFrom: isoOfDate(new Date(y, startMonth - back, 1)),
        prevTo: isoOfDate(new Date(y, m - back, Math.min(d, prevMonthDays)))
    };
}

/* ---------- დათვლა ---------- */
const within = (iso, from, to) => iso >= from && iso <= to;
const sumBy = (list, fn) => list.reduce((s, x) => s + (Number(fn(x)) || 0), 0);
const leadAmount = l => parseFloat(l.amount) || 0;
const lari = v => `${formatLariInt(v)} ₾`;
// "00123" და "123" ერთი და იგივე კოდია
const codeKey = code => String(code ?? '').trim().replace(/^0+(?=.)/, '');

function groupTotals(rows, keyFn, nameFn) {
    const map = new Map();
    rows.forEach(r => {
        const key = keyFn(r);
        if (!key) return;
        const g = map.get(key) || { key, name: nameFn(r), amount: 0, qty: 0 };
        g.amount += r.amount || 0;
        g.qty += r.qty || 0;
        map.set(key, g);
    });
    return Array.from(map.values()).sort((a, b) => b.amount - a.amount);
}

/* ---------- HTML ნაწილები ---------- */
const emptyHtml = text => `<p class="empty">${text}</p>`;

function figureHtml(label, value, note = '') {
    return `<div class="figure"><div class="figure-label">${label}</div><div class="figure-value">${value}</div>${note ? `<div class="figure-note">${note}</div>` : ''}</div>`;
}

// rows: { label, value, amount, count } — label მონაცემიდანაა (escape), amount/count მხოლოდ დაფორმატებული რიცხვები
function barRowsHtml(rows) {
    const max = Math.max(...rows.map(r => r.value), 1);
    return `<ul class="bars">${rows.map(r => `
        <li>
            <span class="bar-label">${escapeHtml(r.label)}</span><span class="bar-text"><b>${r.amount}</b> <span>${r.count}</span></span>
            <span class="bar-track"><span style="width:${Math.max(0, r.value / max * 100).toFixed(1)}%"></span></span>
        </li>`).join('')}</ul>`;
}

function rankTableHtml(head, rows) {
    const cell = (tag, c, i) => `<${tag}${i ? ' class="num"' : ''}>${c}</${tag}>`;
    return `<table class="data-table compact"><thead><tr>${head.map((h, i) => cell('th', h, i)).join('')}</tr></thead>
        <tbody>${rows.map(r => `<tr>${r.map((c, i) => cell('td', c, i)).join('')}</tr>`).join('')}</tbody></table>`;
}

function deltaHtml(now, before) {
    if (!(before > 0)) return 'წინა პერიოდში გაყიდვა არ არის';
    const pct = (now - before) / before * 100;
    return `<b class="${pct >= 0 ? 'up' : 'down'}">${pct >= 0 ? '▲' : '▼'} ${Math.abs(pct).toFixed(0)}%</b> წინა პერიოდის იმავე დღესთან`;
}

/* ---------- დახატვა ---------- */
function renderDashboard() {
    const range = periodRange(dashboardPeriod);
    const sales = datedSales();
    const periodSales = sales.filter(s => within(s.iso, range.from, range.to));

    document.querySelectorAll('#dashPeriod button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.period === dashboardPeriod)));
    document.querySelectorAll('.dash-period-label').forEach(el => { el.innerText = PERIOD_LABELS[dashboardPeriod]; });

    const lastSale = sales.reduce((max, s) => s.iso > max ? s.iso : max, '');
    document.getElementById('dashNote').innerText = lastSale ? `ბოლო ჩატვირთული გაყიდვა: ${formatDateDot(lastSale)}` : '';

    renderTargetPace();
    renderDashFigures(range, sales, periodSales);
    renderSalesChart(sales);
    renderDashStages();
    renderDashStock();
    renderDashReorder(sales);
    renderDashAttention();
    renderDashRankings(periodSales);
    renderDashManagers(range);
}

// გეგმის ზოლზე ნიშნული: სად უნდა იყოს შესრულება დღეს, თუ თვე თანაბრად მიდის
function renderTargetPace() {
    const now = new Date();
    const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const pace = now.getDate() / days * 100;
    const marker = document.getElementById('targetToday');
    const text = document.getElementById('targetPace');
    marker.style.display = monthlyTarget > 0 ? '' : 'none';
    marker.style.left = pace + '%';
    if (!(monthlyTarget > 0)) { text.innerText = ''; return; }
    const left = monthlyTarget - monthlyAchieved;
    text.innerText = left <= 0
        ? 'გეგმა შესრულებულია'
        : `დარჩა ${lari(left)} და ${days - now.getDate()} დღე. დღევანდელი ნიშნული ${Math.round(pace)}%`;
}

function renderDashFigures(range, sales, periodSales) {
    const revenue = sumBy(periodSales, s => s.amount);
    const before = sumBy(sales.filter(s => within(s.iso, range.prevFrom, range.prevTo)), s => s.amount);
    const open = leadsData.filter(l => !isClosedStage(l.stage));
    const closed = leadsData.filter(l => isClosedStage(l.stage) && within(leadMonthDate(l).slice(0, 10), range.from, range.to));
    const won = closed.filter(l => l.stage === 'closed_won');
    const wonAmount = sumBy(won, leadAmount);
    const own = isAdmin ? '' : 'ჩემი ';

    document.getElementById('dashFigures').innerHTML =
        figureHtml('რეალიზაცია', lari(revenue), sales.length ? deltaHtml(revenue, before) : 'გაყიდვების ისტორია ჯერ არ არის') +
        figureHtml(`${own}აქტიური მილსადენი`, lari(sumBy(open, leadAmount)), `${open.length} ღია ლიდი`) +
        figureHtml(`${own}მოგებული ლიდები`, lari(wonAmount), won.length ? `${won.length} ლიდი, საშუალოდ ${lari(wonAmount / won.length)}` : 'ამ პერიოდში ჯერ არ არის') +
        figureHtml(`${own}კონვერსია`, closed.length ? `${Math.round(won.length / closed.length * 100)}%` : '—', closed.length ? `${won.length} მოგებული ${closed.length} დახურულიდან` : 'დახურული ლიდი არ არის');
}

function renderSalesChart(sales) {
    const now = new Date();
    const months = Array.from({ length: 12 }, (_, i) => {
        const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1);
        return { key: isoOfDate(d).slice(0, 7), label: `${MONTHS_SHORT[d.getMonth()]} ${String(d.getFullYear()).slice(2)}` };
    });
    const totals = {};
    sales.forEach(s => { const k = s.iso.slice(0, 7); totals[k] = (totals[k] || 0) + (s.amount || 0); });
    const values = months.map(m => Math.round(totals[m.key] || 0));
    const labels = months.map(m => m.label);

    const canvas = document.getElementById('dashSalesChart');
    const empty = document.getElementById('dashSalesEmpty');
    const hasData = values.some(v => v !== 0);
    canvas.style.display = hasData ? '' : 'none';
    empty.style.display = hasData ? 'none' : '';
    empty.innerText = sales.length ? 'ბოლო 12 თვეში გაყიდვა არ არის ჩაწერილი' : 'გაყიდვების ისტორია ჯერ არ არის ჩატვირთული';
    if (!hasData) return;
    canvas.setAttribute('aria-label', 'რეალიზაცია თვეების მიხედვით: ' + labels.map((l, i) => `${l} ${lari(values[i])}`).join(', '));

    if (dashSalesChart) {
        dashSalesChart.data.labels = labels;
        dashSalesChart.data.datasets[0].data = values;
        dashSalesChart.update('none');
        return;
    }
    const css = getComputedStyle(document.documentElement);
    const color = name => css.getPropertyValue(name).trim();
    const font = { family: "'Noto Sans Georgian', sans-serif", size: 12 };
    dashSalesChart = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
            labels,
            datasets: [{ data: values, backgroundColor: color('--brand'), hoverBackgroundColor: color('--violet'), borderRadius: { topLeft: 4, topRight: 4 }, maxBarThickness: 30 }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            interaction: { mode: 'index', intersect: false },
            plugins: { legend: { display: false }, tooltip: { displayColors: false, titleFont: font, bodyFont: font, callbacks: { label: c => lari(c.parsed.y) } } },
            scales: {
                x: { grid: { display: false }, ticks: { font, color: color('--muted') } },
                y: { beginAtZero: true, border: { display: false }, grid: { color: color('--line') }, ticks: { font, color: color('--muted'), maxTicksLimit: 5, callback: v => formatLariInt(v) } }
            }
        }
    });
}

function renderDashStages() {
    const rows = Object.keys(STAGES).filter(k => !isClosedStage(k)).map(k => {
        const list = leadsData.filter(l => l.stage === k);
        const value = sumBy(list, leadAmount);
        return { label: plainTitle(STAGES[k].title), value, amount: lari(value), count: list.length };
    });
    document.getElementById('dashStages').innerHTML = rows.some(r => r.count) ? barRowsHtml(rows) : emptyHtml('ღია ლიდი არ არის');
}

function renderDashStock() {
    const box = document.getElementById('dashStock');
    const head = `<div class="panel-head"><h2>სტოკი დღეს</h2><button type="button" class="link-btn" onclick="openStock('')">სრული სტოკი</button></div>`;
    if (!DATA.length) { box.innerHTML = head + emptyHtml('სტოკი ჯერ არ არის ჩატვირთული'); return; }

    const inStock = DATA.filter(p => p.qty > 0);
    const low = inStock.filter(p => p.qty <= LOW_STOCK_QTY).length;
    const families = new Map();
    inStock.forEach(p => {
        const f = families.get(familyOf(p)) || { label: familyOf(p), value: 0, qty: 0 };
        f.value += p.cost * p.qty;
        f.qty += p.qty;
        families.set(f.label, f);
    });
    const rows = Array.from(families.values()).sort((a, b) => b.value - a.value);
    const top = rows.length > 7 ? rows.slice(0, 6) : rows;
    if (rows.length > 7) {
        const rest = rows.slice(6);
        top.push({ label: 'დანარჩენი', value: sumBy(rest, r => r.value), qty: sumBy(rest, r => r.qty) });
    }

    box.innerHTML = `${head}
        <div class="stock-split">
            <dl class="stock-facts">
                <div><dt>თვითღირებულება</dt><dd>${lari(sumBy(inStock, p => p.cost * p.qty))}</dd></div>
                <div><dt>პოტენციური გაყიდვა</dt><dd>${lari(sumBy(inStock, p => retailPrice(p.cost) * p.qty))}</dd></div>
                <div><dt>ერთეული ნაშთში</dt><dd>${formatLariInt(sumBy(inStock, p => p.qty))}</dd></div>
                <div><dt>პოზიცია ნაშთში</dt><dd>${inStock.length} <small>/ ${DATA.length}</small></dd></div>
                <div><dt>დარჩა 1–2 ცალი</dt><dd><button type="button" class="link-btn" onclick="openStock('low')">${low}</button></dd></div>
                <div><dt>ამოწურულია</dt><dd><button type="button" class="link-btn" onclick="openStock('out')">${DATA.length - inStock.length}</button></dd></div>
            </dl>
            ${barRowsHtml(top.map(r => ({ ...r, amount: lari(r.value), count: `${formatLariInt(r.qty)} ც` })))}
        </div>`;
}

// ბოლო 12 თვეში გაყიდული პროდუქცია, რომლის ნაშთი იწურება
function renderDashReorder(sales) {
    const box = document.getElementById('dashReorder');
    if (!DATA.length || !sales.length) { box.innerHTML = emptyHtml('საჭიროა სტოკი და გაყიდვების ისტორია'); return; }
    const now = new Date();
    const yearAgo = isoOf(now.getFullYear() - 1, now.getMonth() + 1, now.getDate());
    const stockByCode = new Map(DATA.map(p => [codeKey(p.code), p]));
    const rows = groupTotals(sales.filter(s => s.iso >= yearAgo), s => codeKey(s.code), s => s.name)
        .map(g => ({ qty: g.qty, product: stockByCode.get(g.key) }))
        .filter(g => g.product && g.qty > 0 && g.product.qty <= LOW_STOCK_QTY)
        .sort((a, b) => b.qty - a.qty)
        .slice(0, 6);
    box.innerHTML = rows.length
        ? rankTableHtml(['პროდუქტი', 'გაყიდული 12 თვეში', 'ნაშთი'], rows.map(g => [
            `<span class="cell-main">${escapeHtml(g.product.name)}</span><span class="cell-sub">${escapeHtml(g.product.code)}</span>`,
            formatLariInt(g.qty),
            `<span class="qty-tag ${getQtyClass(g.product.qty)}">${g.product.qty}</span>`]))
        : emptyHtml('გაყიდვადი პროდუქცია საკმარისი რაოდენობითაა');
}

function renderDashAttention() {
    const leads = overdueLeads().sort((a, b) => a.followUpDate.localeCompare(b.followUpDate));
    const tasks = overdueTasks().sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const item = (fn, id, iconName, title, sub, date) => `
        <li><button type="button" onclick="${fn}(${jsArg(id)})">${icon(iconName)}<span><b>${escapeHtml(title)}</b><small>${escapeHtml(sub)}</small></span><time>${escapeHtml(formatDateDot(date).slice(0, 5))}</time></button></li>`;
    const list = leads.slice(0, 7).map(l => item('openLeadModal', l.id, 'pipeline', l.clinic || 'უცნობი კლინიკა', l.product || 'კონტაქტის ვადა გავიდა', l.followUpDate))
        .concat(tasks.slice(0, 4).map(t => item('openTaskModal', t.id, 'tasks', t.title || 'უცნობი ტასკი', 'ტასკის ვადა გავიდა', t.dueDate)));
    document.getElementById('dashAttention').innerHTML = list.length
        ? `<p class="attention-sum">გადაცილებულია ${leads.length} კონტაქტი და ${tasks.length} ტასკი</p><ul class="attention">${list.join('')}</ul>`
        : emptyHtml('გადაცილებული კონტაქტი ან ტასკი არ არის');
}

function renderDashRankings(periodSales) {
    const none = emptyHtml('ამ პერიოდში გაყიდვა არ არის ჩაწერილი');
    const products = groupTotals(periodSales, s => codeKey(s.code) || s.name, s => s.name).slice(0, 7);
    document.getElementById('dashTopProducts').innerHTML = products.length
        ? rankTableHtml(['პროდუქტი', 'რაოდ.', 'თანხა'], products.map(p => [`<span class="cell-main">${escapeHtml(p.name || p.key)}</span>`, formatLariInt(p.qty), `<b>${lari(p.amount)}</b>`]))
        : none;
    const total = sumBy(periodSales, s => s.amount);
    const clients = groupTotals(periodSales, s => s.idCode || s.buyer, s => s.buyer).slice(0, 7);
    document.getElementById('dashTopClients').innerHTML = clients.length
        ? rankTableHtml(['მყიდველი', 'წილი', 'თანხა'], clients.map(c => [`<span class="cell-main">${escapeHtml(c.name)}</span>`, total > 0 ? `${Math.round(c.amount / total * 100)}%` : '—', `<b>${lari(c.amount)}</b>`]))
        : none;
}

// არაადმინს მხოლოდ საკუთარი ლიდები აქვს ჩატვირთული — შედარება აზრს კარგავს
function renderDashManagers(range) {
    document.getElementById('dashManagersPanel').style.display = isAdmin ? '' : 'none';
    if (!isAdmin) return;
    const stats = new Map();
    leadsData.forEach(l => {
        const closed = isClosedStage(l.stage);
        if (closed && !within(leadMonthDate(l).slice(0, 10), range.from, range.to)) return;
        const email = String(l.userEmail || 'უცნობი').toLowerCase();
        const s = stats.get(email) || { name: email.split('@')[0], open: 0, won: 0, wonCount: 0, closedCount: 0 };
        if (!closed) {
            s.open += leadAmount(l);
        } else {
            s.closedCount++;
            if (l.stage === 'closed_won') { s.won += leadAmount(l); s.wonCount++; }
        }
        stats.set(email, s);
    });
    const rows = Array.from(stats.values()).sort((a, b) => b.won - a.won || b.open - a.open).slice(0, 8);
    document.getElementById('dashManagers').innerHTML = rows.length
        ? rankTableHtml(['მენეჯერი', 'მოგებული', 'კონვერსია', 'აქტიური'], rows.map(r => [
            `<span class="cell-main">${escapeHtml(r.name)}</span>`,
            `<b>${lari(r.won)}</b>`,
            r.closedCount ? `${Math.round(r.wonCount / r.closedCount * 100)}%` : '—',
            lari(r.open)]))
        : emptyHtml('ლიდი არ არის');
}
