/* ==========================================
   📚 კატალოგები: პროდუქცია, რომელიც შეიძლება სტოკში არ იყოს
   ამატებს/ცვლის მხოლოდ ადმინი; ნებისმიერი მენეჯერი ირჩევს პროდუქტებს და ამატებს ინვოისში / კომერციულ შეთავაზებაში (js/invoice.js).
   ინახება: appData/catalog_<id> (თითო პროდუქტი — თითო დოკუმენტი), ფოტო — Storage products/catalog/.
   ორივე ადგილს არსებული წესები უკვე იცავს: წერს მხოლოდ ადმინი, appData-ს კითხულობს ყველა შესული მომხმარებელი.
   ⚠️ products/ საჯაროდ იკითხება — იქ მხოლოდ პროდუქტის ფოტო უნდა აიტვირთოს.
   ========================================== */
const CATALOG_CATEGORIES = {
    radiology: 'რადიოლოგია',
    sterilization: 'სტერილიზაცია',
    ophthalmology: 'ოფთალმოლოგია',
    endoscopy: 'ენდოსკოპია',
    laparoscopy: 'ლაპარასკოპია',
    ultrasound: 'ექოსკოპია'
};
// ქვეკატეგორიები: პროდუქტში ინახება id (subcategory), სახელის შეცვლა აქ უსაფრთხოა. სტერილიზაციას არ აქვს.
const CATALOG_SUBCATEGORIES = {
    radiology: { xray: 'რენტგენები', fpd: 'FPD', injectors: 'ინჯექტორები', vet: 'ვეტ', densitometer: 'დენსიტომეტრი' },
    ophthalmology: { nidek: 'Nidek', chinese: 'ჩინურები', instruments: 'ინსტრუმენტები', consumables: 'სახარჯი' },
    endoscopy: { system: 'ენდოსკოპიური სისტემა', ent: 'ENT' },
    laparoscopy: { system: 'ლაპარასკოპიული სისტემა', instruments: 'ინსტრუმენტები' },
    ultrasound: { portable: 'პორტატული', stationary: 'სტაციონარული', vet: 'ვეტ', bluetooth: 'Bluetooth' }
};
const NO_SUBCATEGORY = 'none'; // ფილტრი: პროდუქტები, რომლებსაც ქვეკატეგორია ჯერ არ აქვს
const CATALOG_DOC_PREFIX = 'catalog_';
const CATALOG_PHOTO_FOLDER = 'products/catalog';
const CATALOG_PHOTO_MAX_PX = 1200;
// ფოტოს შეცვლა ყოველთვის ახალ ფაილს ქმნის, ამიტომ ბრაუზერს ასლის ხანგრძლივად შენახვა შეუძლია (ნაკლები ჩამოტვირთვა)
const CATALOG_PHOTO_CACHE = 'public, max-age=31536000, immutable';
const IN_STOCK_LABEL = 'სტოკშია';

// ფორმის ტექსტური ველები: პროდუქტის ველი → ელემენტის id
const CATALOG_TEXT_FIELDS = {
    category: 'catCategory', subcategory: 'catSubcategory', name: 'catName', supplier: 'catSupplier', brand: 'catBrand', model: 'catModel',
    description: 'catDescription', leadTime: 'catLeadTime', country: 'catCountry', warranty: 'catWarranty', note: 'catNote'
};

let catalogProducts = [];
let catalogState = 'idle'; // idle | loading | ready | error
let unsubscribeCatalog = null;
let catalogCategory = '';  // '' — ყველა
let catalogSubcategory = ''; // '' — ყველა, NO_SUBCATEGORY — მიუთითებელი
let catalogSelected = new Set();
let editingCatalogProduct = null;
let catalogPhotoBlob = null;      // ახალი, ჯერ აუტვირთავი ფოტო
let catalogPhotoPreviewUrl = null;
let catalogPhotoRemoved = false;
let catalogSaving = false;

/* ---------- ჩატვირთვა ---------- */
function loadCatalog() {
    if (isLocalMode || unsubscribeCatalog) return;
    catalogState = 'loading';
    const id = firebase.firestore.FieldPath.documentId();
    unsubscribeCatalog = db.collection('appData')
        .where(id, '>=', CATALOG_DOC_PREFIX)
        .where(id, '<', CATALOG_DOC_PREFIX + '\uf8ff')
        .onSnapshot(snapshot => {
            catalogProducts = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id }));
            catalogState = 'ready';
            // სხვა ადმინის წაშლილი პროდუქტი არჩეულებშიც აღარ უნდა დარჩეს
            const ids = new Set(catalogProducts.map(p => p.id));
            catalogSelected = new Set([...catalogSelected].filter(x => ids.has(x)));
            if (currentView === 'catalog') renderCatalog();
        }, err => {
            console.error('კატალოგის ჩატვირთვა ვერ მოხერხდა:', err);
            unsubscribeCatalog = null; // გვერდის ხელახლა გახსნა ისევ ცდის
            catalogState = 'error';
            if (currentView === 'catalog') renderCatalog();
        });
}

