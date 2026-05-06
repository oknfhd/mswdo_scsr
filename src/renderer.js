import 'bootstrap/dist/css/bootstrap.min.css';
import 'bootstrap/dist/js/bootstrap.bundle.min.js';
import Chart from 'chart.js/auto';
import './css/index.css';


document.addEventListener("DOMContentLoaded", () => {

  // ========================
  // ROOT FOLDER (persistent)
  // ========================
  async function refreshRootFolderLabel() {
    const folderLabel = document.getElementById("currentRootFolder");
    if (!folderLabel) return;
    const savedFolder = await window.api.getRootFolder();
    folderLabel.textContent = savedFolder || "(not set)";
  }

  // ========================
  // COLLAPSE (safe global)
  // ========================
  const toggles = document.querySelectorAll(".collapse-toggle");

  toggles.forEach((toggle) => {
    const targetSelector = toggle.getAttribute("data-target");
    const collapseEl = document.querySelector(targetSelector);
    const arrow = toggle.querySelector(".arrow");

    if (!collapseEl || !arrow) return;

    collapseEl.addEventListener("show.bs.collapse", () => {
      arrow.classList.add("rotate");
    });

    collapseEl.addEventListener("hide.bs.collapse", () => {
      arrow.classList.remove("rotate");
    });
  });


  // ========================
  // INPUTS.HTML PAGE ONLY
  // ========================
  const saveBtn = document.getElementById("saveFileBtn");

	  if (saveBtn) {

    const params = new URLSearchParams(window.location.search);
    const editId = params.get("edit");
    const source = params.get("source");

    if (editId) {
      window.api.getEntryById(editId).then(fillForm);

      const title = document.querySelector("h5.modal-title");
      if (title) title.textContent = source === "unedited" ? "Edit Imported File" : "Edit Entry";
    } else {
      // New entry — autofill control no and today's date
      window.api.getNextControlNo().then(n => {
        document.getElementById("controlNo").value = n;
      });
      const today = new Date().toISOString().split("T")[0];
      document.getElementById("fileCreated").value = today;
    }

	    saveBtn.addEventListener("click", async () => {

	      const referral = getSelectedReferrals().join(", ");

	      const data = {
	        id: editId ? parseInt(editId, 10) : null,
	        source: source,
	        control_no: document.getElementById("controlNo").value,
	        date_created: document.getElementById("fileCreated").value,
	        name: document.getElementById("fileName").value,
	        sex: document.getElementById("fileSex").value,
	        age: document.getElementById("fileAge").value,
	        civil_status: document.getElementById("fileCStatus").value,
	        assistance: document.getElementById("fileAssistance").value,
	        referral
	      };

      const res = await window.api.saveEntry(data);

      if (res.success) {
        window.location.href = "index.html";
      }
    });
  }


  // ========================
  // INDEX.HTML PAGE ONLY
  // ========================

  if (document.getElementById("entries_body")) {
    loadEntries();
  }

  if (document.getElementById("uneditedFilesTable_body")) {
    loadUneditedFiles();
  }

  // ========================
  // INSERT BUTTON GUARD
  // ========================
  const insertLink = document.querySelector('a[href="inputs.html"]');
  if (insertLink) {
    insertLink.addEventListener("click", async (e) => {
      e.preventDefault();

      let rootFolder = await window.api.getRootFolder();
      if (!rootFolder) {
        const shouldSet = confirm("Root folder is not set. Please set it first to save generated files.\n\nSet it now?");
        if (!shouldSet) return;

        const folder = await window.api.pickFolder();
        if (!folder) return;

        rootFolder = await window.api.setRootFolder(folder);
        await refreshRootFolderLabel();
      }

      window.location.href = "inputs.html";
    });
  }


  // ========================
  // ROW CONTEXT MENU
  // ========================
  function updateSortIndicators() {
  document.getElementById("sortControlNo").textContent = "Control#";
  document.getElementById("sortDateCreated").textContent = "Date Created";

  if (currentSort.field === "control_no") {
    document.getElementById("sortControlNo").textContent += currentSort.direction === "asc" ? " ▲" : " ▼";
  }

  if (currentSort.field === "date_created") {
    document.getElementById("sortDateCreated").textContent += currentSort.direction === "asc" ? " ▲" : " ▼";
  }
}

  document.getElementById("sortControlNo")?.addEventListener("click", () => {
  sortEntries("control_no");
});

document.getElementById("sortDateCreated")?.addEventListener("click", () => {
  sortEntries("date_created");
});


  const menu = document.getElementById("rowMenu");

  if (menu) {

    let selectedRow = null; // scoped here, shared by all handlers below

    // Use mousedown instead of click so hiding the menu doesn't swallow
    // the button click event. Only hide if clicking OUTSIDE the menu.
    document.addEventListener("mousedown", (e) => {
      if (!menu.contains(e.target)) {
        menu.classList.add("d-none");
      }
    });

    // Expose showMenu so loadEntries() (defined outside DOMContentLoaded) can call it
    window._showRowMenu = function (x, y, row) {
      selectedRow = row;
      menu.style.left = `${x}px`;
      menu.style.top = `${y}px`;
      menu.classList.remove("d-none");
    };

    document.getElementById("editBtn")?.addEventListener("click", () => {
      menu.classList.add("d-none");
      if (!selectedRow) return;
      window.location.href = `inputs.html?edit=${selectedRow.dataset.id}`;
    });

    document.getElementById("openFileBtn")?.addEventListener("click", async () => {
      menu.classList.add("d-none");
      if (!selectedRow) return;
      const fp = selectedRow.dataset.filepath;
      if (!fp) {
        console.warn("No filepath on this row");
        return;
      }
      await window.api.openFileLocation(fp);
    });

    document.getElementById("deleteBtn")?.addEventListener("click", async () => {
      menu.classList.add("d-none")
      if (!selectedRow) return;

      const id = selectedRow.dataset.id;

      const confirmDelete = confirm("Delete this entry?");
      if (!confirmDelete) return;

      await window.api.deleteEntry(id);

      applyFilters();
      loadUneditedFiles();
    });

  }

  // Add Files button
  document.getElementById("addFileBtn")?.addEventListener("click", async () => {
    const files = await window.api.pickFiles();
    if (!files || !files.length) return;

    for (const filePath of files) {
      await window.api.insertUneditedFile(filePath);
    }

    loadUneditedFiles();
  });

  // Change root folder button
  document.getElementById("setRootFolderBtn")?.addEventListener("click", async () => {
    const folder = await window.api.pickFolder();
    if (!folder) return;

    await window.api.setRootFolder(folder);
    await refreshRootFolderLabel();
  });

  // Restore saved root folder label on load
  refreshRootFolderLabel();

});


