/* ==========================================
   🏆 მოტივაციური ბანერები — მთავარ გვერდზე, ღილაკებსა და თვის გეგმის ზოლს შორის
   ადმინი ქმნის და არედაქტირებს, ყველა მომხმარებელი ხედავს.
   ინახება appData/promos-ში (firestore.rules: appData-ს კითხულობს ყველა, წერს მხოლოდ ადმინი).
   ორი ტიპი: single — ერთი აპარატი, bundle — ორი აპარატის კომპლექტი (ჯამი ავტომატურად).
   გამარჯვებულის დამატების შემდეგ ბარათი იბეჭდება/ინახება PDF-ად (A5) — printPromoCard.
   ========================================== */
let PROMOS = [];
let promoEditingId = null;   // რედაქტირებისას snapshot-ი ბარათს არ გადახატავს
let unsubscribePromos = null;

const PROMO_DEFAULT_PRIZE = 'სიურპრიზი';

const PROMO_DEFAULTS = {
    kicker: 'ფინალური სპრინტი · 2026',
    title: 'წელი დავხუროთ გამარჯვებით'
};

function newPromo(kind) {
    const product = () => ({ code: '', brand: '', model: '', desc: '', price: '' });
    return {
        id: 'promo_' + Date.now().toString(36),
        kind,
        ...PROMO_DEFAULTS,
        tag: '',
        products: kind === 'bundle' ? [product(), product()] : [product()],
        totalLabel: 'კომპლექტის ჯამური ღირებულება',
        prizeTitle: kind === 'bundle' ? 'ჯილდო ორივე აპარატის გაყიდვისას' : 'ჯილდო გაყიდვისას',
        prize: PROMO_DEFAULT_PRIZE,
        winners: [],
        createdAt: new Date().toISOString()
    };
}

/* ---------- ჩატვირთვა / შენახვა ---------- */
function loadPromos() {
    if (isLocalMode) {
        PROMOS = loadLocalJSON('stock_promos', []);
        renderPromos();
        return;
    }
    if (unsubscribePromos) unsubscribePromos();
    unsubscribePromos = db.collection("appData").doc("promos").onSnapshot(doc => {
        const incoming = (doc.exists && doc.data().items) || [];
        if (promoEditingId) {
            // რედაქტირებისას ეკრანს არ ვეხებით; ახალი, ჯერ შეუნახავი ბანერი სიაში რჩება
            const draft = PROMOS.find(p => p.id === promoEditingId && p._unsaved);
            PROMOS = draft ? [draft, ...incoming] : incoming;
            return;
        }
        PROMOS = incoming;
        renderPromos();
    }, err => console.error("ბანერების ჩატვირთვის შეცდომა:", err));
}

function stopPromos() {
    if (unsubscribePromos) { unsubscribePromos(); unsubscribePromos = null; }
    promoEditingId = null;
}

function savePromos() {
    if (isLocalMode) {
        localStorage.setItem('stock_promos', JSON.stringify(PROMOS));
        return Promise.resolve();
    }
    return db.collection("appData").doc("promos").set({ items: PROMOS });
}

/* ---------- დამხმარე ---------- */
// ფასი თავისუფალი ტექსტია ("135 000 ₾"); კომპლექტის ჯამისთვის მხოლოდ ციფრები ითვლება
function promoPriceNumber(text) {
    const digits = String(text || '').replace(/[^\d]/g, '');
    return digits ? parseInt(digits, 10) : NaN;
}

function promoFormatLari(n) {
    return n.toLocaleString('en-US').replace(/,/g, ' ') + ' ₾';
}

function promoBundleTotal(promo) {
    const nums = promo.products.map(p => promoPriceNumber(p.price));
    return nums.every(n => !isNaN(n)) ? promoFormatLari(nums.reduce((a, b) => a + b, 0)) : '';
}

