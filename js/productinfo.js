/* ==========================================
   ℹ️ პროდუქტის ინფო: დიდი ფანჯარა კატალოგის პროდუქტისთვის — რას აკეთებს, რისგან შედგება, დანიშნულება, გაყიდვის ტექსტი
   ნახვა — ყველას, შეცვლა — ადმინს (appData-ს არსებული წესები). ინახება იმავე დოკუმენტში, ველში info:
   { purposes: [id], purposeNote, pitchTitle, pitch, sections: [{ title, text, wide }] }
   ინვოისში და კლიენტის PDF-ში info არ გადადის; „პროდუქტის მონაცემები“ (PRODUCT_INFO_FIELDS) კი თვითონ პროდუქტის ველებია.
   ========================================== */
const PRODUCT_PURPOSES = {
    diagnostic: 'დიაგნოსტიკა',
    surgery: 'ქირურგია',
    therapy: 'მკურნალობა',
    sterilization: 'სტერილიზაცია',
    support: 'დამხმარე მოწყობილობა'
};
const DEFAULT_PITCH_TITLE = 'როგორ გავყიდოთ';
const DEFAULT_INFO_SECTIONS = [
    { title: 'რას აკეთებს', hint: 'მარტივად: რისთვის გამოიყენება და როგორ მუშაობს' },
    { title: 'რისგან შედგება', hint: 'ძირითადი ნაწილები და კომპლექტაცია. თითო ხაზზე თითო, მაგ:\n- მთავარი ბლოკი\n- მონიტორი' },
    { title: 'ვისთვის არის', hint: 'რომელ კლინიკას და რომელ ექიმს სჭირდება' },
    { title: 'მთავარი უპირატესობები', hint: 'რით ჯობია სხვა მოდელებს. თითო ხაზზე თითო' }
];
// პროდუქტის საკუთარი ტექსტები: იცვლება აქედანაც და პროდუქტის ფორმიდანაც
const PRODUCT_INFO_FIELDS = { name: 'დასახელება', brand: 'ბრენდი', model: 'მოდელი', country: 'მწარმოებელი ქვეყანა', warranty: 'გარანტია', description: 'ტექნიკური მახასიათებლები' };

let infoProduct = null;
let infoDraft = null;       // null — ნახვის რეჟიმი
let infoOriginal = '';      // დასაწყისი მდგომარეობა — შეუნახავი ცვლილების აღმოსაჩენად
let infoSaving = false;

const productHasInfo = p => !!p.info;

function openProductInfo() {
    if (!editingCatalogProduct) return;
    // სიის განახლებული ასლი: ფორმა შეიძლება უკვე დიდი ხნის გახსნილი იყოს
    infoProduct = catalogProducts.find(p => p.id === editingCatalogProduct.id) || editingCatalogProduct;
    infoDraft = null;
    document.getElementById('productInfoModal').style.display = 'flex';
    if (isAdmin && !productHasInfo(infoProduct)) editProductInfo(); // ცარიელი ფანჯრის ნაცვლად — პირდაპირ შევსება
    else renderProductInfo();
}

function productInfoDirty() {
    if (!infoDraft) return false;
    readInfoDraft();
    return JSON.stringify(infoDraft) !== infoOriginal;
}

function closeProductInfo() {
    if (infoSaving) return;
    if (productInfoDirty() && !confirm('ცვლილებები შენახული არ არის. დაიხუროს შენახვის გარეშე?')) return;
    document.getElementById('productInfoModal').style.display = 'none';
    infoProduct = null;
    infoDraft = null;
}

/* ---------- ნახვა ---------- */
// ხაზი, რომელიც იწყება „-“ ან „•“ ნიშნით, სიის პუნქტად ჩანს
function infoTextHtml(text) {
    let html = '', list = [];
    const flush = () => { if (list.length) html += `<ul>${list.map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul>`; list = []; };
    String(text || '').split('\n').forEach(line => {
        const item = line.match(/^\s*(?:[-–•・]\s+|[•・])(.*)$/);
        if (item && item[1].trim()) { list.push(item[1].trim()); return; }
        flush();
        if (line.trim()) html += `<p>${escapeHtml(line.trim())}</p>`;
    });
    flush();
    return html;
}