// ========================
// HELPERS
// ========================

function formatDate(dateStr) {
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return dateStr;
  return date.toLocaleDateString("en-PH", {
    year: "numeric",
    month: "short",
    day: "numeric"
  });
}

function fillForm(data) {
	  if (!data) return;
	  document.getElementById("controlNo").value = data.control_no || "";
	  document.getElementById("fileCreated").value = data.date_created
	    ? data.date_created.split("T")[0]
	    : "";
	  document.getElementById("fileName").value = data.name || "";
	  document.getElementById("fileSex").value = data.sex || "Female";
	  document.getElementById("fileAge").value = data.age || "";
	  document.getElementById("fileCStatus").value = data.civil_status || "Single";
	  document.getElementById("fileAssistance").value = data.assistance || "Medical";
	  setSelectedReferrals(data.referral || "");
}

function getSelectedReferrals() {
  return Array.from(document.querySelectorAll('input[name="fileReferral"]:checked'))
    .map(el => el.value)
    .filter(v => String(v).trim() !== "");
}

function setSelectedReferrals(referralStr) {
  const selected = new Set(
    String(referralStr || "")
      .split(",")
      .map(s => s.trim())
      .filter(Boolean)
  );

  for (const el of document.querySelectorAll('input[name="fileReferral"]')) {
    el.checked = selected.has(el.value);
  }
}

