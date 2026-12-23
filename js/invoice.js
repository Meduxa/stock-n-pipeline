/* ==========================================
   📄 ინვოისი / კომერციული შეთავაზება
   ერთ დოკუმენტში შეიძლება იყოს სტოკის პროდუქტი, კატალოგის პროდუქტი (js/catalog.js)
   და ხელით დამატებული — ნებისმიერი კოდით. ჩანაწერის source: stock | catalog | custom.
   „მიწოდება“ სვეტი კლიენტს აჩვენებს, რომელი პროდუქტია სტოკში და რომელს რა ვადა სჭირდება.
   ========================================== */
let calcTotal = 0; // დოკუმენტის ჯამი რიცხვად — ლიდზე მიბმისას ეკრანის ტექსტს აღარ ვპარსავთ

function generateInvoiceNumber() {
    const date = new Date();
    const yy = date.getFullYear().toString().slice(-2);
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    const rand = Math.floor(1000 + Math.random() * 9000).toString();
    return yy + mm + dd + rand;
}

// დოკუმენტის ტიპი — მენეჯერი ყოველ ჯერზე ირჩევს (სავალდებულოა PDF-ისა და ლიდზე მიბმისთვის)
const INVOICE_DOC_TYPES = {
    invoice: { title: 'ინვოისი', numberLabel: 'ინვოისის', filePrefix: 'ინვოისი', pdfPrefix: 'Invoice' },
    offer:   { title: 'კომერციული შეთავაზება', numberLabel: 'შეთავაზების', filePrefix: 'კომერციული_შეთავაზება', pdfPrefix: 'Offer' }
};

function getInvoiceDocType() {
    return INVOICE_DOC_TYPES[document.getElementById('invDocType').value] || null;
}

function updateInvoiceDocType() {
    const type = getInvoiceDocType();
    document.getElementById('invDocType').classList.toggle('invalid', !type);
    document.getElementById('invDocTitle').innerText = type ? type.title : '';
    document.getElementById('invNumberLabel').innerText = type ? type.numberLabel : 'ინვოისის';
    document.getElementById('invValidityLabel').innerText = type ? type.title : 'ინვოისი';
}

// აბრუნებს არჩეულ ტიპს; თუ არ არის არჩეული — აფრთხილებს და აბრუნებს null-ს
function requireInvoiceDocType() {
    const type = getInvoiceDocType();
    if (!type) {
        document.getElementById('invDocType').classList.add('invalid');
        document.getElementById('invDocType').focus();
        alert("აირჩიეთ დოკუმენტის ტიპი: ინვოისი ან კომერციული შეთავაზება.");
    }
    return type;
}

function openInvoice() {
    showView('invoice');
    document.getElementById('invDate').innerText = new Date().toLocaleDateString('ka-GE');
    document.getElementById('invNumber').innerText = generateInvoiceNumber();
    // აბსოლუტური ბმული, რომ ლიდზე მიმაგრებულ ასლშიც (სხვა დომენიდან გახსნისას) ჩაიტვირთოს
    document.getElementById('invLogo').src = new URL(INVOICE_LOGO_PATH, location.href).href;
    document.getElementById('invDocType').value = '';
    updateInvoiceDocType();
    document.getElementById('invDocType').classList.remove('invalid');
    loadCatalog(); // ძიებაში კატალოგიც ჩანს
    renderCalc();
}

// დოკუმენტის ლიდზე მიბმის შემდეგ
function closeInvoice() { openPipeline(); }

