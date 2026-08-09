let oeeChart, productionChart;

function showSection(id) {
    // Hide all sections
    document.querySelectorAll('.section').forEach(sec => {
        sec.classList.remove('active');
    });

    // Remove active button highlighting
    document.querySelectorAll('.nav-btn').forEach(btn => {
        btn.classList.remove('active');
    });

    // Show the section you clicked
    const targetSection = document.getElementById(id);
    if (targetSection) {
        targetSection.classList.add('active');
    }

    // Highlight the button you clicked
    if (window.event && window.event.target) {
        window.event.target.classList.add('active');
    }

    // If switching to dashboard, load the data
    if (id === 'dashboard' && typeof loadDashboard === 'function') {
        loadDashboard();
    }
}

async function loadDashboard() {
    const res = await fetch('/api/oee');
    const data = await res.json();
    
    if (!data.length) return;
    
    const avgOEE = data.reduce((a,b) => a + (b.oee || 0), 0) / data.length;
    const avgAvail = data.reduce((a,b) => a + (b.availability || 0), 0) / data.length;
    const avgPerf = data.reduce((a,b) => a + (b.performance || 0), 0) / data.length;
    const avgQual = data.reduce((a,b) => a + (b.quality || 0), 0) / data.length;
    
    document.getElementById('kpi-oee').textContent = avgOEE.toFixed(1) + '%';
    document.getElementById('kpi-avail').textContent = avgAvail.toFixed(1) + '%';
    document.getElementById('kpi-perf').textContent = avgPerf.toFixed(1) + '%';
    document.getElementById('kpi-qual').textContent = avgQual.toFixed(1) + '%';
    
    const machines = [...new Set(data.map(d => d.machine_name))];
    const oeeByMachine = machines.map(m => {
        const mData = data.filter(d => d.machine_name === m);
        return mData.reduce((a,b) => a + b.oee, 0) / mData.length;
    });
    
    if (oeeChart) oeeChart.destroy();
    oeeChart = new Chart(document.getElementById('oeeChart'), {
        type: 'bar',
        data: {
            labels: machines,
            datasets: [{
                label: 'OEE by Machine',
                data: oeeByMachine,
                backgroundColor: '#3949ab'
            }]
        },
        options: { responsive: true, plugins: { title: { display: true, text: 'OEE by Machine' } } }
    });
    
    const dates = [...new Set(data.map(d => d.date))].sort();
    const prodByDate = dates.map(d => data.filter(x => x.date === d).reduce((a,b) => a + b.total_produced, 0));
    
    if (productionChart) productionChart.destroy();
    productionChart = new Chart(document.getElementById('productionChart'), {
        type: 'line',
        data: {
            labels: dates,
            datasets: [{
                label: 'Total Production',
                data: prodByDate,
                borderColor: '#1a237e',
                tension: 0.3,
                fill: true,
                backgroundColor: 'rgba(26,35,126,0.1)'
            }]
        },
        options: { responsive: true, plugins: { title: { display: true, text: 'Production Trend' } } }
    });
}

async function generateSchedule() {
    const res = await fetch('/api/schedule', { method: 'POST' });
    const schedule = await res.json();
    displayGantt(schedule);
}

function displayGantt(schedule) {
    const container = document.getElementById('gantt-chart');
    if (!schedule.length) {
        container.innerHTML = '<p>No schedule generated yet. Click the button above.</p>';
        return;
    }
    
    const jobs = [...new Set(schedule.map(s => s.job_name))];
    const maxEnd = Math.max(...schedule.map(s => s.end));
    
    let html = '';
    jobs.forEach(job => {
        const ops = schedule.filter(s => s.job_name === job);
        html += `<div class="gantt-row">
            <div class="gantt-label">${job}</div>
            <div class="gantt-bar-container">`;
        ops.forEach(op => {
            const left = (op.start / maxEnd) * 100;
            const width = ((op.end - op.start) / maxEnd) * 100;
            html += `<div class="gantt-bar" style="left:${left}%;width:${width}%;background:hsl(${op.machine_id*60},70%,40%)">
                M${op.machine_id}
            </div>`;
        });
        html += `</div></div>`;
    });
    
    container.innerHTML = html;
}

async function sendMessage() {
    const input = document.getElementById('chat-input');
    const msg = input.value.trim();
    if (!msg) return;
    
    const chatBox = document.getElementById('chat-messages');
    chatBox.innerHTML += `<div class="message user">${msg}</div>`;
    input.value = '';
    
    const res = await fetch('/api/chat', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({message: msg})
    });
    const data = await res.json();
    
    chatBox.innerHTML += `<div class="message bot">${data.response}</div>`;
    chatBox.scrollTop = chatBox.scrollHeight;
}

async function uploadFile() {
    const fileInput = document.getElementById('excel-file');
    if (!fileInput.files.length) return;
    
    const formData = new FormData();
    formData.append('file', fileInput.files[0]);
    
    const res = await fetch('/api/import', { method: 'POST', body: formData });
    const data = await res.json();
    document.getElementById('upload-status').textContent = data.message || data.error;
}


loadDashboard();