function formatReferralDisplay(referralStr) {
  if (!referralStr) return "";
  return String(referralStr)
    .split(",")
    .map(s => s.trim())
    .filter(Boolean)
    .map(ref => {
      switch (ref) {
        case "AICS Fund of LGU Tublay":
          return "AICS";
        case "DSWD-CAR and Office of Congressman-YAP":
          return "DSWD";
        case "Provincial Government thru the PSWDO":
          return "PSWDO";
        default:
          return ref;
      }
    })
    .join(", ");
}

// ========================
// ENTRIES PAGINATION (20 per page; disabled during filtering/search)
// ========================
const ENTRIES_PAGE_SIZE = 20;
let entriesAll = [];
let entriesPage = 1;

function setEntriesPaginationVisible(visible) {
  const el = document.getElementById("entriesPagination");
  if (!el) return;
  el.classList.toggle("d-none", !visible);
}

function getEntriesPaginationEls() {
  return {
    info: document.getElementById("entriesPaginationInfo"),
    pages: document.getElementById("entriesPaginationPages")
  };
}

function buildPageList(totalPages, currentPage) {
  const pages = new Set([1, totalPages, currentPage - 2, currentPage - 1, currentPage, currentPage + 1, currentPage + 2]);
  const list = Array.from(pages)
    .filter(p => p >= 1 && p <= totalPages)
    .sort((a, b) => a - b);

  const result = [];
  let prev = null;
  for (const p of list) {
    if (prev != null && p - prev > 1) result.push("…");
    result.push(p);
    prev = p;
  }
  return result;
}

function updateEntriesPaginationControls({ total, totalPages, startIndex, endIndex }) {
  const { info, pages } = getEntriesPaginationEls();
  if (!pages) return;

  if (info) {
    if (!total) info.textContent = "No entries";
    else info.textContent = `Showing ${startIndex + 1}-${endIndex} of ${total}`;
  }

  pages.innerHTML = "";

  const addItem = ({ label, page, disabled = false, active = false, isEllipsis = false }) => {
    const li = document.createElement("li");
    li.className = "page-item";
    if (disabled) li.classList.add("disabled");
    if (active) li.classList.add("active");

    if (isEllipsis) {
      const span = document.createElement("span");
      span.className = "page-link";
      span.textContent = label;
      li.appendChild(span);
      pages.appendChild(li);
      return;
    }

    const a = document.createElement("a");
    a.className = "page-link";
    a.href = "#";
    a.textContent = label;
    a.addEventListener("click", (e) => {
      e.preventDefault();
      if (disabled) return;
      entriesPage = page;
      renderEntriesPage();
    });
    li.appendChild(a);
    pages.appendChild(li);
  };

  if (totalPages <= 1) return;

  addItem({ label: "Prev", page: Math.max(1, entriesPage - 1), disabled: entriesPage === 1 });

  for (const item of buildPageList(totalPages, entriesPage)) {
    if (item === "…") addItem({ label: "…", isEllipsis: true });
    else addItem({ label: String(item), page: item, active: item === entriesPage });
  }

  addItem({ label: "Next", page: Math.min(totalPages, entriesPage + 1), disabled: entriesPage === totalPages });
}

// Sort
let currentSort = {
  field: null,   // "control_no" or "date_created"
  direction: "asc" // "asc" or "desc"
};