function handleInvoiceSearch() {
    const q = document.getElementById('invoiceLiveSearch').value.toLowerCase().trim();
    const resBox = document.getElementById('invoiceSearchResults');
    if (!q) { resBox.style.display = 'none'; return; }

    const has = v => String(v || '').toLowerCase().includes(q);
    const stock = DATA.filter(p => p.enabled && (has(p.name) || has(p.code))).slice(0, 8);
    const catalog = catalogProducts.filter(p => [p.name, p.brand, p.model, catalogSubTitle(p)].some(has)).slice(0, 8);

    if (!stock.length && !catalog.length) {
        const where = catalogState === 'loading' ? 'სტოკში ვერ მოიძებნა (კატალოგი ჯერ იტვირთება)' : 'სტოკსა და კატალოგში ვერ მოიძებნა';
        resBox.innerHTML = `<div style="padding:10px; font-size:13px; color:#94a3b8;">${where} — შეიყვანეთ დასახელება და დააჭირეთ „დამატებას“</div>`;
        resBox.style.display = 'block';
        return;
    }

    const margin = currentMargin();
    const row = (onclick, tag, title, details) => `
        <div class="search-item" onclick="${onclick}">
            <div class="search-item-info">
                <span style="font-weight:600; color:var(--text-dark);">${tag}${title}</span>
                <span style="font-size:11px; color:var(--text-light);">${details}</span>
            </div>
            <span style="color:white; background:var(--primary); width:24px; height:24px; flex-shrink:0; display:flex; align-items:center; justify-content:center; border-radius:50%; font-weight:bold;">+</span>
        </div>`;
    resBox.innerHTML = stock.map(p => row(
        `addFromLiveSearch(${jsArg(p.code)})`, '<span class="src-tag stock">სტოკი</span>',
        `#${escapeHtml(p.code)} - ${escapeHtml(p.name)}`,
        `ბრენდი: ${escapeHtml(p.brand)} | ნაშთი: ${p.qty}ც | ფასი: ${formatLari(retailPrice(p.cost, margin))} ₾`
    )).join('') + catalog.map(p => row(
        `addFromCatalog(${jsArg(p.id)})`, '<span class="src-tag">კატალოგი</span>',
        escapeHtml(p.name),
        [CATALOG_CATEGORIES[p.category], catalogSubTitle(p), brandModel(p), p.priceGel > 0 ? formatLariInt(p.priceGel) + ' ₾' : (p.priceUsd > 0 ? '$' + formatLariInt(p.priceUsd) : ''), catalogDelivery(p) ? 'მიწოდება: ' + catalogDelivery(p) : '']
            .filter(Boolean).map(escapeHtml).join(' | ')
    )).join('');
    resBox.style.display = 'block';
}

function clearInvoiceInputs() {
    document.getElementById('invoiceLiveSearch').value = '';
    document.getElementById('invoiceCustomName').value = '';
    document.getElementById('invoiceSearchResults').style.display = 'none';
}

function addFromLiveSearch(code) {
    addToCalc(code);
    clearInvoiceInputs();
}

function addFromCatalog(id) {
    const product = catalogProducts.find(p => p.id === id);
    if (product) pushCalcItem(catalogCalcItem(product));
    clearInvoiceInputs();
}

// ძიების ჩამოსაშლელი სიების დახურვა, როცა მომხმარებელი სხვაგან აჭერს
const LIVE_SEARCH_BOXES = { invoiceLiveSearch: 'invoiceSearchResults', orderCodeInput: 'orderSearchResults' };
document.addEventListener('click', function(e) {
    Object.entries(LIVE_SEARCH_BOXES).forEach(([inputId, resultsId]) => {
        if (e.target.id === inputId) return;
        const res = document.getElementById(resultsId);
        if (res) res.style.display = 'none';
    });
});

function updateInvoiceHeader() { renderClientHeader('invoiceClientSearch', 'clientDisplay'); }

function findCalcItem(code) { return calcItems.find(i => i.code === code); }

// ჩანაწერი დოკუმენტის ასლია — დასახელების რედაქტირება სტოკის პროდუქტს არ ცვლის
function pushCalcItem(item) {
    const existingItem = findCalcItem(item.code);
    if (existingItem) existingItem.qty += 1;
    else calcItems.push({ qty: 1, ...item });
    renderCalc();
}

function stockCalcItem(product) {
    return {
        code: product.code,
        source: 'stock',
        delivery: IN_STOCK_LABEL,
        name: product.name,
        brand: product.brand !== '-' ? product.brand : '',
        model: product.model || '',
        features: product.features || '-',
        country: product.country || '-',
        warranty: product.warranty || '-',
        price: Math.round(retailPrice(product.cost))
    };
}

