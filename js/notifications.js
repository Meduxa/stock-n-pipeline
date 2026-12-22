/* ==========================================
   🔔 შეტყობინებები
   ლიდის მფლობელი (პასუხისმგებელი მენეჯერი) იღებს შეტყობინებას, როცა სხვა:
     • მას ლიდს მიაკუთვნებს (ახალს ან არსებულს),
     • მის ლიდზე კომენტარს დაწერს,
     • მის ლიდს ფაილს მიამაგრებს (მათ შორის ინვოისს/შეთავაზებას/შეკვეთას).
   ნებისმიერი მომხმარებელი იღებს შეტყობინებას, როცა მას ლიდის ან ტასკის კომენტარში @-ით მონიშნავენ (js/mentions.js).
   საკუთარ მოქმედებაზე შეტყობინება არ იგზავნება.
   კოლექცია notifications: { to, from, type, leadId, leadName, text, createdAt, read, taskId? }
   ტასკის შეტყობინებაში leadId ცარიელია, taskId — ტასკის id, leadName — ტასკის დასახელება.
   firestore.rules: შექმნა — ნებისმიერი შესული მომხმარებელი (from = თავად), კითხვა/წაკითხულად მონიშვნა/წაშლა — მხოლოდ მიმღები.
   ========================================== */
let NOTIFICATIONS = [];
let unsubscribeNotifications = null;
let notificationsLoadedOnce = false;
const NOTIFICATION_KEEP_DAYS = 30; // წაკითხული შეტყობინებები ამაზე ძველი ავტომატურად იშლება

const NOTIFICATION_TYPES = {
    assigned: { icon: icon('pin'), title: 'თქვენ ხართ პასუხისმგებელი ლიდზე' },
    comment:  { icon: icon('comment'), title: 'ახალი კომენტარი თქვენს ლიდზე' },
    file:     { icon: icon('clip'), title: 'ახალი ფაილი თქვენს ლიდზე' },
    mention:  { icon: icon('user'), title: 'მოგნიშნეს კომენტარში' }
};

/* ---------- გაგზავნა ---------- */
// item: ლიდი { id, clinic, product } ან ტასკი { taskId, title }
function notifyUser(to, type, item, text = '') {
    const from = currentUser ? String(currentUser.email || '').toLowerCase() : '';
    const target = String(to || '').trim().toLowerCase();
    if (isLocalMode || !target || !from || target === from || !item || !(item.id || item.taskId)) return Promise.resolve();
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const where = item.taskId
        ? { leadId: '', taskId: item.taskId, leadName: item.title || 'ტასკი' }
        : { leadId: item.id, leadName: [item.clinic, item.product].filter(Boolean).join(' — ') || 'ლიდი' };
    return db.collection("notifications").doc(id).set({
        to: target,
        from,
        type,
        ...where,
        text: String(text || '').slice(0, 300),
        createdAt: new Date().toISOString(),
        read: false
    }).catch(err => console.warn("შეტყობინების გაგზავნა ვერ მოხერხდა:", err)); // შეტყობინება ლიდის შენახვას არ აჩერებს
}

// ლიდის შენახვის შემდეგ: ვინ რა შეიტყოს
function notifyLeadOwner(lead, owner, { assigned = false, notes = [], files = [] } = {}) {
    if (assigned) notifyUser(owner, 'assigned', lead);
    if (notes.length) notifyUser(owner, 'comment', lead, notes.join(' • '));
    if (files.length) notifyUser(owner, 'file', lead, files.join(', '));
}

/* ---------- მიღება ---------- */
function loadNotifications() {
    if (isLocalMode || !currentUser) return;
    stopNotifications();
    unsubscribeNotifications = db.collection("notifications")
        .where("to", "==", String(currentUser.email || '').toLowerCase())
        .onSnapshot(snapshot => {
            const known = new Set(NOTIFICATIONS.map(n => n.id));
            NOTIFICATIONS = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }))
                .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
            if (notificationsLoadedOnce) {
                // ახალი შეტყობინება გვერდის გახსნის შემდეგ — ამოხტება კუთხეში
                NOTIFICATIONS.filter(n => !n.read && !known.has(n.id)).slice(0, 3).forEach(showNotificationToast);
            } else {
                notificationsLoadedOnce = true;
                cleanupOldNotifications();
            }
            renderNotifications();
        }, err => console.error("შეტყობინებების ჩატვირთვის შეცდომა:", err));
}

function stopNotifications() {
    if (unsubscribeNotifications) { unsubscribeNotifications(); unsubscribeNotifications = null; }
    NOTIFICATIONS = [];
    notificationsLoadedOnce = false;
    renderNotifications();
}