function stopCatalog() {
    if (unsubscribeCatalog) unsubscribeCatalog();
    unsubscribeCatalog = null;
    catalogProducts = [];
    catalogState = 'idle';
    catalogSelected.clear();
}

function openCatalog() {
    showView('catalog');
    document.getElementById('catalogAddBtn').style.display = isAdmin ? '' : 'none';
    loadCatalog();
    renderCatalog();
}

/* ---------- სია ---------- */
function catalogPhotoUrl(product) {
    return product.photoPath ? storageUrl(product.photoPath.replace(/^products\//, '')) : '';
}

// lazy: სიაში ფოტო იტვირთება მხოლოდ მაშინ, როცა მომხმარებელი მასთან ჩამოვა (loading src-ზე წინ უნდა ეწეროს)
function catalogPhotoHtml(url, lazy = false) {
    return url
        ? `<img ${lazy ? 'loading="lazy" decoding="async" ' : ''}src="${escapeHtml(url)}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('span'), { className: 'prod-img-placeholder', innerText: 'ფოტო ვერ ჩაიტვირთა' }))">`
        : '<span class="prod-img-placeholder">ფოტო არ არის</span>';
}

const brandModel = p => [p.brand, p.model].filter(Boolean).join(' ');
const catalogDelivery = p => p.inStock ? IN_STOCK_LABEL : (p.leadTime || '');

function setCatalogCategory(id) {
    catalogCategory = id;
    catalogSubcategory = '';
    renderCatalog();
}

function setCatalogSubcategory(id) {
    catalogSubcategory = id;
    renderCatalog();
}

// ქვეკატეგორიის სახელი; '' — თუ არ აქვს (ან სხვა კატალოგისაა)
const catalogSubTitle = p => (CATALOG_SUBCATEGORIES[p.category] || {})[p.subcategory] || '';
const inCatalogSubcategory = (p, sub) => !sub || (sub === NO_SUBCATEGORY ? !catalogSubTitle(p) : p.subcategory === sub);

function visibleCatalogProducts() {
    const q = document.getElementById('catalogSearch').value.trim().toLowerCase();
    return catalogProducts
        .filter(p => !catalogCategory || p.category === catalogCategory)
        .filter(p => inCatalogSubcategory(p, catalogSubcategory))
        .filter(p => !q || [p.name, catalogSubTitle(p), p.supplier, p.brand, p.model, p.description, p.country].some(v => String(v || '').toLowerCase().includes(q)))
        .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ka'));
}

function catalogCardHtml(p) {
    const id = jsArg(p.id);
    const selected = catalogSelected.has(p.id);
    const facts = [['ქვეკატეგორია', catalogSubTitle(p)], ['მწარმოებელი', p.country], ['გარანტია', p.warranty], ['მომწოდებელი', p.supplier]].filter(([, v]) => v);
    const prices = [p.priceGel > 0 ? `<b>${formatLariInt(p.priceGel)} ₾</b>` : '', p.priceUsd > 0 ? `<span>$${formatLariInt(p.priceUsd)}</span>` : ''].join('');
    return `
        <article class="cat-card${selected ? ' selected' : ''}">
            <button type="button" class="cat-open" onclick="openCatalogProduct(${id})">
                <span class="cat-photo">${catalogPhotoHtml(catalogPhotoUrl(p), true)}</span>
                <span class="cat-name">${escapeHtml(p.name)}</span>
                ${brandModel(p) ? `<span class="cat-model">${escapeHtml(brandModel(p))}</span>` : ''}
                ${p.description ? `<span class="cat-desc">${escapeHtml(p.description)}</span>` : ''}
                <span class="cat-price">${prices || '<span>ფასი მითითებული არ არის</span>'}</span>
                ${catalogDelivery(p) ? `<span class="cat-delivery${p.inStock ? ' in-stock' : ''}">${p.inStock ? icon('check') + IN_STOCK_LABEL : 'მიწოდება: ' + escapeHtml(p.leadTime)}</span>` : ''}
                ${facts.map(([k, v]) => `<span class="cat-fact">${k}: ${escapeHtml(v)}</span>`).join('')}
            </button>
            <label class="cat-pick"><input type="checkbox" ${selected ? 'checked' : ''} onchange="toggleCatalogSelected(${id}, this.checked)"> შეთავაზებაში</label>
        </article>`;
}

function renderCatalog() {
    const count = id => catalogProducts.filter(p => !id || p.category === id).length;
    document.getElementById('catalogTabs').innerHTML = [['', 'ყველა'], ...Object.entries(CATALOG_CATEGORIES)]
        .map(([id, title]) => `<button type="button" aria-pressed="${catalogCategory === id}" onclick="setCatalogCategory('${id}')">${title} <span>${count(id)}</span></button>`).join('');
    renderCatalogSubtabs();

    const list = visibleCatalogProducts();
    const grid = document.getElementById('catalogGrid');
    if (list.length) {
        grid.innerHTML = list.map(catalogCardHtml).join('');
    } else {
        const empty = catalogState === 'loading' ? 'კატალოგი იტვირთება...'
            : catalogState === 'error' ? 'კატალოგის ჩატვირთვა ვერ მოხერხდა. შეამოწმეთ ინტერნეტი და გახსენით გვერდი თავიდან.'
            : document.getElementById('catalogSearch').value.trim() ? 'ამ ძიებით პროდუქტი ვერ მოიძებნა.'
            : isAdmin ? 'აქ პროდუქტი ჯერ არ არის. დაამატეთ ღილაკით „ახალი პროდუქტი“.'
            : 'აქ პროდუქტი ჯერ არ არის. პროდუქტებს ადმინისტრატორი ამატებს.';
        grid.innerHTML = `<p class="empty">${empty}</p>`;
    }
    renderCatalogSelection();
}

function renderCatalogSubtabs() {
    const box = document.getElementById('catalogSubtabs');
    const subs = CATALOG_SUBCATEGORIES[catalogCategory];
    box.style.display = subs ? '' : 'none';
    if (!subs) { box.innerHTML = ''; return; }
    const products = catalogProducts.filter(p => p.category === catalogCategory);
    const count = id => products.filter(p => inCatalogSubcategory(p, id)).length;
    // „მიუთითებელი“ ჩანს მხოლოდ მაშინ, როცა ასეთი პროდუქტი არსებობს
    if (catalogSubcategory === NO_SUBCATEGORY && !count(NO_SUBCATEGORY)) catalogSubcategory = '';
    const tabs = [['', 'ყველა'], ...Object.entries(subs)];
    if (count(NO_SUBCATEGORY)) tabs.push([NO_SUBCATEGORY, 'მიუთითებელი']);
    box.innerHTML = tabs.map(([id, title]) =>
        `<button type="button" aria-pressed="${catalogSubcategory === id}" onclick="setCatalogSubcategory('${id}')">${title} <span>${count(id)}</span></button>`).join('');
}

function renderCatalogSelection() {
    document.getElementById('catalogSelectionBar').style.display = catalogSelected.size ? 'flex' : 'none';
    document.getElementById('catalogSelectionCount').innerText = `არჩეულია ${catalogSelected.size} პროდუქტი`;
}

function toggleCatalogSelected(id, on) {
    if (on) catalogSelected.add(id); else catalogSelected.delete(id);
    renderCatalog();
}

function clearCatalogSelection() {
    catalogSelected.clear();
    renderCatalog();
}

/* ---------- პროდუქტის ფორმა (მენეჯერისთვის — მხოლოდ ნახვა) ---------- */
function openCatalogProduct(id = null) {
    const product = id ? catalogProducts.find(p => p.id === id) : null;
    if (id ? !product : !isAdmin) return;
    editingCatalogProduct = product;

    Object.entries(CATALOG_TEXT_FIELDS).forEach(([field, elId]) => {
        document.getElementById(elId).value = product ? product[field] || '' : '';
    });
    if (!product) document.getElementById('catCategory').value = catalogCategory;
    syncCatalogSubcategoryField(product ? product.subcategory : catalogSubcategory);
    document.getElementById('catPriceGel').value = product && product.priceGel || '';
    document.getElementById('catPriceUsd').value = product && product.priceUsd || '';
    document.getElementById('catInStock').checked = !!(product && product.inStock);
    syncCatalogStockField();

    resetCatalogPhoto();
    renderCatalogPhoto();
    document.getElementById('catalogModalTitle').innerText = !product ? 'ახალი პროდუქტი' : isAdmin ? 'პროდუქტის რედაქტირება' : 'პროდუქტი';
    document.getElementById('catalogFields').disabled = !isAdmin;
    document.getElementById('catPhotoActions').style.display = isAdmin ? '' : 'none';
    document.getElementById('catalogDeleteBtn').style.display = isAdmin && product ? '' : 'none';
    document.getElementById('catalogSaveBtn').style.display = isAdmin ? '' : 'none';
    document.getElementById('catalogInfoBtn').style.display = product ? '' : 'none'; // ახალი პროდუქტი ჯერ უნდა შეინახოს
    document.getElementById('catalogModal').style.display = 'flex';
    document.querySelector('#catalogModal .drawer-body').scrollTop = 0;
}

function closeCatalogProduct() {
    document.getElementById('catalogModal').style.display = 'none';
    resetCatalogPhoto();
    editingCatalogProduct = null;
}

// ქვეკატეგორიის სია არჩეულ კატალოგს მიჰყვება; თუ კატალოგს ქვეკატეგორია არ აქვს, ველი იმალება
function syncCatalogSubcategoryField(value = '') {
    const subs = CATALOG_SUBCATEGORIES[document.getElementById('catCategory').value] || {};
    const select = document.getElementById('catSubcategory');
    select.innerHTML = '<option value="">არ არის მითითებული</option>' +
        Object.entries(subs).map(([id, title]) => `<option value="${id}">${title}</option>`).join('');
    select.value = subs[value] ? value : '';
    document.getElementById('catSubcategorySection').style.display = Object.keys(subs).length ? '' : 'none';
}

// სტოკში არსებულ პროდუქტს მიწოდების ვადა არ სჭირდება
function syncCatalogStockField() {
    document.getElementById('catLeadTime').disabled = document.getElementById('catInStock').checked;
}

// მეორე ვალუტა კურსით ივსება მხოლოდ ცარიელ ველში — ხელით ჩაწერილ ფასს არ ცვლის
function fillOtherCatalogPrice(changed) {
    const gel = document.getElementById('catPriceGel');
    const usd = document.getElementById('catPriceUsd');
    if (changed === 'gel' && gel.value && !usd.value) usd.value = Math.round(gel.value / currentUsdRate);
    if (changed === 'usd' && usd.value && !gel.value) gel.value = Math.round(usd.value * currentUsdRate);
}

/* ---------- ფოტო ---------- */
function resetCatalogPhoto() {
    if (catalogPhotoPreviewUrl) URL.revokeObjectURL(catalogPhotoPreviewUrl);
    catalogPhotoBlob = null;
    catalogPhotoPreviewUrl = null;
    catalogPhotoRemoved = false;
}

function renderCatalogPhoto() {
    const saved = editingCatalogProduct && !catalogPhotoRemoved ? catalogPhotoUrl(editingCatalogProduct) : '';
    const url = catalogPhotoPreviewUrl || saved;
    document.getElementById('catPhotoBox').innerHTML = catalogPhotoHtml(url);
    document.getElementById('catPhotoPickLabel').innerText = url ? 'ფოტოს შეცვლა' : 'ფოტოს ატვირთვა';
    document.getElementById('catPhotoRemoveBtn').style.display = url ? '' : 'none';
}

// ტელეფონის ფოტო რამდენიმე MB-ია — ვამცირებთ, რომ კატალოგი და PDF სწრაფად ჩაიტვირთოს
async function shrinkCatalogPhoto(file) {
    const image = await createImageBitmap(file);
    const scale = Math.min(1, CATALOG_PHOTO_MAX_PX / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // გამჭვირვალე PNG JPEG-ში შავ ფონს მიიღებდა
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();
    return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('toBlob')), 'image/jpeg', 0.86));
}

