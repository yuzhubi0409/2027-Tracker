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
    const targetId = item.getAttribute("href");
    if (targetId && targetId !== "#") {
      document.querySelector(targetId)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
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

const BOOKS_STORAGE_KEY = "my-year-reading-library";
const starterBooks = [
  {
    id: "computer-architecture",
    title: "Computer Architecture: A Quantitative Approach",
    author: "John L. Hennessy & David A. Patterson",
    description: "Computer architecture, processor design, and turning abstract ideas into engineering decisions. You noted that Jensen said this book had a major personal impact.",
    totalPages: 0,
    currentPage: 0,
    coverStyle: 0,
  },
  {
    id: "innovators-dilemma",
    title: "The Innovator's Dilemma",
    author: "Clayton M. Christensen",
    description: "Why successful companies can miss disruptive technologies, and how industries evolve. You noted Jensen especially liked its explanation of technological disruption.",
    totalPages: 0,
    currentPage: 0,
    coverStyle: 1,
  },
  {
    id: "positioning",
    title: "Positioning: The Battle for Your Mind",
    author: "Al Ries & Jack Trout",
    description: "Customer perception, differentiation, and how to position a company in its market. You noted Jensen described it as strategy, not merely marketing.",
    totalPages: 0,
    currentPage: 0,
    coverStyle: 2,
  },
  {
    id: "crossing-the-chasm",
    title: "Crossing the Chasm",
    author: "Geoffrey Moore",
    description: "How technology companies move from early adopters to mainstream markets.",
    totalPages: 0,
    currentPage: 0,
    coverStyle: 3,
  },
  {
    id: "zero-to-one",
    title: "Zero to One",
    author: "Peter Thiel",
    description: "Building genuinely new businesses and creating new markets.",
    totalPages: 0,
    currentPage: 0,
    coverStyle: 4,
  },
  {
    id: "sapiens",
    title: "Sapiens",
    author: "Yuval Noah Harari",
    description: "A broad look at human history, civilisation, and how societies develop.",
    totalPages: 0,
    currentPage: 0,
    coverStyle: 5,
  },
  {
    id: "high-output-management",
    title: "High Output Management",
    author: "Andrew Grove",
    description: "Management, organisational effectiveness, and building productive teams.",
    totalPages: 0,
    currentPage: 0,
    coverStyle: 6,
  },
];

const libraryStatus = document.querySelector("#library-status");
const bookForm = document.querySelector("#book-form");
const bookGrid = document.querySelector("#book-library");
const bookFormTitle = document.querySelector("#book-form-title");
const bookIdInput = document.querySelector("#book-id");
const bookTitleInput = document.querySelector("#book-title");
const bookAuthorInput = document.querySelector("#book-author");
const bookTotalPagesInput = document.querySelector("#book-total-pages");
const bookCurrentPageInput = document.querySelector("#book-current-page");
const bookCoverInput = document.querySelector("#book-cover");
const bookSaveButton = bookForm.querySelector(".book-save-button");
const cancelBookEditButton = document.querySelector("#cancel-book-edit");
const libraryReadingCount = document.querySelector("#library-reading-count");
let books = [];

function setLibraryStatus(message, isError = false) {
  libraryStatus.textContent = message;
  libraryStatus.dataset.error = isError ? "true" : "false";
}

function persistBooks(nextBooks) {
  localStorage.setItem(BOOKS_STORAGE_KEY, JSON.stringify(nextBooks));
  books = nextBooks;
  renderBooks();
}

function readBooks() {
  const saved = localStorage.getItem(BOOKS_STORAGE_KEY);
  if (!saved) {
    localStorage.setItem(BOOKS_STORAGE_KEY, JSON.stringify(starterBooks));
    return starterBooks.map((book) => ({ ...book }));
  }
  const parsed = JSON.parse(saved);
  if (!Array.isArray(parsed)) throw new Error("Saved library data is not in the expected format.");
  return parsed.filter((book) => (
    book
      && typeof book.id === "string"
      && typeof book.title === "string"
      && typeof book.author === "string"
      && Number.isFinite(Number(book.currentPage))
      && Number.isFinite(Number(book.totalPages))
  ));
}

function makeBookElement(book) {
  const card = document.createElement("article");
  card.className = "book-card";

  const cover = document.createElement("div");
  cover.className = "book-cover";
  cover.dataset.coverStyle = String(Number(book.coverStyle) || 0);
  cover.setAttribute("role", "img");
  cover.setAttribute("aria-label", `Cover for ${book.title}`);

  if (book.coverData) {
    const image = document.createElement("img");
    image.className = "book-cover-photo";
    image.src = book.coverData;
    image.alt = "";
    cover.append(image);
  }

  const coverCopy = document.createElement("div");
  coverCopy.className = "book-cover-copy";
  const coverKicker = document.createElement("p");
  coverKicker.className = "book-cover-kicker";
  coverKicker.textContent = "On the reading list";
  const coverTitle = document.createElement("p");
  coverTitle.className = "book-cover-title";
  coverTitle.textContent = book.title;
  const coverAuthor = document.createElement("p");
  coverAuthor.className = "book-cover-author";
  coverAuthor.textContent = book.author;
  coverCopy.append(coverKicker, coverTitle, coverAuthor);
  cover.append(coverCopy);

  const content = document.createElement("div");
  content.className = "book-card-content";
  const title = document.createElement("h3");
  title.className = "book-card-title";
  title.textContent = book.title;
  const author = document.createElement("p");
  author.className = "book-card-author";
  author.textContent = book.author;
  const description = document.createElement("p");
  description.className = "book-card-description";
  description.textContent = book.description || "A book on your reading list.";

  const progressHeading = document.createElement("div");
  progressHeading.className = "book-progress-heading";
  const percentage = document.createElement("strong");
  const pageSummary = document.createElement("span");
  const progressTrack = document.createElement("div");
  progressTrack.className = "book-progress-track";
  progressTrack.setAttribute("role", "progressbar");
  progressTrack.setAttribute("aria-label", `Reading progress for ${book.title}`);
  const progressFill = document.createElement("div");
  progressFill.className = "book-progress-fill";
  const hasPageCount = Number(book.totalPages) > 0;
  const progress = hasPageCount
    ? Math.min(100, Math.round((Number(book.currentPage) / Number(book.totalPages)) * 100))
    : 0;
  percentage.textContent = hasPageCount ? `${progress}%` : "—";
  pageSummary.textContent = hasPageCount
    ? `Page ${book.currentPage} of ${book.totalPages}`
    : "Set your edition's page count";
  progressFill.style.width = `${progress}%`;
  progressTrack.setAttribute("aria-valuemin", "0");
  progressTrack.setAttribute("aria-valuemax", "100");
  progressTrack.setAttribute("aria-valuenow", String(progress));
  progressTrack.append(progressFill);
  progressHeading.append(percentage, pageSummary);

  const actions = document.createElement("div");
  actions.className = "book-card-actions";
  const editButton = document.createElement("button");
  editButton.type = "button";
  editButton.dataset.action = "edit";
  editButton.dataset.bookId = book.id;
  editButton.textContent = hasPageCount ? "Update progress" : "Set page count";
  editButton.setAttribute("aria-label", `${hasPageCount ? "Update progress for" : "Set page count for"} ${book.title}`);
  const removeButton = document.createElement("button");
  removeButton.type = "button";
  removeButton.dataset.action = "remove";
  removeButton.dataset.bookId = book.id;
  removeButton.textContent = "Remove";
  removeButton.setAttribute("aria-label", `Remove ${book.title} from your library`);
  actions.append(editButton, removeButton);

  content.append(title, author, description, progressHeading, progressTrack, actions);
  card.append(cover, content);
  return card;
}

function renderBooks() {
  bookGrid.replaceChildren(...books.map(makeBookElement));
  libraryReadingCount.textContent = books.filter((book) => (
    Number(book.totalPages) > 0 && Number(book.currentPage) < Number(book.totalPages)
  )).length;
}

function resetBookForm() {
  bookForm.reset();
  bookIdInput.value = "";
  bookCurrentPageInput.value = "0";
  bookFormTitle.textContent = "Add a book";
  bookSaveButton.textContent = "Add to library";
  cancelBookEditButton.hidden = true;
}

function startEditingBook(book) {
  bookIdInput.value = book.id;
  bookTitleInput.value = book.title;
  bookAuthorInput.value = book.author;
  bookTotalPagesInput.value = book.totalPages || "";
  bookCurrentPageInput.value = book.currentPage || "0";
  bookCoverInput.value = "";
  bookFormTitle.textContent = "Update your book";
  bookSaveButton.textContent = "Save book";
  cancelBookEditButton.hidden = false;
  bookForm.scrollIntoView({ behavior: "smooth", block: "center" });
  bookTitleInput.focus();
}

async function cropBookCover(file) {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image file for the cover.");
  if (file.size > 12 * 1024 * 1024) throw new Error("Choose a cover image smaller than 12 MB.");

  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
    const targetRatio = 4 / 5;
    const sourceRatio = bitmap.width / bitmap.height;
    let sourceX = 0;
    let sourceY = 0;
    let sourceWidth = bitmap.width;
    let sourceHeight = bitmap.height;
    if (sourceRatio > targetRatio) {
      sourceWidth = bitmap.height * targetRatio;
      sourceX = (bitmap.width - sourceWidth) / 2;
    } else {
      sourceHeight = bitmap.width / targetRatio;
      sourceY = (bitmap.height - sourceHeight) / 2;
    }

    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 600;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Your browser could not prepare the cover image.");
    context.drawImage(bitmap, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.84);
  } finally {
    bitmap?.close();
  }
}

bookForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const title = bookTitleInput.value.trim();
  const author = bookAuthorInput.value.trim();
  const totalPages = Number(bookTotalPagesInput.value);
  const currentPage = Number(bookCurrentPageInput.value);
  if (!title || !author || !Number.isInteger(totalPages) || totalPages < 1 || totalPages > 100000) {
    setLibraryStatus("Enter a title, author, and a valid total page count.", true);
    return;
  }
  if (!Number.isInteger(currentPage) || currentPage < 0 || currentPage > totalPages) {
    setLibraryStatus("Your bookmarked page must be between 0 and the total page count.", true);
    return;
  }

  const existingBook = books.find((book) => book.id === bookIdInput.value);
  let coverData = existingBook?.coverData || "";
  const coverFile = bookCoverInput.files?.[0];
  if (coverFile) {
    try {
      coverData = await cropBookCover(coverFile);
    } catch (error) {
      setLibraryStatus(error.message, true);
      return;
    }
  }

  const book = {
    id: existingBook?.id || `book-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title,
    author,
    description: existingBook?.description || "",
    totalPages,
    currentPage,
    coverStyle: existingBook?.coverStyle ?? books.length % 7,
    ...(coverData ? { coverData } : {}),
  };
  const nextBooks = existingBook
    ? books.map((item) => item.id === existingBook.id ? book : item)
    : [...books, book];

  try {
    persistBooks(nextBooks);
    setLibraryStatus(`Saved “${title}” — ${Math.round((currentPage / totalPages) * 100)}% read.`);
    resetBookForm();
  } catch (error) {
    setLibraryStatus(`Could not save this book in browser storage: ${error.message}`, true);
  }
});

cancelBookEditButton.addEventListener("click", resetBookForm);

bookGrid.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const book = books.find((item) => item.id === button.dataset.bookId);
  if (!book) return;
  if (button.dataset.action === "edit") {
    startEditingBook(book);
    return;
  }
  if (button.dataset.action === "remove" && window.confirm(`Remove “${book.title}” from your library?`)) {
    try {
      persistBooks(books.filter((item) => item.id !== book.id));
      setLibraryStatus(`Removed “${book.title}” from your library.`);
      if (bookIdInput.value === book.id) resetBookForm();
    } catch (error) {
      setLibraryStatus(`Could not update your library: ${error.message}`, true);
    }
  }
});

try {
  books = readBooks();
  renderBooks();
} catch (error) {
  setLibraryStatus(`Could not load your library: ${error.message}`, true);
}

const MONEY_STORAGE_KEY = "my-year-monthly-money";
const EMERGENCY_FUND_GOAL = 600;
const moneyForm = document.querySelector("#money-form");
const moneyStatus = document.querySelector("#money-status");
const openingBalanceInput = document.querySelector("#opening-balance");
const moneyMonthInput = document.querySelector("#money-month");
const monthlyIncomeInput = document.querySelector("#monthly-income");
const monthlySpendingInput = document.querySelector("#monthly-spending");
const moneyRows = document.querySelector("#money-month-rows");
const emergencyBalanceCard = document.querySelector("#emergency-balance-card");
const emergencyBalanceOutput = document.querySelector("#emergency-balance");
const emergencyWarning = document.querySelector("#emergency-warning");
const monthNames = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
let moneyData = { openingBalance: null, months: {} };

function setMoneyStatus(message, isError = false) {
  moneyStatus.textContent = message;
  moneyStatus.dataset.error = isError ? "true" : "false";
}

function readMoneyData() {
  const saved = localStorage.getItem(MONEY_STORAGE_KEY);
  if (!saved) return { openingBalance: null, months: {} };
  const parsed = JSON.parse(saved);
  if (!parsed || typeof parsed !== "object" || !parsed.months || typeof parsed.months !== "object") {
    throw new Error("Saved monthly money data is not in the expected format.");
  }
  const openingBalance = parsed.openingBalance === null ? null : Number(parsed.openingBalance);
  if (openingBalance !== null && (!Number.isFinite(openingBalance) || openingBalance < 0)) {
    throw new Error("Saved starting emergency-fund balance is invalid.");
  }
  const months = {};
  Object.entries(parsed.months).forEach(([month, values]) => {
    const monthNumber = Number(month);
    const income = Number(values?.income);
    const spending = Number(values?.spending);
    if (
      Number.isInteger(monthNumber)
      && monthNumber >= 1
      && monthNumber <= 12
      && Number.isFinite(income)
      && income >= 0
      && Number.isFinite(spending)
      && spending >= 0
    ) {
      months[monthNumber] = { income, spending };
    }
  });
  return { openingBalance, months };
}

function formatMoney(amount) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(amount);
}

function cents(amount) {
  return Math.round(Number(amount) * 100);
}

function renderMoney() {
  const openingCents = moneyData.openingBalance === null ? null : cents(moneyData.openingBalance);
  const cardBalance = openingCents === null
    ? null
    : Object.values(moneyData.months).reduce(
      (balance, month) => balance + cents(month.income) - cents(month.spending),
      openingCents,
    );
  emergencyBalanceOutput.textContent = cardBalance === null ? "Set balance" : formatMoney(cardBalance / 100);
  emergencyBalanceCard.dataset.warning = String(cardBalance !== null && cardBalance < cents(EMERGENCY_FUND_GOAL));
  emergencyWarning.textContent = cardBalance === null
    ? "Enter your current balance to start"
    : cardBalance < cents(EMERGENCY_FUND_GOAL)
      ? `${formatMoney(EMERGENCY_FUND_GOAL)} goal · below goal`
      : `${formatMoney(EMERGENCY_FUND_GOAL)} goal · on track`;

  moneyRows.replaceChildren();
  let runningBalance = openingCents;
  for (let month = 1; month <= 12; month += 1) {
    const values = moneyData.months[month];
    if (values && runningBalance !== null) {
      runningBalance += cents(values.income) - cents(values.spending);
    }
    const row = document.createElement("tr");
    const monthCell = document.createElement("td");
    monthCell.textContent = monthNames[month - 1];
    row.append(monthCell);
    if (!values) {
      const empty = document.createElement("td");
      empty.colSpan = 4;
      empty.className = "money-empty-row";
      empty.textContent = "No monthly totals saved";
      row.append(empty);
    } else {
      const netCents = cents(values.income) - cents(values.spending);
      const cells = [
        formatMoney(values.income),
        formatMoney(values.spending),
        formatMoney(netCents / 100),
        runningBalance === null ? "Set starting balance" : formatMoney(runningBalance / 100),
      ];
      cells.forEach((value, index) => {
        const cell = document.createElement("td");
        cell.textContent = value;
        if (index === 2) cell.className = netCents < 0 ? "money-negative" : "money-positive";
        if (index === 3 && runningBalance !== null && runningBalance < cents(EMERGENCY_FUND_GOAL)) {
          cell.className = "money-negative";
        }
        row.append(cell);
      });
    }
    moneyRows.append(row);
  }
}

function loadSelectedMonth() {
  const month = moneyData.months[Number(moneyMonthInput.value)];
  monthlyIncomeInput.value = month ? String(month.income) : "";
  monthlySpendingInput.value = month ? String(month.spending) : "";
}

moneyMonthInput.addEventListener("change", loadSelectedMonth);

moneyForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const openingValue = openingBalanceInput.value.trim();
  const incomeValue = monthlyIncomeInput.value.trim();
  const spendingValue = monthlySpendingInput.value.trim();
  const openingBalance = Number(openingBalanceInput.value);
  const income = Number(monthlyIncomeInput.value);
  const spending = Number(monthlySpendingInput.value);
  const month = Number(moneyMonthInput.value);
  if (
    !openingValue
    || !incomeValue
    || !spendingValue
    || !Number.isFinite(openingBalance)
    || openingBalance < 0
    || !Number.isFinite(income)
    || income < 0
    || !Number.isFinite(spending)
    || spending < 0
    || [openingBalance, income, spending].some((amount) => amount > 10_000_000)
    || !Number.isInteger(month)
    || month < 1
    || month > 12
  ) {
    setMoneyStatus("Enter a starting balance, monthly income, and monthly spending from $0 to $10,000,000.", true);
    return;
  }

  const updatedData = {
    openingBalance: Math.round(openingBalance * 100) / 100,
    months: {
      ...moneyData.months,
      [month]: {
        income: Math.round(income * 100) / 100,
        spending: Math.round(spending * 100) / 100,
      },
    },
  };
  try {
    localStorage.setItem(MONEY_STORAGE_KEY, JSON.stringify(updatedData));
    moneyData = updatedData;
    renderMoney();
    const balanceAfterSave = cents(moneyData.openingBalance)
      + Object.values(moneyData.months).reduce(
        (balance, values) => balance + cents(values.income) - cents(values.spending),
        0,
      );
    setMoneyStatus(
      balanceAfterSave < cents(EMERGENCY_FUND_GOAL)
        ? `${monthNames[month - 1]} saved. Your estimated emergency fund is below the $600 goal.`
        : `${monthNames[month - 1]} saved. Your estimated emergency fund is at or above $600.`,
    );
  } catch (error) {
    setMoneyStatus(`Could not save your monthly totals: ${error.message}`, true);
  }
});

try {
  moneyData = readMoneyData();
  if (moneyData.openingBalance !== null) {
    openingBalanceInput.value = String(moneyData.openingBalance);
  }
  renderMoney();
  loadSelectedMonth();
} catch (error) {
  setMoneyStatus(`Could not load your money tracker: ${error.message}`, true);
}
