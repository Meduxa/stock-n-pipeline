/* ==========================================
   @ მონიშვნა კომენტარებში (ლიდები და ბექლოგი)
   • გუნდის სია: appData/team { members: [{ name, email }] } — ცვლის მხოლოდ ადმინი („მონაცემების განახლება“).
   • კომენტარში „@“ აკრეფისას ჩნდება გუნდის სია; არჩეული ადამიანი ტექსტში ჩაიწერება როგორც „@სახელი“.
   • მონიშნულის ელ-ფოსტა (პატარა ასოებით) ემატება ლიდის/ტასკის mentions სიას — firestore.rules-ით
     მას შეუძლია ეს ლიდი/ტასკი გახსნას, წაიკითხოს და კომენტარი დაწეროს (სხვა ველს ვერ ცვლის).
   • მონიშნული იღებს შეტყობინებას (type: 'mention').
   ========================================== */
const TEAM_DOC = 'team';
let TEAM_MEMBERS = [];          // [{ name, email }]
let unsubscribeTeam = null;
let mentionedLeads = [];        // სხვისი ლიდები, სადაც მე მომნიშნეს
let mentionedTasks = [];        // სხვისი ტასკები, სადაც მე მომნიშნეს
let unsubscribeMentioned = [];

const lowerEmail = e => String(e || '').trim().toLowerCase();
const myLowerEmail = () => lowerEmail(currentUser && currentUser.email);

/* ---------- გუნდის სია ---------- */
function loadTeam() {
    if (isLocalMode || unsubscribeTeam) return;
    unsubscribeTeam = db.collection('appData').doc(TEAM_DOC).onSnapshot(doc => {
        TEAM_MEMBERS = ((doc.exists && doc.data().members) || [])
            .filter(m => m && m.email)
            .map(m => ({ name: String(m.name || '').trim(), email: lowerEmail(m.email) }));
        renderTeamAdmin();
    }, err => console.warn('გუნდის სიის ჩატვირთვა ვერ მოხერხდა:', err));
}

function stopTeam() {
    if (unsubscribeTeam) unsubscribeTeam();
    unsubscribeTeam = null;
    TEAM_MEMBERS = [];
}

// ვის შეიძლება მონიშვნა: გუნდის სია + ყველა ცნობილი ელ-ფოსტა (ადმინები, ლიდების/ტასკების მფლობელები)
function mentionCandidates() {
    const list = TEAM_MEMBERS.map(m => ({ name: m.name || m.email.split('@')[0], email: m.email }));
    const known = new Set(list.map(m => m.email));
    const extra = [...ADMIN_EMAILS, ...leadsData.map(l => l.userEmail), ...tasksData.map(t => t.userEmail)];
    extra.map(lowerEmail).forEach(e => {
        if (!e || known.has(e)) return;
        known.add(e);
        list.push({ name: e.split('@')[0], email: e });
    });
    return list;
}

/* ---------- ტექსტში მონიშვნის პოვნა ---------- */
const escapeRegex = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ყველა ფორმა, რომლითაც ადამიანი შეიძლება ეწეროს: „@სახელი“ ან „@ელ-ფოსტა“ (გრძელი პირველი — „@გიორგი“ არ გახდეს „@გიო“)
function mentionPatterns() {
    const forms = [];
    mentionCandidates().forEach(m => { forms.push([m.name, m.email]); forms.push([m.email, m.email]); });
    return forms.filter(([label]) => label).sort((a, b) => b[0].length - a[0].length);
}

function mentionRegex(patterns) {
    if (!patterns.length) return null;
    return new RegExp('@(' + patterns.map(([label]) => escapeRegex(label)).join('|') + ')(?![\\p{L}\\p{N}_])', 'giu');
}

// ტექსტში მონიშნული ელ-ფოსტები (საკუთარი თავის გარეშე)
function findMentions(text) {
    const patterns = mentionPatterns();
    const re = mentionRegex(patterns);
    if (!re) return [];
    const byLabel = new Map(patterns.map(([label, email]) => [label.toLowerCase(), email]));
    const found = new Set();
    for (const match of String(text || '').matchAll(re)) {
        const email = byLabel.get(match[1].toLowerCase());
        if (email && email !== myLowerEmail()) found.add(email);
    }
    return [...found];
}

