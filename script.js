const SUPABASE_URL = "";
const SUPABASE_PUBLISHABLE_KEY = "";
const TRACKING_YEAR = 2027;
const SESSION_STORAGE_KEY = "my-year-tracker-session";
const LOCAL_ENTRIES_STORAGE_KEY = "my-year-practice-logs";
const activityNames = {
  ballet: "ballet practice",
  coding: "coding",
};

const trackerStatus = document.querySelector("#tracker-status");
const setupNote = document.querySelector("#tracker-setup-note");
const authPanel = document.querySelector("#tracker-auth");
const authForm = document.querySelector("#auth-form");
const logForm = document.querySelector("#log-form");
const signOutButton = document.querySelector("#sign-out-button");
const isSupabaseConfigured = SUPABASE_URL.startsWith("https://")
  && SUPABASE_PUBLISHABLE_KEY.length > 10;
let trackerEntries = [];
let trackerSignedIn = !isSupabaseConfigured;

document.querySelectorAll(".tracker-year").forEach((element) => {
  element.textContent = TRACKING_YEAR;
});

function setTrackerStatus(message, isError = false) {
  trackerStatus.textContent = message;
  trackerStatus.dataset.error = isError ? "true" : "false";
}

function apiErrorMessage(data, fallback) {
  return data.msg || data.message || data.error_description || data.error || fallback;
}

async function readResponse(response) {
  const text = await response.text();
  let data = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }
  if (!response.ok) {
    const error = new Error(apiErrorMessage(data, `Request failed (${response.status}).`));
    error.status = response.status;
    throw error;
  }
  return data;
}

function readSession() {
  const saved = localStorage.getItem(SESSION_STORAGE_KEY);
  if (!saved) return null;
  try {
    return JSON.parse(saved);
  } catch (error) {
    if (error instanceof SyntaxError) {
      clearSession();
      return null;
    }
    throw error;
  }
}

function storeSession(data, existingUser = null) {
  const nextSession = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: data.expires_at
      ? Number(data.expires_at) * 1000
      : Date.now() + (Number(data.expires_in) || 3600) * 1000,
    user: data.user || existingUser,
  };
  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(nextSession));
  return nextSession;
}

function clearSession() {
  localStorage.removeItem(SESSION_STORAGE_KEY);
}

async function authRequest(path, body, accessToken = "") {
  const response = await fetch(`${SUPABASE_URL}/auth/v1/${path}`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      "Content-Type": "application/json",
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return readResponse(response);
}

async function getValidSession(forceRefresh = false) {
  const currentSession = readSession();
  if (!currentSession) return null;
  if (!forceRefresh && currentSession.expiresAt > Date.now() + 60_000) {
    return currentSession;
  }

  try {
    const refreshed = await authRequest("token?grant_type=refresh_token", {
      refresh_token: currentSession.refreshToken,
    });
    return storeSession(refreshed, currentSession.user);
  } catch (error) {
    if (error.status === 400 || error.status === 401) {
      clearSession();
      throw new Error("Your session expired. Please sign in again.");
    }
    throw error;
  }
}

async function restRequest(path, options = {}, canRetry = true) {
  const currentSession = await getValidSession();
  if (!currentSession) throw new Error("Please sign in to use the tracker.");

  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${currentSession.accessToken}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });

  if (response.status === 401 && canRetry) {
    await getValidSession(true);
    return restRequest(path, options, false);
  }
  return readResponse(response);
}

