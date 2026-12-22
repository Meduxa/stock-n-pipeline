/* ==========================================
   📊 PIPELINE / KANBAN ლოგიკა & უსაფრთხო ჩატვირთვა
   ========================================== */
const STAGES = {
    "new": { title: "🆕 ახალი ლიდი", color: "#3b82f6" },
    "processing": { title: "⏳ ლიდის დამუშავება", color: "#0ea5e9" },
    "with_sales": { title: "🧑‍💼 შეთავაზება სეილთანაა", color: "#8b5cf6" },
    "offer": { title: "📄 შეთავაზება გაგზავნილია", color: "#BA7517" },
    "negotiation": { title: "🤝 მოლაპარაკება", color: "#d97706" },
    "delivery_planned": { title: "🚚 მიწოდება დაგეგმილია / გაფორმებულია", color: "#14b8a6" },
    "closed_won": { title: "✅ მოგებული", color: "#1D9E75" },
    "closed_lost": { title: "❌ წაგებული", color: "#ef4444" }
};

let leadsData = [];
let leadPendingNotes = []; // ამ ფანჯარაში დამატებული კომენტარები — შენახვისას ლიდის მფლობელს ეცნობება
let leadPendingMentions = []; // [{ email, note }] — შენახვისას მონიშნულებს ეცნობება და ლიდის mentions-ს ემატება
let leadHistoryBase = 0;      // რამდენი ჩანაწერი ჰქონდა ისტორიას ფანჯრის გახსნისას (შემდეგი — ამ ფანჯარაში დამატებულია)

/* ---------- დახურვის თარიღი ---------- */
// დახურვის თარიღი (closedAt, YYYY-MM-DD) ავტომატურად იწერება „მოგებულში"/„წაგებულში" გადატანისას და იშლება ხელახლა გახსნისას.
// ხედავს და ცვლის მხოლოდ სუპერ ადმინი — მაგ. თვის ბოლოს დაგვიანებით დახურული ლიდის სწორ თვეში დასაბრუნებლად.
const CLOSED_STAGES = ['closed_won', 'closed_lost'];
function isClosedStage(stage) { return CLOSED_STAGES.includes(stage); }

function closeDateFields(prevStage, newStage) {
    if (isClosedStage(newStage) && !isClosedStage(prevStage)) return { closedAt: localISODate() };
    if (!isClosedStage(newStage) && isClosedStage(prevStage)) return { closedAt: null };
    return {};
}

// თვე, რომელსაც ლიდი ეკუთვნის: დახურულისთვის — დახურვის თარიღი, დანარჩენისთვის — ბოლო ცვლილება.
// ძველ დახურულ ლიდებს closedAt არ აქვთ — მათთვის, როგორც ადრე, ბოლო ცვლილების თარიღი.
function leadMonthDate(l) {
    return (isClosedStage(l.stage) && l.closedAt) || l.updatedAt || l.createdAt || '';
}

function formatDateDot(iso) {
    const [y, m, d] = String(iso || '').slice(0, 10).split('-');
    return d ? `${d}.${m}.${y}` : '';
}

function isModalOpen(id) {
    const el = document.getElementById(id);
    return !!el && el.style.display !== 'none' && el.style.display !== '';
}

function openPipeline() {
    showView('pipeline');
    renderPipeline();
}

function loadLeadsFromFirebase() {
    if (isLocalMode) return;

    if (unsubscribeLeads) unsubscribeLeads();

    let query = db.collection("leads");

    if (!isAdmin) {
        query = query.where("userEmail", "==", currentUser.email);
    }

    unsubscribeLeads = query.onSnapshot((querySnapshot) => {
        leadsData = [];
        querySnapshot.forEach((doc) => {
            leadsData.push({ id: doc.id, ...doc.data() });
        });
        updateUsersDatalist();
        renderPipeline();
        refreshOpenLeadComments();
    }, (error) => {
        console.error("ლიდების ჩატვირთვის შეცდომა:", error);
        leadsData = [];
        renderPipeline();
    });
}

function updateLeadSelectors() {
    const leadOption = l => `<option value="${escapeHtml(`${l.clinic || 'უცნობი'} - ${l.product || ''} (${l.amount ? l.amount + ' ₾' : '0 ₾'}) | ID: ${l.id}`)}">`;
    const allLeadsHtml = leadsData.map(leadOption).join('');
    const wonLeadsHtml = leadsData.filter(l => l.stage === 'closed_won').map(leadOption).join('');

    const leadsDl = document.getElementById('leadsDatalist');
    const wonLeadsDl = document.getElementById('wonLeadsDatalist');

    if (leadsDl) leadsDl.innerHTML = allLeadsHtml;
    if (wonLeadsDl) wonLeadsDl.innerHTML = wonLeadsHtml;
}