async function handleCatalogPhoto(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
        const blob = await shrinkCatalogPhoto(file);
        resetCatalogPhoto();
        catalogPhotoBlob = blob;
        catalogPhotoPreviewUrl = URL.createObjectURL(blob);
        renderCatalogPhoto();
    } catch (err) {
        console.error('ფოტოს წაკითხვა ვერ მოხერხდა:', err);
        alert('ფოტო ვერ გაიხსნა. აირჩიეთ JPG, PNG ან WEBP ფაილი.');
    }
}

function removeCatalogPhoto() {
    resetCatalogPhoto();
    catalogPhotoRemoved = true;
    renderCatalogPhoto();
}

/* ---------- შენახვა / წაშლა ---------- */
async function saveCatalogProduct() {
    if (!isAdmin || catalogSaving) return;
    const data = {};
    Object.entries(CATALOG_TEXT_FIELDS).forEach(([field, elId]) => { data[field] = document.getElementById(elId).value.trim(); });
    if (!data.category) { alert('აირჩიეთ კატალოგი.'); document.getElementById('catCategory').focus(); return; }
    if (!data.name) { alert('ჩაწერეთ პროდუქტის დასახელება.'); document.getElementById('catName').focus(); return; }
    data.priceGel = Math.max(0, parseFloat(document.getElementById('catPriceGel').value) || 0);
    data.priceUsd = Math.max(0, parseFloat(document.getElementById('catPriceUsd').value) || 0);
    data.inStock = document.getElementById('catInStock').checked;
    data.updatedAt = new Date().toISOString();
    data.updatedBy = currentUser.email;

    const product = editingCatalogProduct;
    const oldPhoto = product && product.photoPath || null;
    const btn = document.getElementById('catalogSaveBtn');
    catalogSaving = true;
    btn.disabled = true;
    btn.innerText = 'ინახება...';
    let newPhoto = null;
    try {
        if (catalogPhotoBlob) newPhoto = (await uploadToStorage(CATALOG_PHOTO_FOLDER, 'photo.jpg', catalogPhotoBlob, 'image/jpeg', CATALOG_PHOTO_CACHE)).path;
        data.photoPath = newPhoto || (catalogPhotoRemoved ? null : oldPhoto);
        const collection = db.collection('appData');
        if (product) {
            await collection.doc(product.id).update(data);
        } else {
            data.createdAt = data.updatedAt;
            await collection.doc(CATALOG_DOC_PREFIX + collection.doc().id).set(data);
        }
        if (oldPhoto && oldPhoto !== data.photoPath) deleteStoredFiles([oldPhoto]);
        closeCatalogProduct();
    } catch (err) {
        if (newPhoto) deleteStoredFiles([newPhoto]);
        console.error('პროდუქტის შენახვა ვერ მოხერხდა:', err);
        alert('პროდუქტი ვერ შეინახა: ' + (err && err.message ? err.message : err) + '\n\nშეყვანილი ინფორმაცია ფორმაში დარჩა — სცადეთ თავიდან.');
    } finally {
        catalogSaving = false;
        btn.disabled = false;
        btn.innerText = 'შენახვა';
    }
}