function sortEntries(field) {
  if (currentSort.field === field) {
    // toggle direction
    currentSort.direction = currentSort.direction === "asc" ? "desc" : "asc";
  } else {
    currentSort.field = field;
    currentSort.direction = "asc";
  }

  entriesAll.sort((a, b) => {
    let valA = a[field];
    let valB = b[field];

    // Handle dates
    if (field === "date_created") {
      valA = new Date(valA);
      valB = new Date(valB);
    }

    // Handle numbers
    if (field === "control_no") {
      valA = Number(valA);
      valB = Number(valB);
    }

    if (valA < valB) return currentSort.direction === "asc" ? -1 : 1;
    if (valA > valB) return currentSort.direction === "asc" ? 1 : -1;
    return 0;
  });

  entriesPage = 1; // reset to first page after sorting
  renderEntriesPage();
  updateSortIndicators();
}



function renderEntriesTable(entries) {
	  const tbody = document.getElementById("entries_body");
	  if (!tbody) return;
	  tbody.innerHTML = "";

  entries.forEach((entry) => {
    const tr = document.createElement("tr");

    tr.dataset.filepath = entry.filepath || "";
    tr.dataset.id = entry.id;

	    tr.innerHTML = `
	      <th scope="row">${entry.control_no || ""}</th>
	      <td>${formatDate(entry.date_created)}</td>
	      <td>${entry.name || ""}</td>
	      <td>${entry.sex || ""}</td>
	      <td>${entry.age || ""}</td>
	      <td>${entry.civil_status || ""}</td>
	      <td>${entry.assistance || ""}</td>
	      <td>${formatReferralDisplay(entry.referral)}</td>
	    `;

    tr.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      if (window._showRowMenu) {
        window._showRowMenu(e.pageX, e.pageY, tr);
      }
    });

    tbody.appendChild(tr);
  });
}

function renderEntriesPage() {
  const total = entriesAll.length;
  const totalPages = Math.max(1, Math.ceil(total / ENTRIES_PAGE_SIZE));
  entriesPage = Math.min(Math.max(1, entriesPage), totalPages);

  const startIndex = (entriesPage - 1) * ENTRIES_PAGE_SIZE;
  const endIndex = Math.min(total, startIndex + ENTRIES_PAGE_SIZE);
  const pageEntries = entriesAll.slice(startIndex, endIndex);

  renderEntriesTable(pageEntries);
  updateEntriesPaginationControls({ total, totalPages, startIndex, endIndex });
}

function collectEntryFilters() {
  return {
    search: document.getElementById("searchInput")?.value,
    sex: document.getElementById("filterSex")?.value,
    civil_status: document.getElementById("filterCivilStatus")?.value,
    assistance: document.getElementById("filterAssistance")?.value,
    referral: document.getElementById("filterReferral")?.value,
    age_min: document.getElementById("ageMin")?.value,
    age_max: document.getElementById("ageMax")?.value
  };
}

function hasActiveEntryFilters(filters) {
  return Object.values(filters).some(v => String(v ?? "").trim() !== "");
}

async function applyFilters() {
  const filters = collectEntryFilters();

  if (!hasActiveEntryFilters(filters)) {
    setEntriesPaginationVisible(true);
    entriesPage = 1;
    await loadEntries();
    return;
  }

  setEntriesPaginationVisible(false);
  const { info, pages } = getEntriesPaginationEls();
  if (info) info.textContent = "";
  if (pages) pages.innerHTML = "";

  const entries = await window.api.filterEntries(filters);
  renderEntriesTable(entries);
}

function renderEntries(entries) {
  renderEntriesTable(entries);
}

document.querySelectorAll(
  "#searchInput, #filterSex, #filterCivilStatus, #filterAssistance, #filterReferral, #ageMin, #ageMax"
).forEach(el => {
  el.addEventListener("input", applyFilters);
  el.addEventListener("change", applyFilters);
});

function clearFilters() {
  document.querySelectorAll("input, select").forEach(el => el.value = "");
  applyFilters();
}


// ========================
// LOAD ENTRIES TABLE
// ========================
async function loadEntries() {
  const tbody = document.getElementById("entries_body");
  if (!tbody) return;

  if (!window.api?.getEntries) {
    console.error("API not available");
    return;
  }

  entriesAll = await window.api.getEntries();
  setEntriesPaginationVisible(true);
  renderEntriesPage();
}