function renderPipeline() {
    if (isLocalMode) leadsData = localLeads;
    updateLeadSelectors();
    updateNavBadges();
    refreshDashboard();
    refreshCompanies();
    if (isModalOpen('analyticsModal')) renderAnalytics();
    // დაფა მხოლოდ მაშინ იხატება, როცა ფანჯარა ღიაა — ყოველი snapshot-ზე დამალული DOM-ის აგება ზედმეტია
    if (!isModalOpen('pipelineModal')) return;

    const board = document.getElementById('kanbanBoard');
    let html = '';

    let filteredLeads = leadsData;
    const searchVal = document.getElementById('pipelineFilterAdmin').value.toLowerCase().trim();
    const monthVal = document.getElementById('pipelineMonthFilter').value;

    if (searchVal) {
        filteredLeads = leadsData.filter(l =>
            (l.userEmail || '').toLowerCase().includes(searchVal) ||
            (l.clinic || '').toLowerCase().includes(searchVal) ||
            (l.product || '').toLowerCase().includes(searchVal)
        );
    }

    // დროის ფილტრი ვრცელდება ყველა ლიდზე
    if (monthVal) {
        filteredLeads = filteredLeads.filter(l => leadMonthDate(l).startsWith(monthVal));
    }

    const today = localISODate();
    const leadTime = l => new Date(l.updatedAt || l.createdAt || 0).getTime();

    Object.keys(STAGES).forEach(stageKey => {
        // ახალი/განახლებული ლიდები ზევით
        const stageLeads = filteredLeads.filter(l => l.stage === stageKey).sort((a, b) => leadTime(b) - leadTime(a));
        const stageAmount = stageLeads.reduce((sum, l) => sum + (parseFloat(l.amount) || 0), 0);

        html += `
            <div class="kanban-col" ondragover="allowDrop(event)" ondragleave="removeColHighlight(event)" ondrop="dropLead(event, '${stageKey}')">
                <div class="col-header" style="--stage: ${STAGES[stageKey].color};">
                    <div class="col-title">
                        <span>${plainTitle(STAGES[stageKey].title)}</span>
                        <span class="col-count">${stageLeads.length}</span>
                    </div>
                    <div class="col-sum">${formatLari(stageAmount)} ₾</div>
                </div>
                <div class="kanban-cards">
                    ${stageLeads.map(l => {
                        const fileCount = (l.files && l.files.length > 0) ? l.files.length : (l.fileName ? 1 : 0);
                        const isOverdue = l.followUpDate && l.followUpDate < today && l.stage !== 'closed_won' && l.stage !== 'closed_lost';
                        const cardClass = isOverdue ? "lead-card lead-overdue" : "lead-card";

                        return `
                        <div class="${cardClass}" draggable="true" ondragstart="dragLead(event, ${jsArg(l.id)})" onclick="openLeadModal(${jsArg(l.id)})">
                            ${isAdmin ? `<div class="card-owner">${icon('user')}${escapeHtml(l.userEmail || 'უცნობი')}</div>` : ''}
                            <div class="lead-title">${escapeHtml(l.clinic || 'უცნობი კლინიკა')}</div>
                            ${l.product ? `<div class="lead-interest">${escapeHtml(l.product)}</div>` : ''}
                            ${l.contact ? `<div class="lead-clinic">${escapeHtml(l.contact)}</div>` : ''}
                            <div class="lead-meta-row">
                                <span class="lead-amount">${l.amount ? parseFloat(l.amount).toLocaleString('ka-GE') + ' ₾' : '0 ₾'}</span>
                                <span>${fileCount > 0 ? icon('clip') + fileCount : ''}</span>
                            </div>
                            ${l.followUpDate ? `<div class="lead-followup${isOverdue ? ' overdue' : ''}">${icon('calendar')}${escapeHtml(formatDateDot(l.followUpDate))} ${isOverdue ? '<span class="overdue-badge">გადაცილებული</span>' : ''}</div>` : ''}
                            ${isSuperAdmin && isClosedStage(stageKey) ? `<div class="lead-closed-at">დახურვა: ${escapeHtml(formatDateDot(l.closedAt) || 'არ არის მითითებული')}</div>` : ''}
                            ${stageKey === 'closed_lost' && l.lostReason ? `
                            <div class="lead-lost-reason">
                                <b>წაგების მიზეზი:</b> ${escapeHtml(l.lostReason)}
                                ${l.lostComment ? `<div class="lead-lost-comment">${escapeHtml(l.lostComment)}</div>` : ''}
                            </div>` : ''}
                        </div>
                        `;
                    }).join('')}
                </div>
            </div>
        `;
    });
    board.innerHTML = html;
}

function dragLead(event, leadId) {
    event.dataTransfer.setData("lead_id", leadId);
}

function allowDrop(event) {
    event.preventDefault();
    event.currentTarget.classList.add('drag-over');
}

function removeColHighlight(event) {
    event.currentTarget.classList.remove('drag-over');
}

function dropLead(event, newStage) {
    event.preventDefault();
    event.currentTarget.classList.remove('drag-over');
    const leadId = event.dataTransfer.getData("lead_id");
    if (!leadId) return;

    const lead = leadsData.find(l => l.id === leadId);
    if (!lead || lead.stage === newStage) return;

    const moveLead = (lostFields) => {
        // ლიდი შეიძლება snapshot-ით განახლდა, სანამ ფანჯარა ღია იყო
        const current = leadsData.find(l => l.id === leadId) || lead;
        const history = [...(current.history || []), {
            date: nowStamp(),
            text: `სტატუსი შეიცვალა (${STAGES[newStage].title})`,
            author: "სისტემა"
        }];
        updateLeadInDB(leadId, { stage: newStage, updatedAt: new Date().toISOString(), history, ...lostFields, ...closeDateFields(current.stage, newStage) });
    };

    // „წაგებულში" გადატანა მხოლოდ მიზეზის არჩევის შემდეგ; გაუქმებისას ლიდი თავის სვეტში რჩება
    if (newStage === 'closed_lost') {
        openLostReasonModal(moveLead);
    } else {
        moveLead(lead.stage === 'closed_lost' ? { lostReason: null, lostComment: null } : {});
    }
}

/* ==========================================
   ❌ წაგების მიზეზი (სავალდებულო „წაგებულში" გადატანისას)
   ========================================== */