function addToCalc(code, btnElement = null) {
    const product = findProduct(code);
    if (!product) return;
    pushCalcItem(stockCalcItem(product));
    if (btnElement) {
        const originalHTML = btnElement.innerHTML;
        btnElement.innerHTML = '✓'; btnElement.style.background = '#10b981'; btnElement.style.color = 'white'; btnElement.style.borderColor = '#10b981';
        setTimeout(() => { btnElement.innerHTML = originalHTML; btnElement.style.background = ''; btnElement.style.color = ''; btnElement.style.borderColor = ''; }, 800);
    }
}

// ხელით დამატება: თუ კოდი სტოკშია — სტოკის პროდუქტი, თუ არა — ნებისმიერი კოდი და დასახელება
function addCustomItem() {
    const code = document.getElementById('invoiceLiveSearch').value.trim();
    const name = document.getElementById('invoiceCustomName').value.trim();
    if (!code) { alert("გთხოვთ, შეიყვანოთ პროდუქტის კოდი."); return; }

    const product = findProduct(code);
    if (product) {
        pushCalcItem({ ...stockCalcItem(product), ...(name ? { name } : {}) });
    } else {
        const aux = lookupAux(code);
        pushCalcItem({
            code,
            source: 'custom',
            delivery: '-',
            name: name || "-",
            brand: '',
            model: '',
            features: (aux && aux.features) || "-",
            country: (aux && aux.country) || "-",
            warranty: (aux && aux.warranty) || "-",
            price: 0
        });
    }
    clearInvoiceInputs();
}

function updateCalcQty(code, delta) {
    const item = findCalcItem(code);
    if (item) {
        item.qty += delta;
        if (item.qty <= 0) removeCalcItem(code);
    }
    renderCalc();
}

function updateCustomPrice(code, newPrice) {
    const item = findCalcItem(code);
    if (item) { item.price = Math.round(parseFloat(newPrice)) || 0; item.priceUsd = null; }
    renderCalc();
}

function updateUsdPrice(code, newUsdPrice) {
    const item = findCalcItem(code);
    if (item) {
        // აკრეფილი $ ფასი ზუსტად რჩება; ₾ კურსით გადაითვლება
        item.priceUsd = Math.round(parseFloat(newUsdPrice)) || null;
        item.price = Math.round((parseFloat(newUsdPrice) || 0) * currentUsdRate);
    }
    renderCalc();
}

// ტექსტური ველები მხოლოდ ამ დოკუმენტში იცვლება — სტოკისა და კატალოგის პროდუქტი უცვლელი რჩება
const EDITABLE_FIELD_FALLBACK = { name: '-', brand: '', model: '', features: '-', delivery: '-', country: '-', warranty: '-' };

function updateItemField(code, field, el) {
    const item = findCalcItem(code);
    if (!item) return;
    const value = el.innerText.trim() || EDITABLE_FIELD_FALLBACK[field];
    if (item[field] === value) { el.textContent = value; return; } // ბრაუზერის დატოვებული <br>-ის მოშორება (:empty placeholder-ისთვის)
    item[field] = value;
    renderCalc();
}

// multiline: Enter ახალ ხაზს ამატებს (მახასიათებლები); სხვა ველებში Enter ასრულებს რედაქტირებას
function editableFieldHtml(code, field, value, placeholder, style = '', multiline = false) {
    const enter = multiline ? '' : ` onkeydown="if (event.key === 'Enter') { event.preventDefault(); this.blur(); }"`;
    return `<div class="editable-text" contenteditable="true" data-placeholder="${escapeHtml(placeholder)}" title="შეცვლა (მხოლოდ ამ დოკუმენტში)" style="${multiline ? 'white-space:pre-wrap; ' : ''}${style}"${enter} onblur="updateItemField(${code}, '${field}', this)">${escapeHtml(value || '')}</div>`;
}

// ეკრანზე (PDF-ში არა): სტოკის პროდუქტი, რომლის ნაშთი ინვოისის რაოდენობაზე ნაკლებია
function stockWarningHtml(item, product) {
    if (item.source === 'catalog' || !product || item.qty <= product.qty) return '';
    return `<div class="hide-on-pdf stock-warn" role="note">სტოკში მხოლოდ ${product.qty} ც. — მიუთითეთ ვადა</div>`;
}

function removeCalcItem(code) { calcItems = calcItems.filter(i => i.code !== code); renderCalc(); }

