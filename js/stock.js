/* ==========================================
   📦 სტოკი: Excel ატვირთვა, პროდუქციის ცხრილი, ექსპორტი
   ========================================== */
const FAMILY_COLORS = {
    "ენდოსკოპია": { dot: "#1D9E75", bg: "#E1F5EE" },
    "ექოსკოპია": { dot: "#378ADD", bg: "#E6F1FB" },
    "ლაპარასკოპია": { dot: "#BA7517", bg: "#FAEEDA" },
    "ოფთალმოლოგია": { dot: "#D4537E", bg: "#FBEAF0" },
    "სხვა": { dot: "#5F5E5A", bg: "#F1EFE8" }
};

/* ---------- დამხმარე ---------- */
function setStockData(items) {
    DATA = items;
    PRODUCT_INDEX = new Map(DATA.map(p => [p.code, p]));
}

function findProduct(code) {
    return PRODUCT_INDEX.get(code);
}

function familyOf(p) {
    const f = p.family;
    return (!f || f === '-') ? 'სხვა' : f;
}

function currentMargin() {
    return document.getElementById('marginRange').value / 100;
}

function retailPrice(cost, margin = currentMargin()) {
    return cost === 0 ? 0 : cost / (1 - margin);
}

// მახასიათებლების ძებნა კოდით; Excel-ში კოდი ხან "00123"-ია, ხან 123 — ამიტომ რიცხვითი ვარიანტიც მოწმდება
function lookupAux(code) {
    return AUX_DATA[code] || AUX_DATA[String(parseInt(code, 10))] || null;
}

function productImageUrl(code, ext = 'jpg') {
    return storageUrl(`${code}.${ext}`);
}

/* ---------- Excel ატვირთვები ---------- */
function handleAuxUpload(event) {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = '';
    readWorkbookRows(file, {header: "A", defval: ""}, jsonData => {
        AUX_DATA = {};
        let loadedCount = 0;
        const firstA = jsonData.length ? String(jsonData[0]["A"] || "").trim().toLowerCase() : '';
        const startRow = (firstA === "კოდი" || firstA === "code" || firstA === "a") ? 1 : 0;

        for (let i = startRow; i < jsonData.length; i++) {
            const row = jsonData[i];
            const code = String(row["A"] || "").trim();
            if (!code || code === "-") continue;
            AUX_DATA[code] = { features: String(row["B"] || "").trim(), country: String(row["C"] || "").trim(), warranty: String(row["D"] || "").trim() };
            loadedCount++;
        }

        applyAuxData();

        if (isAdmin && !isLocalMode) {
            db.collection("appData").doc("features").set({ items: AUX_DATA })
                .then(() => setStatus('auxUploadStatus', `✅ ${loadedCount} მახასიათებელი განახლდა ბაზაში!`))
                .catch(reportSaveError);
        } else {
            setStatus('auxUploadStatus', `✅ ჩაიტვირთა ${loadedCount} მოდელის მონაცემი.`);
        }
    });
}

function applyAuxData() {
    if (DATA.length === 0) return;
    // AUX_DATA ცარიელიც რომ იყოს, სტოკი მაინც უნდა დაიხატოს
    if (Object.keys(AUX_DATA).length > 0) {
        DATA.forEach(p => {
            const aux = lookupAux(p.code);
            if (aux) { p.features = aux.features; p.country = aux.country; p.warranty = aux.warranty; }
        });
    }
    updateUI(); // updateUI თავად იძახებს renderCalc-ს
}

function handleFileUpload(event) {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = '';
    readWorkbookRows(file, {header: "A", defval: ""}, jsonData => {
        const items = [];
        for (let i = 1; i < jsonData.length; i++) {
            const row = jsonData[i];
            const code = String(row["B"] || "").trim();
            if (!code || code === "-") continue;
            const vatType = String(row["F"] || "").trim();
            const rawCost = parseFloat(row["M"]) || 0;
            const finalCost = (vatType === "18" || vatType === "18.0") ? rawCost * 1.18 : rawCost;
            items.push({
                code: code,
                name: String(row["D"] || "უცნობი დასახელება").trim(),
                family: String(row["I"] || "-").trim(),
                brand: String(row["K"] || "-").trim(),
                model: "",
                cost: finalCost,
                qty: parseInt(row["Q"]) || 0,
                features: "", country: "", warranty: "",
                enabled: true
            });
        }
        setStockData(items);
        applyAuxData();

        if (isAdmin && !isLocalMode) {
            db.collection("appData").doc("stock").set({ items: DATA })
                .then(() => setStatus('uploadStatus', `✅ სტოკი განახლდა ბაზაში (${DATA.length} პოზიცია).`))
                .catch(reportSaveError);
        } else {
            setStatus('uploadStatus', `✅ ჩაიტვირთა ${DATA.length} პოზიცია.`);
        }
    });
}