const LOST_REASONS = ["ფასი", "კონკურენტი აირჩიეს", "ყიდვა გადაიფიქრეს", "სხვა"];
const LOST_REASON_OTHER = "სხვა"; // ამ მიზეზისთვის კომენტარი სავალდებულოა

let lostReasonCallbacks = null;

// onConfirm იღებს { lostReason, lostComment }; onCancel — ფანჯრის დახურვისას დადასტურების გარეშე
function openLostReasonModal(onConfirm, onCancel = () => {}) {
    lostReasonCallbacks = { onConfirm, onCancel };
    document.getElementById('lostReasonList').innerHTML = LOST_REASONS.map(r => `
        <label class="export-cat-item lost-reason-item">
            <input type="radio" name="lostReason" value="${escapeHtml(r)}" onchange="onLostReasonChange()">
            <span class="export-cat-label">${escapeHtml(r)}</span>
        </label>
    `).join('');
    document.getElementById('lostReasonComment').value = '';
    clearLostReasonError();
    onLostReasonChange();
    document.getElementById('lostReasonModal').style.display = 'flex';
}

function selectedLostReason() {
    const checked = document.querySelector('#lostReasonList input[name="lostReason"]:checked');
    return checked ? checked.value : '';
}

function onLostReasonChange() {
    const reason = selectedLostReason();
    document.querySelectorAll('#lostReasonList .lost-reason-item').forEach(item => {
        item.classList.toggle('selected', item.querySelector('input').checked);
    });
    document.getElementById('lostCommentHint').innerText = reason === LOST_REASON_OTHER ? '(სავალდებულო)' : '(არასავალდებულო)';
    clearLostReasonError();
}

function showLostReasonError(msg) {
    const el = document.getElementById('lostReasonError');
    el.innerText = msg;
    el.classList.add('visible');
}

function clearLostReasonError() {
    document.getElementById('lostReasonError').classList.remove('visible');
}

function closeLostReasonModal() {
    document.getElementById('lostReasonModal').style.display = 'none';
    lostReasonCallbacks = null;
}

function confirmLostReason() {
    const reason = selectedLostReason();
    const comment = document.getElementById('lostReasonComment').value.trim();
    if (!reason) {
        showLostReasonError('გთხოვთ აირჩიოთ წაგების მიზეზი.');
        return;
    }
    if (reason === LOST_REASON_OTHER && !comment) {
        showLostReasonError('„სხვა" მიზეზის არჩევისას კომენტარი სავალდებულოა.');
        document.getElementById('lostReasonComment').focus();
        return;
    }
    const { onConfirm } = lostReasonCallbacks || {};
    closeLostReasonModal();
    if (onConfirm) onConfirm({ lostReason: reason, lostComment: comment });
}

// გამოიძახება „გაუქმების" ღილაკით და Escape-ით (main.js)
function cancelLostReason() {
    const { onCancel } = lostReasonCallbacks || {};
    closeLostReasonModal();
    if (onCancel) onCancel();
}

// მხოლოდ შეცვლილი ველები იგზავნება — ლიდის დოკუმენტი შეიძლება შეიცავდეს დიდ base64 ფაილებს,
// რომელთა ყოველ ცვლილებაზე ხელახლა ჩაწერა ზედმეტია.
function updateLeadInDB(id, fields) {
    if (isLocalMode) {
        const idx = localLeads.findIndex(l => l.id === id);
        if (idx !== -1) localLeads[idx] = { ...localLeads[idx], ...fields };
        localStorage.setItem('stock_pipeline_leads', JSON.stringify(localLeads));
        renderPipeline();
        return Promise.resolve();
    }
    return db.collection("leads").doc(id).update(fields).catch(err => { reportSaveError(err); throw err; });
}

/* ==========================================
   📝 ლიდის დეტალები, ფაილები და თანხა
   ========================================== */
let currentEditingLead = null;
let tempFiles = [];
let removedStoredPaths = []; // Storage-იდან წასაშლელი ფაილები — იშლება მხოლოდ ლიდის წარმატებით შენახვის შემდეგ
let leadSaving = false;
let leadStagePrev = 'new';  // სტატუსი „წაგებულის" არჩევამდე — მიზეზის გაუქმებისას მას ვუბრუნდებით
let leadLostInfo = null;    // ფანჯარაში დადასტურებული { lostReason, lostComment }