function renderCalc() {
    const tbody = document.getElementById('calcTableBody');
    calcTotal = 0;

    if (calcItems.length === 0) {
        tbody.innerHTML = '<tr><td colspan="14" style="text-align: center; padding: 30px; color: var(--text-light);">დოკუმენტი ცარიელია. დაამატეთ პროდუქტი.</td></tr>';
        document.getElementById('calcTotalRetail').innerText = '0 ₾';
        return;
    }

    tbody.innerHTML = calcItems.map(item => {
        const code = jsArg(item.code);
        const price = item.price > 0 ? Math.round(item.price) : 0;
        const rowTotal = price * item.qty;
        calcTotal += rowTotal;
        const usdPrice = item.priceUsd > 0 ? item.priceUsd : (price > 0 ? Math.round(price / currentUsdRate) : 0);
        const isCatalog = item.source === 'catalog';
        const product = isCatalog ? null : findProduct(item.code);

        return `
            <tr>
                <td>${isCatalog ? `<div class="prod-img-box">${catalogPhotoHtml(item.photo)}</div>` : productImageHtml(item.code)}</td>
                <td class="hide-on-pdf" style="font-weight: 600;">${isCatalog ? '<span class="src-tag">კატალოგი</span>' : '#' + escapeHtml(item.code)}</td>
                <td>${editableFieldHtml(code, 'name', item.name, 'დასახელება', 'font-weight: 600;')}</td>
                <td>${editableFieldHtml(code, 'brand', item.brand, 'ბრენდი')}${editableFieldHtml(code, 'model', item.model, 'მოდელი', 'font-size:11px; color:#64748b; margin-top:3px;')}</td>
                <td class="text-left">${editableFieldHtml(code, 'features', item.features, 'მახასიათებლები', 'font-size:12px; line-height:1.4;', true)}</td>
                <td><input type="number" class="editable-price" value="${price > 0 ? price : ''}" placeholder="ფასი" step="1" onchange="updateCustomPrice(${code}, this.value)"></td>
                <td><div style="display:flex; align-items:center; justify-content:center; gap:2px;"><span style="color: #64748b; font-weight: 600;">$</span><input type="number" class="editable-price" style="color:#64748b; border-color:#cbd5e1;" value="${usdPrice > 0 ? usdPrice : ''}" step="1" onchange="updateUsdPrice(${code}, this.value)"></div></td>
                <td><div class="qty-controls"><button class="qty-btn hide-on-pdf" onclick="updateCalcQty(${code}, -1)">-</button><span class="qty-val">${item.qty}</span><button class="qty-btn hide-on-pdf" onclick="updateCalcQty(${code}, 1)">+</button></div></td>
                <td style="font-weight: 700;">${formatLariInt(rowTotal)}</td>
                <td>${editableFieldHtml(code, 'delivery', item.delivery || '-', 'ვადა', 'font-size:12px;')}${stockWarningHtml(item, product)}</td>
                <td>${editableFieldHtml(code, 'country', item.country || '-', 'ქვეყანა', 'font-size:12px;')}</td>
                <td>${editableFieldHtml(code, 'warranty', item.warranty || '-', 'გარანტია', 'font-size:12px;')}</td>
                ${marginCellHtml(product ? price : 0, product ? product.cost : 0)}
                <td class="hide-on-pdf"><button class="calc-remove-btn" onclick="removeCalcItem(${code})" title="წაშლა">✕</button></td>
            </tr>
        `;
    }).join('');

    document.getElementById('calcTotalRetail').innerText = formatLariInt(calcTotal) + ' ₾';
}

async function generatePDF() {
    if (calcItems.length === 0) { alert("დოკუმენტი ცარიელია!"); return; }
    const type = requireInvoiceDocType();
    if (!type) return;
    // ბეჭდვამდე ფოტოები ჩატვირთული უნდა იყოს, თორემ PDF-ში ცარიელი ადგილი დარჩება
    await Promise.all([...document.querySelectorAll('#invoicePrintArea img')].map(img => img.decode().catch(() => {})));
    printDocument('printing-invoice', type.pdfPrefix + "_" + document.getElementById('invNumber').innerText);
}