function dateToIso(date) {
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

function hoursLabel(hours) {
  const value = Number(hours);
  return `${Number.isInteger(value) ? value : value.toFixed(2).replace(/0+$/, "").replace(/\.$/, "")} ${value === 1 ? "hour" : "hours"}`;
}

function heatLevel(hours) {
  if (hours <= 0) return 0;
  if (hours < 0.5) return 1;
  if (hours < 1) return 2;
  if (hours < 2) return 3;
  return 4;
}

function renderHeatmap(activity, entries) {
  const card = document.querySelector(`.tracker-card[data-activity="${activity}"]`);
  const grid = card.querySelector(".heatmap-grid");
  const months = card.querySelector(".heatmap-months");
  const entriesByDate = new Map(
    entries
      .filter((entry) => entry.activity === activity)
      .map((entry) => [entry.entry_date, Number(entry.hours)]),
  );
  const dayMilliseconds = 24 * 60 * 60 * 1000;
  const firstDay = Date.UTC(TRACKING_YEAR, 0, 1);
  const gridStart = firstDay - new Date(firstDay).getUTCDay() * dayMilliseconds;
  const weekCount = Math.ceil(
    (Date.UTC(TRACKING_YEAR + 1, 0, 1) - gridStart) / dayMilliseconds / 7,
  );

  grid.replaceChildren();
  months.replaceChildren();
  grid.style.gridTemplateColumns = `repeat(${weekCount}, 12px)`;
  months.style.gridTemplateColumns = `repeat(${weekCount}, 12px)`;

  for (let month = 0; month < 12; month += 1) {
    const monthStart = Date.UTC(TRACKING_YEAR, month, 1);
    const week = Math.floor((monthStart - gridStart) / dayMilliseconds / 7) + 1;
    const label = document.createElement("span");
    label.textContent = new Date(monthStart).toLocaleString("en", { month: "short", timeZone: "UTC" });
    label.style.gridColumn = String(week);
    months.append(label);
  }

  for (let index = 0; index < weekCount * 7; index += 1) {
    const date = new Date(gridStart + index * dayMilliseconds);
    if (date.getUTCFullYear() !== TRACKING_YEAR) {
      const empty = document.createElement("span");
      empty.className = "heatmap-empty";
      empty.setAttribute("aria-hidden", "true");
      grid.append(empty);
      continue;
    }

    const isoDate = dateToIso(date);
    const hours = entriesByDate.get(isoDate) || 0;
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "heatmap-cell";
    cell.dataset.level = heatLevel(hours);
    cell.dataset.activity = activity;
    cell.dataset.date = isoDate;
    cell.title = `${date.toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" })}: ${hoursLabel(hours)} ${activityNames[activity]}`;
    if (!trackerSignedIn) {
      cell.disabled = true;
      cell.title += isSupabaseConfigured ? "; sign in to edit" : "; connect cloud sync to edit";
    }
    cell.setAttribute("aria-label", cell.title);
    cell.addEventListener("click", () => {
      document.querySelector("#log-date").value = isoDate;
      document.querySelector("#log-activity").value = activity;
      document.querySelector("#log-hours").value = hours || "";
      document.querySelector("#log-date").focus();
    });
    grid.append(cell);
  }

  const activeEntries = entries.filter((entry) => (
    entry.activity === activity
      && entry.entry_date.startsWith(`${TRACKING_YEAR}-`)
      && Number(entry.hours) > 0
  ));
  const totalHours = activeEntries.reduce((total, entry) => total + Number(entry.hours), 0);
  card.querySelector("[data-total-hours]").textContent = `${totalHours.toFixed(2).replace(/\.?0+$/, "")} h`;
  card.querySelector("[data-active-days]").textContent = activeEntries.length;
}

function readLocalEntries() {
  const saved = localStorage.getItem(LOCAL_ENTRIES_STORAGE_KEY);
  if (!saved) return [];
  const entries = JSON.parse(saved);
  if (!Array.isArray(entries)) throw new Error("Saved tracker data is not in the expected format.");
  return entries.filter((entry) => (
    entry
      && entry.entry_date?.startsWith(`${TRACKING_YEAR}-`)
      && ["ballet", "coding"].includes(entry.activity)
      && Number.isFinite(Number(entry.hours))
      && Number(entry.hours) > 0
      && Number(entry.hours) <= 24
  ));
}

async function loadEntries() {
  const params = new URLSearchParams({ select: "entry_date,activity,hours" });
  const entries = await restRequest(`practice_logs?${params}`);
  trackerEntries = entries.filter((entry) => entry.entry_date.startsWith(`${TRACKING_YEAR}-`));
  renderHeatmap("ballet", trackerEntries);
  renderHeatmap("coding", trackerEntries);
}

function setSignedIn(isSignedIn) {
  trackerSignedIn = isSignedIn;
  const authTitle = authPanel.querySelector("h3");
  const authDescription = authPanel.querySelector("p:not(.eyebrow)");
  authTitle.textContent = isSignedIn ? "Tracker synced" : "Sign in to your tracker";
  authDescription.textContent = isSignedIn
    ? "Your data is private to your account and syncs across devices."
    : "Your practice data is private to your account.";
  authForm.hidden = isSignedIn;
  signOutButton.hidden = !isSignedIn;
  logForm.hidden = !isSignedIn;
  renderHeatmap("ballet", trackerEntries);
  renderHeatmap("coding", trackerEntries);
}

document.querySelectorAll(".month").forEach((month) => {
  month.addEventListener("click", () => {
    document.querySelector(".month.active")?.classList.remove("active");
    month.classList.add("active");
  });
});

document.querySelectorAll(".nav-item").forEach((item) => {
  item.addEventListener("click", (event) => {
    event.preventDefault();
    document.querySelector(".nav-item.active")?.classList.remove("active");
    item.classList.add("active");
  });
});

const saveButton = document.querySelector(".reflection-card .save-button");
const reflection = document.querySelector(".reflection-card textarea");

saveButton.addEventListener("click", () => {
  const originalText = saveButton.textContent;
  saveButton.textContent = reflection.value.trim() ? "Saved ✓" : "Write something first";
  setTimeout(() => {
    saveButton.textContent = originalText;
  }, 1800);
});

if (!isSupabaseConfigured) {
  setupNote.hidden = false;
  authPanel.hidden = true;
  const today = new Date();
  document.querySelector("#log-date").value = today.getFullYear() === TRACKING_YEAR
    ? dateToIso(new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())))
    : `${TRACKING_YEAR}-01-01`;
  try {
    trackerEntries = readLocalEntries();
    renderHeatmap("ballet", trackerEntries);
    renderHeatmap("coding", trackerEntries);
    setTrackerStatus("Ready to log. Entries are saved in this browser only.");
  } catch (error) {
    setTrackerStatus(`Could not read saved tracker data: ${error.message}`, true);
  }

  logForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const activity = document.querySelector("#log-activity").value;
    const date = document.querySelector("#log-date").value;
    const hours = Number(document.querySelector("#log-hours").value);
    if (!date.startsWith(`${TRACKING_YEAR}-`) || !Number.isFinite(hours) || hours < 0 || hours > 24) {
      setTrackerStatus(`Enter a date in ${TRACKING_YEAR} and a total from 0 to 24 hours.`, true);
      return;
    }
    if (Math.abs(hours * 4 - Math.round(hours * 4)) > 0.0001) {
      setTrackerStatus("Enter hours in 15-minute increments (for example, 1.25).", true);
      return;
    }

    try {
      const updatedEntries = trackerEntries.filter(
        (entry) => entry.entry_date !== date || entry.activity !== activity,
      );
      if (hours > 0) updatedEntries.push({ entry_date: date, activity, hours });
      localStorage.setItem(LOCAL_ENTRIES_STORAGE_KEY, JSON.stringify(updatedEntries));
      trackerEntries = updatedEntries;
      renderHeatmap("ballet", trackerEntries);
      renderHeatmap("coding", trackerEntries);
      setTrackerStatus(hours === 0
        ? `Cleared ${activityNames[activity]} for ${date}. Saved in this browser only.`
        : `${hoursLabel(hours)} of ${activityNames[activity]} saved for ${date}. The calendar is updated.`);
      document.querySelector("#log-hours").value = "";
    } catch (error) {
      setTrackerStatus(`Could not save your hours: ${error.message}`, true);
    }
  });
} else {
  authPanel.hidden = false;
  setupNote.hidden = true;

  const today = new Date();
  const defaultDate = today.getFullYear() === TRACKING_YEAR
    ? dateToIso(new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())))
    : `${TRACKING_YEAR}-01-01`;
  document.querySelector("#log-date").value = defaultDate;

  authForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const mode = event.submitter?.dataset.authMode || "login";
    const email = document.querySelector("#auth-email").value.trim();
    const password = document.querySelector("#auth-password").value;
    setTrackerStatus(mode === "signup" ? "Creating your account…" : "Signing in…");

    try {
      const result = mode === "signup"
        ? await authRequest("signup", { email, password })
        : await authRequest("token?grant_type=password", { email, password });

      if (!result.access_token) {
        setTrackerStatus("Check your email to confirm your account, then sign in here.");
        return;
      }

      storeSession(result);
      setSignedIn(true);
      await loadEntries();
      setTrackerStatus("Signed in. Your tracker is ready.");
    } catch (error) {
      setTrackerStatus(error.message, true);
    }
  });

  signOutButton.addEventListener("click", async () => {
    let message = "You are signed out.";
    let isError = false;
    try {
      const currentSession = await getValidSession();
      if (currentSession) {
        await authRequest("logout", null, currentSession.accessToken);
      }
    } catch (error) {
      message = `Signed out on this device, but server sign-out failed: ${error.message}`;
      isError = true;
    } finally {
      clearSession();
      setSignedIn(false);
      setTrackerStatus(message, isError);
    }
  });

  logForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const activity = document.querySelector("#log-activity").value;
    const date = document.querySelector("#log-date").value;
    const hours = Number(document.querySelector("#log-hours").value);
    if (!date.startsWith(`${TRACKING_YEAR}-`) || !Number.isFinite(hours) || hours < 0 || hours > 24) {
      setTrackerStatus(`Enter a date in ${TRACKING_YEAR} and a total from 0 to 24 hours.`, true);
      return;
    }
    if (Math.abs(hours * 4 - Math.round(hours * 4)) > 0.0001) {
      setTrackerStatus("Enter hours in 15-minute increments (for example, 1.25).", true);
      return;
    }

    try {
      const currentSession = await getValidSession();
      if (!currentSession?.user?.id) {
        setSignedIn(false);
        setTrackerStatus("Please sign in again to save your hours.", true);
        return;
      }

      setTrackerStatus("Saving your daily total…");
      const filters = new URLSearchParams({
        user_id: `eq.${currentSession.user.id}`,
        entry_date: `eq.${date}`,
        activity: `eq.${activity}`,
      });

      if (hours === 0) {
        await restRequest(`practice_logs?${filters}`, {
          method: "DELETE",
          headers: { Prefer: "return=minimal" },
        });
      } else {
        const conflict = new URLSearchParams({ on_conflict: "user_id,entry_date,activity" });
        await restRequest(`practice_logs?${conflict}`, {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: JSON.stringify({
            user_id: currentSession.user.id,
            entry_date: date,
            activity,
            hours,
          }),
        });
      }
      await loadEntries();
      setTrackerStatus(hours === 0 ? "Daily total cleared." : `${hoursLabel(hours)} of ${activityNames[activity]} saved.`);
    } catch (error) {
      setTrackerStatus(error.message, true);
    }
  });

  (async () => {
    try {
      const currentSession = await getValidSession();
      if (currentSession) {
        setSignedIn(true);
        await loadEntries();
        setTrackerStatus("Your tracker is up to date.");
      } else {
        setSignedIn(false);
        setTrackerStatus("Sign in or create an account to start tracking.");
      }
    } catch (error) {
      setSignedIn(false);
      if (readSession()) setSignedIn(true);
      setTrackerStatus(error.message, true);
    }
  })();
}