function openLeadModal(leadId = null) {
    document.getElementById('leadModal').style.display = 'flex';
    document.getElementById('leadNote').value = '';
    document.getElementById('leadFileUpload').value = '';
    document.getElementById('leadManagerSection').style.display = 'block';
    tempFiles = [];
    removedStoredPaths = [];
    leadPendingNotes = [];
    leadPendingMentions = [];

    const sourceLead = leadId ? findLead(leadId) : null;
    leadHistoryBase = sourceLead ? (sourceLead.history || []).length : 0;
    // სხვისი ლიდი, რომელზეც მომნიშნეს: მხოლოდ კითხვა და კომენტარი (კომენტარი მაშინვე ინახება)
    setDrawerReadOnly('leadModal', isGuestOf(sourceLead), ['leadNote']);
    // დახურვის თარიღი: ძველ დახურულ ლიდს, რომელსაც ის არ აქვს, ბოლო ცვლილების დღე ეწერება (შენახვისას ჩაიწერება)
    document.getElementById('leadClosedAt').value = sourceLead
        ? (sourceLead.closedAt || (isClosedStage(sourceLead.stage) ? String(sourceLead.updatedAt || '').slice(0, 10) : ''))
        : '';
    document.getElementById('leadDeleteBtn').style.display = isAdmin && sourceLead ? 'inline-flex' : 'none';

    if (sourceLead) {
        // ასლი, რომ შეუნახავი კომენტარები ორიგინალ ლიდში არ მოხვდეს, თუ ფანჯარა შენახვის გარეშე დაიხურა
        currentEditingLead = { ...sourceLead, history: [...(sourceLead.history || [])] };
        document.getElementById('leadModalTitle').innerText = "ლიდის რედაქტირება";
        document.getElementById('leadId').value = leadId;
        document.getElementById('leadManagerEmail').value = currentEditingLead.userEmail || '';
        document.getElementById('leadClinic').value = currentEditingLead.clinic || '';
        document.getElementById('leadContact').value = currentEditingLead.contact || '';
        document.getElementById('leadProduct').value = currentEditingLead.product || '';
        document.getElementById('leadAmount').value = currentEditingLead.amount || '';
        document.getElementById('leadStage').value = currentEditingLead.stage || 'new';
        document.getElementById('leadFollowUp').value = currentEditingLead.followUpDate || '';

        const authorEl = document.getElementById('leadAuthorDisplay');
        if (isAdmin && currentEditingLead.userEmail) {
            authorEl.style.display = 'block';
            authorEl.innerText = 'დაამატა: ' + currentEditingLead.userEmail;
        } else {
            authorEl.style.display = 'none';
        }

        renderComments(currentEditingLead.history);

        if (currentEditingLead.files && currentEditingLead.files.length > 0) {
            tempFiles = [...currentEditingLead.files];
        } else if (currentEditingLead.fileName) {
            // ძველი ფორმატი: ერთი ფაილი fileName/fileData ველებში
            tempFiles.push({ name: currentEditingLead.fileName, data: currentEditingLead.fileData, amount: 0 });
        }
        renderLeadFiles(tempFiles);
    } else {
        currentEditingLead = null;
        document.getElementById('leadModalTitle').innerText = "ახალი ლიდი";
        document.getElementById('leadAuthorDisplay').style.display = 'none';
        document.getElementById('leadManagerEmail').value = currentUser ? currentUser.email : '';
        ['leadId', 'leadClinic', 'leadContact', 'leadProduct', 'leadAmount', 'leadFollowUp']
            .forEach(id => { document.getElementById(id).value = ''; });
        document.getElementById('leadStage').value = "new";
        renderComments([]);
        renderLeadFiles([]);
    }
    leadStagePrev = document.getElementById('leadStage').value;
    leadLostInfo = null;
    updateClosedAtField();
}

// დახურვის თარიღის ველი ჩანს მხოლოდ სუპერ ადმინისთვის და მხოლოდ დახურულ სტატუსზე
function updateClosedAtField() {
    const closed = isClosedStage(document.getElementById('leadStage').value);
    const input = document.getElementById('leadClosedAt');
    if (closed && !input.value) input.value = localISODate();
    document.getElementById('leadClosedAtSection').style.display = isSuperAdmin && closed ? 'block' : 'none';
}

function onLeadStageChange() {
    const select = document.getElementById('leadStage');
    updateClosedAtField();
    if (select.value !== 'closed_lost') {
        leadStagePrev = select.value;
        leadLostInfo = null;
        return;
    }
    if (currentEditingLead && currentEditingLead.stage === 'closed_lost') {
        // უკვე წაგებული ლიდი — არსებული მიზეზი რჩება
        leadStagePrev = select.value;
        return;
    }
    openLostReasonModal(
        info => { leadLostInfo = info; leadStagePrev = 'closed_lost'; },
        () => { select.value = leadStagePrev; updateClosedAtField(); }
    );
}

function closeLeadModal() {
    document.getElementById('leadModal').style.display = 'none';
}

// წაშლა მხოლოდ ადმინისთვის (firestore.rules-იც მხოლოდ ადმინს აძლევს უფლებას)
async function deleteLead() {
    const id = document.getElementById('leadId').value;
    if (!isAdmin || !id) return;
    const lead = leadsData.find(l => l.id === id) || currentEditingLead || {};
    if (!confirm(`ლიდი „${lead.clinic || 'უცნობი'}" სამუდამოდ წაიშლება მიმაგრებულ ფაილებთან ერთად.\n\nგავაგრძელოთ?`)) return;

    if (isLocalMode) {
        const idx = localLeads.findIndex(l => l.id === id);
        if (idx !== -1) localLeads.splice(idx, 1);
        localStorage.setItem('stock_pipeline_leads', JSON.stringify(localLeads));
        closeLeadModal();
        renderPipeline();
        return;
    }

    try {
        await db.collection("leads").doc(id).delete();
    } catch (err) {
        console.error("ლიდის წაშლის შეცდომა:", err);
        alert("წაშლა ვერ მოხერხდა: " + (err && err.message ? err.message : err));
        return;
    }
    deleteStoredFiles((lead.files || []).filter(f => f.path).map(f => f.path));
    closeLeadModal();
}

function handleLeadFileUpload(event) {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = '';

    // ლოკალურ რეჟიმში Storage არ არის — ფაილი ისევ data: URL-ად ინახება
    if (isLocalMode) {
        readAttachment(file, f => {
            tempFiles.push({ ...f, amount: 0 });
            renderLeadFiles(tempFiles);
        });
        return;
    }
    if (file.size >= MAX_STORAGE_UPLOAD_BYTES) {
        alert(`ფაილი ძალიან დიდია (${(file.size / 1048576).toFixed(1)} MB). მაქსიმალური ზომაა ${MAX_STORAGE_UPLOAD_BYTES / 1048576} MB.`);
        return;
    }
    // ატვირთვა ხდება შენახვისას, რომ ფანჯრის გაუქმებისას Storage-ში ობოლი ფაილები არ დარჩეს
    tempFiles.push({ name: file.name, blob: file, amount: 0, pending: true });
    renderLeadFiles(tempFiles);
}