// კომენტარის HTML: ტექსტი escape-ით, მონიშვნები გამოკვეთილად
function mentionTextHtml(text) {
    const raw = String(text || '');
    const patterns = mentionPatterns();
    const re = mentionRegex(patterns);
    if (!re) return escapeHtml(raw);
    const byLabel = new Map(patterns.map(([label, email]) => [label.toLowerCase(), email]));
    let html = '', last = 0;
    for (const match of raw.matchAll(re)) {
        const email = byLabel.get(match[1].toLowerCase());
        html += escapeHtml(raw.slice(last, match.index));
        html += `<span class="mention${email === myLowerEmail() ? ' me' : ''}" title="${escapeHtml(email || '')}">${escapeHtml(match[0])}</span>`;
        last = match.index + match[0].length;
    }
    return html + escapeHtml(raw.slice(last));
}

/* ---------- „@“ აკრეფისას ჩამოსაშლელი სია ---------- */
let mentionPopup = null;   // { input, start, items, index }

function mentionPopupEl() {
    let el = document.getElementById('mentionPopup');
    if (!el) {
        el = Object.assign(document.createElement('div'), { id: 'mentionPopup', className: 'mention-popup' });
        el.setAttribute('role', 'listbox');
        el.style.display = 'none';
        document.body.appendChild(el);
    }
    return el;
}

function closeMentionPopup() {
    mentionPopup = null;
    mentionPopupEl().style.display = 'none';
}

function updateMentionPopup(input) {
    const caret = input.selectionStart;
    const before = input.value.slice(0, caret);
    const m = before.match(/(?:^|\s)@([^\s@]*)$/u);
    if (!m) { closeMentionPopup(); return; }
    const q = m[1].toLowerCase();
    const items = mentionCandidates()
        .filter(c => c.email !== myLowerEmail())
        .filter(c => !q || c.name.toLowerCase().includes(q) || c.email.includes(q))
        .slice(0, 8);
    if (!items.length) { closeMentionPopup(); return; }
    mentionPopup = { input, start: caret - m[1].length - 1, items, index: 0 };
    renderMentionPopup();
}

function renderMentionPopup() {
    const el = mentionPopupEl();
    const { input, items, index } = mentionPopup;
    el.innerHTML = items.map((c, i) => `
        <div class="mention-option${i === index ? ' active' : ''}" role="option" aria-selected="${i === index}" onmousedown="event.preventDefault(); pickMention(${i})">
            <b>${escapeHtml(c.name)}</b><span>${escapeHtml(c.email)}</span>
        </div>`).join('');
    const r = input.getBoundingClientRect();
    const below = window.innerHeight - r.bottom > 240;
    Object.assign(el.style, {
        display: 'block', left: Math.max(8, Math.min(r.left, window.innerWidth - 300)) + 'px', width: Math.max(260, Math.min(r.width, 360)) + 'px',
        top: below ? (r.bottom + 4) + 'px' : '', bottom: below ? '' : (window.innerHeight - r.top + 4) + 'px'
    });
}

function pickMention(i) {
    if (!mentionPopup) return;
    const { input, start, items } = mentionPopup;
    const c = items[i];
    const caret = input.selectionStart;
    const insert = '@' + c.name + ' ';
    input.value = input.value.slice(0, start) + insert + input.value.slice(caret);
    const pos = start + insert.length;
    input.setSelectionRange(pos, pos);
    input.focus();
    closeMentionPopup();
}

// ველზე „@“-ის მხარდაჭერა. capture ფაზაში მშობელზე — Enter სიიდან არჩევისას კომენტარს არ აგზავნის
function enableMentions(inputId) {
    const input = document.getElementById(inputId);
    if (!input) return;
    input.setAttribute('autocomplete', 'off');
    input.addEventListener('input', () => updateMentionPopup(input));
    input.addEventListener('blur', () => setTimeout(() => { if (mentionPopup && mentionPopup.input === input) closeMentionPopup(); }, 150));
    input.parentElement.addEventListener('keydown', e => {
        if (e.target !== input || !mentionPopup || mentionPopup.input !== input) return;
        const n = mentionPopup.items.length;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            mentionPopup.index = (mentionPopup.index + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
            renderMentionPopup();
        } else if (e.key === 'Enter' || e.key === 'Tab') {
            pickMention(mentionPopup.index);
        } else if (e.key === 'Escape') {
            closeMentionPopup();
        } else {
            return;
        }
        e.preventDefault();
        e.stopImmediatePropagation();
    }, true);
}