function handleClientUpload(event) {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = '';
    readWorkbookRows(file, {header: 1}, jsonData => {
        CLIENTS = [];
        for (let i = 1; i < jsonData.length; i++) {
            if (jsonData[i][0]) CLIENTS.push({ name: String(jsonData[i][0]).trim(), idCode: String(jsonData[i][1] || "-").trim() });
        }
        renderClientsDatalist();

        if (isAdmin && !isLocalMode) {
            db.collection("appData").doc("clients").set({ items: CLIENTS })
                .then(() => setStatus('clientUploadStatus', `✅ ${CLIENTS.length} კონტრაგენტი განახლდა ბაზაში!`))
                .catch(reportSaveError);
        } else {
            setStatus('clientUploadStatus', `✅ ჩაიტვირთა ${CLIENTS.length} კონტრაგენტი.`);
        }
    });
}

/* ---------- პროდუქციის ცხრილი ---------- */
function getQtyClass(q) {
    if (q === 0) return 'qty-zero'; if (q <= 2) return 'qty-low'; if (q <= 10) return 'qty-ok'; return 'qty-high';
}

// ძიება: სრული სიის ხელახლა აგება მხოლოდ მაშინ, როცა მომხმარებელი წერას წყვეტს
const debouncedUpdateUI = debounce(updateUI, 200);

// მარჟის სლაიდერი: მაქსიმუმ ერთი გადახატვა თითო კადრზე (ათასობით სტრიქონის შემთხვევაში)
let uiFrameRequested = false;
function scheduleUpdateUI() {
    document.getElementById('marginVal').innerText = document.getElementById('marginRange').value;
    if (uiFrameRequested) return;
    uiFrameRequested = true;
    requestAnimationFrame(() => { uiFrameRequested = false; updateUI(); });
}

// qtyFilter: '' | 'in' | 'low' | 'out' — დეშბორდიდან გახსნისას; სხვა შემთხვევაში არჩეული ფილტრი რჩება
function openStock(qtyFilter = null) {
    if (qtyFilter !== null) document.getElementById('stockQtyFilter').value = qtyFilter;
    showView('stock');
    updateUI();
}

function productRowHtml(p, margin) {
    const label = p.enabled ? 'კალკულაციაში' : 'გამორიცხულია';
    return `
        <tr class="${p.enabled ? '' : 'disabled'}">
            <td class="check"><input type="checkbox" ${p.enabled ? 'checked' : ''} title="${label}" aria-label="${label}" onchange="toggleProduct(${jsArg(p.code)}, this.checked)"></td>
            <td class="muted nowrap">${escapeHtml(p.code)}</td>
            <td><b>${escapeHtml(p.name)}</b></td>
            <td>${escapeHtml(p.brand !== '-' ? p.brand : '—')}</td>
            <td class="num"><span class="qty-tag ${getQtyClass(p.qty)}">${p.qty}</span></td>
            <td class="num">${formatLari(p.cost)}</td>
            <td class="num"><b>${formatLari(retailPrice(p.cost, margin))}</b></td>
            <td class="num"><button type="button" class="card-add-btn" onclick="addToCalc(${jsArg(p.code)}, this)" title="შეთავაზებაში დამატება" aria-label="შეთავაზებაში დამატება">+</button></td>
        </tr>`;
}