function fileBadgeLink(f) {
    const style = "color:var(--primary); font-size:12px; text-decoration:none; font-weight:600;";
    if (f.pending) {
        return `<span style="color:#64748b; font-size:12px; font-weight:600;" title="აიტვირთება შენახვისას">⏳ ${escapeHtml(f.name)}</span>`;
    }
    if (f.path) {
        return `<a href="#" onclick="openStoredFile(event, ${jsArg(f.path)})" style="${style}">${icon('clip')}${escapeHtml(f.name)}</a>`;
    }
    return `<a href="${safeFileHref(f.data)}" download="${escapeHtml(f.name)}" style="${style}">${icon('clip')}${escapeHtml(f.name)}</a>`;
}

function renderFileBadges(files, removeFn) {
    return files.map((f, i) => `
        <div style="display:inline-flex; align-items:center; gap:8px; background:var(--brand-soft); padding:6px 10px; border-radius:6px;">
            ${fileBadgeLink(f)}
            <span style="cursor:pointer; color:#ef4444; font-size:14px; font-weight:bold;" onclick="${removeFn}(${i})" title="ფაილის წაშლა">✕</span>
        </div>
    `).join('');
}

function renderLeadFiles(files) {
    const box = document.getElementById('leadFileContainer');
    box.innerHTML = (files && files.length)
        ? renderFileBadges(files, 'removeTempFile')
        : '<span style="font-size:11px; color:#94a3b8">ფაილი არ არის მიმაგრებული</span>';
}

function removeTempFile(index) {
    const removedFile = tempFiles[index];
    if (removedFile && removedFile.amount) {
        const currentAmt = parseFloat(document.getElementById('leadAmount').value) || 0;
        document.getElementById('leadAmount').value = Math.max(0, currentAmt - removedFile.amount).toFixed(2);
    }
    if (removedFile && removedFile.path) removedStoredPaths.push(removedFile.path);
    tempFiles.splice(index, 1);
    renderLeadFiles(tempFiles);
}

function renderComments(historyArr) {
    const box = document.getElementById('leadHistoryBox');
    if (!historyArr || historyArr.length === 0) {
        box.innerHTML = '<span style="color:#94a3b8">კომენტარები არ არის...</span>';
        return;
    }
    const myEmail = currentUser ? currentUser.email : 'Admin';

    box.innerHTML = historyArr.map(h => {
        if (h.author === "სისტემა") {
            return `
            <div style="font-size: 11px; color: var(--text-light); text-align: center; margin-bottom: 8px; border-bottom: 1px dashed #cbd5e1; padding-bottom: 4px;">
                <i>${escapeHtml(h.text)} (${escapeHtml(h.date)})</i>
            </div>`;
        }

        const cClass = h.author === myEmail ? 'comment-mine' : 'comment-other';
        return `
        <div class="comment-box ${cClass}">
            <div class="comment-meta">
                <b>${escapeHtml(h.author || 'უცნობი მომხმარებელი')}</b>
                <span>${escapeHtml(h.date)}</span>
            </div>
            <div class="comment-text">${mentionTextHtml(h.text)}</div>
        </div>
        `;
    }).reverse().join('');
}

// ღია ფანჯარაში სხვების ახალი კომენტარებიც ჩანს: ბაზის უახლესი ისტორია + ამ ფანჯარაში დამატებული (შეუნახავი)
function refreshOpenLeadComments() {
    if (!currentEditingLead || !isModalOpen('leadModal')) return;
    const latest = findLead(currentEditingLead.id);
    if (!latest) return;
    const pending = currentEditingLead.history.slice(leadHistoryBase);
    leadHistoryBase = (latest.history || []).length;
    currentEditingLead.history = [...(latest.history || []), ...pending];
    renderComments(currentEditingLead.history);
}

function addLeadNote() {
    const note = document.getElementById('leadNote').value.trim();
    if (!note) return;
    if (!currentEditingLead) {
        alert("ჯერ შეინახეთ ლიდი და შემდეგ დაამატეთ კომენტარი.");
        return;
    }
    const entry = { date: nowStamp(), text: note, author: currentUser ? currentUser.email : 'Admin' };
    const mentions = findMentions(note);
    if (isGuestOf(currentEditingLead)) { addGuestLeadNote(entry, mentions); return; }
    currentEditingLead.history.push(entry);
    leadPendingNotes.push(note);
    mentions.forEach(email => leadPendingMentions.push({ email, note }));
    renderComments(currentEditingLead.history);
    document.getElementById('leadNote').value = '';
}

// მონიშნული (არა მფლობელი) კომენტარს მაშინვე წერს: მხოლოდ history და mentions იცვლება (firestore.rules)
function addGuestLeadNote(entry, mentions) {
    const lead = currentEditingLead;
    const fields = { history: firebase.firestore.FieldValue.arrayUnion(entry) };
    if (mentions.length) fields.mentions = firebase.firestore.FieldValue.arrayUnion(...mentions);
    db.collection("leads").doc(lead.id).update(fields).then(() => {
        document.getElementById('leadNote').value = '';
        if (!mentions.includes(lowerEmail(lead.userEmail))) notifyUser(lead.userEmail, 'comment', lead, entry.text);
        mentions.forEach(email => notifyUser(email, 'mention', lead, entry.text));
    }, reportSaveError);
}

