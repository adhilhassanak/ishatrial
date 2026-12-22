const views = [...document.querySelectorAll(".view")];
const authMessage = document.querySelector("#auth-message");
const dashboardMessage = document.querySelector("#dashboard-message");
const dashboardContent = document.querySelector("#dashboard-content");
let currentUser = null;

function showView(name) {
  views.forEach((view) => view.classList.toggle("active", view.id === `${name}-view`));
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function setMessage(element, message, isError = false) {
  element.textContent = message;
  element.classList.toggle("error", isError);
}

async function request(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) }
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

function switchAuth(mode) {
  const registering = mode === "register";
  document.querySelector("#register-panel").classList.toggle("hidden", !registering);
  document.querySelector("#login-panel").classList.toggle("hidden", registering);
  document.querySelector("#auth-heading").innerHTML = registering
    ? "Ideas don't<br>build <span>themselves.</span>"
    : "Welcome<br><span>back.</span>";
  document.querySelectorAll(".auth-tab").forEach((tab) => {
    const selected = tab.dataset.auth === mode;
    tab.classList.toggle("selected", selected);
    tab.setAttribute("aria-selected", String(selected));
  });
  setMessage(authMessage, "");
}

function participantDashboard(user) {
  document.querySelector("#dashboard-title").textContent = `Welcome, ${user.name.split(" ")[0]}.`;
  document.querySelector("#dashboard-subtitle").textContent = "Your registration is approved. The build starts here.";
  dashboardContent.innerHTML = `
    <div class="stats-grid">
      <div class="stat-card"><span>Registration status</span><strong>Approved</strong></div>
      <div class="stat-card"><span>Your team</span><strong>${escapeHtml(user.teamName)}</strong></div>
      <div class="stat-card"><span>You're here to</span><strong>Build</strong></div>
    </div>
    <h2 class="section-heading">Your starting point</h2>
    <div class="participant-summary">
      <div class="content-card"><span class="summary-label">Project idea</span><p>${escapeHtml(user.projectIdea)}</p></div>
      <div class="content-card"><span class="summary-label">Account</span><p>${escapeHtml(user.email)}</p><p>Keep shaping your idea with your team. Event updates will be shared by the organizers.</p></div>
    </div>`;
}

function renderAdminDashboard() {
  document.querySelector("#dashboard-title").textContent = "Admin review.";
  document.querySelector("#dashboard-subtitle").textContent = "Review registrations and manage participant access.";
  dashboardContent.innerHTML = `
    <div class="content-card admin-overview">
      <div>
        <span class="summary-label">ADMIN ACCESS</span>
        <h2>Your dashboard is ready.</h2>
        <p>Your admin session is active. Participant records are only loaded when you request them.</p>
      </div>
      <button class="button button-primary" type="button" data-load-participants>Load registrations <span aria-hidden="true">↗</span></button>
    </div>
    <div id="admin-results"></div>`;
}

async function loadAdminParticipants() {
  const results = document.querySelector("#admin-results");
  results.innerHTML = `<div class="empty-state">Loading participant registrations…</div>`;
  let participants;
  try {
    ({ participants } = await request("/api/admin/participants"));
  } catch (error) {
    results.innerHTML = `
      <div class="content-card admin-storage-error">
        <h2>Participant list unavailable</h2>
        <p>Admin sign-in succeeded, but participant records could not be loaded.</p>
        <p>${escapeHtml(error.message)}</p>
      </div>`;
    throw error;
  }
  const pending = participants.filter((person) => person.status === "pending").length;
  const approved = participants.filter((person) => person.status === "approved").length;
  const rejected = participants.filter((person) => person.status === "rejected").length;
  const sorted = [...participants].sort((a, b) => {
    const order = { pending: 0, approved: 1, rejected: 2 };
    return order[a.status] - order[b.status] || a.createdAt.localeCompare(b.createdAt);
  });
  results.innerHTML = `
    <div class="stats-grid">
      <div class="stat-card"><span>Awaiting review</span><strong>${pending}</strong></div>
      <div class="stat-card"><span>Approved</span><strong>${approved}</strong></div>
      <div class="stat-card"><span>Not approved</span><strong>${rejected}</strong></div>
    </div>
    <h2 class="section-heading">Participant registrations <span class="status-pill">${participants.length} total</span></h2>
    <div class="admin-list">${sorted.length ? sorted.map(participantCard).join("") : '<div class="empty-state">No registrations yet. New participants will appear here.</div>'}</div>`;
}

