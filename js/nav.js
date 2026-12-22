/* ==========================================
   🧭 ნავიგაცია: გვერდითი მენიუ და გვერდები
   თითო გვერდი (view) ერთი section-ია #mainContainer-ში. გვერდს ხსნის მისი open... ფუნქცია,
   რომელიც showView-ს იძახებს და შემდეგ საკუთარ შიგთავსს ხატავს.
   მისამართი (#pipeline და ა.შ.) ინახავს გვერდს: მუშაობს ბრაუზერის „უკან" და გვერდის განახლება.
   ========================================== */
const VIEWS = {
    dashboard: { el: 'dashboardView', title: 'მთავარი', open: () => openDashboard() },
    stock: { el: 'stockView', title: 'არსებული სტოკი', open: () => openStock() },
    pipeline: { el: 'pipelineModal', title: 'გაყიდვების მილსადენი', open: () => openPipeline() },
    backlog: { el: 'backlogModal', title: 'ტასკების ბექლოგი', open: () => openBacklog() },
    history: { el: 'historyModal', title: 'რეალიზაციის ისტორია', open: () => openHistoryModal() },
    analytics: { el: 'analyticsModal', title: 'ანალიტიკა', open: () => openAnalytics() },
    invoice: { el: 'invoiceModal', title: 'ინვოისი / კომერციული შეთავაზება', open: () => openInvoice() },
    companies: { el: 'companiesView', title: 'კომპანიები', open: () => openCompanies() },
    company: { el: 'companyView', title: 'კომპანია', nav: 'companies', open: () => reopenCompany() },
    catalog: { el: 'catalogView', title: 'კატალოგები', open: () => openCatalog() },
    order: { el: 'orderModal', title: 'შეკვეთის ფორმა (საწყობისთვის)', open: () => openOrderModal() },
    contracts: { el: 'contractPickerModal', title: 'კონტრაქტი', open: () => openContractPicker() },
    // გენერატორს არჩეული შაბლონი სჭირდება — გვერდის განახლებისას ისევ არჩევის გვერდი იხსნება
    contract: { el: 'contractModal', title: 'კონტრაქტი', nav: 'contracts', open: () => openContractPicker() },
    data: { el: 'dataView', title: 'მონაცემების განახლება', adminOnly: true, open: () => openDataPage() }
};
let currentView = null;

function showView(name) {
    const view = VIEWS[name];
    Object.values(VIEWS).forEach(v => { document.getElementById(v.el).style.display = v === view ? 'flex' : 'none'; });
    document.getElementById('viewTitle').innerText = view.title;
    const navKey = view.nav || name;
    document.querySelectorAll('.nav-item[data-view]').forEach(btn => {
        if (btn.dataset.view === navKey) btn.setAttribute('aria-current', 'page');
        else btn.removeAttribute('aria-current');
    });
    if (currentView !== name) window.scrollTo(0, 0);
    if (location.hash !== '#' + name) {
        // პირველი გვერდი ბრაუზერის ისტორიაში ზედმეტ ჩანაწერს არ ამატებს
        history[currentView ? 'pushState' : 'replaceState'](null, '', '#' + name);
    }
    currentView = name;
    closeMobileNav();
}

// გვერდი მისამართიდან; უცნობი ან არაადმინისთვის დახურული — მთავარი
function openViewFromHash() {
    const view = VIEWS[location.hash.slice(1)];
    (view && (!view.adminOnly || isAdmin) ? view : VIEWS.dashboard).open();
}
window.addEventListener('popstate', () => { if (currentUser) openViewFromHash(); });

function openDataPage() {
    if (!isAdmin) { openDashboard(); return; }
    showView('data');
}

/* ---------- მენიუს ჩაკეცვა ---------- */
const isNarrowScreen = () => window.matchMedia('(max-width: 900px)').matches;

// დიდ ეკრანზე მენიუ ხატულებამდე იკეცება, ტელეფონზე — მთლიანად იმალება და გვერდიდან იშლება
function toggleSidebar() {
    const app = document.getElementById('mainContainer');
    if (isNarrowScreen()) {
        app.classList.toggle('nav-open');
    } else {
        app.classList.toggle('nav-folded');
        savePref('crm_nav_folded', app.classList.contains('nav-folded') ? '1' : '');
    }
    syncNavToggle();
}

function closeMobileNav() {
    document.getElementById('mainContainer').classList.remove('nav-open');
    syncNavToggle();
}

function syncNavToggle() {
    const cls = document.getElementById('mainContainer').classList;
    document.getElementById('navToggle').setAttribute('aria-expanded', String(isNarrowScreen() ? cls.contains('nav-open') : !cls.contains('nav-folded')));
}

function setNavGroup(id, folded) {
    const group = document.querySelector(`.nav-group[data-group="${id}"]`);
    group.classList.toggle('folded', folded);
    group.querySelector('.nav-group-head').setAttribute('aria-expanded', String(!folded));
}

function toggleNavGroup(id) {
    const folded = !document.querySelector(`.nav-group[data-group="${id}"]`).classList.contains('folded');
    setNavGroup(id, folded);
    savePref('crm_nav_group_' + id, folded ? '1' : '');
}

document.getElementById('mainContainer').classList.toggle('nav-folded', readPref('crm_nav_folded') === '1');
document.querySelectorAll('.nav-group').forEach(g => setNavGroup(g.dataset.group, readPref('crm_nav_group_' + g.dataset.group) === '1'));
syncNavToggle();

/* ---------- ვადაგადაცილებულების მთვლელი მენიუში ---------- */
function overdueLeads() {
    const today = localISODate();
    return leadsData.filter(l => l.followUpDate && l.followUpDate < today && !isClosedStage(l.stage));
}

function overdueTasks() {
    const today = localISODate();
    return tasksData.filter(t => t.dueDate && t.dueDate < today && t.stage !== 'completed');
}

function updateNavBadges() {
    [
        ['navLeadsBadge', overdueLeads().length, 'გადაცილებული კონტაქტი'],
        ['navTasksBadge', overdueTasks().length, 'გადაცილებული ტასკი'],
        ['navCompaniesBadge', companiesDueCount(), 'ვადაგასული ნაბიჯი ან დღევანდელი დაბადების დღე']
    ].forEach(([id, count, label]) => {
        const el = document.getElementById(id);
        el.innerText = count > 99 ? '99+' : count;
        el.title = `${count} ${label}`;
        el.style.display = count ? '' : 'none';
    });
}