async function saveLead() {
    if (leadSaving) return;
    const id = document.getElementById('leadId').value;
    const data = {
        clinic: document.getElementById('leadClinic').value.trim(),
        contact: document.getElementById('leadContact').value.trim(),
        product: document.getElementById('leadProduct').value.trim(),
        amount: parseFloat(document.getElementById('leadAmount').value) || 0,
        stage: document.getElementById('leadStage').value,
        followUpDate: document.getElementById('leadFollowUp').value,
        updatedAt: new Date().toISOString(),
        fileName: null,
        fileData: null
    };

    const wasLost = !!(currentEditingLead && currentEditingLead.stage === 'closed_lost');
    if (data.stage === 'closed_lost' && !wasLost) {
        // ლიდი „წაგებულში" მხოლოდ მიზეზით გადადის
        if (!leadLostInfo) {
            openLostReasonModal(info => { leadLostInfo = info; leadStagePrev = 'closed_lost'; saveLead(); });
            return;
        }
        Object.assign(data, leadLostInfo);
    } else if (data.stage !== 'closed_lost' && wasLost) {
        data.lostReason = null;
        data.lostComment = null;
    }

    // დახურვის თარიღი ავტომატურად; სუპერ ადმინს შეუძლია ხელით შეცვალოს
    const prevStage = id && currentEditingLead ? currentEditingLead.stage : null;
    const prevClosedAt = id && currentEditingLead ? currentEditingLead.closedAt || null : null;
    Object.assign(data, closeDateFields(prevStage, data.stage));
    if (isSuperAdmin && isClosedStage(data.stage)) {
        const closedAt = document.getElementById('leadClosedAt').value;
        if (closedAt) data.closedAt = closedAt;
    }

    const myEmail = currentUser ? currentUser.email : "";
    const customEmail = document.getElementById('leadManagerEmail').value.trim();
    if (customEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customEmail)) {
        alert("პასუხისმგებელი მენეჯერის ელ-ფოსტა არასწორია.");
        return;
    }
    if (customEmail) data.userEmail = customEmail;
    else if (!id || !isAdmin) data.userEmail = myEmail;

    // არაადმინი ლიდს სხვას გადასცემს: ჯერ საკუთარი სახელით ვინახავთ (ფაილების ატვირთვა/წაშლა Storage-ის წესებით
    // მფლობელს მოითხოვს) და მფლობელს ბოლოს ვცვლით — ამის შემდეგ ლიდი მის დაფაზე აღარ ჩანს
    const transferTo = (!isAdmin && !isLocalMode && data.userEmail !== myEmail) ? data.userEmail : null;
    if (transferTo) {
        if (!confirm(`ლიდი გადაეცემა: ${transferTo}\n\nშენახვის შემდეგ ის თქვენს დაფაზე აღარ გამოჩნდება. გავაგრძელოთ?`)) return;
        data.userEmail = myEmail;
    }

    if (id) {
        // ბაზის უახლეს ისტორიას ემატება ამ ფანჯარაში დაწერილი — სხვის ახალ კომენტარს შენახვა არ შლის
        const latest = findLead(id);
        data.history = currentEditingLead
            ? [...((latest && latest.history) || currentEditingLead.history.slice(0, leadHistoryBase)), ...currentEditingLead.history.slice(leadHistoryBase)]
            : [];
        if (prevClosedAt && data.closedAt && data.closedAt !== prevClosedAt) {
            data.history.push({ date: nowStamp(), text: `დახურვის თარიღი შეიცვალა: ${formatDateDot(prevClosedAt)} → ${formatDateDot(data.closedAt)}`, author: "სისტემა" });
        }
    } else {
        data.userId = currentUser ? currentUser.uid : "local_user_1";
        data.history = [{ date: nowStamp(), text: "შეიქმნა ლიდი", author: "სისტემა" }];
        data.createdAt = data.updatedAt;
    }

    // შეტყობინებები (გაიგზავნება წარმატებით შენახვის შემდეგ): მფლობელი, ახალი კომენტარები, ახალი ფაილები
    const ownerBefore = id && currentEditingLead ? currentEditingLead.userEmail || null : null;
    const finalOwner = transferTo || data.userEmail || ownerBefore;
    const ownerChanged = !!finalOwner && String(finalOwner).toLowerCase() !== String(ownerBefore || '').toLowerCase();
    const mentionsToNotify = [...leadPendingMentions];
    if (mentionsToNotify.length && !isLocalMode) data.mentions = firebase.firestore.FieldValue.arrayUnion(...new Set(mentionsToNotify.map(m => m.email)));
    // მფლობელს, რომელიც კომენტარში თავადაა მონიშნული, ერთი შეტყობინება ეგზავნება (მონიშვნა)
    const ownerMentioned = new Set(mentionsToNotify.filter(m => m.email === lowerEmail(finalOwner)).map(m => m.note));
    const notesToNotify = leadPendingNotes.filter(n => !ownerMentioned.has(n));
    const filesToNotify = tempFiles.filter(f => f.pending).map(f => f.name);

    if (isLocalMode) {
        data.files = tempFiles;
        if (id) {
            updateLeadInDB(id, data).then(closeLeadModal, () => {});
            return;
        }
        data.id = "lead_" + Date.now();
        localLeads.push(data);
        localStorage.setItem('stock_pipeline_leads', JSON.stringify(localLeads));
        closeLeadModal();
        renderPipeline();
        return;
    }

    leadSaving = true;
    let leadId = id;
    let uploadedPaths = [];
    try {
        if (!leadId) {
            // ახალი ლიდი ჯერ ფაილების გარეშე იქმნება: Storage-ის წესები ატვირთვისას ლიდის მფლობელს Firestore-იდან ამოწმებს
            const ref = db.collection("leads").doc();
            await ref.set({ ...data, files: [] });
            leadId = ref.id;
            // განმეორებითი შენახვა (მაგ. ატვირთვის ჩავარდნის შემდეგ) ამ ლიდს განაახლებს და დუბლიკატს არ შექმნის
            document.getElementById('leadId').value = leadId;
            currentEditingLead = { ...data, id: leadId, files: [] };
        }

        const uploaded = await uploadPendingFiles(`leads/${leadId}`, tempFiles);
        uploadedPaths = uploaded.uploadedPaths;
        if (id) {
            await db.collection("leads").doc(leadId).update({ ...data, files: uploaded.files });
        } else if (uploadedPaths.length) {
            await db.collection("leads").doc(leadId).update({ files: uploaded.files });
        }

        if (transferTo) {
            await deleteStoredFiles(removedStoredPaths);
            await db.collection("leads").doc(leadId).update({ userEmail: transferTo });
        } else {
            deleteStoredFiles(removedStoredPaths);
        }
        const savedLead = { id: leadId, clinic: data.clinic, product: data.product };
        notifyLeadOwner(savedLead, finalOwner, { assigned: ownerChanged, notes: notesToNotify, files: filesToNotify });
        mentionsToNotify.forEach(m => notifyUser(m.email, 'mention', savedLead, m.note));
        leadPendingNotes = [];
        leadPendingMentions = [];
        closeLeadModal();
    } catch (err) {
        deleteStoredFiles(uploadedPaths);
        if (!id && leadId) {
            console.error("ფაილების ატვირთვა ვერ მოხერხდა:", err);
            alert("ლიდი შეინახა, მაგრამ ფაილების ატვირთვა ვერ მოხერხდა: " + (err && err.message ? err.message : err) +
                "\n\nსცადეთ ხელახლა შენახვა.");
        } else {
            reportSaveError(err);
        }
    } finally {
        leadSaving = false;
    }
}

