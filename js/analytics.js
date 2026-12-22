/* ==========================================
   📈 ANALYTICS & CHARTS LOGIC
   ========================================== */
const CHART_COLORS = { won: '#8b0088', open: '#9b6bff', lost: '#f47230' };
let conversionChartInstance = null;
let managerChartInstance = null;

function openAnalytics() {
    showView('analytics');
    // დეფოლტად ვირჩევთ მიმდინარე თვეს, თუ არ არის არჩეული
    if (!document.getElementById('analyticsMonthFilter').value) {
        document.getElementById('analyticsMonthFilter').value = localISOMonth();
    }
    renderAnalytics();
}

function renderAnalytics() {
    const monthVal = document.getElementById('analyticsMonthFilter').value;
    let filteredLeads = leadsData;

    // თვის ფილტრი
    if (monthVal) {
        filteredLeads = filteredLeads.filter(l => {
            // დახურული ლიდი — დახურვის თვეში (სუპერ ადმინს შეუძლია შეცვალოს), დანარჩენი — შექმნის თვეში
            const targetDate = (isClosedStage(l.stage) && l.closedAt) || l.createdAt || l.updatedAt || '';
            return targetDate.startsWith(monthVal);
        });
    }

    // 1. ციფრული მონაცემების დათვლა
    const totalLeads = filteredLeads.length;
    const wonLeads = filteredLeads.filter(l => l.stage === 'closed_won');
    const lostLeads = filteredLeads.filter(l => l.stage === 'closed_lost');
    const activeLeadsCount = totalLeads - wonLeads.length - lostLeads.length;

    const totalAmount = filteredLeads.reduce((s, l) => s + (parseFloat(l.amount) || 0), 0);
    const wonAmount = wonLeads.reduce((s, l) => s + (parseFloat(l.amount) || 0), 0);

    // ზედა შემაჯამებელი ბლოკის განახლება
    document.getElementById('analyticsSummary').innerHTML = `
        ${figureHtml('ახალი ლიდი თვეში', totalLeads)}
        ${figureHtml('მოგებული (რაოდ.)', wonLeads.length)}
        ${figureHtml('წაგებული (რაოდ.)', lostLeads.length)}
        ${figureHtml('ჯამური პოტენციალი', totalAmount.toLocaleString('ka-GE') + ' ₾')}
        ${figureHtml('მოგებული თანხა', wonAmount.toLocaleString('ka-GE') + ' ₾')}
    `;

    // 2. კონვერსიის ჩარტი (Doughnut)
    const convCtx = document.getElementById('conversionChart').getContext('2d');
    if (conversionChartInstance) conversionChartInstance.destroy();
    conversionChartInstance = new Chart(convCtx, {
        type: 'doughnut',
        data: {
            labels: ['მოგებული', 'წაგებული', 'პროცესში'],
            datasets: [{
                data: [wonLeads.length, lostLeads.length, activeLeadsCount],
                backgroundColor: [CHART_COLORS.won, CHART_COLORS.lost, CHART_COLORS.open],
                borderWidth: 2,
                borderColor: '#fff'
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false, // აუცილებელია კონტეინერის ზომის მოსარგებად
            plugins: {
                legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } }
            }
        }
    });

    // 3. მენეჯერების შედეგების დათვლა და ათასებში (k) გადაყვანა
    let managerStats = {};
    filteredLeads.forEach(l => {
        let mgr = l.userEmail || 'უცნობი';
        let shortMgr = mgr.split('@')[0];

        if (!managerStats[shortMgr]) managerStats[shortMgr] = { won: 0, pipeline: 0, lost: 0 };

        let amt = parseFloat(l.amount) || 0;
        if (l.stage === 'closed_won') managerStats[shortMgr].won += amt;
        else if (l.stage === 'closed_lost') managerStats[shortMgr].lost += amt;
        else managerStats[shortMgr].pipeline += amt;
    });

    const labels = Object.keys(managerStats);

    const wonData = labels.map(m => Math.round(managerStats[m].won / 100) / 10);
    const pipeData = labels.map(m => Math.round(managerStats[m].pipeline / 100) / 10);
    const lostData = labels.map(m => Math.round(managerStats[m].lost / 100) / 10);

    // 4. მენეჯერების ჩარტი (Bar)
    const mgrCtx = document.getElementById('managerChart').getContext('2d');
    if (managerChartInstance) managerChartInstance.destroy();
    managerChartInstance = new Chart(mgrCtx, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [
                { label: 'მოგებული', data: wonData, backgroundColor: CHART_COLORS.won },
                { label: 'პროცესში', data: pipeData, backgroundColor: CHART_COLORS.open },
                { label: 'წაგებული', data: lostData, backgroundColor: CHART_COLORS.lost }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false, // აუცილებელია კონტეინერის ზომის მოსარგებად
            scales: {
                x: {
                    stacked: true,
                    grid: { display: false }
                },
                y: {
                    stacked: true,
                    beginAtZero: true,
                    ticks: {
                        callback: function(value) { return value + 'k'; }
                    }
                }
            },
            datasets: {
                bar: {
                    maxBarThickness: 35 // ზღუდავს სვეტის მაქსიმალურ სისქეს
                }
            },
            plugins: {
                legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
                tooltip: {
                    callbacks: {
                        label: function(context) {
                            return context.dataset.label + ': ' + context.parsed.y + ' ათასი ₾';
                        }
                    }
                }
            }
        }
    });
}