// კატეგორიების სია სტოკიდან; არჩეული კატეგორია განახლების შემდეგაც რჩება
function updateFamilyFilter() {
    const select = document.getElementById('stockFamilyFilter');
    const families = Array.from(new Set(DATA.map(familyOf))).sort();
    const key = families.join('|');
    if (select.dataset.key === key) return;
    const selected = select.value;
    select.dataset.key = key;
    select.innerHTML = '<option value="">ყველა კატეგორია</option>' + families.map(f => `<option value="${escapeHtml(f)}">${escapeHtml(f)}</option>`).join('');
    select.value = families.includes(selected) ? selected : '';
}

const STOCK_QTY_FILTERS = { in: q => q > 0, low: q => q > 0 && q <= 2, out: q => q <= 0 };

function updateUI() {
    refreshDashboard();
    if (DATA.length === 0) return;
    const margin = currentMargin();
    document.getElementById('marginVal').innerText = Math.round(margin * 100);
    if (isModalOpen('stockView')) renderStock(margin); // ათასობით სტრიქონს დამალულ გვერდზე არ ვხატავთ
    renderCalc();
}

function familyColor(family) {
    const key = Object.keys(FAMILY_COLORS).find(k => family.includes(k)) || 'სხვა';
    return FAMILY_COLORS[key].dot;
}

function renderStock(margin) {
    updateFamilyFilter();
    const query = document.getElementById('searchInput').value.toLowerCase().trim();
    const familyVal = document.getElementById('stockFamilyFilter').value;
    const qtyMatch = STOCK_QTY_FILTERS[document.getElementById('stockQtyFilter').value];
    const filtered = DATA.filter(p =>
        (!query || p.name.toLowerCase().includes(query) || p.brand.toLowerCase().includes(query) || p.code.toLowerCase().includes(query)) &&
        (!familyVal || familyOf(p) === familyVal) &&
        (!qtyMatch || qtyMatch(p.qty)));

    const groups = {};
    filtered.forEach(p => { const f = familyOf(p); (groups[f] = groups[f] || []).push(p); });
    // ჯამებში მხოლოდ „კალკულაციაში" მონიშნული პროდუქცია შედის
    const totals = items => items.filter(p => p.enabled).reduce((t, p) => ({
        count: t.count + 1,
        qty: t.qty + p.qty,
        cost: t.cost + p.cost * p.qty,
        retail: t.retail + retailPrice(p.cost, margin) * p.qty
    }), { count: 0, qty: 0, cost: 0, retail: 0 });

    const all = totals(filtered);
    document.getElementById('summaryBar').innerHTML =
        figureHtml('პოზიცია', formatLariInt(filtered.length)) +
        figureHtml('ერთეული სტოკზე', formatLariInt(all.qty)) +
        figureHtml('ჯამური თვითღირებულება', `${formatLari(all.cost)} ₾`) +
        figureHtml('პოტენციური გაყიდვა', `${formatLari(all.retail)} ₾`);

    if (!filtered.length) {
        document.getElementById('productContainer').innerHTML = '<p class="empty">ამ ფილტრით პროდუქტი ვერ მოიძებნა</p>';
        return;
    }
    document.getElementById('productContainer').innerHTML = `
        <div class="panel table-panel">
            <table class="data-table stock-table">
                <thead><tr><th class="check"></th><th>კოდი</th><th>დასახელება</th><th>ბრენდი</th><th class="num">ნაშთი</th><th class="num">თვითღ. (₾)</th><th class="num">გასაყიდი (₾)</th><th></th></tr></thead>
                ${Object.keys(groups).sort().map(family => {
                    const t = totals(groups[family]);
                    return `<tbody>
                        <tr class="group-row"><td colspan="8"><i style="background:${familyColor(family)}"></i><b>${escapeHtml(family)}</b>
                            <span>${t.count}/${groups[family].length} მოდელი, ${t.qty} ერთეული, თვითღ. ${formatLari(t.cost)} ₾, გასაყიდი ${formatLari(t.retail)} ₾</span></td></tr>
                        ${groups[family].map(p => productRowHtml(p, margin)).join('')}
                    </tbody>`;
                }).join('')}
            </table>
        </div>`;
}

function toggleProduct(code, enabled) {
    const product = findProduct(code);
    if (product) { product.enabled = enabled; updateUI(); }
}