function extractLeadId(inputValue) {
    const match = inputValue.match(/\| ID: (.*)$/);
    return match ? match[1] : null;
}

/* ---------- ინვოისის / შეთავაზების / შეკვეთის ლიდზე მიბმა ---------- */
// amount: რიცხვითი ჯამი (არა ეკრანიდან წაკითხული ტექსტი, რომელიც ქართულ ფორმატში "1234,50" ჩანს)
/* ---------- ლიდზე მისამაგრებელი PDF ----------
   ბრაუზერს თვითონ PDF-ის შექმნა არ შეუძლია (ღილაკი „PDF“ ბეჭდვის ფანჯარას ხსნის), ამიტომ
   html2pdf ბიბლიოთეკა დოკუმენტს სურათად აქცევს და A4 (ჰორიზონტალურ) PDF-ში სვამს.
   ბიბლიოთეკა იტვირთება მხოლოდ მიბმისას — აპლიკაციის ჩვეულებრივ ჩატვირთვას არ ამძიმებს.
   ⚠️ პროდუქტის ფოტოები და ბეჭედი Firebase Storage-იდანაა: PDF-ში რომ მოხვდეს, bucket-ზე CORS უნდა იყოს ჩართული. */
const HTML2PDF_SRC = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.14.0/html2pdf.bundle.min.js';
const HTML2PDF_SRI = 'sha512-+9GoO5OUX2MmPRHUH5dnOY+KGReMLcxywEvQxvAI0y5JxXh/lkz99dKj4xdYfODP3dMFsoZRz4CF/vHcaqa2Ag==';
let html2pdfLoading = null;

function loadHtml2Pdf() {
    if (window.html2pdf) return Promise.resolve();
    if (!html2pdfLoading) {
        html2pdfLoading = new Promise((resolve, reject) => {
            const script = Object.assign(document.createElement('script'), { src: HTML2PDF_SRC, integrity: HTML2PDF_SRI, crossOrigin: 'anonymous', referrerPolicy: 'no-referrer' });
            script.onload = resolve;
            script.onerror = () => { html2pdfLoading = null; script.remove(); reject(new Error('PDF-ის ხელსაწყო ვერ ჩაიტვირთა. შეამოწმეთ ინტერნეტი და სცადეთ თავიდან.')); };
            document.head.appendChild(script);
        });
    }
    return html2pdfLoading;
}

// დოკუმენტის ასლი PDF-ისთვის: იგივე, რაც ბეჭდვისას — ეკრანის სვეტები/ღილაკები ამოღებულია, ველები ტექსტადაა
function documentPdfCopy(printAreaId) {
    const source = document.getElementById(printAreaId);
    const copy = source.cloneNode(true);
    // ველების მიმდინარე მნიშვნელობა (cloneNode მას ყოველთვის არ აკოპირებს)
    const fields = [...source.querySelectorAll('input, textarea, select')];
    [...copy.querySelectorAll('input, textarea, select')].forEach((el, i) => {
        if (el.closest('.hide-on-pdf')) return;
        const orig = fields[i];
        const text = orig.tagName === 'SELECT' ? (orig.selectedOptions[0] ? orig.selectedOptions[0].text : '') : orig.value;
        el.replaceWith(Object.assign(document.createElement('span'), { className: 'pdf-value', innerText: text }));
    });
    // ვერჩატვირთული ფოტოს ადგილას — წარწერა; onerror PDF-ის ასლში აღარ უნდა გაეშვას
    const imgs = [...source.querySelectorAll('img')];
    [...copy.querySelectorAll('img')].forEach((el, i) => {
        el.removeAttribute('onerror');
        el.removeAttribute('loading');
        const orig = imgs[i];
        if (orig && orig.complete && !orig.naturalWidth) {
            el.replaceWith(Object.assign(document.createElement('span'), { className: 'prod-img-placeholder', innerText: 'ფოტო არ არის' }));
        }
    });
    // ასლის ელემენტები წყაროს ინდექსებით ზემოთ შევადარეთ — ამიტომ ამოღება მხოლოდ ახლა
    copy.querySelectorAll('.hide-on-pdf').forEach(el => el.remove());
    copy.querySelectorAll('[contenteditable]').forEach(el => el.removeAttribute('contenteditable'));
    copy.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
    return copy;
}