// ========================
// LOAD UNEDITED FILES TABLE
// ========================
async function loadUneditedFiles() {
  const tbody = document.getElementById("uneditedFilesTable_body");
  if (!tbody) return;

  const files = await window.api.getUneditedFiles();
  tbody.innerHTML = "";

  files.forEach((file) => {
    const tr = document.createElement("tr");
    tr.style.cursor = "pointer";

    tr.innerHTML = `
      <td>${file.name || ""}</td>
      <td>${file.status || "new"}</td>
    `;

    tr.addEventListener("click", () => {
      window.location.href = `inputs.html?edit=${file.id}&source=unedited`;
    });

    tbody.appendChild(tr);
  });
}

// ========================
// CHARTS
// ========================
let sexChart, assistanceChart, civilChart, referralChart, ageChart;

function monthNumberToName(mm) {
  const map = {
    "01": "January",
    "02": "February",
    "03": "March",
    "04": "April",
    "05": "May",
    "06": "June",
    "07": "July",
    "08": "August",
    "09": "September",
    "10": "October",
    "11": "November",
    "12": "December"
  };
  return map[mm] || mm;
}

function setSelectOptions(selectEl, options, { keepValue = true } = {}) {
  if (!selectEl) return;
  const previous = keepValue ? selectEl.value : null;

  selectEl.innerHTML = "";
  options.forEach(({ value, label }) => {
    const opt = document.createElement("option");
    opt.value = value;
    opt.textContent = label;
    selectEl.appendChild(opt);
  });

  if (keepValue && previous && Array.from(selectEl.options).some(o => o.value === previous)) {
    selectEl.value = previous;
  }
}

async function refreshDashboardTimelineOptions({ resetMonth = false } = {}) {
  const yearSelect = document.getElementById("dashboardYear");
  const monthSelect = document.getElementById("dashboardMonth");
  if (!yearSelect || !monthSelect) return;

  const years = await window.api.getDashboardYears();
  setSelectOptions(yearSelect, [
    { value: "all", label: "All" },
    ...years.map(y => ({ value: y, label: y }))
  ]);

  const selectedYear = yearSelect.value || "all";
  const months = await window.api.getDashboardMonths(selectedYear);
  setSelectOptions(monthSelect, [
    { value: "all", label: "All" },
    ...months.map(m => ({ value: m, label: monthNumberToName(m) }))
  ], { keepValue: !resetMonth });

  if (resetMonth) monthSelect.value = "all";
  if (!monthSelect.value) monthSelect.value = "all";
}

async function loadDashboard() {
  const filters = {
    year: document.getElementById("dashboardYear")?.value,
    month: document.getElementById("dashboardMonth")?.value
  };

  const data = await window.api.getDashboardStats(filters);

  updateStats(data);
  renderCharts(data);
}