/* ---------- ლიდები / ტასკები, სადაც მომნიშნეს ---------- */
function loadMentionedItems() {
    stopMentioned();
    if (isLocalMode || isAdmin || !currentUser) return; // ადმინი ისედაც ყველაფერს ხედავს
    const me = myLowerEmail();
    const watch = (collection, assign, after) => db.collection(collection).where('mentions', 'array-contains', me)
        .onSnapshot(snap => {
            assign(snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(x => lowerEmail(x.userEmail) !== me));
            after();
        }, err => console.warn('მონიშნული ჩანაწერების ჩატვირთვა ვერ მოხერხდა:', collection, err));
    unsubscribeMentioned = [
        watch('leads', list => { mentionedLeads = list; }, refreshOpenLeadComments),
        watch('tasks', list => { mentionedTasks = list; }, () => { if (isModalOpen('taskModal')) renderTaskComments(); })
    ];
}

function stopMentioned() {
    unsubscribeMentioned.forEach(fn => fn && fn());
    unsubscribeMentioned = [];
    mentionedLeads = [];
    mentionedTasks = [];
}

function findLead(id) { return leadsData.find(l => l.id === id) || mentionedLeads.find(l => l.id === id) || null; }
function findTask(id) { return tasksData.find(t => t.id === id) || mentionedTasks.find(t => t.id === id) || null; }

// სხვისი ჩანაწერი, რომელზეც მომნიშნეს: მხოლოდ კითხვა და კომენტარი
function isGuestOf(item) {
    return !!item && !isAdmin && !isLocalMode && lowerEmail(item.userEmail) !== myLowerEmail();
}

// ფანჯრის ველები მხოლოდ საკითხავად (კომენტარის ველის გარდა)
function setDrawerReadOnly(modalId, readOnly, keepIds) {
    document.querySelectorAll(`#${modalId} .drawer-body input, #${modalId} .drawer-body select, #${modalId} .drawer-body textarea, #${modalId} .drawer-body .checklist-item input`)
        .forEach(el => { if (!keepIds.includes(el.id)) el.disabled = readOnly; });
    document.querySelectorAll(`#${modalId} [data-owner-only]`).forEach(el => { el.style.display = readOnly ? 'none' : ''; });
    const note = document.querySelector(`#${modalId} .guest-note`);
    if (note) note.style.display = readOnly ? 'flex' : 'none';
}

/* ---------- ადმინი: გუნდის სია ---------- */
function renderTeamAdmin() {
    const box = document.getElementById('teamList');
    if (!box) return;
    box.innerHTML = TEAM_MEMBERS.length
        ? TEAM_MEMBERS.map((m, i) => `
            <li><span><b>${escapeHtml(m.name || '—')}</b> ${escapeHtml(m.email)}</span>
            <button type="button" class="icon-btn" aria-label="წაშლა: ${escapeHtml(m.email)}" onclick="removeTeamMember(${i})">${icon('trash')}</button></li>`).join('')
        : '<li class="empty">სია ცარიელია. დაამატეთ გუნდის წევრები, რომ კომენტარში „@“-ით მონიშვნა შეიძლებოდეს.</li>';
}

function saveTeam(members) {
    if (!isAdmin) return Promise.resolve();
    return db.collection('appData').doc(TEAM_DOC).set({ members }).catch(err => { reportSaveError(err); throw err; });
}

function addTeamMember() {
    const nameEl = document.getElementById('teamName'), emailEl = document.getElementById('teamEmail');
    const name = nameEl.value.trim(), email = lowerEmail(emailEl.value);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { alert('შეიყვანეთ სწორი ელ-ფოსტა.'); emailEl.focus(); return; }
    if (!name) { alert('შეიყვანეთ სახელი — კომენტარში ის „@სახელი“ ფორმით ჩაიწერება.'); nameEl.focus(); return; }
    if (name.includes('@')) { alert('სახელში „@“ არ უნდა იყოს.'); nameEl.focus(); return; }
    if (TEAM_MEMBERS.some(m => m.email === email)) { alert('ეს ელ-ფოსტა უკვე სიაშია.'); return; }
    saveTeam([...TEAM_MEMBERS, { name, email }]).then(() => { nameEl.value = ''; emailEl.value = ''; }, () => {});
}

function removeTeamMember(i) {
    const m = TEAM_MEMBERS[i];
    if (!m || !confirm(`წაიშალოს გუნდის სიიდან: ${m.name || m.email}?`)) return;
    saveTeam(TEAM_MEMBERS.filter((_, j) => j !== i)).catch(() => {});
}

enableMentions('leadNote');
enableMentions('taskCommentInput');