/* ---------- სურათები ---------- */
// .jpg → .png → .jpeg → .webp → placeholder
function imageFallback(el) {
    const code = el.getAttribute('data-code');
    const next = ['png', 'jpeg', 'webp'].find(ext => !el.dataset['tried_' + ext]);
    if (next) {
        el.dataset['tried_' + next] = "true";
        el.src = productImageUrl(code, next);
    } else {
        el.parentNode.innerHTML = '<div class="prod-img-placeholder">ფოტო<br>არ არის</div>';
    }
}

function imageFallbackStamp(el) {
    if (!el.dataset.triedPng) {
        el.dataset.triedPng = "true";
        el.src = storageUrl("stamp.png");
    } else if (!el.dataset.triedJpg) {
        el.dataset.triedJpg = "true";
        el.src = storageUrl("stamp.jpg");
    } else {
        el.parentNode.innerHTML = '<span style="font-size:11px; color:#94a3b8; text-align:center;">ბეჭდის ფოტო<br>ვერ მოიძებნა</span>';
    }
}

function productImageHtml(code) {
    return `<div class="prod-img-box"><img loading="lazy" src="${escapeHtml(productImageUrl(code))}" data-code="${escapeHtml(code)}" alt="" onerror="imageFallback(this)"></div>`;
}

/* ==========================================
   📥 Excel ექსპორტი
   ========================================== */
function openExportModal() {
    if (DATA.length === 0) { alert("პირველ რიგში ატვირთეთ სტოკის ბაზა!"); return; }
    const cats = {};
    DATA.forEach(p => { const f = familyOf(p); cats[f] = (cats[f] || 0) + 1; });
    const list = document.getElementById('exportCatList');
    list.innerHTML = Object.keys(cats).sort().map(cat => {
        const col = FAMILY_COLORS[cat] || { dot: "#64748b", bg: "#f1f5f9" };
        return `
            <label class="export-cat-item selected">
                <input type="checkbox" value="${escapeHtml(cat)}" checked onchange="updateExportCatStyle(this)">
                <span style="width:10px;height:10px;border-radius:50%;background:${col.dot};flex-shrink:0;display:inline-block;"></span>
                <span class="export-cat-label">${escapeHtml(cat)}</span>
                <span class="export-cat-count">${cats[cat]} პოზიცია</span>
            </label>
        `;
    }).join('');
    document.getElementById('exportModal').style.display = 'flex';
    updateExportBtn();
}
function updateExportCatStyle(cb) {
    cb.closest('.export-cat-item').classList.toggle('selected', cb.checked);
    updateExportBtn();
}
function exportCheckboxes() {
    return Array.from(document.querySelectorAll('#exportCatList input[type="checkbox"]'));
}
function exportToggleAll() {
    const checkboxes = exportCheckboxes();
    const anyUnchecked = checkboxes.some(cb => !cb.checked);
    checkboxes.forEach(cb => { cb.checked = anyUnchecked; updateExportCatStyle(cb); });
}
function updateExportBtn() {
    document.getElementById('exportGoBtn').disabled = !exportCheckboxes().some(cb => cb.checked);
}
function closeExportModal() { document.getElementById('exportModal').style.display = 'none'; }
function runExport() {
    const selectedCats = new Set(exportCheckboxes().filter(cb => cb.checked).map(cb => cb.value));
    if (selectedCats.size === 0) return;
    const filtered = DATA.filter(p => selectedCats.has(familyOf(p)));
    if (filtered.length === 0) { alert("არჩეულ კატეგორიებში პროდუქტი არ მოიძებნა."); return; }
    const rows = filtered.map(p => ({
        "პროდუქტის კოდი": p.code,
        "დასახელება": p.name,
        "თვითღირებულება (₾)": parseFloat(p.cost.toFixed(2)),
        "ბრენდი": p.brand !== '-' ? p.brand : '',
        "რაოდენობა": p.qty,
        "კატეგორია": familyOf(p)
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [ { wch: 18 }, { wch: 45 }, { wch: 22 }, { wch: 20 }, { wch: 14 }, { wch: 20 } ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "სტოკი");
    XLSX.writeFile(wb, `სტოკი_${localISODate()}.xlsx`);
    closeExportModal();
}