async function deleteCatalogProduct() {
    const product = editingCatalogProduct;
    if (!isAdmin || !product || catalogSaving) return;
    if (!confirm(`წაიშალოს კატალოგიდან „${product.name}“?\n\nწაშლის შემდეგ აღდგენა შეუძლებელია.`)) return;
    try {
        await db.collection('appData').doc(product.id).delete();
        if (product.photoPath) deleteStoredFiles([product.photoPath]);
        closeCatalogProduct();
    } catch (err) {
        console.error('პროდუქტის წაშლა ვერ მოხერხდა:', err);
        alert('პროდუქტი ვერ წაიშალა: ' + (err && err.message ? err.message : err));
    }
}

/* ---------- ინვოისში / შეთავაზებაში გადატანა ---------- */
// კატალოგის პროდუქტი ინვოისის ჩანაწერად: ასლია — დოკუმენტში ცვლილება კატალოგს არ ეხება
function catalogCalcItem(p) {
    const usd = Math.round(p.priceUsd || 0);
    return {
        code: p.id, source: 'catalog', photo: catalogPhotoUrl(p),
        name: p.name || '-', brand: p.brand || '', model: p.model || '',
        features: p.description || '-', country: p.country || '-', warranty: p.warranty || '-',
        delivery: catalogDelivery(p) || '-',
        price: Math.round(p.priceGel || usd * currentUsdRate),
        priceUsd: usd || null
    };
}

// არჩეული პროდუქტები ემატება ინვოისს (სტოკის პროდუქტებთან ერთად); უკვე დამატებული არ მეორდება
function sendCatalogToInvoice() {
    const products = [...catalogSelected].map(id => catalogProducts.find(p => p.id === id)).filter(Boolean);
    if (!products.length) return;
    products.forEach(p => { if (!findCalcItem(p.id)) calcItems.push({ qty: 1, ...catalogCalcItem(p) }); });
    catalogSelected.clear();
    openInvoice();
}

document.getElementById('catCategory').innerHTML = '<option value="">აირჩიეთ კატალოგი</option>' +
    Object.entries(CATALOG_CATEGORIES).map(([id, title]) => `<option value="${id}">${title}</option>`).join('');