function participantCard(person) {
  const date = new Date(person.createdAt).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  const actions = person.status === "pending"
    ? `<button class="small-button approve" data-approval="approved" data-id="${person.id}">Approve access</button><button class="small-button" data-approval="rejected" data-id="${person.id}">Decline</button>`
    : person.status === "approved"
      ? `<button class="small-button" data-approval="pending" data-id="${person.id}">Revoke access</button>`
      : `<button class="small-button" data-approval="approved" data-id="${person.id}">Approve</button>`;
  return `<article class="participant-card">
    <div>
      <div class="participant-topline"><h3>${escapeHtml(person.name)}</h3><span class="status-pill ${person.status}">${person.status}</span></div>
      <p class="participant-meta">${escapeHtml(person.email)} &nbsp;·&nbsp; Team: ${escapeHtml(person.teamName)} &nbsp;·&nbsp; Applied ${date}</p>
      <p class="participant-idea">${escapeHtml(person.projectIdea)}</p>
    </div>
    <div class="participant-actions">${actions}</div>
  </article>`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

async function openDashboard(user) {
  currentUser = user;
  showView("dashboard");
  setMessage(dashboardMessage, "");
  try {
    if (user.role === "admin") renderAdminDashboard();
    else {
      const result = await request("/api/dashboard");
      participantDashboard(result.user);
    }
  } catch (error) {
    setMessage(dashboardMessage, error.message, true);
  }
}

document.querySelectorAll("[data-view]").forEach((button) => {
  button.addEventListener("click", () => {
    const view = button.dataset.view;
    if (view === "home") showView("home");
    else {
      showView("auth");
      switchAuth(view === "login" ? "login" : "register");
    }
  });
});

document.querySelectorAll("[data-auth]").forEach((button) => {
  button.addEventListener("click", () => switchAuth(button.dataset.auth));
});

document.querySelector("#register-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  setMessage(authMessage, "Sending your registration…");
  try {
    const formData = new FormData(form);
    const body = Object.fromEntries(formData.entries());
    const result = await request("/api/register", { method: "POST", body: JSON.stringify(body) });
    form.reset();
    switchAuth("login");
    document.querySelector("#login-email").value = body.email;
    setMessage(authMessage, result.message);
  } catch (error) {
    setMessage(authMessage, error.message, true);
  } finally {
    submitButton.disabled = false;
  }
});

document.querySelector("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  setMessage(authMessage, "Signing you in…");
  try {
    const formData = new FormData(form);
    const result = await request("/api/login", { method: "POST", body: JSON.stringify(Object.fromEntries(formData.entries())) });
    form.reset();
    await openDashboard(result.user);
  } catch (error) {
    setMessage(authMessage, error.message, true);
  } finally {
    submitButton.disabled = false;
  }
});

document.querySelector("#logout-button").addEventListener("click", async () => {
  try {
    await request("/api/logout", { method: "POST", body: "{}" });
    currentUser = null;
    showView("home");
  } catch (error) {
    setMessage(dashboardMessage, error.message, true);
  }
});

dashboardContent.addEventListener("click", async (event) => {
  const loadButton = event.target.closest("[data-load-participants]");
  if (loadButton) {
    loadButton.disabled = true;
    setMessage(dashboardMessage, "");
    try {
      await loadAdminParticipants();
    } catch (error) {
      setMessage(dashboardMessage, error.message, true);
    } finally {
      loadButton.disabled = false;
    }
    return;
  }

  const button = event.target.closest("[data-approval]");
  if (!button) return;
  button.disabled = true;
  setMessage(dashboardMessage, "");
  try {
    await request(`/api/admin/participants/${button.dataset.id}/approval`, {
      method: "PATCH",
      body: JSON.stringify({ status: button.dataset.approval })
    });
    await loadAdminParticipants();
    setMessage(dashboardMessage, "Registration status updated.");
  } catch (error) {
    setMessage(dashboardMessage, error.message, true);
    button.disabled = false;
  }
});

async function restoreSession() {
  try {
    const { user } = await request("/api/session");
    if (user) await openDashboard(user);
  } catch (error) {
    console.error("Could not restore session:", error);
  }
}

restoreSession();