async function documentPdfBlob(printAreaId) {
    await loadHtml2Pdf();
    const holder = Object.assign(document.createElement('div'), { className: 'pdf-holder' });
    const page = Object.assign(document.createElement('div'), { className: 'pdf-render' });
    page.appendChild(documentPdfCopy(printAreaId));
    holder.appendChild(page);
    document.body.appendChild(holder);
    try {
        await document.fonts.ready;
        await Promise.all([...page.querySelectorAll('img')].map(img => img.decode().catch(() => {})));
        return await html2pdf().set({
            margin: 10,
            image: { type: 'jpeg', quality: 0.9 },
            html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false },
            jsPDF: { unit: 'mm', format: 'a4', orientation: 'landscape' },
            pagebreak: { mode: ['css', 'legacy'], avoid: ['tr', '.invoice-footer', '.calc-totals'] }
        }).from(page).outputPdf('blob');
    } finally {
        holder.remove();
    }
}

const blobToDataUrl = blob => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
});

let attachingDocument = false;

async function attachDocumentToLead(opts) {
    if (attachingDocument) return;
    const btn = opts.button;
    const label = btn ? btn.innerHTML : '';
    attachingDocument = true;
    if (btn) { btn.disabled = true; btn.innerText = 'PDF მზადდება...'; }
    try {
        await attachDocumentPdf(opts);
    } finally {
        attachingDocument = false;
        if (btn) { btn.disabled = false; btn.innerHTML = label; }
    }
}

async function attachDocumentPdf({ inputId, printAreaId, filePrefix, amount, historyText, emptyMsg, successMsg, onDone }) {
    const leadId = extractLeadId(document.getElementById(inputId).value);
    if (!leadId) { alert(emptyMsg); return; }

    const lead = leadsData.find(l => l.id === leadId);
    if (!lead) { alert("ლიდი ვერ მოიძებნა. განაახლეთ სია და სცადეთ თავიდან."); return; }

    const name = `${filePrefix}_${localISODate()}_${Date.now()}.pdf`;
    // მიმაგრებულ PDF-ში, ბეჭდვის მსგავსად, არ ხვდება მხოლოდ ეკრანისთვის განკუთვნილი სვეტები/ღილაკები (კოდი, მარჟა, წაშლა)
    let pdf;
    try {
        pdf = await documentPdfBlob(printAreaId);
    } catch (err) {
        console.error('PDF-ის შექმნა ვერ მოხერხდა:', err);
        alert('PDF ვერ შეიქმნა: ' + (err && err.message ? err.message : err));
        return;
    }
    let file;
    try {
        file = isLocalMode
            ? { name, data: await blobToDataUrl(pdf), amount }
            : { ...(await uploadToStorage(`leads/${leadId}`, name, pdf, 'application/pdf')), amount };
    } catch (err) {
        reportSaveError(err);
        return;
    }
    const fields = {
        amount: (parseFloat(lead.amount) || 0) + amount,
        files: [...(lead.files || []), file],
        history: [...(lead.history || []), {
            date: nowStamp(),
            text: historyText,
            author: currentUser ? currentUser.email : "სისტემა"
        }],
        updatedAt: new Date().toISOString()
    };
    await updateLeadInDB(leadId, fields).then(() => {
        notifyUser(lead.userEmail, 'file', lead, name);
        alert(successMsg);
        onDone();
    }, () => {
        if (file.path) deleteStoredFiles([file.path]);
    });
}

function attachInvoiceToLead(button) {
    const type = requireInvoiceDocType();
    if (!type) return;
    return attachDocumentToLead({
        button,
        inputId: 'invoiceLeadTarget', printAreaId: 'invoicePrintArea', filePrefix: type.filePrefix,
        amount: calcTotal,
        historyText: `მიმაგრდა ახალი ${type.title} (თანხა დაემატა: ${calcTotal} ₾)`,
        emptyMsg: "გთხოვთ აირჩიოთ ლიდი სიიდან!",
        successMsg: `${type.title} წარმატებით მიმაგრდა არჩეულ ლიდს და თანხა დაჯამდა!`,
        onDone: closeInvoice
    });
}

function attachOrderToLead(button) {
    return attachDocumentToLead({
        button,
        inputId: 'orderLeadTarget', printAreaId: 'orderPrintArea', filePrefix: 'შეკვეთა',
        amount: 0, // შეკვეთა მოგებულ ლიდზეა — თანხა უკვე დათვლილია
        historyText: `მიმაგრდა ახალი შეკვეთა`,
        emptyMsg: "გთხოვთ აირჩიოთ მოგებული ლიდი სიიდან!",
        successMsg: "შეკვეთა წარმატებით მიმაგრდა არჩეულ მოგებულ ლიდს!",
        onDone: closeOrderModal
    });
}