function promoGet(obj, path) {
    return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

function promoSet(obj, path, value) {
    const keys = path.split('.');
    const last = keys.pop();
    keys.reduce((o, k) => o[k], obj)[last] = value;
}

// ტექსტური ველი: რედაქტირებისას — ჩასაწერი (ცარიელზე მინიშნებით), ნახვისას — ტექსტი ან არაფერი
function promoField(promo, path, cls, placeholder, editing) {
    const value = promoGet(promo, path) || '';
    if (editing) {
        return `<span class="${cls} promo-edit" contenteditable="true" data-field="${path}" data-ph="${escapeHtml(placeholder)}">${escapeHtml(value)}</span>`;
    }
    return value ? `<span class="${cls}">${escapeHtml(value)}</span>` : '';
}

function promoPhoto(product, idx, editing) {
    const code = String(product.code || '').trim();
    const img = code
        ? `<img src="${escapeHtml(productImageUrl(code))}" data-code="${escapeHtml(code)}" alt="" onerror="imageFallback(this)">`
        : '<div class="prod-img-placeholder">ფოტო<br>არ არის</div>';
    const input = editing
        ? `<input class="promo-code-input" data-field="products.${idx}.code" value="${escapeHtml(code)}" placeholder="პროდუქტის კოდი" title="ფოტო იძებნება პროდუქტის კოდით" onchange="promoPreviewPhoto(this)">`
        : '';
    return `<div class="promo-photo-wrap"><div class="promo-photo">${img}</div>${input}</div>`;
}

function promoPreviewPhoto(input) {
    const code = input.value.trim();
    input.previousElementSibling.innerHTML = code
        ? `<img src="${escapeHtml(productImageUrl(code))}" data-code="${escapeHtml(code)}" alt="" onerror="imageFallback(this)">`
        : '<div class="prod-img-placeholder">ფოტო<br>არ არის</div>';
}

// ერთი აპარატის მოდელი დიდი შრიფტითაა; გრძელი სახელისთვის (და რედაქტირებისას) შრიფტი პატარავდება, რომ ბარათში დაეტიოს
function promoModelClass(model, editing) {
    const len = String(model || '').length;
    if (editing || len > 9) return 'promo-model promo-model-m';
    return len > 5 ? 'promo-model promo-model-l' : 'promo-model promo-model-xl';
}

function promoProductText(promo, idx, editing, big) {
    const model = promo.products[idx].model;
    return `
        ${promoField(promo, `products.${idx}.brand`, 'promo-brand', 'ბრენდი', editing)}
        ${promoField(promo, `products.${idx}.model`, big ? promoModelClass(model, editing) : 'promo-model', 'მოდელი', editing)}
        ${promoField(promo, `products.${idx}.desc`, 'promo-desc', 'აღწერა', editing)}`;
}

// გამარჯვებული მენეჯერები სახელით; სანამ არავინაა — ცარიელი ადგილი, რომ ჩანდეს „ვინ იქნება პირველი"
function promoWinnersHtml(promo, editing) {
    const winners = promo.winners || [];
    if (editing) {
        return `<div class="promo-winners">
            <div class="promo-winners-title">🏆 გამარჯვებული მენეჯერ(ებ)ი</div>
            <input type="text" class="promo-winners-input" data-field="winners"
                   value="${escapeHtml(winners.join(', '))}" placeholder="სახელი, მაგ: TEO; რამდენიმე — მძიმით გამოყოფილი">
        </div>`;
    }
    return `<div class="promo-winners${winners.length ? '' : ' empty'}">
        <div class="promo-winners-title">🏆 გამარჯვებული მენეჯერ(ებ)ი</div>
        ${winners.length
            ? `<div class="promo-winners-list">${winners.map(w => `<span class="promo-winner">${escapeHtml(w)}</span>`).join('')}</div>`
            : '<div class="promo-winners-slot">ადგილი შენთვისაა — გაყიდე!</div>'}
    </div>`;
}

/* ---------- ბარათი ---------- */
function promoCardHtml(promo) {
    const editing = promoEditingId === promo.id;
    const f = (path, cls, ph) => promoField(promo, path, cls, ph, editing);
    let body;

    if (promo.kind === 'bundle') {
        const total = promoBundleTotal(promo);
        body = `
        <div class="promo-bundle-photos">
            ${promoPhoto(promo.products[0], 0, editing)}
            <div class="promo-plus">+</div>
            ${promoPhoto(promo.products[1], 1, editing)}
        </div>
        <div class="promo-bundle-info">
            ${[0, 1].map(i => `<div>${promoProductText(promo, i, editing, false)}
                ${f(`products.${i}.price`, 'promo-price', '66 000 ₾')}</div>`).join('')}
        </div>
        <div class="promo-total">
            ${f('totalLabel', 'promo-total-label', 'ჯამის წარწერა')}
            <span class="promo-total-val">${escapeHtml(total)}</span>
        </div>`;
    } else {
        body = `
        <div class="promo-single">
            ${promoPhoto(promo.products[0], 0, editing)}
            <div class="promo-info">
                ${promoProductText(promo, 0, editing, true)}
                <div class="promo-divider"></div>
                <div class="promo-label">ფასი</div>
                ${f('products.0.price', 'promo-price promo-price-xl', '135 000 ₾')}
            </div>
        </div>`;
    }

    const soldOut = (promo.winners || []).length > 0;
    const printBtn = soldOut && !editing
        ? `<button class="btn-calc" style="background:#990099;" onclick="printPromoCard('${promo.id}')">🖨 ბეჭდვა / PDF</button>`
        : '';
    const adminBar = !isAdmin ? (printBtn ? `<div class="promo-card-actions">${printBtn}</div>` : '') : editing
        ? `<div class="promo-card-actions">
               <button class="btn-calc" onclick="savePromoEdit('${promo.id}')">💾 შენახვა</button>
               <button class="btn-calc" style="background:#64748b;" onclick="cancelPromoEdit()">✖ გაუქმება</button>
           </div>`
        : `<div class="promo-card-actions">
               <button class="btn-calc" style="background:#0d2440;" onclick="startPromoEdit('${promo.id}')" ${promoEditingId ? 'disabled' : ''}>✏️ რედაქტირება</button>
               <button class="btn-calc" style="background:#ef4444;" onclick="deletePromo('${promo.id}')" ${promoEditingId ? 'disabled' : ''}>🗑 წაშლა</button>
               ${printBtn}
           </div>`;

    return `
    <div class="promo-card-wrap">
        <article class="promo-card${editing ? ' editing' : ''}" data-id="${promo.id}">
            ${soldOut ? '<div class="promo-soldout">🎉 გაყიდულია</div>' : ''}
            <header class="promo-head">
                <div>
                    ${f('kicker', 'promo-kicker', 'ზედა წარწერა')}
                    ${f('title', 'promo-title', 'სათაური')}
                </div>
                ${f('tag', 'promo-tag', 'კატეგორია')}
            </header>
            <div class="promo-body">
                ${body}
                <div class="promo-prize">
                    <img class="promo-mark" src="img/medic-mark.png" alt="">
                    ${f('prizeTitle', 'promo-prize-title', 'ჯილდოს სათაური')}
                    ${promoField({ ...promo, prize: promo.prize || PROMO_DEFAULT_PRIZE }, 'prize', 'promo-prize-surprise', PROMO_DEFAULT_PRIZE, editing)}
                </div>
                ${promoWinnersHtml(promo, editing)}
            </div>
        </article>
        ${adminBar}
    </div>`;
}

function renderPromos() {
    const box = document.getElementById('promoSection');
    if (!box) return;
    box.style.display = (PROMOS.length || isAdmin) ? '' : 'none';
    const addBar = isAdmin ? `
        <div class="promo-admin-bar">
            <span>🏆 მოტივაციური ბანერები</span>
            <button class="btn-calc" style="background:#990099;" onclick="addPromo('single')" ${promoEditingId ? 'disabled' : ''}>➕ ერთი აპარატი</button>
            <button class="btn-calc" style="background:#990099;" onclick="addPromo('bundle')" ${promoEditingId ? 'disabled' : ''}>➕ კომპლექტი (2 აპარატი)</button>
        </div>` : '';
    box.innerHTML = addBar + (PROMOS.length ? `<div class="promo-row">${PROMOS.map(promoCardHtml).join('')}</div>` : '');
}

/* ---------- ადმინის მოქმედებები ---------- */
function addPromo(kind) {
    if (!isAdmin || promoEditingId) return;
    const promo = newPromo(kind);
    PROMOS.unshift(promo);
    promo._unsaved = true;
    promoEditingId = promo.id;
    renderPromos();
}

function startPromoEdit(id) {
    if (!isAdmin || promoEditingId) return;
    promoEditingId = id;
    renderPromos();
}

function cancelPromoEdit() {
    // ცვლილებები მხოლოდ შენახვისას გადადის PROMOS-ში, ამიტომ საკმარისია გადახატვა;
    // ახალი, ჯერ შეუნახავი ბანერი გაუქმებისას ქრება
    PROMOS = PROMOS.filter(p => !p._unsaved);
    promoEditingId = null;
    renderPromos();
}

function savePromoEdit(id) {
    const promo = PROMOS.find(p => p.id === id);
    const card = document.querySelector(`.promo-card[data-id="${id}"]`);
    if (!promo || !card) {
        alert("ეს ბანერი სხვამ წაშალა — ცვლილებები ვერ შეინახება.");
        cancelPromoEdit();
        return;
    }
    const updated = JSON.parse(JSON.stringify(promo));
    delete updated._unsaved;
    card.querySelectorAll('[data-field]').forEach(el => {
        const raw = el.isContentEditable ? el.innerText : el.value;
        promoSet(updated, el.dataset.field, String(raw || '').trim());
    });
    // სახელები მძიმით/წერტილმძიმით; ერთი და იგივე სახელი (დიდი/პატარა ასოს მიუხედავად) ერთხელ
    const seen = new Set();
    updated.winners = String(updated.winners || '').split(/[,;\n]+/).map(w => w.trim().replace(/\s+/g, ' '))
        .filter(w => w && !seen.has(w.toLowerCase()) && seen.add(w.toLowerCase()));
    delete updated.prizeA; delete updated.prizeB; delete updated.prizeJoin;
    updated.updatedAt = new Date().toISOString();

    const before = PROMOS;
    PROMOS = PROMOS.map(p => p.id === id ? updated : p);
    savePromos().then(() => {
        promoEditingId = null;
        renderPromos();
    }, err => {
        PROMOS = before;
        console.error("ბანერის შენახვის შეცდომა:", err);
        alert("შენახვა ვერ მოხერხდა: " + (err && err.message ? err.message : err));
    });
}

function deletePromo(id) {
    if (!isAdmin || promoEditingId) return;
    const promo = PROMOS.find(p => p.id === id);
    const name = promo && promo.products.map(p => p.model).filter(Boolean).join(' + ');
    if (!confirm(`ბანერი${name ? ` „${name}"` : ''} წაიშლება. გავაგრძელოთ?`)) return;
    const before = PROMOS;
    PROMOS = PROMOS.filter(p => p.id !== id);
    renderPromos();
    savePromos().catch(err => {
        PROMOS = before;
        renderPromos();
        alert("წაშლა ვერ მოხერხდა: " + (err && err.message ? err.message : err));
    });
}

// გაყიდული ბარათის ბეჭდვა / PDF (A5): ბარათი ცალკე ფანჯარაში იხსნება და ბრაუზერის ბეჭდვის ფანჯარა ჩნდება —
// იქ შეიძლება როგორც პრინტერის, ისე „Save as PDF"-ის არჩევა
function printPromoCard(id) {
    const promo = PROMOS.find(p => p.id === id);
    const card = document.querySelector(`.promo-card[data-id="${id}"]`);
    if (!promo || !card) return;
    const win = window.open('', '_blank');
    if (!win) { alert("ბრაუზერმა ახალი ფანჯარა დაბლოკა — დაუშვით pop-up ამ საიტისთვის და სცადეთ თავიდან."); return; }

    const clone = card.cloneNode(true);
    clone.querySelectorAll('[onerror]').forEach(el => el.removeAttribute('onerror'));
    const title = ['Winner', ...promo.products.map(p => p.model), ...(promo.winners || [])]
        .filter(Boolean).join('_').replace(/[\\/:*?"<>|\s]+/g, '_');
    const base = location.href.replace(/[^/]*$/, '');
    win.document.write(`<!DOCTYPE html><html lang="ka"><head><meta charset="UTF-8">
<base href="${escapeHtml(base)}"><title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+Georgian:wght@400;600;700;800;900&display=swap">
<link rel="stylesheet" href="css/styles.css">
<style>
    @page { size: A5 portrait; margin: 0; }
    html, body { margin: 0; padding: 0; background: #fff; }
    .promo-card { width: 148mm; box-shadow: none; border-radius: 0; }
    * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
</style></head><body>${clone.outerHTML}
<script>window.onload = () => document.fonts.ready.then(() => setTimeout(() => window.print(), 300));<\/script>
</body></html>`);
    win.document.close();
}