function infoPriceHtml(p) {
    const gel = p.priceGel > 0 ? `<b>${formatLariInt(p.priceGel)} ₾</b>` : '';
    const usd = p.priceUsd > 0 ? `<span>$${formatLariInt(p.priceUsd)}</span>` : '';
    return gel || usd ? `<div class="cat-price">${gel}${usd}</div>` : '';
}

function productInfoViewHtml(p) {
    const info = p.info || {};
    const purposes = (info.purposes || []).map(id => PRODUCT_PURPOSES[id]).filter(Boolean);
    const sections = (info.sections || []).filter(s => s.text);
    const facts = [['ბრენდი', p.brand], ['მოდელი', p.model], ['კატალოგი', [CATALOG_CATEGORIES[p.category], catalogSubTitle(p)].filter(Boolean).join(', ')],
        ['ქვეყანა', p.country], ['გარანტია', p.warranty], ['მიწოდება', catalogDelivery(p)]].filter(([, v]) => v);
    const main = [
        purposes.length || info.purposeNote ? `<section class="info-purpose"><h3>დანიშნულება</h3>
            ${purposes.length ? `<div class="info-tags">${purposes.map(t => `<span>${t}</span>`).join('')}</div>` : ''}${infoTextHtml(info.purposeNote)}</section>` : '',
        info.pitch ? `<section class="info-pitch"><h3>${escapeHtml(info.pitchTitle || DEFAULT_PITCH_TITLE)}</h3>${infoTextHtml(info.pitch)}</section>` : '',
        sections.length ? `<div class="info-sections">${sections.map(s => `<section class="${s.wide ? 'wide' : ''}">${s.title ? `<h3>${escapeHtml(s.title)}</h3>` : ''}${infoTextHtml(s.text)}</section>`).join('')}</div>` : ''
    ].join('');
    return `
        <div class="info-side">
            <div class="cat-photo">${catalogPhotoHtml(catalogPhotoUrl(p))}</div>
            ${infoPriceHtml(p)}
            <dl>${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${escapeHtml(v)}</dd></div>`).join('')}</dl>
        </div>
        <div class="info-main">
            ${main || `<p class="empty">ამ პროდუქტის აღწერა ჯერ არ არის შევსებული.${isAdmin ? ' დააჭირეთ „რედაქტირება“.' : ' მას ადმინისტრატორი ავსებს.'}</p>`}
            ${p.description ? `<section class="info-tech"><h3>${PRODUCT_INFO_FIELDS.description}</h3>${infoTextHtml(p.description)}</section>` : ''}
        </div>`;
}

/* ---------- რედაქტირება ---------- */
function editProductInfo() {
    if (!isAdmin || !infoProduct) return;
    const p = infoProduct, info = p.info || {};
    infoDraft = {
        fields: Object.fromEntries(Object.keys(PRODUCT_INFO_FIELDS).map(f => [f, p[f] || ''])),
        purposes: [...(info.purposes || [])],
        purposeNote: info.purposeNote || '',
        pitchTitle: info.pitchTitle || DEFAULT_PITCH_TITLE,
        pitch: info.pitch || '',
        sections: (info.sections || DEFAULT_INFO_SECTIONS).map(s => ({ title: s.title || '', text: s.text || '', wide: !!s.wide }))
    };
    renderProductInfo();
    readInfoDraft(); // ბრაუზერი ხაზის გადატანებს ასწორებს — შევადაროთ უკვე გასწორებულს
    infoOriginal = JSON.stringify(infoDraft);
}

function cancelProductInfoEdit() {
    if (infoSaving) return;
    if (!productHasInfo(infoProduct)) { closeProductInfo(); return; }
    if (productInfoDirty() && !confirm('ცვლილებები შენახული არ არის. გაუქმდეს?')) return;
    infoDraft = null;
    renderProductInfo();
}

// ეკრანზე ჩაწერილი ტექსტი → infoDraft (ყოველ გადახატვამდე და შენახვამდე)
function readInfoDraft() {
    const body = document.getElementById('productInfoBody');
    const value = sel => body.querySelector(sel).value;
    Object.keys(infoDraft.fields).forEach(f => { infoDraft.fields[f] = value(`[data-field="${f}"]`); });
    const checked = new Set([...body.querySelectorAll('[data-purpose]:checked')].map(el => el.dataset.purpose));
    infoDraft.purposes = Object.keys(PRODUCT_PURPOSES).filter(id => checked.has(id));
    infoDraft.purposeNote = value('#infoPurposeNote');
    infoDraft.pitchTitle = value('#infoPitchTitle');
    infoDraft.pitch = value('#infoPitch');
    infoDraft.sections.forEach((s, i) => {
        s.title = value(`[data-sec-title="${i}"]`);
        s.text = value(`[data-sec-text="${i}"]`);
    });
}

function changeInfoSections(change, focusIndex = null) {
    if (!infoDraft || infoSaving) return;
    readInfoDraft();
    change(infoDraft.sections);
    const body = document.getElementById('productInfoBody'), top = body.scrollTop;
    renderProductInfo();
    body.scrollTop = top;
    const el = focusIndex === null ? null : body.querySelector(`[data-sec-title="${focusIndex}"]`);
    if (el) { el.focus(); el.scrollIntoView({ block: 'center' }); }
}

function addInfoSection() {
    if (infoDraft) changeInfoSections(list => list.push({ title: '', text: '', wide: false }), infoDraft.sections.length);
}

function moveInfoSection(i, step) {
    changeInfoSections(list => { if (list[i + step]) [list[i], list[i + step]] = [list[i + step], list[i]]; });
}

function toggleInfoSectionWidth(i) {
    changeInfoSections(list => { list[i].wide = !list[i].wide; });
}

function removeInfoSection(i) {
    readInfoDraft();
    if (infoDraft.sections[i].text.trim() && !confirm(`წაიშალოს განყოფილება „${infoDraft.sections[i].title || 'უსათაურო'}“ თავისი ტექსტით?`)) return;
    changeInfoSections(list => list.splice(i, 1));
}

function infoSectionEditHtml(s, i, count) {
    const preset = DEFAULT_INFO_SECTIONS.find(d => d.title === s.title);
    return `
        <section class="${s.wide ? 'wide' : ''}">
            <input type="text" class="info-title-input" data-sec-title="${i}" value="${escapeHtml(s.title)}" placeholder="განყოფილების სათაური" aria-label="განყოფილების სათაური">
            <textarea data-sec-text="${i}" rows="5" aria-label="განყოფილების ტექსტი" placeholder="${escapeHtml(preset ? preset.hint : 'ტექსტი. ხაზი, რომელიც „- “ ნიშნით იწყება, სიის პუნქტად გამოჩნდება')}">${escapeHtml(s.text)}</textarea>
            <div class="info-tools">
                <button type="button" onclick="moveInfoSection(${i}, -1)" ${i ? '' : 'disabled'}>წინ</button>
                <button type="button" onclick="moveInfoSection(${i}, 1)" ${i < count - 1 ? '' : 'disabled'}>უკან</button>
                <button type="button" onclick="toggleInfoSectionWidth(${i})">${s.wide ? 'დავიწროება' : 'გაფართოება'}</button>
                <button type="button" class="danger" onclick="removeInfoSection(${i})">წაშლა</button>
            </div>
        </section>`;
}

function productInfoEditHtml(p, d) {
    const field = f => `<div class="lead-detail-section"><label for="infoField_${f}">${PRODUCT_INFO_FIELDS[f]}</label><input type="text" id="infoField_${f}" data-field="${f}" value="${escapeHtml(d.fields[f])}"></div>`;
    return `
        <div class="info-side">
            <div class="cat-photo">${catalogPhotoHtml(catalogPhotoUrl(p))}</div>
            ${infoPriceHtml(p)}
            ${['name', 'brand', 'model', 'country', 'warranty'].map(field).join('')}
            <p class="info-note">ეს ველები და ტექნიკური მახასიათებლები ინვოისშიც გამოიყენება. ფოტო, ფასი და მიწოდება იცვლება პროდუქტის ფორმაში.</p>
        </div>
        <div class="info-main">
            <section class="info-purpose">
                <h3>დანიშნულება</h3>
                <div class="info-tags">${Object.entries(PRODUCT_PURPOSES).map(([id, title]) => `<label><input type="checkbox" data-purpose="${id}" ${d.purposes.includes(id) ? 'checked' : ''}>${title}</label>`).join('')}</div>
                <textarea id="infoPurposeNote" rows="2" aria-label="დანიშნულების დაზუსტება" placeholder="დაზუსტება, მაგ: კატარაქტის ოპერაციამდე გამოკვლევა">${escapeHtml(d.purposeNote)}</textarea>
            </section>
            <section class="info-pitch">
                <input type="text" class="info-title-input" id="infoPitchTitle" value="${escapeHtml(d.pitchTitle)}" placeholder="${DEFAULT_PITCH_TITLE}" aria-label="გაყიდვის ტექსტის სათაური">
                <textarea id="infoPitch" rows="6" aria-label="გაყიდვის ტექსტი" placeholder="მოკლე ტექსტი, რომელსაც მენეჯერი კლიენტს ეტყვის: რა პრობლემას უგვარებს კლინიკას და რატომ ღირს ყიდვა">${escapeHtml(d.pitch)}</textarea>
            </section>
            <div class="info-sections">${d.sections.map((s, i) => infoSectionEditHtml(s, i, d.sections.length)).join('')}</div>
            <button type="button" class="btn btn-ghost info-add" onclick="addInfoSection()">${icon('plus')}განყოფილების დამატება</button>
            <section class="info-tech">
                <h3><label for="infoField_description">${PRODUCT_INFO_FIELDS.description}</label></h3>
                <textarea id="infoField_description" data-field="description" rows="6">${escapeHtml(d.fields.description)}</textarea>
            </section>
        </div>`;
}

function renderProductInfo() {
    const p = infoProduct, editing = !!infoDraft;
    document.getElementById('productInfoTitle').innerText = p.name || 'პროდუქტი';
    document.getElementById('productInfoModel').innerText = brandModel(p);
    const body = document.getElementById('productInfoBody');
    body.innerHTML = editing ? productInfoEditHtml(p, infoDraft) : productInfoViewHtml(p);
    body.scrollTop = 0;
    document.getElementById('productInfoEditBtn').style.display = isAdmin && !editing ? '' : 'none';
    document.getElementById('productInfoCancelBtn').style.display = editing ? '' : 'none';
    document.getElementById('productInfoSaveBtn').style.display = editing ? '' : 'none';
}

async function saveProductInfo() {
    if (!isAdmin || !infoDraft || infoSaving) return;
    readInfoDraft();
    const d = infoDraft, p = infoProduct;
    const fields = Object.fromEntries(Object.entries(d.fields).map(([f, v]) => [f, v.trim()]));
    if (!fields.name) { alert('ჩაწერეთ პროდუქტის დასახელება.'); document.getElementById('infoField_name').focus(); return; }
    // იწერება მხოლოდ შეცვლილი ველები — სხვა ადმინის ცვლილება სხვა ველში არ იკარგება
    const before = JSON.parse(infoOriginal).fields;
    const patch = Object.fromEntries(Object.entries(fields).filter(([f, v]) => v !== before[f].trim()));
    const info = {
        purposes: d.purposes, purposeNote: d.purposeNote.trim(),
        pitchTitle: d.pitchTitle.trim() || DEFAULT_PITCH_TITLE, pitch: d.pitch.trim(),
        sections: d.sections.map(s => ({ title: s.title.trim(), text: s.text.trim(), wide: s.wide })).filter(s => s.title || s.text)
    };
    const btn = document.getElementById('productInfoSaveBtn');
    infoSaving = true;
    btn.disabled = true;
    btn.innerText = 'ინახება...';
    try {
        await db.collection('appData').doc(p.id).update({ ...patch, info, updatedAt: new Date().toISOString(), updatedBy: currentUser.email });
        // ქვეშ გახსნილი პროდუქტის ფორმა ძველ ტექსტს აღარ უნდა ინახავდეს
        Object.entries(patch).forEach(([f, v]) => { document.getElementById(CATALOG_TEXT_FIELDS[f]).value = v; });
        infoProduct = { ...p, ...patch, info };
        infoDraft = null;
        renderProductInfo();
    } catch (err) {
        console.error('პროდუქტის ინფოს შენახვა ვერ მოხერხდა:', err);
        alert('ინფორმაცია ვერ შეინახა: ' + (err && err.message ? err.message : err) + '\n\nტექსტი ფანჯარაში დარჩა — სცადეთ თავიდან.');
    } finally {
        infoSaving = false;
        btn.disabled = false;
        btn.innerText = 'შენახვა';
    }
}