function updateStats(data) {
  document.getElementById("totalClients").textContent = data.total;

  // SEX
  const sexMap = Object.fromEntries(data.sex.map(s => [s.sex, s.count]));
  document.getElementById("genderDistribution_male").textContent = sexMap["Male"] || 0;
  document.getElementById("genderDistribution_female").textContent = sexMap["Female"] || 0;

  // CIVIL
  const civilMap = Object.fromEntries(data.civil.map(c => [c.civil_status, c.count]));
  document.getElementById("civilStatusDistribution_single").textContent = civilMap["Single"] || 0;
  document.getElementById("civilStatusDistribution_married").textContent = civilMap["Married"] || 0;
  document.getElementById("civilStatusDistribution_widowed").textContent = civilMap["Widowed"] || 0;
  document.getElementById("civilStatusDistribution_separated").textContent = civilMap["Separated"] || 0;
  document.getElementById("civilStatusDistribution_divorced").textContent = civilMap["Divorced"] || 0;
  document.getElementById("civilStatusDistribution_annulled").textContent = civilMap["Annulled"] || 0;

  // ASSISTANCE
  const assistMap = Object.fromEntries(data.assistance.map(a => [a.assistance, a.count]));
  document.getElementById("assistanceStat_medical").textContent = assistMap["Medical"] || 0;
  document.getElementById("assistanceStat_burial").textContent = assistMap["Burial"] || 0;

  // REFERRAL
  const refMap = Object.fromEntries(data.referral.map(r => [r.referral, r.count]));
  document.getElementById("referralStat_aics").textContent = refMap["AICS Fund of LGU Tublay"] || 0;
  document.getElementById("referralStat_dswd").textContent = refMap["DSWD-CAR and Office of Congressman-YAP"] || 0;
  document.getElementById("referralStat_pswdo").textContent = refMap["Provincial Government thru the PSWDO"] || 0;
  document.getElementById("referralStat_lguburial").textContent = refMap["LGU-Burial"] || 0;
  document.getElementById("referralStat_other").textContent = refMap["Other Agencies"] || 0;

  // AGE
  document.getElementById("ageDistribution_youth").textContent = data.age.youth || 0;
  document.getElementById("ageDistribution_adult").textContent = data.age.adult || 0;
  document.getElementById("ageDistribution_senior").textContent = data.age.senior || 0;
}

function renderCharts(data) {

  // Destroy old charts (VERY IMPORTANT)
  sexChart?.destroy();
  assistanceChart?.destroy();
  civilChart?.destroy();
  referralChart?.destroy();
  ageChart?.destroy();

  // SEX
  sexChart = new Chart(document.getElementById("sexChart"), {
    type: "pie",
    data: {
      labels: data.sex.map(s => s.sex),
      datasets: [{
        data: data.sex.map(s => s.count)
      }]
    }
  });

  // ASSISTANCE
  assistanceChart = new Chart(document.getElementById("assistanceChart"), {
    type: "bar",
    data: {
      labels: data.assistance.map(a => a.assistance),
      datasets: [{
        data: data.assistance.map(a => a.count)
      }]
    },
    options: {
      plugins: {
        legend: {
          display: false
        }
      }
    }
  });

  // CIVIL
  civilChart = new Chart(document.getElementById("civilChart"), {
    type: "bar",
    data: {
      labels: data.civil.map(c => c.civil_status),
      datasets: [{
        data: data.civil.map(c => c.count)
      }]
    },
    options: {
      plugins: {
        legend: {
          display: false
        }
      }
    }
  });

  // REFERRAL

  function formatReferralLabel(ref) {
  switch (ref) {
    case "AICS Fund of LGU Tublay":
      return "AICS";
    case "DSWD-CAR and Office of Congressman-YAP":
      return "DSWD-CAR";
    case "Provincial Government thru the PSWDO":
      return "PSWDO";
    default:
      return ref;
  }
}

referralChart = new Chart(document.getElementById("referralChart"), {
  type: "bar",
  data: {
    labels: data.referral.map(r => formatReferralLabel(r.referral)),
    datasets: [{
      data: data.referral.map(r => r.count)
    }],
  },
  options: {
    plugins: {
      legend: {
        display: false
      }
    }
  }
});


  // AGE
  ageChart = new Chart(document.getElementById("ageChart"), {
    type: "doughnut",
    data: {
      labels: ["Youth", "Adult", "Senior"],
      datasets: [{
        data: [
          data.age.youth || 0,
          data.age.adult || 0,
          data.age.senior || 0
        ]
      }]
    }
  });
}

if (document.getElementById("sexChart")) {
  const yearSelect = document.getElementById("dashboardYear");
  const monthSelect = document.getElementById("dashboardMonth");

  yearSelect?.addEventListener("change", async () => {
    await refreshDashboardTimelineOptions({ resetMonth: true });
    loadDashboard();
  });

  monthSelect?.addEventListener("change", loadDashboard);

  refreshDashboardTimelineOptions().then(loadDashboard);
}