function cleanupOldNotifications() {
    const cutoff = new Date(Date.now() - NOTIFICATION_KEEP_DAYS * 86400000).toISOString();
    const old = NOTIFICATIONS.filter(n => n.read && String(n.createdAt || '') < cutoff).slice(0, 400);
    if (!old.length) return;
    const batch = db.batch();
    old.forEach(n => batch.delete(db.collection("notifications").doc(n.id)));
    batch.commit().catch(err => console.warn("ძველი შეტყობინებების წაშლა ვერ მოხერხდა:", err));
}

/* ---------- ეკრანი ---------- */
function notificationText(n) {
    const type = NOTIFICATION_TYPES[n.type] || { icon: icon('bell'), title: 'შეტყობინება' };
    return { icon: type.icon, title: type.title };
}

function notificationTime(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleDateString('ka-GE') + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function renderNotifications() {
    const badge = document.getElementById('notifBadge');
    const list = document.getElementById('notifList');
    if (!badge || !list) return;
    const unread = NOTIFICATIONS.filter(n => !n.read).length;
    badge.innerText = unread > 99 ? '99+' : String(unread);
    badge.style.display = unread ? '' : 'none';

    list.innerHTML = NOTIFICATIONS.length
        ? NOTIFICATIONS.slice(0, 50).map(n => {
            const t = notificationText(n);
            return `<div class="notif-item${n.read ? '' : ' unread'}" onclick="openNotification(${jsArg(n.id)})">
                <div class="notif-icon">${t.icon}</div>
                <div class="notif-body">
                    <div class="notif-title">${escapeHtml(t.title)}</div>
                    <div class="notif-lead">${escapeHtml(n.leadName || '')}</div>
                    ${n.text ? `<div class="notif-text">${escapeHtml(n.text)}</div>` : ''}
                    <div class="notif-meta">${escapeHtml(n.from || '')} · ${escapeHtml(notificationTime(n.createdAt))}</div>
                </div>
            </div>`;
        }).join('')
        : '<div class="notif-empty">შეტყობინებები არ არის</div>';
}

function toggleNotifications(event) {
    if (event) event.stopPropagation();
    const panel = document.getElementById('notifPanel');
    panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
}

document.addEventListener('click', e => {
    const panel = document.getElementById('notifPanel');
    if (panel && panel.style.display !== 'none' && !e.target.closest('.notif-wrapper')) panel.style.display = 'none';
});

function markNotificationRead(id) {
    const n = NOTIFICATIONS.find(x => x.id === id);
    if (!n || n.read) return;
    n.read = true;
    renderNotifications();
    db.collection("notifications").doc(id).update({ read: true })
        .catch(err => console.warn("წაკითხულად მონიშვნა ვერ მოხერხდა:", err));
}

function markAllNotificationsRead(event) {
    if (event) event.stopPropagation();
    const unread = NOTIFICATIONS.filter(n => !n.read);
    if (!unread.length) return;
    const batch = db.batch();
    unread.forEach(n => { n.read = true; batch.update(db.collection("notifications").doc(n.id), { read: true }); });
    renderNotifications();
    batch.commit().catch(err => console.warn("წაკითხულად მონიშვნა ვერ მოხერხდა:", err));
}

// შეტყობინებაზე დაჭერა: წაკითხულად ინიშნება და შესაბამისი ლიდი იხსნება
function openNotification(id) {
    const n = NOTIFICATIONS.find(x => x.id === id);
    if (!n) return;
    markNotificationRead(id);
    document.getElementById('notifPanel').style.display = 'none';
    if (n.taskId) {
        if (!findTask(n.taskId)) { alert("ეს ტასკი აღარ არის ხელმისაწვდომი (შესაძლოა წაიშალა)."); return; }
        openBacklog();
        openTaskModal(n.taskId);
        return;
    }
    const lead = findLead(n.leadId);
    if (!lead) {
        alert("ეს ლიდი აღარ არის ხელმისაწვდომი (შესაძლოა წაიშალა ან სხვას გადაეცა).");
        return;
    }
    // სხვისი ლიდი (მონიშვნა) მფლობელის დაფაზე არ ჩანს — ფანჯარა მთავარ გვერდზე იხსნება
    if (leadsData.some(l => l.id === n.leadId)) openPipeline();
    openLeadModal(n.leadId);
}

function showNotificationToast(n) {
    const box = document.getElementById('notifToasts');
    if (!box) return;
    const t = notificationText(n);
    const el = document.createElement('div');
    el.className = 'notif-toast';
    el.innerHTML = `<div class="notif-icon">${t.icon}</div>
        <div class="notif-body">
            <div class="notif-title">${escapeHtml(t.title)}</div>
            <div class="notif-lead">${escapeHtml(n.leadName || '')}</div>
            ${n.text ? `<div class="notif-text">${escapeHtml(n.text)}</div>` : ''}
        </div>`;
    el.onclick = () => { el.remove(); openNotification(n.id); };
    box.appendChild(el);
    setTimeout(() => el.remove(), 8000);
}
