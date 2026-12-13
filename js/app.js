(function () {
  "use strict";

  // ---------------------------------------------------------------------
  // CONFIGURAZIONE
  // ---------------------------------------------------------------------
  const ALLOWED_EMAILS = ["paola.fatigato@gmail.com"];

  let CLASS_LIST = ["1A", "1B", "2A", "2B", "3A", "3B"]; // valore iniziale, sostituito dal roster reale al primo collegamento
  // Colori di riserva, usati solo finché Teacher Registro non è collegata
  // o per una classe a cui non è ancora stato assegnato un colore lì.
  const CLASS_COLOR_FALLBACK = {
    "1A": "var(--class-red)",
    "1B": "var(--tiger-flame)",
    "2A": "var(--bright-gold)",
    "2B": "var(--mint-leaf)",
    "3A": "var(--sky-blue)",
    "3B": "var(--lilac)"
  };

  const SUBJECTS = [
    ["rateEnglish", "Inglese"], ["rateMath", "Matematica"], ["rateScience", "Scienze"],
    ["rateItalian", "Italiano"], ["rateLiterature", "Lettere"], ["rateArt", "Arte"],
    ["rateMusic", "Musica"], ["rateTheater", "Teatro"], ["ratePE", "Ed. fisica"],
    ["rateTechnology", "Tecnologia"], ["rateGeography", "Geografia"], ["rateHistory", "Storia"],
    ["rateInformatics", "Informatica"], ["rateDance", "Danza"], ["rateCrafts", "Attività manuali"]
  ];

  const LESSON_STYLES = [
    ["lessonListening", "Ascolto"], ["lessonAlone", "Da solo/a"],
    ["lessonPairs", "In coppia"], ["lessonGroups", "In gruppo"],
    ["lessonVideos", "Video"], ["lessonMoving", "Movimento"],
    ["lessonSpeaking", "Speaking"], ["lessonOral", "Verifiche orali"],
    ["lessonGames", "Giochi"], ["lessonWritten", "Verifiche scritte"]
  ];

  const FAVORITE_SUBJECT_OPTIONS = [
    ["English", "Inglese"], ["Math", "Matematica"], ["Science", "Scienze"], ["Italian", "Italiano"],
    ["Literature", "Lettere"], ["Art", "Arte"], ["Music", "Musica"], ["Theater", "Teatro"],
    ["P.E.", "Educazione fisica"], ["Technology", "Tecnologia"], ["Geography", "Geografia"],
    ["History", "Storia"], ["Informatics", "Informatica"], ["Dance", "Danza"], ["Crafts", "Attività manuali"]
  ];

  const ENGLISH_FOCUS_OPTIONS = [
    ["Speaking", "Speaking"], ["Listening", "Listening"], ["Writing", "Writing"],
    ["Reading", "Reading"], ["Pronunciation", "Pronuncia"], ["Vocabulary", "Vocabolario"]
  ];

  const STUDY_PLACE_OPTIONS = [["Home", "casa"], ["Library", "biblioteca"], ["Other", "un altro posto"]];

  // Livello di italiano per gli alunni con nazionalità diversa da quella italiana
  // (curato dalla docente, non dal questionario).
  const ITALIAN_LEVEL_OPTIONS = [
    ["fluent", "Sì, bene"],
    ["basic", "Lo sta imparando"],
    ["little", "Ancora poco"],
    ["none", "Non ancora"]
  ];

  const SELECT_OPTIONS_BY_FIELD = {
    className: CLASS_LIST.map((c) => [c, c]),
    favoriteSubject: FAVORITE_SUBJECT_OPTIONS,
    italianLevel: ITALIAN_LEVEL_OPTIONS
  };

  const TABS = [
    { id: "habits", icon: "🏠", label: "Profilo" },
    { id: "subjects", icon: "📚", label: "Materie e inglese" },
    { id: "lessons", icon: "🧑‍🏫", label: "Lezioni" },
    { id: "rendimento", icon: "📈", label: "Rendimento" },
    { id: "behavior", icon: "🧭", label: "Comportamento ed eventi" }
  ];

  // Campi "di servizio" delle risposte del questionario, mai copiati nei profili
  const RESPONSE_META_KEYS = new Set([
    "id", "submittedAt", "timezone", "userAgent", "matchStatus", "matchedProfileId", "matchNote"
  ]);

  // ---------------------------------------------------------------------
  // STATO
  // ---------------------------------------------------------------------
  let allResponses = [];      // risposte grezze del questionario (collezione "responses")
  let allProfiles = [];       // schede di PanoramicaProf (collezione "profiles")
  let roster = null;          // elenco reale da Classroom Manager, null finché non collegata
  let classColorMap = {};     // colori classe letti da Teacher Registro, indicizzati per nome classe
  let gradingBundle = null;   // { grading, classIdByName } letti da Teacher Registro (sola lettura)
  let allStudents = [];       // profili da mostrare: roster reale + 1 di prova
  let archivedProfiles = [];  // profili non più nel roster reale (non cancellati)
  let pendingResponses = [];  // risposte non abbinabili a nessun alunno del roster

  let classroomConnected = false;
  let isLoadingData = false;
  let reloadQueued = false;

  let currentClass = "ALL";
  let currentStudentId = null;
  let currentSectionId = "habits";
  let currentView = "roster";
  let currentQueueMode = "pending";
  let navContext = [];
  let searchDebounce = null;
  let footerHintTimeout = null;

  // Deep-link: apre direttamente il tab SchoolBank se l'URL contiene
  // ?view=schoolbank (usato dal pulsante "Vai alle statistiche" in
  // SchoolBank stesso). Si applica solo al primo caricamento, non ai
  // ricaricamenti successivi (es. dopo un collegamento a Classroom
  // Manager), per non "strappare" via la vista che si sta guardando.
  const _deepLinkParams = new URLSearchParams(window.location.search);
  const _deepLinkView = _deepLinkParams.get("view");
  let _deepLinkHandled = false;

  // ---------------------------------------------------------------------
  // RIFERIMENTI DOM
  // ---------------------------------------------------------------------
  const gateEl = document.getElementById("gate");
  const gateStatusEl = document.getElementById("gateStatus");
  const gateSignInBtn = document.getElementById("gateSignInBtn");
  const appEl = document.getElementById("app");

  const searchInput = document.getElementById("searchInput");
  const searchResultsEl = document.getElementById("searchResults");
  const signOutBtn = document.getElementById("signOutBtn");
  const authEmailEl = document.getElementById("authEmail");

  const classroomBanner = document.getElementById("classroomBanner");
  const connectClassroomBtn = document.getElementById("connectClassroomBtn");
  const queuePillsEl = document.getElementById("queuePills");

  const topViewSwitchEl = document.getElementById("topViewSwitch");
  const statsViewEl = document.getElementById("statsView");

  // Terzo tab "SchoolBank" (premi/richiami), creato qui via JS invece che
  // nell'HTML statico: così l'integrazione non richiede di toccare la
  // pagina, solo questo file. Il pulsante del tab riusa lo stile dei tab
  // già esistenti (view-switch-btn, da stats.css); il contenuto invece usa
  // uno stile tutto suo — colori e componenti di SchoolBank stesso, non di
  // Panoramica Prof — applicato da NfcStats.render() (vedi nfc-stats.css).
  // (il bottone SchoolBank è ora nell'HTML della barra in alto)

  const nfcStatsViewEl = document.createElement("div");
  nfcStatsViewEl.id = "nfcStatsView";
  nfcStatsViewEl.hidden = true;
  statsViewEl.insertAdjacentElement("afterend", nfcStatsViewEl);

  const classTabsEl = document.getElementById("classTabs");

  const rosterViewEl = document.getElementById("rosterView");
  const rosterTitleEl = document.getElementById("rosterTitle");
  const rosterCountEl = document.getElementById("rosterCount");
  const rosterGridEl = document.getElementById("rosterGrid");
  const emptyStateEl = document.getElementById("emptyState");
  const addStudentBtn = document.getElementById("addStudentBtn");
  const addStudentCard = document.getElementById("addStudentCard");
  const newFirstName = document.getElementById("newFirstName");
  const newLastName = document.getElementById("newLastName");
  const newClassName = document.getElementById("newClassName");
  const createStudentBtn = document.getElementById("createStudentBtn");
  const cancelAddStudentBtn = document.getElementById("cancelAddStudentBtn");

  const detailViewEl = document.getElementById("detailView");
  const prevArrow = document.getElementById("prevStudent");
  const nextArrow = document.getElementById("nextStudent");
  const backToRosterBtn = document.getElementById("backToRoster");
  const studentHeadEl = document.getElementById("studentHead");
  const sectionTabsEl = document.getElementById("sectionTabs");
  const sectionContentEl = document.getElementById("sectionContent");
  const saveStatusEl = document.getElementById("saveStatus");
  const detailFooterActionEl = document.getElementById("detailFooterAction");
  const defaultFooterHint = saveStatusEl.textContent;

  const queueViewEl = document.getElementById("queueView");
  const queueTitleEl = document.getElementById("queueTitle");
  const queueHintEl = document.getElementById("queueHint");
  const queueListEl = document.getElementById("queueList");
  const backFromQueueBtn = document.getElementById("backFromQueue");

  const modalOverlayEl = document.getElementById("modalOverlay");
  const modalTitleEl = document.getElementById("modalTitle");
  const modalBodyEl = document.getElementById("modalBody");
  const modalCloseBtn = document.getElementById("modalCloseBtn");

  populateClassSelect(newClassName);

  // ---------------------------------------------------------------------
  // UTILITÀ GENERICHE
  // ---------------------------------------------------------------------
  function escapeHtml(str) {
    return String(str == null ? "" : str).replace(/[&<>"']/g, (c) => (
      { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
    ));
  }

  function flattenValue(value) {
    if (Array.isArray(value)) return value.join(" | ");
    if (value && typeof value === "object" && typeof value.toDate === "function") {
      try { return value.toDate().toLocaleString("it-IT"); } catch (e) { /* noop */ }
    }
    if (value && typeof value === "object") {
      try { return JSON.stringify(value); } catch (e) { return String(value); }
    }
    return value == null ? "" : String(value);
  }

  function optionLabel(options, value, fallback) {
    const found = (options || []).find(([v]) => v === value);
    return found ? found[1] : (fallback !== undefined ? fallback : "");
  }

  function slugify(str) {
    return (str || "")
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-+|-+$)/g, "");
  }

  function getClassValue(row) {
    const v = row.className || row.class || row.classe;
    return v ? String(v).trim().toUpperCase() : "";
  }

  // Colore di una classe: quello impostato in Teacher Registro se disponibile,
  // altrimenti il colore di riserva locale.
  function classColor(cls) {
    return classColorMap[cls] || CLASS_COLOR_FALLBACK[cls] || "var(--space-indigo)";
  }

  // Vero se l'alunno ha una nazionalità indicata e diversa da quella italiana
  // (usato per mostrare/nascondere "anni in Italia" e "livello di italiano").
  function isForeignNationality(s) {
    const v = (s.nationality || "").trim().toLowerCase();
    return Boolean(v) && v !== "italiana" && v !== "italiano";
  }

  // Nome e cognome mostrati ovunque nell'app derivano SEMPRE da fullName
  // (formato "Cognome Nome" di Classroom Manager, sempre presente e mai
  // abbreviato — vedi rosterNameSlug), così ogni alunno appare allo stesso
  // modo a prescindere da come Classroom Manager o il questionario hanno
  // scritto il nome (maiuscolo, minuscolo, "Leonardo F." abbreviato...).
  // Il cognome può avere più parole (es. "Del Vecchio Giulia"): l'ULTIMA
  // parola è trattata come nome di battesimo, il resto come cognome.
  function titleCaseName(str) {
    return String(str || "").trim().toLowerCase().replace(/\s+/g, " ")
      .split(" ")
      .map((word) => word.replace(/(^|['-])([a-zà-ÿ])/g, (m, sep, ch) => sep + ch.toUpperCase()))
      .join(" ");
  }

  function splitFullName(fullName) {
    const trimmed = String(fullName || "").trim().replace(/\s+/g, " ");
    if (!trimmed) return { lastName: "", firstName: "" };
    const parts = trimmed.split(" ");
    const firstName = parts.pop();
    const lastName = parts.join(" ");
    return { lastName, firstName };
  }

  function studentDisplayName(s) {
    if (s.fullName) {
      const { lastName, firstName } = splitFullName(s.fullName);
      return titleCaseName(firstName ? `${firstName} ${lastName}`.trim() : s.fullName);
    }
    if (s.firstName || s.lastName) return titleCaseName(`${s.firstName || ""} ${s.lastName || ""}`.trim());
    if (s.displayName) return titleCaseName(s.displayName);
    return "Alunno senza nome";
  }

  function studentInitials(s) {
    const { lastName, firstName } = s.fullName
      ? splitFullName(s.fullName)
      : { lastName: s.lastName || "", firstName: s.firstName || "" };
    if (firstName || lastName) return `${firstName[0] || ""}${lastName[0] || ""}`.toUpperCase();
    const parts = (s.displayName || "?").trim().split(/\s+/);
    return parts.slice(0, 2).map((p) => p[0] || "").join("").toUpperCase();
  }

  function getStudentById(id) {
    return allStudents.find((s) => s.id === id);
  }

  function updateLocalStudent(id, payload) {
    const idx = allStudents.findIndex((s) => s.id === id);
    if (idx >= 0) allStudents[idx] = { ...allStudents[idx], ...payload };
    const pIdx = allProfiles.findIndex((p) => p.id === id);
    if (pIdx >= 0) allProfiles[pIdx] = { ...allProfiles[pIdx], ...payload };
  }

  function sortKeyForStudent(s) {
    if (s.fullName) {
      const { lastName, firstName } = splitFullName(s.fullName);
      return `${lastName} ${firstName}`.trim().toLowerCase();
    }
    return `${s.lastName || ""} ${s.firstName || ""}`.trim().toLowerCase();
  }

  function getStudentsForClass(cls) {
    const list = cls === "ALL" ? allStudents.slice() : allStudents.filter((s) => getClassValue(s) === cls);
    list.sort((a, b) => sortKeyForStudent(a).localeCompare(sortKeyForStudent(b), "it"));
    return list;
  }

  function populateClassSelect(select) {
    if (!select) return;
    select.innerHTML = CLASS_LIST.map((c) => `<option value="${c}">${c}</option>`).join("");
  }

  // Ricalcola CLASS_LIST dalle classi VERE lette da Classroom Manager (roster),
  // invece dell'elenco fisso di prima: così una classe nuova (es. "1P") compare
  // subito ovunque, e una classe non più esistente (es. la vecchia "1B") sparisce.
  // Finché non ci si è ancora collegate a Classroom Manager, resta l'elenco
  // di partenza come riserva.
  function refreshClassList() {
    if (!roster || !roster.length) return;
    const names = [...new Set(roster.map((e) => (e.className || "").trim()).filter(Boolean))];
    names.sort((a, b) => a.localeCompare(b, "it", { numeric: true, sensitivity: "base" }));
    if (!names.length) return;
    CLASS_LIST = names;
    SELECT_OPTIONS_BY_FIELD.className = CLASS_LIST.map((c) => [c, c]);
    populateClassSelect(newClassName);
  }

  function rosterNameSlug(entry) {
    return slugify(entry.fullName);
  }

  function responseNameSlug(r) {
    return slugify(`${r.lastName || ""} ${r.firstName || ""}`);
  }

  function isActiveRosterProfile(student) {
    if (!student || student.isTestProfile || !roster) return false;
    return roster.some((e) => rosterNameSlug(e) === student.id);
  }

  function extractQuestionnaireFields(r) {
    const out = {};
    Object.keys(r).forEach((k) => { if (!RESPONSE_META_KEYS.has(k)) out[k] = r[k]; });
    return out;
  }

  // ---------------------------------------------------------------------
  // GATE / AUTENTICAZIONE (progetto 1: student-id-90c40)
  // ---------------------------------------------------------------------
  function showGate(state, email) {
    if (state === null) {
      gateEl.hidden = true;
      appEl.hidden = false;
      return;
    }
    gateEl.hidden = false;
    appEl.hidden = true;
    if (state === "signed-out") {
      gateStatusEl.textContent = "Accedi con l'account Google autorizzato per continuare.";
    } else if (state === "not-allowed") {
      gateStatusEl.textContent = `L'account ${email} non è autorizzato ad accedere a PanoramicaProf.`;
    } else if (state === "error") {
      gateStatusEl.textContent = "Accesso non riuscito. Riprova.";
    }
  }

  gateSignInBtn.addEventListener("click", async () => {
    try {
      await window.FirebaseService.signInWithGoogle();
    } catch (error) {
      console.error(error);
      showGate("error");
    }
  });

  signOutBtn.addEventListener("click", async () => {
    try {
      await window.FirebaseService.signOut();
    } catch (error) {
      console.error(error);
    }
  });

  if (window.FirebaseService && window.FirebaseService.onAuthStateChanged) {
    window.FirebaseService.onAuthStateChanged(async (user) => {
      if (!user) {
        showGate("signed-out");
        return;
      }
      if (ALLOWED_EMAILS.length > 0 && !ALLOWED_EMAILS.includes(user.email)) {
        showGate("not-allowed", user.email);
        return;
      }
      authEmailEl.textContent = user.email || "";
      showGate(null);
      loadData();
    });
  } else {
    showGate("error");
  }

  // --- Collegamento a Classroom Manager (progetto 2, sola lettura) -----
  connectClassroomBtn.addEventListener("click", async () => {
    connectClassroomBtn.disabled = true;
    try {
      await window.FirebaseService.signInClassroom();
    } catch (error) {
      console.error(error);
      alert("Non sono riuscita a collegarmi a Classroom Manager. Riprova.");
    } finally {
      connectClassroomBtn.disabled = false;
    }
  });

  if (window.FirebaseService && window.FirebaseService.onClassroomAuthStateChanged) {
    window.FirebaseService.onClassroomAuthStateChanged((user) => {
      classroomConnected = Boolean(user);
      classroomBanner.hidden = classroomConnected;
      if (!appEl.hidden) loadData();
    });
  }

  // ---------------------------------------------------------------------
  // CARICAMENTO DATI + ABBINAMENTO CON L'ELENCO REALE
  // ---------------------------------------------------------------------
  async function loadData() {
    if (isLoadingData) { reloadQueued = true; return; }
    isLoadingData = true;
    try {
      try {
        [allResponses, allProfiles] = await Promise.all([
          window.FirebaseService.fetchResponses(),
          window.FirebaseService.fetchProfiles()
        ]);
      } catch (error) {
        console.error(error);
        alert("Non sono riuscita a caricare i dati. Controlla le regole di Firestore.");
        allResponses = []; allProfiles = [];
      }

      roster = null;
      if (window.FirebaseService.isClassroomConnected()) {
        try {
          roster = await window.FirebaseService.fetchRoster();
        } catch (error) {
          console.error(error);
          roster = null;
        }
        try {
          classColorMap = await window.FirebaseService.fetchClassColors();
        } catch (error) {
          console.error(error);
          classColorMap = {};
        }
        try {
          gradingBundle = await window.FirebaseService.fetchGradingData();
        } catch (error) {
          console.error(error);
          gradingBundle = null;
        }
      }

      if (roster && roster.length) {
        await reconcile(roster, allResponses, allProfiles);
      }
      refreshClassList();

      computeDerivedLists();
      renderClassTabs();
      renderQueuePills();
      if (!_deepLinkHandled && (_deepLinkView === "schoolbank" || _deepLinkView === "nfc")) {
        _deepLinkHandled = true;
        switchTopView("nfc");
      } else {
        _deepLinkHandled = true;
        showView("roster");
      }
      renderRoster();
    } finally {
      isLoadingData = false;
      if (reloadQueued) { reloadQueued = false; loadData(); }
    }
  }

  function computeDerivedLists() {
    if (roster && roster.length) {
      const rosterSlugs = new Set(roster.map((e) => rosterNameSlug(e)).filter(Boolean));
      allStudents = allProfiles.filter((p) => p.isTestProfile || rosterSlugs.has(p.id));
      archivedProfiles = allProfiles.filter((p) => !p.isTestProfile && !rosterSlugs.has(p.id));
    } else {
      allStudents = [];
      archivedProfiles = [];
    }
    pendingResponses = allResponses.filter((r) => r.matchStatus === "pending");
  }

  // Sincronizza i profili con il roster reale e prova ad abbinare le risposte non ancora processate.
  async function reconcile(rosterList, responses, profiles) {
    const rosterIndex = new Map();
    rosterList.forEach((entry) => {
      const slug = rosterNameSlug(entry);
      if (!slug) return;
      if (!rosterIndex.has(slug)) rosterIndex.set(slug, []);
      rosterIndex.get(slug).push(entry);
    });

    // 1) Crea/aggiorna un profilo per ogni alunno reale (mai tocca i campi già presenti)
    const seedJobs = rosterList.map((entry) => {
      const id = rosterNameSlug(entry);
      if (!id) return Promise.resolve();
      return window.FirebaseService.seedProfile(id, {
        fullName: entry.fullName,
        displayName: entry.displayName,
        className: entry.className,
        isTestProfile: false
      }).catch((err) => console.error("Errore sincronizzazione profilo", entry.fullName, err));
    });
    await Promise.all(seedJobs);

    rosterList.forEach((entry) => {
      const id = rosterNameSlug(entry);
      if (!id) return;
      const existing = profiles.find((p) => p.id === id);
      const base = { fullName: entry.fullName, displayName: entry.displayName, className: entry.className, isTestProfile: false };
      if (existing) Object.assign(existing, base);
      else profiles.push({ id, ...base });
    });

    // 2) Prova ad abbinare automaticamente le risposte non ancora processate
    function matchResponse(r) {
      const slug = responseNameSlug(r);
      if (!slug) return null;
      const candidates = rosterIndex.get(slug);
      if (!candidates || !candidates.length) return null;
      if (candidates.length === 1) return candidates[0];
      const respClass = (r.className || "").trim().toUpperCase();
      const byClass = candidates.filter((c) => (c.className || "").trim().toUpperCase() === respClass);
      return byClass.length === 1 ? byClass[0] : null;
    }

    const jobs = responses.map(async (r) => {
      if (r.matchStatus === "matched") return; // già abbinata correttamente, non toccarla più
      const match = matchResponse(r);
      if (!match) {
        // Resta in sospeso — es. nome non ancora presente in nessuna classe.
        // Riscrive solo se lo stato è davvero cambiato, per non generare
        // scritture Firestore inutili a ogni apertura dell'app.
        if (r.matchStatus !== "pending") {
          try {
            await window.FirebaseService.updateResponse(r.id, { matchStatus: "pending" });
            r.matchStatus = "pending";
          } catch (err) { console.error(err); }
        }
        return;
      }
      const profileId = rosterNameSlug(match);
      const profile = profiles.find((p) => p.id === profileId);
      if (profile && profile.linkedResponseId) {
        // Il profilo ha già una risposta abbinata: questa è una seconda
        // compilazione (es. inviata per sezioni) — resta in sospeso per
        // l'associazione manuale dalla coda, dove si integra senza
        // sovrascrivere i campi già salvati. Riscrive solo se qualcosa è
        // davvero cambiato.
        if (r.matchStatus !== "pending" || r.matchNote !== "possibile doppia compilazione") {
          try {
            await window.FirebaseService.updateResponse(r.id, { matchStatus: "pending", matchNote: "possibile doppia compilazione" });
            r.matchStatus = "pending";
            r.matchNote = "possibile doppia compilazione";
          } catch (err) { console.error(err); }
        }
        return;
      }
      // "Prenota" subito il profilo (sincrono, prima di qualunque await):
      // se un'altra risposta per lo stesso alunno viene elaborata nello
      // stesso giro, deve vedere il profilo già preso ed essere segnalata
      // come doppia compilazione, invece che scriversi sopra in parallelo.
      if (profile) profile.linkedResponseId = r.id;
      const fields = extractQuestionnaireFields(r);
      try {
        await Promise.all([
          window.FirebaseService.seedProfile(profileId, { ...fields, linkedResponseId: r.id }),
          window.FirebaseService.updateResponse(r.id, { matchStatus: "matched", matchedProfileId: profileId })
        ]);
        r.matchStatus = "matched";
        r.matchedProfileId = profileId;
        if (profile) Object.assign(profile, fields);
      } catch (err) {
        console.error("Errore associazione automatica", err);
        if (profile) delete profile.linkedResponseId; // libera la prenotazione se la scrittura fallisce
      }
    });

    await Promise.all(jobs);
  }

  // ---------------------------------------------------------------------
  // VISTE
  // ---------------------------------------------------------------------
  function showView(view) {
    currentView = view;
    statsViewEl.hidden = view !== "stats";
    nfcStatsViewEl.hidden = view !== "nfc";
    rosterViewEl.hidden = view !== "roster";
    detailViewEl.hidden = view !== "detail";
    queueViewEl.hidden = view !== "queue";
    prevArrow.hidden = view !== "detail";
    nextArrow.hidden = view !== "detail";
    classTabsEl.hidden = (view === "stats" || view === "nfc");
    queuePillsEl.hidden = (view === "stats" || view === "nfc");
    const topActive = (view === "stats" || view === "nfc") ? view : "roster";
    topViewSwitchEl.querySelectorAll("[data-top-view]").forEach((btn, i) => {
      const on = btn.dataset.topView === topActive;
      btn.classList.toggle("is-selected", on);
      if (on) topViewSwitchEl.style.setProperty("--tab-idx", String(i));
    });
  }

  // Passa tra la pagina Statistiche, SchoolBank e l'elenco Alunni (dal tab in alto).
  function switchTopView(view) {
    showView(view);
    if (view === "stats") renderStatsView();
    else if (view === "nfc") renderNfcStatsView();
    else renderRoster();
  }

  topViewSwitchEl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-top-view]");
    if (!btn) return;
    switchTopView(btn.dataset.topView);
  });

  // Ricalcola e ridisegna la pagina Statistiche con i dati correnti.
  function renderStatsView() {
    if (!window.PanoramicaStats) {
      statsViewEl.innerHTML = `
        <div class="stats-section">
          <p class="stats-empty stats-empty-big">Modulo statistiche non caricato: il renderer di PanoramicaStats non è disponibile.</p>
        </div>
      `;
      console.error("window.PanoramicaStats non è definito: controlla che js/stats.js sia caricato correttamente.");
      return;
    }
    window.PanoramicaStats.render(statsViewEl, allStudents, {
      CLASS_LIST,
      classColor,
      gradingBundle,
      SUBJECTS,
      LESSON_STYLES,
      FAVORITE_SUBJECT_OPTIONS,
      ENGLISH_FOCUS_OPTIONS,
      STUDY_PLACE_OPTIONS,
      ITALIAN_LEVEL_OPTIONS,
      PERF_SKILLS,
      BEHAVIOR_TRAITS,
      escapeHtml,
      flattenValue,
      getClassValue,
      studentDisplayName,
      optionLabel,
      onOpenClass: (cls) => {
        currentClass = cls;
        renderClassTabs();
        switchTopView("roster");
      },
      onStatClick: showStatStudentsModal
    });
  }

  // Ricalcola e ridisegna la pagina SchoolBank (premi/richiami) con i dati
  // correnti. NfcStats si collega e si aggiorna da sola (vedi nfc-stats.js);
  // qui le passiamo solo classColor, per far combaciare i colori delle
  // classi con quelli già usati nella pagina Statistiche.
  function renderNfcStatsView() {
    if (!window.NfcStats) {
      // Se questa scritta compare, manca il tag <script src="nfc-stats.js">
      // nella pagina (o il percorso è sbagliato): per questo prima la vista
      // restava vuota senza nessun errore in console.
      nfcStatsViewEl.innerHTML = `
        <div class="stats-section">
          <p class="stats-empty stats-empty-big">
            Modulo SchoolBank non caricato: manca &lt;script src="nfc-stats.js"&gt;&lt;/script&gt; nella pagina (accanto agli altri script, es. dopo firebase-service.js).
          </p>
        </div>`;
      console.error('window.NfcStats non è definito: aggiungi <script src="nfc-stats.js"></script> alla pagina.');
      return;
    }
    window.NfcStats.render(nfcStatsViewEl, { classColor });
  }

  // ---------------------------------------------------------------------
  // MODALE GENERICA (usata per la lista alunni di un hobby)
  // ---------------------------------------------------------------------
  function openModal(title, bodyHTML) {
    modalTitleEl.textContent = title;
    modalBodyEl.innerHTML = bodyHTML;
    modalOverlayEl.querySelector(".modal-card").classList.remove("modal-wide");
    modalOverlayEl.hidden = false;
    modalCloseBtn.focus();
  }

  let onModalClose = null; // chiamata una volta alla chiusura (es. salva i check)

  function closeModal() {
    if (onModalClose) { const fn = onModalClose; onModalClose = null; fn(); }
    modalOverlayEl.hidden = true;
    modalBodyEl.innerHTML = "";
  }

  modalCloseBtn.addEventListener("click", closeModal);
  modalOverlayEl.addEventListener("click", (e) => {
    if (e.target === modalOverlayEl) closeModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modalOverlayEl.hidden) closeModal();
  });

  // Modale "chi fa questo hobby / chi è bravo in / chi trova difficile":
  // elenco alunni, cliccabili per aprirne la scheda.
  function showStatStudentsModal(title, studentIds) {
    const students = studentIds.map((id) => getStudentById(id)).filter(Boolean);
    // Un solo alunno: vado direttamente alla sua scheda, senza modale.
    if (students.length === 1) {
      openStudentInSection(students[0].id, "habits");
      return;
    }
    const rows = students
      .sort((a, b) => studentDisplayName(a).localeCompare(studentDisplayName(b), "it"))
      .map((s) => {
        const cls = getClassValue(s);
        return `
          <button type="button" class="modal-student-row" data-student-id="${s.id}">
            <span class="modal-student-name">${escapeHtml(studentDisplayName(s))}</span>
            <span class="modal-student-class" style="--chip-color:${classColor(cls)}">${escapeHtml(cls || "—")}</span>
          </button>`;
      }).join("");
    openModal(
      `👥 ${title} · ${students.length}`,
      `<div class="modal-student-list">${rows || '<p class="stats-empty">Nessun alunno trovato.</p>'}</div>`
    );
  }

  modalBodyEl.addEventListener("click", (e) => {
    const row = e.target.closest(".modal-student-row[data-student-id]");
    if (!row) return;
    closeModal();
    openStudentInSection(row.dataset.studentId, "habits");
  });

  backFromQueueBtn.addEventListener("click", () => {
    showView("roster");
    renderRoster();
  });

  // ---------------------------------------------------------------------
  // TAB CLASSI
  // ---------------------------------------------------------------------
  function renderClassTabs() {
    const counts = {};
    CLASS_LIST.forEach((c) => { counts[c] = 0; });
    allStudents.forEach((s) => {
      const c = getClassValue(s);
      if (counts[c] !== undefined) counts[c] += 1;
    });
    let html = `<button type="button" class="choice-chip${currentClass === "ALL" ? " is-selected" : ""}" data-class-tab="ALL">Tutti (${allStudents.length})</button>`;
    CLASS_LIST.forEach((c) => {
      const color = classColor(c);
      html += `<button type="button" class="choice-chip class-chip${currentClass === c ? " is-selected" : ""}" data-class="${c}" data-class-tab="${c}" style="--chip-color:${color}"><span class="class-chip-dot"></span>${c} <span class="class-chip-count">(${counts[c]})</span></button>`;
    });
    classTabsEl.innerHTML = html;
  }

  classTabsEl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-class-tab]");
    if (!btn) return;
    currentClass = btn.dataset.classTab;
    if (newClassName && currentClass !== "ALL") newClassName.value = currentClass;
    renderClassTabs();
    showView("roster");
    renderRoster();
  });

  // ---------------------------------------------------------------------
  // PILLOLE "IN SOSPESO" / "NON PIÙ IN ELENCO"
  // ---------------------------------------------------------------------
  function renderQueuePills() {
    let html = "";
    if (pendingResponses.length) {
      html += `<button type="button" class="queue-pill" data-queue-mode="pending">⏳ In sospeso (${pendingResponses.length})</button>`;
    }
    if (archivedProfiles.length) {
      html += `<button type="button" class="queue-pill archived-pill" data-queue-mode="archived">🗄️ Non più in elenco (${archivedProfiles.length})</button>`;
    }
    queuePillsEl.innerHTML = html;
  }

  queuePillsEl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-queue-mode]");
    if (!btn) return;
    currentQueueMode = btn.dataset.queueMode;
    showView("queue");
    renderQueueView();
  });

  // ---------------------------------------------------------------------
  // ESPORTA / IMPORTA (alunni con risposte abbinate, risposte in sospeso)
  // ---------------------------------------------------------------------
  const EXPORT_KIND = "panoramicaprof-export";

  // I Timestamp di Firestore diventano {"__ts": "ISO"} (in import vengono ignorati)
  function toPlain(value) {
    if (value && typeof value.toDate === "function") return { __ts: value.toDate().toISOString() };
    if (Array.isArray(value)) return value.map(toPlain);
    if (value && typeof value === "object") {
      const out = {};
      Object.keys(value).forEach((k) => { out[k] = toPlain(value[k]); });
      return out;
    }
    return value;
  }

  function downloadJson(filename, data) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function todayStamp() { return new Date().toISOString().slice(0, 10); }

  // Pulsanti disattivati in index.html: i "?." evitano errori se mancano.
  document.getElementById("exportProfilesBtn")?.addEventListener("click", () => {
    const profiles = allProfiles
      .filter((p) => !p.isTestProfile)
      .map((p) => toPlain(p));
    downloadJson(`alunni-${todayStamp()}.json`, {
      kind: EXPORT_KIND,
      type: "profiles",
      exportedAt: new Date().toISOString(),
      count: profiles.length,
      profiles
    });
  });

  document.getElementById("exportPendingBtn")?.addEventListener("click", () => {
    const rosterIndex = new Map();
    (roster || []).forEach((e) => { const s = rosterNameSlug(e); if (s) rosterIndex.set(s, e); });
    const responses = pendingResponses.map((r) => {
      const slug = responseNameSlug(r);
      const candidate = rosterIndex.has(slug) ? slug : null;
      return {
        ...toPlain(r),
        candidateProfileId: candidate,
        candidateProfile: candidate ? toPlain(allProfiles.find((p) => p.id === candidate) || null) : null
      };
    });
    downloadJson(`in-sospeso-${todayStamp()}.json`, {
      kind: EXPORT_KIND,
      type: "pending",
      exportedAt: new Date().toISOString(),
      count: responses.length,
      responses
    });
  });

  // Esporta TUTTO di una classe: scheda, voti (Teacher Registro), richiami e premi (SchoolBank).
  // SchoolBank si legge al momento; se non sei collegata, la parte SchoolBank resta vuota.
  document.getElementById("exportClassBtn")?.addEventListener("click", async (e) => {
    if (currentClass === "ALL") return;
    const btn = e.currentTarget;
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Preparo…";
    try {
      const students = getStudentsForClass(currentClass);

      // SchoolBank (sola lettura)
      let bank = null;
      let bankNote = "";
      try {
        if (window.FirebaseService.isSchoolBankConnected()) bank = await window.FirebaseService.fetchSchoolBankData();
        else bankNote = "SchoolBank non collegato: apri il tab SchoolBank, collegati e riesporta per avere richiami e premi.";
      } catch (err) {
        console.error(err);
        bankNote = "Errore nel leggere SchoolBank: " + err.message;
      }
      const nameKey = (str) => slugify(str || "").split("-").filter(Boolean).sort().join("-");
      const bankMatches = (student, itemName) => {
        const a = nameKey(student.fullName || `${student.lastName || ""} ${student.firstName || ""}`);
        const b = nameKey(itemName);
        if (!a || !b) return false;
        if (a === b) return true;
        const ta = a.split("-"), tb = b.split("-");
        return ta.every((t) => tb.includes(t)) || tb.every((t) => ta.includes(t));
      };

      const out = students.map((s) => {
        const entry = { ...toPlain(s) };
        // Voti
        if (window.GradingStats && gradingBundle) {
          const classId = gradingBundle.classIdByName[(s.className || "").trim().toUpperCase()] || null;
          const { results } = window.GradingStats.computeStudentResults(s.fullName, classId, gradingBundle.grading);
          const stats = window.GradingStats.computeStudentStats(s.fullName, classId, gradingBundle.grading);
          entry.voti = {
            media: stats.testCount ? stats.average : null,
            verifiche: stats.testCount || 0,
            competenze: (stats.competencies || []).map((c) => ({ nome: c.name, mediaPercentuale: c.avg })),
            elenco: results
              .slice().sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")))
              .map((r) => ({ titolo: r.title, materia: r.subject, categoria: r.category, data: r.date, voto: r.score }))
          };
        } else {
          entry.voti = null;
        }
        // SchoolBank
        if (bank) {
          entry.schoolBank = {
            richiami: bank.warnings.filter((w) => bankMatches(s, w.studentName)).map(toPlain),
            premi: bank.transactions.filter((t) => bankMatches(s, t.studentName)).map(toPlain)
          };
        } else {
          entry.schoolBank = null;
        }
        return entry;
      });

      downloadJson(`classe-${currentClass}-${todayStamp()}.json`, {
        kind: EXPORT_KIND,
        type: "class-export",
        className: currentClass,
        exportedAt: new Date().toISOString(),
        count: out.length,
        note: [
          !gradingBundle ? "Voti non disponibili: collega Classroom Manager." : "",
          bankNote
        ].filter(Boolean).join(" "),
        students: out
      });
    } finally {
      btn.disabled = false;
      btn.textContent = label;
    }
  });

  // Formato di import: { kind, type: "profiles", profiles: [ { id, ...campi, resolvedResponseIds: [..] } ] }
  const importInputEl = document.getElementById("importDataInput");
  document.getElementById("importDataBtn")?.addEventListener("click", () => {
    importInputEl.value = "";
    importInputEl.click();
  });

  importInputEl?.addEventListener("change", async () => {
    const file = importInputEl.files && importInputEl.files[0];
    if (!file) return;
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch (err) {
      alert("Il file non è un JSON valido.");
      return;
    }
    if (!data || data.kind !== EXPORT_KIND || data.type !== "profiles" || !Array.isArray(data.profiles)) {
      alert("File non riconosciuto: serve il file di tipo \"alunni\" (esportato da qui e completato).");
      return;
    }
    const SKIP = new Set(["id", "resolvedResponseIds", "linkedResponseId", "lastEditedAt", "isTestProfile"]);
    const isTs = (v) => v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 1 && "__ts" in v;
    const jobs = [];
    const unknown = [];
    let changedFields = 0;
    data.profiles.forEach((entry) => {
      const profile = allProfiles.find((p) => p.id === entry.id);
      if (!profile) { unknown.push(entry.id); return; }
      const fields = {};
      Object.keys(entry).forEach((k) => {
        if (SKIP.has(k) || isTs(entry[k])) return;
        if (JSON.stringify(entry[k]) !== JSON.stringify(toPlain(profile[k]))) fields[k] = entry[k];
      });
      const resolved = (entry.resolvedResponseIds || []).filter((rid) => allResponses.some((r) => r.id === rid));
      const needsLink = resolved.some((rid) => { const r = allResponses.find((x) => x.id === rid); return r.matchStatus !== "matched"; });
      if (Object.keys(fields).length || needsLink) {
        changedFields += Object.keys(fields).length;
        jobs.push({ id: entry.id, fields, resolved });
      }
    });
    if (!jobs.length) {
      alert("Nessuna differenza da importare." + (unknown.length ? `\nProfili non trovati: ${unknown.join(", ")}` : ""));
      return;
    }
    const msg = `Importare ${jobs.length} schede (${changedFields} campi modificati)?\n` +
      `Prima verrà scaricato un backup delle schede attuali.` +
      (unknown.length ? `\nIgnorati (profilo inesistente): ${unknown.join(", ")}` : "");
    if (!confirm(msg)) return;

    // Backup delle schede attuali prima di scrivere
    downloadJson(`backup-prima-import-${todayStamp()}.json`, {
      kind: EXPORT_KIND,
      type: "profiles",
      exportedAt: new Date().toISOString(),
      profiles: jobs.map((j) => toPlain(allProfiles.find((p) => p.id === j.id)))
    });

    let ok = 0;
    const failed = [];
    for (const job of jobs) {
      try {
        const payload = { ...job.fields };
        const existing = allProfiles.find((p) => p.id === job.id);
        if (job.resolved.length && existing && !existing.linkedResponseId) payload.linkedResponseId = job.resolved[0];
        await window.FirebaseService.updateProfile(job.id, payload);
        for (const rid of job.resolved) {
          await window.FirebaseService.updateResponse(rid, { matchStatus: "matched", matchedProfileId: job.id });
          const r = allResponses.find((x) => x.id === rid);
          if (r) { r.matchStatus = "matched"; r.matchedProfileId = job.id; }
        }
        Object.assign(allProfiles.find((p) => p.id === job.id), payload);
        ok++;
      } catch (err) {
        console.error("Errore import", job.id, err);
        failed.push(job.id);
      }
    }
    computeDerivedLists();
    renderQueuePills();
    if (currentView === "queue") renderQueueView();
    renderRoster();
    alert(`Import completato: ${ok} schede aggiornate.` + (failed.length ? `\nFallite: ${failed.join(", ")}` : ""));
  });

  // ---------------------------------------------------------------------
  // ROSTER (elenco a griglia per classe)
  // ---------------------------------------------------------------------
  // ---------------------------------------------------------------------
  // IMPORT FUTURE SCHOOLS (dati in js/futureschools-data.js)
  // Abbina ogni riga all'alunno per nome; la docente controlla e conferma.
  // Salva school{n}/track{n} (n = 1..3) senza toccare le altre scelte.
  // ---------------------------------------------------------------------
  const schoolImportBtn = document.createElement("button");
  schoolImportBtn.type = "button";
  schoolImportBtn.className = "btn btn-outline";
  schoolImportBtn.textContent = "📥 Import future schools";
  schoolImportBtn.hidden = true;
  // Tasto import disattivato per ora: per riattivarlo, togliere il commento qui sotto
  // addStudentBtn.parentNode.insertBefore(schoolImportBtn, addStudentBtn);

  function schoolNameTokens(str) {
    return slugify(str).split("-").filter(Boolean);
  }

  function schoolMatchStudent(row, candidates) {
    const tokens = schoolNameTokens(row.name);
    if (!tokens.length) return null;
    let pool = candidates;
    if (row.cls) {
      const same = pool.filter((s) => getClassValue(s) === row.cls.toUpperCase());
      if (same.length) pool = same;
    }
    const hits = pool.filter((s) => {
      const st = schoolNameTokens(s.fullName || `${s.lastName || ""} ${s.firstName || ""}`);
      return tokens.every((t) => st.includes(t));
    });
    return hits.length === 1 ? hits[0] : null;
  }

  function schoolRowHTML(row, idx, candidates) {
    const match = schoolMatchStudent(row, candidates);
    const options = candidates
      .slice().sort((a, b) => sortKeyForStudent(a).localeCompare(sortKeyForStudent(b), "it"))
      .map((s) => `<option value="${s.id}"${match && match.id === s.id ? " selected" : ""}>${escapeHtml(studentDisplayName(s))} (${escapeHtml(getClassValue(s))})</option>`)
      .join("");
    const choiceOpts = [1, 2, 3].map((n) => `<option value="${n}"${row.choice === n ? " selected" : ""}>${n}ª scelta</option>`).join("");
    const already = match && hasValue(match, "school" + row.choice);
    return `
      <div class="dream-import-row" data-idx="${idx}">
        <label class="dream-import-head">
          <input type="checkbox" class="dream-check"${match && !already ? " checked" : ""} />
          <strong>${escapeHtml(row.name)}</strong>
          <select class="dream-student"><option value="">— scegli alunno —</option>${options}</select>
          <select class="school-choice">${choiceOpts}</select>
        </label>
        ${already ? '<p class="extra-note">⚠️ Ha già questa scelta: spunta per sovrascrivere.</p>' : ""}
        <div class="dream-import-head">
          <input type="text" class="school-name" value="${escapeHtml(row.school)}" placeholder="Scuola" />
          <input type="text" class="school-track" value="${escapeHtml(row.track)}" placeholder="Indirizzo" />
        </div>
      </div>`;
  }

  function openSchoolImport() {
    const rows = window.FUTURE_SCHOOL_ROWS || [];
    const candidates = allStudents.filter((s) => ["3A", "3B"].includes(getClassValue(s)));
    if (!rows.length) { openModal("📥 Import future schools", '<p class="stats-empty">Nessun dato da importare.</p>'); return; }
    openModal(
      "📥 Import future schools",
      `<p class="extra-note">Controlla l'abbinamento riga → alunno, la scelta e il testo, poi conferma.</p>
       <div class="dream-import-list">${rows.map((r, i) => schoolRowHTML(r, i, candidates)).join("")}</div>
       <div class="add-student-actions">
         <button type="button" class="btn btn-ghost" id="dreamCancelBtn">Annulla</button>
         <button type="button" class="btn btn-next" id="dreamConfirmBtn">Importa selezionati</button>
       </div>`
    );
  }

  async function confirmSchoolImport(btn) {
    const jobs = Array.from(modalBodyEl.querySelectorAll(".dream-import-row")).map((r) => ({
      checked: r.querySelector(".dream-check").checked,
      id: r.querySelector(".dream-student").value,
      n: r.querySelector(".school-choice").value,
      school: r.querySelector(".school-name").value.trim(),
      track: r.querySelector(".school-track").value.trim()
    })).filter((j) => j.checked && j.id && j.school);
    if (!jobs.length) { alert("Nessuna riga selezionata con alunno e scuola."); return; }
    const used = new Set();
    for (const j of jobs) {
      const key = j.id + "|" + j.n;
      if (used.has(key)) { alert("Due righe hanno lo stesso alunno e la stessa scelta: correggi prima di importare."); return; }
      used.add(key);
    }
    btn.disabled = true;
    btn.textContent = "Importo…";
    let ok = 0;
    for (const j of jobs) {
      const payload = { ["school" + j.n]: j.school, ["track" + j.n]: j.track };
      try {
        await window.FirebaseService.updateProfile(j.id, payload);
        updateLocalStudent(j.id, payload);
        ok += 1;
      } catch (error) {
        console.error(error);
      }
    }
    closeModal();
    flashFooter(`✅ Scuole importate: ${ok} su ${jobs.length}.`, 4000);
    if (currentView === "detail") renderSectionContent();
  }

  schoolImportBtn.addEventListener("click", openSchoolImport);
  modalBodyEl.addEventListener("click", (e) => {
    if (e.target.id === "dreamCancelBtn") closeModal();
    else if (e.target.id === "dreamConfirmBtn") confirmSchoolImport(e.target);
  });

  // ---------------------------------------------------------------------
  // LISTE DI CHECK PER CLASSE (es. "Autorizzazione cinema 11/12")
  // Salvate su Firestore (collezione "checklists"); copia locale come riserva.
  // ---------------------------------------------------------------------
  const CHECKS_LS_KEY = "pano-checklists";
  let checklists = null;

  function readLocalChecks() {
    try { return JSON.parse(localStorage.getItem(CHECKS_LS_KEY) || "[]"); } catch (_) { return []; }
  }
  function writeLocalChecks() {
    try { localStorage.setItem(CHECKS_LS_KEY, JSON.stringify(checklists || [])); } catch (_) {}
  }

  async function ensureChecklists() {
    if (checklists) return;
    try {
      checklists = await window.FirebaseService.fetchChecklists();
      checksSyncError = "";
      // Check creati finora solo su questo dispositivo: li carico online.
      const remoteIds = new Set(checklists.map((c) => c.id));
      for (const c of readLocalChecks()) {
        if (remoteIds.has(c.id)) continue;
        checklists.push(c);
        persistChecklist(c);
      }
      writeLocalChecks();
    } catch (err) {
      console.warn("Check: lettura da Firestore non riuscita, uso la copia locale.", err);
      checksSyncError = (err && (err.code || err.message)) || "errore sconosciuto";
      checklists = readLocalChecks();
    }
  }
  let checksSyncError = "";

  async function persistChecklist(c) {
    writeLocalChecks();
    try {
      await window.FirebaseService.saveChecklist(c.id, {
        className: c.className, title: c.title, type: c.type || "check", options: c.options || [], checked: c.checked, createdAt: c.createdAt
      });
    } catch (err) {
      console.error("Check: salvataggio su Firestore non riuscito (salvato solo in locale).", err);
      flashFooter("⚠️ Check salvato solo su questo dispositivo.", 4000);
    }
  }

  function classChecks() {
    return (checklists || [])
      .filter((c) => c.className === currentClass)
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }

  // Rende la modale più larga e colorata con il colore della classe (solo per i check).
  function styleCheckModal() {
    const card = modalOverlayEl.querySelector(".modal-card");
    card.classList.add("modal-wide");
    card.style.setProperty("--chip-color", classColor(currentClass));
  }

  async function showChecksList() {
    if (currentClass === "ALL") return;
    await ensureChecklists();
    const total = getStudentsForClass(currentClass).length;
    const rows = classChecks().map((c) => {
      const done = Object.values(c.checked || {}).filter(Boolean).length;
      const pct = total ? Math.round((done / total) * 100) : 0;
      const icon = { check: "☑️", yesno: "👍", abc: "🔤" }[c.type || "check"];
      return `
        <div class="check-card">
          <button type="button" class="check-card-main" data-open-check="${escapeHtml(c.id)}">
            <span class="check-card-icon">${icon}</span>
            <span class="check-card-body">
              <span class="check-card-title">${escapeHtml(c.title)}</span>
              <span class="check-progress"><span style="width:${pct}%"></span></span>
            </span>
            <span class="check-card-count">${done}/${total}</span>
          </button>
          <button type="button" class="check-card-del" data-delete-check="${escapeHtml(c.id)}" title="Elimina" aria-label="Elimina">🗑️</button>
        </div>`;
    }).join("");
    openModal(`✅ Check · classe ${currentClass}`,
      `${checksSyncError ? `<p class="check-warn">⚠️ Non riesco a leggere/salvare i check online (${escapeHtml(String(checksSyncError))}). Vedi solo quelli di questo dispositivo: controlla le regole Firebase.</p>` : ""}
       <button type="button" class="check-add-new" id="addCheckBtn"><span class="check-add-plus">+</span> Nuovo check</button>
       <div class="check-cards">${rows || '<p class="check-empty">Ancora nessun check per questa classe.<br>Premi «Nuovo check» per crearne uno.</p>'}</div>`);
    styleCheckModal();
  }

  function showAddCheck() {
    if (currentClass === "ALL") return;
    openModal(`➕ Nuovo check · classe ${currentClass}`, `
      <div class="field">
        <label for="newCheckTitle">Nome del check</label>
        <input type="text" id="newCheckTitle" placeholder="es. Autorizzazione cinema 11/12" />
      </div>
      <div class="field">
        <label>Tipo di risposta</label>
        <div class="seg" id="newCheckTypeSeg">
          <button type="button" class="seg-btn is-on" data-type="check"><span>☑️</span>Solo check</button>
          <button type="button" class="seg-btn" data-type="yesno"><span>👍</span>Sì / No</button>
          <button type="button" class="seg-btn" data-type="abc"><span>🔤</span>A B C…</button>
        </div>
      </div>
      <div id="abcOptions" class="check-opts" hidden>
        <p class="extra-note">Legenda: scrivi cosa significa ogni lettera (puoi lasciare vuoto).</p>
        <div id="abcOptionRows">${["A", "B", "C"].map((l) => optionRowHTML(l)).join("")}</div>
        <button type="button" class="btn btn-ghost" id="addOptBtn">+ Aggiungi opzione</button>
      </div>
      <div class="add-student-actions">
        <button type="button" class="btn btn-ghost" id="checkCancelBtn">Annulla</button>
        <button type="button" class="btn btn-next" id="checkCreateBtn">Crea e apri</button>
      </div>`);
    styleCheckModal();
    document.getElementById("newCheckTitle").focus();
  }

  function optionRowHTML(letter) {
    return `<div class="check-opt-row"><b>${letter}</b><input type="text" class="check-opt-text" data-letter="${letter}" placeholder="Significato di ${letter} (es. Gita a Roma)" /></div>`;
  }

  async function createCheck() {
    const input = document.getElementById("newCheckTitle");
    const title = input ? input.value.trim() : "";
    if (!title) { if (input) input.focus(); return; }
    const type = document.querySelector("#newCheckTypeSeg .is-on").dataset.type;
    const options = type === "abc"
      ? [...document.querySelectorAll(".check-opt-text")].map((i) => ({ key: i.dataset.letter, label: i.value.trim() }))
      : [];
    await ensureChecklists();
    const c = {
      id: `chk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      className: currentClass, title, type, options, checked: {}, createdAt: Date.now()
    };
    checklists.push(c);
    await persistChecklist(c);
    openCheck(c.id);
  }

  function openCheck(id) {
    const c = (checklists || []).find((x) => x.id === id);
    if (!c) return;
    c.checked = c.checked || {};
    const type = c.type || "check";
    const choices = type === "yesno"
      ? [{ key: "yes", label: "Sì" }, { key: "no", label: "No" }]
      : (c.options || []);
    const students = getStudentsForClass(c.className); // già in ordine alfabetico per cognome
    const rows = students.map((s) => {
      const name = escapeHtml(titleCaseName(sortKeyForStudent(s))); // "Cognome Nome"
      const avatar = `<span class="check-avatar">${escapeHtml(studentInitials(s) || "?")}</span>`;
      const done = c.checked[s.id] ? " is-done" : "";
      if (type === "check") {
        return `<label class="check-student-row${done}" data-row-student="${escapeHtml(s.id)}">
          ${avatar}<span class="check-name">${name}</span>
          <input type="checkbox" data-check-student="${escapeHtml(s.id)}"${c.checked[s.id] ? " checked" : ""} /></label>`;
      }
      const btns = choices.map((o) =>
        `<button type="button" class="choice-btn${c.checked[s.id] === o.key ? " is-on" : ""}" data-choice-student="${escapeHtml(s.id)}" data-choice="${escapeHtml(o.key)}" data-kind="${escapeHtml(o.key)}">${escapeHtml(type === "yesno" ? o.label : o.key)}</button>`).join("");
      return `<div class="check-student-row${done}" data-row-student="${escapeHtml(s.id)}">${avatar}<span class="check-name">${name}</span><span class="choice-group">${btns}</span></div>`;
    }).join("");
    const legend = type === "abc" && choices.some((o) => o.label)
      ? `<div class="check-legend">${choices.filter((o) => o.label).map((o) => `<span><b>${escapeHtml(o.key)}</b> ${escapeHtml(o.label)}</span>`).join("")}</div>`
      : "";
    openModal(`${c.title} · ${c.className}`, `
      <div class="check-summary">
        <div class="check-progress big"><span id="checkBar"></span></div>
        <p id="checkCounter"></p>
      </div>
      ${legend}
      <div class="check-student-list" data-check-id="${escapeHtml(c.id)}">${rows || '<p class="check-empty">Nessun alunno.</p>'}</div>
      <p class="check-hint">💾 Si salva da solo quando chiudi.</p>`);
    styleCheckModal();
    const updateCounter = () => {
      const vals = Object.values(c.checked).filter(Boolean);
      let txt = `<b>${vals.length}</b> su ${students.length}`;
      if (type !== "check") {
        const parts = choices.map((o) => `${escapeHtml(type === "yesno" ? o.label : o.key)}: <b>${vals.filter((v) => v === o.key).length}</b>`);
        txt += ` · ${parts.join(" · ")}`;
      }
      document.getElementById("checkCounter").innerHTML = txt;
      document.getElementById("checkBar").style.width = `${students.length ? (vals.length / students.length) * 100 : 0}%`;
    };
    updateCounter();
    const list = modalBodyEl.querySelector(".check-student-list");
    const markRow = (sid) => {
      const row = list.querySelector(`[data-row-student="${CSS.escape(sid)}"]`);
      if (row) row.classList.toggle("is-done", Boolean(c.checked[sid]));
    };
    list.addEventListener("change", (e) => {
      const cb = e.target.closest("[data-check-student]");
      if (!cb) return;
      c.checked[cb.dataset.checkStudent] = cb.checked;
      markRow(cb.dataset.checkStudent);
      updateCounter();
    });
    list.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-choice-student]");
      if (!btn) return;
      const sid = btn.dataset.choiceStudent;
      c.checked[sid] = c.checked[sid] === btn.dataset.choice ? "" : btn.dataset.choice; // secondo clic = toglie
      btn.parentElement.querySelectorAll(".choice-btn").forEach((b) =>
        b.classList.toggle("is-on", b.dataset.choice === c.checked[sid]));
      markRow(sid);
      updateCounter();
    });
    onModalClose = () => { persistChecklist(c); };
  }

  async function deleteCheck(id) {
    const c = (checklists || []).find((x) => x.id === id);
    if (!c || !confirm(`Eliminare il check «${c.title}»?`)) return;
    checklists = checklists.filter((x) => x.id !== id);
    writeLocalChecks();
    try { await window.FirebaseService.deleteChecklist(id); } catch (err) { console.error(err); }
    showChecksList();
  }

  document.getElementById("viewChecksBtn").addEventListener("click", showChecksList);
  modalBodyEl.addEventListener("click", (e) => {
    const t = e.target;
    const seg = t.closest(".seg-btn");
    if (seg) {
      seg.parentElement.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("is-on", b === seg));
      document.getElementById("abcOptions").hidden = seg.dataset.type !== "abc";
    }
    else if (t.closest("#addCheckBtn")) showAddCheck();
    else if (t.id === "checkCancelBtn") showChecksList();
    else if (t.id === "checkCreateBtn") createCheck();
    else if (t.id === "addOptBtn") {
      const rows = document.getElementById("abcOptionRows");
      if (rows.children.length < 10) rows.insertAdjacentHTML("beforeend", optionRowHTML(String.fromCharCode(65 + rows.children.length)));
    }
    else if (t.closest("[data-open-check]")) openCheck(t.closest("[data-open-check]").dataset.openCheck);
    else if (t.closest("[data-delete-check]")) deleteCheck(t.closest("[data-delete-check]").dataset.deleteCheck);
  });

  function renderRoster() {
    document.getElementById("checkActions").hidden = currentClass === "ALL";
    addStudentBtn.hidden = allProfiles.some((p) => p.isTestProfile);
    schoolImportBtn.hidden = !["3A", "3B"].includes(currentClass);

    const list = getStudentsForClass(currentClass);
    rosterTitleEl.textContent = currentClass === "ALL" ? "Tutti gli alunni" : `Classe ${currentClass}`;
    rosterCountEl.textContent = `${list.length} alunn${list.length === 1 ? "o" : "i"}`;
    if (!list.length) {
      rosterGridEl.innerHTML = "";
      emptyStateEl.hidden = false;
      const p = emptyStateEl.querySelector("p");
      if (p) {
        p.textContent = roster
          ? "Nessun alunno qui."
          : "Collega Classroom Manager (banner qui sopra) per importare l'elenco degli alunni.";
      }
      return;
    }
    emptyStateEl.hidden = true;
    rosterGridEl.innerHTML = list.map((s) => rosterCardHTML(s)).join("");
  }

  function rosterCardHTML(s) {
    const cls = getClassValue(s);
    const color = classColor(cls);
    const initials = studentInitials(s);
    const photo = s.photoUrl
      ? `<img class="roster-photo" src="${escapeHtml(s.photoUrl)}" alt="" />`
      : `<div class="roster-photo">${escapeHtml(initials || "?")}</div>`;
    const testBadge = s.isTestProfile ? `<span class="test-badge">prova</span>` : "";
    // Pallino verde: almeno una risposta del questionario è già stata
    // integrata in questa scheda (vedi linkedResponseId, impostato da
    // reconcile()/associateResponseToProfile in app.js).
    const questBadge = s.linkedResponseId
      ? `<span class="roster-quest-badge" title="Ha compilato il questionario">✓</span>`
      : "";
    return `
      <div class="roster-card" role="button" tabindex="0" data-id="${s.id}" style="--chip-color:${color}">
        ${questBadge}
        ${photo}
        <div class="roster-name">${escapeHtml(studentDisplayName(s))}${testBadge}</div>
        <div class="roster-sub">${escapeHtml(cls || "—")}</div>
      </div>`;
  }

  rosterGridEl.addEventListener("click", (e) => {
    const card = e.target.closest(".roster-card");
    if (!card) return;
    openStudentFromRoster(card.dataset.id);
  });

  rosterGridEl.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const card = e.target.closest(".roster-card");
    if (!card) return;
    e.preventDefault();
    openStudentFromRoster(card.dataset.id);
  });

  // ---------------------------------------------------------------------
  // PROFILO DI PROVA (l'unico che si può creare/eliminare da qui)
  // ---------------------------------------------------------------------
  addStudentBtn.addEventListener("click", () => {
    addStudentCard.hidden = !addStudentCard.hidden;
    if (!addStudentCard.hidden) {
      if (currentClass !== "ALL") newClassName.value = currentClass;
      newFirstName.focus();
    }
  });

  cancelAddStudentBtn.addEventListener("click", () => {
    addStudentCard.hidden = true;
    newFirstName.value = "";
    newLastName.value = "";
  });

  createStudentBtn.addEventListener("click", async () => {
    const firstName = newFirstName.value.trim();
    const lastName = newLastName.value.trim();
    const className = newClassName.value;
    if (!firstName || !lastName) {
      alert("Inserisci nome e cognome per il profilo di prova.");
      return;
    }
    if (allProfiles.some((p) => p.isTestProfile)) {
      alert("Hai già un profilo di prova. Eliminalo prima di crearne uno nuovo.");
      return;
    }
    const fullName = `${lastName} ${firstName}`;
    const id = `test-${slugify(fullName) || "prova"}`;
    createStudentBtn.disabled = true;
    try {
      await window.FirebaseService.seedProfile(id, {
        firstName, lastName, className, fullName,
        displayName: `${firstName} ${(lastName[0] || "").toUpperCase()}.`,
        isTestProfile: true
      });
      allProfiles.push({ id, firstName, lastName, className, fullName, isTestProfile: true });
      addStudentCard.hidden = true;
      newFirstName.value = "";
      newLastName.value = "";
      computeDerivedLists();
      renderClassTabs();
      renderRoster();
      openStudentFromRoster(id);
    } catch (error) {
      console.error(error);
      alert("Non sono riuscita a creare il profilo di prova. Controlla le regole di Firestore (collezione \"profiles\").");
    } finally {
      createStudentBtn.disabled = false;
    }
  });

  // ---------------------------------------------------------------------
  // RICERCA (sempre visibile in alto)
  // ---------------------------------------------------------------------
  searchInput.addEventListener("input", () => {
    clearTimeout(searchDebounce);
    const query = searchInput.value.trim().toLowerCase();
    if (!query) {
      hideSearchResults();
      return;
    }
    searchDebounce = setTimeout(() => runSearch(query), 120);
  });

  function runSearch(query) {
    const matches = allStudents
      .filter((s) => studentDisplayName(s).toLowerCase().includes(query) || getClassValue(s).toLowerCase().includes(query))
      .slice(0, 8);
    if (!matches.length) {
      searchResultsEl.innerHTML = `<div class="search-result-item">Nessun alunno trovato.</div>`;
      searchResultsEl.hidden = false;
      return;
    }
    searchResultsEl.innerHTML = matches.map((s) => `
      <div class="search-result-item" data-id="${s.id}">
        <span>${escapeHtml(studentDisplayName(s))}</span>
        <span class="search-result-badge">${escapeHtml(getClassValue(s) || "—")}</span>
      </div>`).join("");
    searchResultsEl.hidden = false;
  }

  function hideSearchResults() {
    searchResultsEl.hidden = true;
    searchResultsEl.innerHTML = "";
  }

  searchResultsEl.addEventListener("click", (e) => {
    const item = e.target.closest(".search-result-item[data-id]");
    if (!item) return;
    openStudentFromSearch(item.dataset.id);
    searchInput.value = "";
    hideSearchResults();
  });

  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      hideSearchResults();
      searchInput.blur();
    }
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".search-wrap")) hideSearchResults();
    if (!e.target.closest(".queue-associate-wrap")) {
      document.querySelectorAll(".queue-associate-results").forEach((el) => { el.hidden = true; });
    }
  });

  // ---------------------------------------------------------------------
  // NAVIGAZIONE TRA ALUNNI (frecce laterali + tastiera)
  // ---------------------------------------------------------------------
  function openStudentFromRoster(id) {
    navContext = getStudentsForClass(currentClass).map((s) => s.id);
    goToStudent(id);
    showView("detail");
  }

  function openStudentFromSearch(id) {
    currentClass = "ALL";
    renderClassTabs();
    navContext = getStudentsForClass("ALL").map((s) => s.id);
    goToStudent(id);
    showView("detail");
  }

  // Apre un alunno (su tutti gli alunni) direttamente su una sezione precisa,
  // es. dalla modale "chi fa questo hobby" → tab Hobby.
  function openStudentInSection(id, sectionId) {
    openStudentFromSearch(id);
    if (sectionId && sectionId !== currentSectionId) {
      currentSectionId = sectionId;
      renderTabs();
      renderSectionContent();
    }
  }

  // keepSection=true quando si passa da un alunno all'altro con le frecce
  // (si resta sulla stessa scheda, es. da Rendimento a Rendimento); quando si
  // apre un alunno dal roster o dalla ricerca si riparte invece da "habits".
  function goToStudent(id, keepSection) {
    currentStudentId = id;
    if (!keepSection) currentSectionId = "habits";
    renderStudentHead();
    renderFooterAction();
    renderTabs();
    renderSectionContent();
    updateNavArrowsState();
    resetFooterHint();
  }

  // Piccola animazione direzionale sulla scheda quando si passa all'alunno
  // successivo/precedente, per far percepire che è la stessa scheda che
  // "scorre" verso il prossimo alunno, non una schermata nuova.
  function playCardTransition(direction) {
    const card = detailViewEl.querySelector(".student-card");
    if (!card) return;
    card.classList.remove("nav-enter-left", "nav-enter-right");
    void card.offsetWidth; // forza il reflow per far ripartire l'animazione
    card.classList.add(direction === "prev" ? "nav-enter-left" : "nav-enter-right");
  }

  function updateNavArrowsState() {
    const index = navContext.indexOf(currentStudentId);
    prevArrow.disabled = index <= 0;
    nextArrow.disabled = index < 0 || index >= navContext.length - 1;
    const posEl = document.getElementById("studentPosition");
    if (posEl) {
      const where = currentClass === "ALL" ? "su tutti gli alunni" : `nella classe ${currentClass}`;
      posEl.textContent = index >= 0 ? `Alunno ${index + 1} di ${navContext.length} ${where}` : "";
    }
  }

  prevArrow.addEventListener("click", () => {
    const index = navContext.indexOf(currentStudentId);
    if (index > 0) {
      goToStudent(navContext[index - 1], true);
      playCardTransition("prev");
    }
  });

  nextArrow.addEventListener("click", () => {
    const index = navContext.indexOf(currentStudentId);
    if (index >= 0 && index < navContext.length - 1) {
      goToStudent(navContext[index + 1], true);
      playCardTransition("next");
    }
  });

  document.addEventListener("keydown", (e) => {
    if (currentView !== "detail") return;
    const tag = (e.target.tagName || "").toLowerCase();
    if (["input", "textarea", "select"].includes(tag)) return;
    if (e.key === "ArrowLeft") prevArrow.click();
    if (e.key === "ArrowRight") nextArrow.click();
  });

  backToRosterBtn.addEventListener("click", () => {
    showView("roster");
    renderRoster();
  });

  // ---------------------------------------------------------------------
  // TESTATA SCHEDA ALUNNO (foto, nome, classe, nome preferito)
  // ---------------------------------------------------------------------
  function renderStudentHead() {
    const student = getStudentById(currentStudentId);
    if (!student) return;
    const cls = getClassValue(student);
    const color = classColor(cls);
    const initials = studentInitials(student);
    const photoHTML = student.photoUrl
      ? `<img class="photo-circle" id="photoImg" src="${escapeHtml(student.photoUrl)}" alt="Foto di ${escapeHtml(studentDisplayName(student))}" />`
      : `<div class="photo-circle" id="photoImg" role="button" tabindex="0">${escapeHtml(initials || "?")}</div>`;

    const locked = isActiveRosterProfile(student);
    const classBadgeHTML = locked
      ? `<span class="class-badge" style="--chip-color:${color}" title="Classe gestita in Classroom Manager">${escapeHtml(cls || "—")}</span>`
      : slot("className", "select", student.className, { placeholder: cls || "—", extraClass: "class-badge", style: `--chip-color:${color}` });
    const testBadge = student.isTestProfile ? `<span class="test-badge">profilo di prova</span>` : "";
    const talkDone = student.privateTalk === true;

    studentHeadEl.innerHTML = `
      <div class="photo-wrap">
        ${photoHTML}
      </div>
      <div class="student-meta">
        <div class="student-position" id="studentPosition"></div>
        <div class="student-name-row">
          <h2>${escapeHtml(studentDisplayName(student))}</h2>
          ${classBadgeHTML}${testBadge}
          ${parentEnvelopeHTML(student)}
        </div>
        <div class="student-preferred">Si fa chiamare ${slot("preferredName", "text", student.preferredName, { placeholder: "…" })}</div>
      </div>
      <div class="talk-box">
        <label class="talk-check" title="Colloquio privato avuto">
          <input type="checkbox" id="privateTalkCheck"${talkDone ? " checked" : ""} /> Colloquio privato
        </label>
        ${talkDone ? `<input type="date" class="talk-date" id="privateTalkDate" value="${escapeHtml(student.privateTalkDate || "")}" aria-label="Data del colloquio" />` : ""}
      </div>
      ${parentNotesPanelHTML(student)}`;

    bindParentNotes();

    // Gestione foto temporaneamente disattivata (i pulsanti sono stati tolti;
    // handlePhotoFile/removePhoto restano pronti per quando servirà di nuovo).

    const talkCheck = document.getElementById("privateTalkCheck");
    talkCheck.addEventListener("change", async () => {
      const id = currentStudentId;
      const payload = talkCheck.checked
        ? { privateTalk: true, privateTalkDate: todayISO() }
        : { privateTalk: false, privateTalkDate: "" };
      try {
        await window.FirebaseService.updateProfile(id, payload);
        updateLocalStudent(id, payload);
      } catch (error) {
        console.error(error);
        flashFooter("⚠️ Colloquio non salvato: controlla la connessione.", 3500);
        talkCheck.checked = !talkCheck.checked;
        return;
      }
      if (id === currentStudentId) renderStudentHead();
    });
    const talkDate = document.getElementById("privateTalkDate");
    if (talkDate) {
      talkDate.addEventListener("change", async () => {
        const id = currentStudentId;
        const payload = { privateTalkDate: talkDate.value };
        try {
          await window.FirebaseService.updateProfile(id, payload);
          updateLocalStudent(id, payload);
        } catch (error) {
          console.error(error);
          flashFooter("⚠️ Data non salvata: controlla la connessione.", 3500);
        }
      });
    }
  }

  // ---------------------------------------------------------------------
  // BUSTA "DA DIRE AI GENITORI": lista di cose da comunicare; quando una è
  // spuntata si segnano la data e il modo (campo "parentNotes" sul profilo).
  // ---------------------------------------------------------------------
  const PARENT_NOTE_CHANNELS = [
    ["telefono", "📞 Telefono"],
    ["email", "✉️ Email"],
    ["colloquio", "🤝 Colloquio"],
    ["registro", "📒 Nota sul registro"],
    ["altro", "Altro"],
  ];
  let parentNotesOpenFor = null; // id dell'alunno con la busta aperta

  function parentNotesOf(student) {
    return student && Array.isArray(student.parentNotes) ? student.parentNotes : [];
  }

  function parentEnvelopeHTML(student) {
    const pending = parentNotesOf(student).filter((n) => !n.done).length;
    const open = parentNotesOpenFor === student.id;
    const label = `Da dire ai genitori${pending ? ` (${pending} da comunicare)` : ""}`;
    // Con cose da dire la busta è aperta e spunta il foglio a righe,
    // altrimenti è la stessa busta ma chiusa.
    const art = pending
      ? `<svg viewBox="0 0 60 72" aria-hidden="true">
          <path class="env-back" d="M0 31 L30 1 L60 31 Z" />
          <rect class="env-back" x="0" y="30" width="60" height="30" />
          <g class="env-letter">
            <rect class="env-paper" x="3" y="12" width="54" height="46" />
            <path class="env-lines" d="M7 19H53 M7 25H53 M7 31H53 M7 37H53 M7 43H53 M7 49H53" />
            <path class="env-margin" d="M12 12V58" />
          </g>
          <path class="env-side" d="M0 30 L32 51 L0 70 Z M60 30 L28 51 L60 70 Z" />
          <path class="env-bottom" d="M0 68 L30 46 L60 68 Q59 70 56 70 H4 Q1 70 0 68 Z" />
        </svg>`
      : `<svg viewBox="0 28 60 44" aria-hidden="true">
          <rect class="env-back" x="0" y="30" width="60" height="40" rx="4" />
          <path class="env-side" d="M0 30 L32 51 L0 70 Z M60 30 L28 51 L60 70 Z" />
          <path class="env-bottom" d="M0 68 L30 46 L60 68 Q59 70 56 70 H4 Q1 70 0 68 Z" />
          <path class="env-lid" d="M1 30 H59 L33 52 Q30 54 27 52 Z" />
        </svg>`;
    return `<button type="button" class="parent-envelope${pending ? " has-mail" : ""}" id="parentEnvelopeBtn" aria-expanded="${open}" aria-label="${label}" title="${label}">
      ${art}
      ${pending ? `<span class="parent-count">${pending}</span>` : ""}
    </button>`;
  }

  function parentNoteRowHTML(note) {
    const options = PARENT_NOTE_CHANNELS
      .map(([value, text]) => `<option value="${value}"${note.how === value ? " selected" : ""}>${text}</option>`)
      .join("");
    const details = note.done
      ? `<div class="parent-note-details">
          <label>Comunicata il <input type="date" class="parent-note-date" value="${escapeHtml(note.date || "")}" /></label>
          <label>tramite <select class="parent-note-how"><option value="">scegli…</option>${options}</select></label>
        </div>`
      : "";
    return `<li class="parent-note${note.done ? " done" : ""}" data-note-id="${escapeHtml(note.id)}">
      <div class="parent-note-main">
        <input type="checkbox" class="parent-note-check" aria-label="Comunicata"${note.done ? " checked" : ""} />
        <span class="parent-note-text" tabindex="0" role="button" title="Clicca per modificare">${escapeHtml(note.text)}</span>
      </div>
      <button type="button" class="parent-note-delete" aria-label="Elimina" title="Elimina">✕</button>
      ${details}
    </li>`;
  }

  function parentNotesPanelHTML(student) {
    if (parentNotesOpenFor !== student.id) return "";
    const notes = parentNotesOf(student);
    const list = notes.length
      ? `<ul class="parent-note-list">${notes.map(parentNoteRowHTML).join("")}</ul>`
      : `<p class="parent-note-empty">Ancora niente da dire ai genitori.</p>`;
    return `<div class="parent-letter" id="parentNotesPanel">
      <h3>Da dire ai genitori</h3>
      ${list}
      <form class="parent-note-add" id="parentNoteForm">
        <input type="text" id="parentNoteInput" placeholder="Nuova cosa da dire…" autocomplete="off" />
        <button type="submit">+ Aggiungi</button>
      </form>
    </div>`;
  }

  // Ridisegna la testata (e rimette "Alunno x di y", che vive lì dentro)
  function refreshStudentHead() {
    renderStudentHead();
    updateNavArrowsState();
  }

  async function saveParentNotes(id, notes) {
    const previous = parentNotesOf(getStudentById(id));
    updateLocalStudent(id, { parentNotes: notes });
    try {
      await window.FirebaseService.updateProfile(id, { parentNotes: notes });
    } catch (error) {
      console.error(error);
      updateLocalStudent(id, { parentNotes: previous });
      if (id === currentStudentId) refreshStudentHead();
      flashFooter("⚠️ Non salvato: controlla la connessione.", 3500);
    }
  }

  function bindParentNotes() {
    const id = currentStudentId;
    document.getElementById("parentEnvelopeBtn").addEventListener("click", () => {
      parentNotesOpenFor = parentNotesOpenFor === id ? null : id;
      refreshStudentHead();
      document.getElementById("parentEnvelopeBtn").focus();
    });

    const panel = document.getElementById("parentNotesPanel");
    if (!panel) return;

    const notes = () => parentNotesOf(getStudentById(id));
    const patch = (noteId, changes) => notes().map((n) => (n.id === noteId ? { ...n, ...changes } : n));
    // Per aggiunte, spunte ed eliminazioni serve anche ridisegnare la lista
    const saveAndRender = (list) => {
      saveParentNotes(id, list);
      refreshStudentHead();
    };

    document.getElementById("parentNoteForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const text = document.getElementById("parentNoteInput").value.trim();
      if (!text) return;
      const noteId = `pn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      saveAndRender([...notes(), { id: noteId, text, done: false, date: "", how: "" }]);
      document.getElementById("parentNoteInput").focus();
    });

    // Clic sul testo: si continua a scrivere lì. Invio o clic fuori salva,
    // Esc annulla. Non ridisegna la lista, così il clic fuori non va perso.
    const editText = (span, noteId) => {
      const original = span.textContent;
      const textarea = document.createElement("textarea");
      textarea.className = "parent-note-editor";
      textarea.value = original;
      textarea.rows = Math.max(1, Math.ceil(original.length / 50));
      span.hidden = true;
      span.after(textarea);
      textarea.focus();
      textarea.setSelectionRange(original.length, original.length);

      let settled = false;
      const finish = (save) => {
        if (settled) return;
        settled = true;
        const text = textarea.value.trim();
        textarea.remove();
        span.hidden = false;
        if (save && text && text !== original) {
          span.textContent = text;
          saveParentNotes(id, patch(noteId, { text }));
        }
      };
      textarea.addEventListener("blur", () => finish(true));
      textarea.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); finish(true); }
        if (e.key === "Escape") finish(false);
      });
    };

    panel.querySelectorAll(".parent-note").forEach((row) => {
      const noteId = row.dataset.noteId;
      const span = row.querySelector(".parent-note-text");
      span.addEventListener("click", () => editText(span, noteId));
      span.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); editText(span, noteId); }
      });
      row.querySelector(".parent-note-check").addEventListener("change", (e) => {
        const done = e.target.checked;
        const note = notes().find((n) => n.id === noteId);
        // Togliendo la spunta, data e modo restano salvati se serve rimetterla
        saveAndRender(patch(noteId, { done, date: note.date || (done ? todayISO() : "") }));
      });
      row.querySelector(".parent-note-delete").addEventListener("click", () => {
        if (!confirm("Eliminare questa voce? Non si può annullare.")) return;
        saveAndRender(notes().filter((n) => n.id !== noteId));
      });
      const date = row.querySelector(".parent-note-date");
      if (date) date.addEventListener("change", () => saveParentNotes(id, patch(noteId, { date: date.value })));
      const how = row.querySelector(".parent-note-how");
      if (how) how.addEventListener("change", () => saveParentNotes(id, patch(noteId, { how: how.value })));
    });
  }

  // Data di oggi (fuso locale) in formato YYYY-MM-DD
  function todayISO() {
    const d = new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 10);
  }

  // Elimina/Gestisci in fondo alla scheda: link a Classroom Manager per gli alunni reali,
  // pulsante di eliminazione vero per il profilo di prova o i profili archiviati.
  function renderFooterAction() {
    const student = getStudentById(currentStudentId);
    if (!student) { detailFooterActionEl.innerHTML = ""; return; }
    if (isActiveRosterProfile(student)) {
      detailFooterActionEl.innerHTML = `<a class="footer-link" href="https://paolafatigato.github.io/Class-Manager/" target="_blank" rel="noopener">Gestisci l'elenco in Classroom Manager ↗</a>`;
    } else {
      const label = student.isTestProfile ? "Elimina profilo di prova" : "Elimina scheda";
      detailFooterActionEl.innerHTML = `<button type="button" class="link-danger" id="deleteStudentBtn">${label}</button>`;
      document.getElementById("deleteStudentBtn").addEventListener("click", handleDeleteCurrentStudent);
    }
  }

  async function handleDeleteCurrentStudent() {
    const student = getStudentById(currentStudentId);
    if (!student) return;
    const confirmed = confirm(`Eliminare definitivamente la scheda di ${studentDisplayName(student)}? L'operazione non si può annullare.`);
    if (!confirmed) return;
    try {
      await window.FirebaseService.deleteProfile(currentStudentId);
      await window.FirebaseService.deletePhoto(currentStudentId);
      allProfiles = allProfiles.filter((p) => p.id !== currentStudentId);
      computeDerivedLists();
      renderClassTabs();
      renderQueuePills();
      showView("roster");
      renderRoster();
    } catch (error) {
      console.error(error);
      alert("Non sono riuscita a eliminare la scheda. Controlla le regole di Firestore.");
    }
  }

  // ---------------------------------------------------------------------
  // FOTO: compressione lato client + upload su Storage
  // ---------------------------------------------------------------------
  function compressImage(file, maxSizeArg) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const maxSize = maxSizeArg || 480;
          let { width, height } = img;
          if (width > height) {
            if (width > maxSize) { height *= maxSize / width; width = maxSize; }
          } else if (height > maxSize) {
            width *= maxSize / height; height = maxSize;
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, width, height);
          canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Compressione non riuscita."))), "image/jpeg", 0.82);
        };
        img.onerror = () => reject(new Error("Immagine non valida."));
        img.src = e.target.result;
      };
      reader.onerror = () => reject(new Error("Lettura del file non riuscita."));
      reader.readAsDataURL(file);
    });
  }

  async function handlePhotoFile(file) {
    if (!file.type || !file.type.startsWith("image/")) {
      alert("Seleziona un file immagine.");
      return;
    }
    const uploadingMsg = document.getElementById("uploadingMsg");
    if (uploadingMsg) uploadingMsg.hidden = false;
    try {
      const blob = await compressImage(file);
      const url = await window.FirebaseService.uploadPhoto(currentStudentId, blob);
      await window.FirebaseService.updateProfile(currentStudentId, { photoUrl: url });
      updateLocalStudent(currentStudentId, { photoUrl: url });
      renderStudentHead();
      renderRoster();
    } catch (error) {
      console.error(error);
      alert("Non sono riuscita a caricare la foto: " + error.message);
      if (uploadingMsg) uploadingMsg.hidden = true;
    }
  }

  async function removePhoto() {
    if (!currentStudentId) return;
    if (!confirm("Rimuovere la foto di questo alunno?")) return;
    try {
      await window.FirebaseService.deletePhoto(currentStudentId);
      await window.FirebaseService.updateProfile(currentStudentId, { photoUrl: "" });
      updateLocalStudent(currentStudentId, { photoUrl: "" });
      renderStudentHead();
      renderRoster();
    } catch (error) {
      console.error(error);
      alert("Non sono riuscita a rimuovere la foto.");
    }
  }

  // ---------------------------------------------------------------------
  // TAB DI SEZIONE
  // ---------------------------------------------------------------------
  // ---------------------------------------------------------------------
  // COMPLETAMENTO SEZIONI (per il bordo colorato sulle linguette) — conta
  // sia i dati arrivati dal questionario sia quelli scritti da te: quello
  // che conta è se la sezione ha effettivamente contenuto, non la fonte.
  // "events" non ha un concetto di "% compilata" (è un log) e resta escluso.
  // ---------------------------------------------------------------------
  function hasValue(student, key) {
    const v = student[key];
    if (v === undefined || v === null) return false;
    if (typeof v === "string") return v.trim().length > 0;
    return true;
  }

  // Un blocco di testo libero (editableText) conta come compilato se la
  // docente ha scritto la sua versione, OPPURE se esistono già i dati grezzi
  // del questionario usati come frase di partenza (anche se non ancora
  // "fatta propria" scrivendoci sopra).
  function editableSlotFilled(student, field, seedKeys) {
    if (hasValue(student, field)) return true;
    return (seedKeys || []).some((k) => hasValue(student, k));
  }

  function sectionCompletionRatio(sectionId, student) {
    let filled = 0;
    let total = 0;
    const mark = (isFilled) => { total += 1; if (isFilled) filled += 1; };

    if (sectionId === "habits") {
      mark(editableSlotFilled(student, "noteHomeLife", ["livesWith", "languagesHome"]));
      mark(editableSlotFilled(student, "noteStudyHabits", ["studyPlace", "studyHelper", "studyOther"]));
      mark(editableSlotFilled(student, "noteSleepScreen", ["screenTime", "homeworkStart", "bedTime", "wakeTime", "sleepHours"]));
      mark(hasValue(student, "nationality"));
      mark(hasValue(student, "dreamJob"));
      mark(hasValue(student, "school1"));
      mark(hasValue(student, "teacherNotes"));
      mark(editableSlotFilled(student, "noteHobbiesMain", ["hobbySummary", "weekendLove"]));
      mark(editableSlotFilled(student, "noteHobbiesGood", ["goodAt1", "goodAt2", "goodAt3"]));
      mark(editableSlotFilled(student, "noteHobbiesHard", ["difficult1", "difficult2", "difficult3"]));
    } else if (sectionId === "subjects") {
      mark(hasValue(student, "favoriteSubject"));
      mark(hasValue(student, "favoriteSubjectReason"));
      SUBJECTS.forEach(([key]) => mark(hasValue(student, key)));
      mark(editableSlotFilled(student, "noteEnglishIntro", ["englishFocus", "englishConfidence", "englishYears"]));
      mark(hasValue(student, "englishGoal"));
      mark(hasValue(student, "englishWorry"));
    } else if (sectionId === "lessons") {
      LESSON_STYLES.forEach(([key]) => mark(hasValue(student, key)));
      mark(hasValue(student, "bestLessons"));
    } else if (sectionId === "rendimento") {
      PERF_SKILLS.forEach(([key]) => mark(hasValue(student, key)));
    } else if (sectionId === "behavior") {
      BEHAVIOR_TRAITS.forEach(([key]) => mark(hasValue(student, key)));
    } else {
      return null;
    }

    return total > 0 ? filled / total : 0;
  }

  function renderTabs() {
    const student = getStudentById(currentStudentId);
    const cls = student ? getClassValue(student) : "";
    const color = classColor(cls);
    const activeIdx = Math.max(0, TABS.findIndex((sec) => sec.id === currentSectionId));
    const cardEl = sectionTabsEl.closest(".student-card");
    if (cardEl) {
      cardEl.style.setProperty("--cls", color);
      cardEl.classList.toggle("is-profile", currentSectionId === "habits");
    }
    sectionTabsEl.style.setProperty("--tab-color", color);
    sectionTabsEl.style.setProperty("--tab-count", String(TABS.length));
    sectionTabsEl.style.setProperty("--tab-idx", String(activeIdx));
    // Il DOM viene creato una volta sola e poi aggiornato in place,
    // così le transizioni CSS (pallino che scorre) funzionano.
    if (sectionTabsEl.querySelectorAll(".pano-tab-btn").length !== TABS.length) {
      sectionTabsEl.innerHTML = TABS.map((sec) => `
      <li class="pano-tab">
        <button type="button" class="pano-tab-btn" data-section="${sec.id}" aria-label="${escapeHtml(sec.label)}" title="${escapeHtml(sec.label)}">
          <span class="pano-tab-icon">${sec.icon}</span>
          <span class="pano-tab-text">${escapeHtml(sec.label)}</span>
        </button>
      </li>`).join("") + `<li class="pano-indicator" aria-hidden="true"></li>`;
    }
    sectionTabsEl.querySelectorAll(".pano-tab-btn").forEach((btn) => {
      const id = btn.dataset.section;
      const isSelected = id === currentSectionId;
      const ratio = student ? sectionCompletionRatio(id, student) : null;
      // Puntino colore classe sulle sezioni compilate almeno al 70%
      btn.classList.toggle("is-selected", isSelected);
      btn.classList.toggle("is-done", !isSelected && ratio !== null && ratio >= 0.7);
      if (isSelected) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    });
  }

  sectionTabsEl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-section]");
    if (!btn) return;
    currentSectionId = btn.dataset.section;
    renderTabs();
    renderSectionContent();
  });

  // ---------------------------------------------------------------------
  // SLOT SINGOLI (valori brevi: classe, nome preferito, materia preferita, link)
  // ---------------------------------------------------------------------
  function displayForField(field, type, rawValue) {
    if (type === "select") return optionLabel(SELECT_OPTIONS_BY_FIELD[field], rawValue, "");
    if (type === "rating") return rawValue ? String(rawValue) : "";
    return flattenValue(rawValue);
  }

  function slot(field, type, rawValue, opts) {
    opts = opts || {};
    const placeholder = opts.placeholder || "…";
    const display = displayForField(field, type, rawValue);
    const isEmpty = !display;
    const extraClass = opts.extraClass ? ` ${opts.extraClass}` : "";
    const style = opts.style ? ` style="${opts.style}"` : "";
    return `<span class="edit-slot${extraClass}${isEmpty ? " empty" : ""}" data-field="${field}" data-type="${type}" data-placeholder="${escapeHtml(placeholder)}" tabindex="0" role="button" aria-label="Modifica"${style}>${escapeHtml(isEmpty ? placeholder : display)}</span>`;
  }

  function quoteBlock(field, rawValue, placeholder) {
    placeholder = placeholder || "Clicca per scrivere…";
    const value = flattenValue(rawValue);
    const isEmpty = !value;
    return `<div class="quote-block${isEmpty ? " empty" : ""}" data-field="${field}" data-type="textarea" data-placeholder="${escapeHtml(placeholder)}" tabindex="0" role="button" aria-label="Modifica">${escapeHtml(isEmpty ? placeholder : value)}</div>`;
  }

  function quoteBlockLabeled(labelText, field, rawValue, placeholder) {
    return `<div class="quote-wrap"><p class="quote-caption">${escapeHtml(labelText)}</p>${quoteBlock(field, rawValue, placeholder)}</div>`;
  }

  function editableText(field, student, seedFn) {
    const has = Object.prototype.hasOwnProperty.call(student, field);
    const text = has ? flattenValue(student[field]) : seedFn(student);
    const placeholder = "Clicca per scrivere…";
    const isEmpty = has && !text;
    const display = isEmpty ? placeholder : text;
    return `<p class="editable-text${isEmpty ? " empty" : ""}" data-field="${field}" data-type="freetext" data-placeholder="${escapeHtml(placeholder)}" tabindex="0" role="button" aria-label="Modifica">${escapeHtml(display)}</p>`;
  }

  // ---------------------------------------------------------------------
  // FRASI DI PARTENZA (finché non viene salvata una versione propria)
  // ---------------------------------------------------------------------
  function homeLifeSeed(s) {
    return `A casa vive con ${s.livesWith || "…"} e si parla ${s.languagesHome || "…"}.`;
  }
  function studyHabitsSeed(s) {
    const label = optionLabel(STUDY_PLACE_OPTIONS, s.studyPlace, "…");
    const other = (s.studyPlace === "Other" || (s.studyOther || "").trim()) ? ` (${s.studyOther || "specifica dove"})` : "";
    return `Studia in genere ${label}${other}, con l'aiuto di ${s.studyHelper || "…"}.`;
  }
  function sleepScreenSeed(s) {
    return `Passa ${s.screenTime || "?"} ore al giorno davanti agli schermi, inizia i compiti alle ${s.homeworkStart || "…"}, va a letto alle ${s.bedTime || "…"} e si sveglia alle ${s.wakeTime || "…"} — circa ${s.sleepHours || "?"} ore di sonno.`;
  }
  function hobbiesMainSeed(s) {
    return `Nel tempo libero ama ${s.hobbySummary || "…"}. Il weekend preferisce ${s.weekendLove || "…"}.`;
  }
  function hobbiesGoodSeed(s) {
    return `È particolarmente brava/o in ${s.goodAt1 || "…"}, ${s.goodAt2 || "…"} e ${s.goodAt3 || "…"}.`;
  }
  function hobbiesHardSeed(s) {
    return `Trova più difficile ${s.difficult1 || "…"}, ${s.difficult2 || "…"} e ${s.difficult3 || "…"}.`;
  }
  function englishIntroSeed(s) {
    const focusLabel = optionLabel(ENGLISH_FOCUS_OPTIONS, s.englishFocus, "…");
    return `Si sente ${s.englishConfidence || "–"}/5 sicura/o in inglese, lo studia da ${s.englishYears || "…"}, con un focus su ${focusLabel}.`;
  }

  // ---------------------------------------------------------------------
  // PALLINI DI VALUTAZIONE (piccoli) + commento libero, ordinati per gradimento
  // ---------------------------------------------------------------------
  function dotsButtonsHTML(value) {
    const val = parseInt(value, 10) || 0;
    let html = "";
    for (let i = 1; i <= 5; i += 1) {
      html += `<button type="button" class="dot${i <= val ? " filled" : ""}" data-dot-value="${i}" aria-label="Voto ${i} su 5"></button>`;
    }
    return html;
  }

  function sortedRatingPairs(pairs, student) {
    return pairs.slice().sort((a, b) => {
      const av = parseInt(student[a[0]], 10) || 0;
      const bv = parseInt(student[b[0]], 10) || 0;
      if (av !== bv) return bv - av;
      return a[1].localeCompare(b[1], "it");
    });
  }

  function ratingListHTML(pairs, student) {
    const sorted = sortedRatingPairs(pairs, student);
    const rows = sorted.map(([key, label]) => {
      const commentField = `${key}Comment`;
      const comment = flattenValue(student[commentField]);
      return `
        <div class="rate-row">
          <span class="rate-label">${escapeHtml(label)}</span>
          <span class="dots-rating" data-field="${key}">${dotsButtonsHTML(student[key])}</span>
          <input type="text" class="rate-comment" data-field="${commentField}" value="${escapeHtml(comment)}" placeholder="commento…" />
        </div>`;
    }).join("");
    return `<div class="rate-list">${rows}</div>`;
  }

  // ---------------------------------------------------------------------
  // CONTENUTO DELLE SEZIONI
  // ---------------------------------------------------------------------
  function renderHabits(s) {
    return originBlockHTML(s)
      + commentRowHTML("Casa", editableText("noteHomeLife", s, homeLifeSeed)
        + `<p class="prose">Lingue a casa (usate nelle statistiche): ${slot("languagesHome", "text", s.languagesHome, { placeholder: "es. Albanese, Italiano" })}</p>`, "cmtHome", s)
      + commentRowHTML("Abitudini di studio", editableText("noteStudyHabits", s, studyHabitsSeed), "cmtStudy", s)
      + commentRowHTML("Sonno e schermi", editableText("noteSleepScreen", s, sleepScreenSeed), "cmtSleep", s)
      + commentRowHTML("Hobby e sport", editableText("noteHobbiesMain", s, hobbiesMainSeed), "cmtHobbiesMain", s)
      + commentRowHTML("In cosa è brava/o", editableText("noteHobbiesGood", s, hobbiesGoodSeed), "cmtHobbiesGood", s)
      + commentRowHTML("Cosa trova difficile", editableText("noteHobbiesHard", s, hobbiesHardSeed), "cmtHobbiesHard", s)
      + commentRowHTML("Dream job", editableText("dreamJob", s, dreamJobSeed), "cmtDreamJob", s)
      + futureSchoolsHTML(s)
      + notesBlockHTML(s);
  }

  // Fino a 3 scuole per l'anno prossimo, in ordine di gradimento
  function futureSchoolsHTML(s) {
    const rows = [1, 2, 3].map((n) => `
      <p class="prose">${n}ª scelta: ${slot("school" + n, "text", s["school" + n], { placeholder: "scuola" })}
        — ${slot("track" + n, "text", s["track" + n], { placeholder: "indirizzo (scientifico, sportivo…)" })}</p>`).join("");
    return commentRowHTML("Scuole per l'anno prossimo (in ordine di gradimento)", rows, "cmtFutureSchools", s);
  }

  function dreamJobSeed() {
    return "Il lavoro dei sogni: …";
  }

  // Riga a due colonne: contenuto a sinistra, spazio per il commento della
  // docente a destra (si salva mentre scrive e quando esce dal campo).
  function commentRowHTML(title, contentHTML, commentField, s) {
    const comment = flattenValue(s[commentField]);
    return `
      <div class="aspect-block">
        <div class="aspect-row${comment.trim() ? " is-open" : ""}">
          <div class="aspect-main aspect-card">
            <span class="notch-spacer" aria-hidden="true"></span>
            <p class="quote-caption">${escapeHtml(title)}</p>
            ${contentHTML}
            <span class="comment-notch" aria-hidden="true"></span>
            <button type="button" class="comment-toggle" aria-label="Aggiungi un commento" title="Aggiungi un commento">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 11h7M8.5 14h4.5"/></svg>
            </button>
          </div>
          <div class="comment-wrap">
            <textarea class="side-comment" data-field="${commentField}" rows="1" placeholder="Commento…" tabindex="${comment.trim() ? 0 : -1}">${escapeHtml(comment)}</textarea>
          </div>
        </div>
      </div>`;
  }

  // Note libere della docente, spostate qui in fondo a "Casa e abitudini"
  // (prima erano in un tab a parte, ora sostituito da "Eventi").
  function notesBlockHTML(s) {
    const has = Object.prototype.hasOwnProperty.call(s, "teacherNotes");
    const placeholder = "Scrivi qui le tue note su questo alunno — osservazioni, colloqui con la famiglia, progressi…";
    const text = has ? flattenValue(s.teacherNotes) : "";
    const isEmpty = !text;
    return `
      <div class="notes-inline-block">
        <p class="quote-caption">Note</p>
        <div class="notes-block${isEmpty ? " empty" : ""}" data-field="teacherNotes" data-type="freetext" data-placeholder="${escapeHtml(placeholder)}" tabindex="0" role="button" aria-label="Modifica note">${escapeHtml(isEmpty ? placeholder : text)}</div>
      </div>`;
  }

  // Nazionalità, e — solo se diversa da quella italiana — da quanti anni in
  // Italia e a che punto è con l'italiano. Dati curati dalla docente.
  function originBlockHTML(s) {
    const born = s.bornInItaly === true;
    let content = `
        <p class="prose">Nazionalità: ${slot("nationality", "text", s.nationality, { placeholder: "…" })}
          <label class="born-check"><input type="checkbox" class="born-in-italy" data-field="bornInItaly"${born ? " checked" : ""} /> nato in Italia</label></p>`;
    if (!born && isForeignNationality(s)) {
      content += `
        <p class="prose">In Italia da ${slot("yearsInItaly", "number", s.yearsInItaly, { placeholder: "…" })} anni</p>
        <p class="prose">Livello di italiano: ${slot("italianLevel", "select", s.italianLevel, { placeholder: "…" })}</p>`;
    }
    return commentRowHTML("Nazionalità", content, "cmtNationality", s);
  }

  function renderSubjects(s) {
    return `
      <p class="prose">Materia preferita: ${slot("favoriteSubject", "select", s.favoriteSubject, { placeholder: "…" })}</p>
      ${quoteBlockLabeled("Perché", "favoriteSubjectReason", s.favoriteSubjectReason)}
      ${ratingListHTML(SUBJECTS, s)}
      <h3 class="page-subhead">💬 Inglese</h3>
      ${editableText("noteEnglishIntro", s, englishIntroSeed)}
      ${quoteBlockLabeled("Vuole imparare", "englishGoal", s.englishGoal)}
      ${quoteBlockLabeled("La preoccupa", "englishWorry", s.englishWorry)}`;
  }

  function renderLessons(s) {
    return `
      ${ratingListHTML(LESSON_STYLES, s)}
      <div class="lesson-best">
        ${quoteBlockLabeled("🏆 La lezione migliore di sempre", "bestLessons", s.bestLessons)}
      </div>`;
  }

  const PERF_SKILLS = [
    ["perfReading", "Leggere", "var(--mint-leaf)"],
    ["perfWriting", "Scrivere", "var(--bright-gold)"],
    ["perfSpeaking", "Parlare", "var(--tiger-flame)"],
    ["perfListening", "Ascoltare", "var(--plum)"],
    ["perfActing", "Recitare", "var(--sky-blue)"],
    ["perfComputer", "PC", "var(--lilac)"]
  ];

  function perfRowHTML(key, label, color, student) {
    const noteField = `${key}Note`;
    const value = student[key] ? parseInt(student[key], 10) : 5;
    const pct = Math.round(((value - 1) / 9) * 100);
    const note = flattenValue(student[noteField]);
    return `
      <div class="perf-row">
        <span class="perf-label">${escapeHtml(label)}</span>
        <input type="range" class="perf-slider" min="1" max="10" step="1" value="${value}" data-field="${key}" style="--fill:${pct}%;--fill-color:${color};" />
        <span class="perf-value">${value}/10</span>
        <input type="text" class="perf-note" data-field="${noteField}" value="${escapeHtml(note)}" placeholder="Note…" />
      </div>`;
  }

  // Ordine: voti di Teacher Registro (elenco verifiche) → competenze →
  // barre da modificare (compatte) → foto delle verifiche.
  function renderRendimento(s) {
    const rows = PERF_SKILLS.map(([key, label, color]) => perfRowHTML(key, label, color, s)).join("");
    return `
      ${renderGradingStatsBlock(s)}
      <div class="stats-section perf-compact-section">
        <h3 class="stats-section-title">🎚️ Abilità</h3>
        <div class="perf-list">${rows}</div>
      </div>
      ${renderTestPhotosBlock(s)}`;
  }

  // ---------------------------------------------------------------------
  // FOTO DELLE VERIFICHE: più foto per alunno, salvate su Storage
  // (studentTests/{alunno}/{foto}.jpg) e elencate nel campo "testPhotos".
  // ---------------------------------------------------------------------
  function renderTestPhotosBlock(s) {
    const photos = Array.isArray(s.testPhotos) ? s.testPhotos : [];
    const thumbs = photos.map((p) => `
      <div class="test-photo">
        <a href="${escapeHtml(p.url)}" target="_blank" rel="noopener"><img src="${escapeHtml(p.url)}" alt="Foto verifica" loading="lazy" /></a>
        <button type="button" class="test-photo-delete" data-photo-id="${escapeHtml(p.id)}" aria-label="Elimina foto" title="Elimina foto">✕</button>
      </div>`).join("");
    return `
      <div class="stats-section">
        <h3 class="stats-section-title">📷 Foto delle verifiche</h3>
        <div class="test-photo-grid">${thumbs}</div>
        <label class="btn btn-outline test-photo-add">+ Aggiungi foto
          <input type="file" id="testPhotoInput" accept="image/*" multiple hidden />
        </label>
        <span class="extra-note" id="testPhotoStatus" hidden>Caricamento…</span>
      </div>`;
  }

  async function handleTestPhotoFiles(files) {
    const studentId = currentStudentId;
    if (!studentId || !files.length) return;
    const statusEl = document.getElementById("testPhotoStatus");
    if (statusEl) statusEl.hidden = false;
    try {
      for (const file of files) {
        if (!file.type || !file.type.startsWith("image/")) continue;
        const blob = await compressImage(file, 1600);
        const photoId = `t${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
        const url = await window.FirebaseService.uploadTestPhoto(studentId, photoId, blob);
        const student = getStudentById(studentId);
        const testPhotos = (Array.isArray(student.testPhotos) ? student.testPhotos : []).concat([{ id: photoId, url }]);
        await window.FirebaseService.updateProfile(studentId, { testPhotos });
        updateLocalStudent(studentId, { testPhotos });
        if (currentStudentId === studentId && currentSectionId === "rendimento") renderSectionContent();
      }
    } catch (error) {
      console.error(error);
      alert("Non sono riuscita a caricare la foto: " + error.message);
      if (statusEl) statusEl.hidden = true;
    }
  }

  async function deleteTestPhoto(photoId) {
    const studentId = currentStudentId;
    const student = getStudentById(studentId);
    if (!student || !confirm("Eliminare questa foto?")) return;
    const testPhotos = (Array.isArray(student.testPhotos) ? student.testPhotos : []).filter((p) => p.id !== photoId);
    try {
      await window.FirebaseService.updateProfile(studentId, { testPhotos });
      updateLocalStudent(studentId, { testPhotos });
      await window.FirebaseService.deleteTestPhoto(studentId, photoId);
      if (currentStudentId === studentId) renderSectionContent();
    } catch (error) {
      console.error(error);
      alert("Non sono riuscita a eliminare la foto.");
    }
  }

  // ---------------------------------------------------------------------
  // VOTI (Teacher Registro) — statistiche di sola lettura per l'alunno
  // aperto, mostrate in fondo al tab "Rendimento". I dati arrivano da
  // gradingBundle (caricato in loadData() insieme a roster/classColorMap)
  // e vengono aggregati da GradingStats.computeStudentStats().
  // ---------------------------------------------------------------------

  // Colore semaforo di un voto, stessa soglia della legenda di Teacher
  // Registro (≥7 buono, 6-6.9 sufficiente, <6 insufficiente). Se scale=100
  // il valore è già una percentuale (usato per le competenze).
  function gradeColor(value, scale) {
    if (value === null || value === undefined) return "rgba(35,40,59,0.25)";
    const v10 = scale === 100 ? value / 10 : value;
    if (v10 >= 7) return "var(--mint-leaf)";
    if (v10 >= 6) return "var(--bright-gold)";
    return "var(--tiger-flame)";
  }

  function gradingBarRowHTML(label, value, max, valueText) {
    const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
    return `
      <div class="bar-row">
        <span class="bar-label">${escapeHtml(label)}</span>
        <div class="bar-track"><span class="bar-fill" style="width:${pct}%;background:${gradeColor(value, max)}"></span></div>
        <span class="bar-value">${escapeHtml(valueText)}</span>
      </div>`;
  }

  function gradeMiniListHTML(items) {
    if (!items.length) return `<p class="stats-empty">Nessun dato.</p>`;
    return `<div class="grade-mini-list">${items.map((r) => `
      <div class="grade-mini-row">
        <span class="grade-mini-dot" style="background:${gradeColor(r.score)}"></span>
        <span class="grade-mini-title">${escapeHtml(r.title)}${r.subject ? ` <em>(${escapeHtml(r.subject)})</em>` : ""}</span>
        <span class="grade-mini-score">${r.score.toFixed(1)}</span>
      </div>`).join("")}</div>`;
  }

  function renderGradingStatsBlock(s) {
    if (!window.GradingStats || !gradingBundle) {
      return `
        <div class="stats-section" style="margin-top:18px;">
          <h3 class="stats-section-title">📊 Voti (Teacher Registro)</h3>
          <p class="stats-empty">Collega Classroom Manager per vedere qui le statistiche sui voti di Teacher Registro.</p>
        </div>`;
    }

    const classId = gradingBundle.classIdByName[(s.className || "").trim().toUpperCase()] || null;
    const stats = window.GradingStats.computeStudentStats(s.fullName, classId, gradingBundle.grading);

    if (!stats.testCount) {
      return `
        <div class="stats-section" style="margin-top:18px;">
          <h3 class="stats-section-title">📊 Voti (Teacher Registro)</h3>
          <p class="stats-empty">Nessuna verifica con un voto trovata per questo alunno in Teacher Registro.</p>
        </div>`;
    }

    const competenciesHTML = stats.competencies.length ? `
      <p class="stats-subtitle" style="margin-top:14px;">Competenze</p>
      <div class="bar-list" style="margin-bottom:6px;">
        ${stats.competencies.map((c) => gradingBarRowHTML(c.name, c.avg, 100, `${Math.round(c.avg)}%`)).join("")}
      </div>` : "";

    // Elenco di tutte le verifiche con il voto, dalla più recente
    const { results } = window.GradingStats.computeStudentResults(s.fullName, classId, gradingBundle.grading);
    const sortedResults = results.slice().sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    const testListHTML = `<div class="grade-mini-list test-grade-list">${sortedResults.map((r) => `
      <div class="grade-mini-row grade-test-row">
        <span class="grade-mini-dot" style="background:${gradeColor(r.score)}"></span>
        <span class="grade-mini-title">${escapeHtml(r.title)}${r.subject ? ` <em>(${escapeHtml(r.subject)})</em>` : ""}</span>
        <span class="grade-test-date">${r.date ? escapeHtml(formatEventDate(r.date)) : ""}</span>
        <span class="grade-mini-score">${r.score.toFixed(1)}</span>
      </div>`).join("")}</div>`;

    return `
      <div class="stats-section" style="margin-top:18px;">
        <h3 class="stats-section-title">📊 Voti (Teacher Registro)</h3>
        <div class="stats-grid" style="margin-bottom:16px;">
          <div class="stat-card">
            <span class="stat-value">${stats.testCount}</span>
            <span class="stat-label">Verifiche svolte</span>
          </div>
          <div class="stat-card">
            <span class="stat-value" style="color:${gradeColor(stats.average)}">${stats.average.toFixed(1)}</span>
            <span class="stat-label">Media generale</span>
          </div>
        </div>
        <p class="stats-subtitle">Verifiche svolte</p>
        ${testListHTML}
        ${competenciesHTML}
      </div>`;
  }

  // ---------------------------------------------------------------------
  // EVENTI: registro di episodi specifici con data (al posto delle vecchie Note,
  // ora spostate in fondo al tab "Casa e abitudini").
  // ---------------------------------------------------------------------
  function todayISO() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function genEventId() {
    return `ev-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function formatEventDate(dateStr) {
    if (!dateStr) return "Senza data";
    try {
      const d = new Date(`${dateStr}T00:00:00`);
      if (Number.isNaN(d.getTime())) return dateStr;
      return d.toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" });
    } catch (e) {
      return dateStr;
    }
  }

  function eventsSortedDesc(s) {
    const events = Array.isArray(s.events) ? s.events.slice() : [];
    return events.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  }

  function eventRowHTML(ev) {
    return `
      <div class="event-row">
        <span class="event-date-badge">${escapeHtml(formatEventDate(ev.date))}</span>
        <p class="event-text" data-event-id="${ev.id}" tabindex="0" role="button" aria-label="Modifica evento">${escapeHtml(ev.text)}</p>
        <button type="button" class="event-delete-btn" data-event-id="${ev.id}" aria-label="Elimina evento" title="Elimina evento">✕</button>
      </div>`;
  }

  function renderEvents(s) {
    const events = eventsSortedDesc(s);
    const list = events.length
      ? `<div class="event-list">${events.map(eventRowHTML).join("")}</div>`
      : `<p class="extra-note">Nessun evento registrato. Aggiungine uno qui sopra: una gita, un colloquio, un episodio da ricordare.</p>`;
    return `
      <div class="event-add-card">
        <div class="event-add-row">
          <input type="date" class="event-date-input" value="${todayISO()}" />
          <input type="text" class="event-text-input" placeholder="Cosa è successo…" />
          <button type="button" class="btn btn-next event-add-btn">+ Aggiungi</button>
        </div>
      </div>
      ${list}`;
  }

  async function saveEvents(events) {
    if (!currentStudentId) return;
    const payload = { events };
    try {
      await window.FirebaseService.updateProfile(currentStudentId, payload);
      updateLocalStudent(currentStudentId, payload);
      renderSectionContent();
    } catch (error) {
      console.error(error);
      alert("Non sono riuscita a salvare l'evento. Controlla la connessione o le regole di Firestore.");
    }
  }

  function addEvent(date, text) {
    const student = getStudentById(currentStudentId);
    if (!student) return;
    const events = Array.isArray(student.events) ? student.events.slice() : [];
    events.push({ id: genEventId(), date: date || todayISO(), text });
    saveEvents(events);
  }

  function deleteEvent(id) {
    const student = getStudentById(currentStudentId);
    if (!student) return;
    if (!confirm("Eliminare questo evento? Non si può annullare.")) return;
    const events = (Array.isArray(student.events) ? student.events : []).filter((ev) => ev.id !== id);
    saveEvents(events);
  }

  function updateEventText(id, text) {
    const student = getStudentById(currentStudentId);
    if (!student) return;
    const events = (Array.isArray(student.events) ? student.events : []).map((ev) => (ev.id === id ? { ...ev, text } : ev));
    saveEvents(events);
  }

  // Modifica in linea del testo di un evento (non passa dal sistema generico
  // activateEditor/commitFieldEdit, pensato per campi piatti sull'alunno:
  // qui il valore vive dentro un elemento dell'array "events").
  function activateEventTextEditor(el) {
    if (el.classList.contains("editing")) return;
    const eventId = el.dataset.eventId;
    const original = el.textContent;
    el.classList.add("editing");
    const textarea = document.createElement("textarea");
    textarea.className = "inline-editor";
    textarea.value = original;
    textarea.rows = Math.min(6, Math.max(2, Math.ceil(original.length / 46)));
    el.innerHTML = "";
    el.appendChild(textarea);
    textarea.focus();
    textarea.select();

    let settled = false;
    const finish = (save) => {
      if (settled) return;
      settled = true;
      el.classList.remove("editing");
      const newText = textarea.value.trim();
      if (save && newText && newText !== original) {
        updateEventText(eventId, newText);
      } else {
        el.textContent = original;
      }
    };
    textarea.addEventListener("blur", () => finish(true));
    textarea.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") { ev.preventDefault(); finish(false); }
      else if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); textarea.blur(); }
    });
  }

  // ---------------------------------------------------------------------
  // COMPORTAMENTO: voto 1-10 a bottoni (come i pulsanti del questionario)
  // + una nota libera per ciascuna dimensione, per annotare episodi specifici.
  // ---------------------------------------------------------------------
  const BEHAVIOR_TRAITS = [
    ["behGeneral", "Comportamento generale"],
    ["behPeers", "Con i compagni"],
    ["behTeachers", "Con gli insegnanti"],
    ["behRules", "Rispetto delle regole"],
    ["behParticipation", "Partecipazione"],
    ["behEffort", "Impegno"],
    ["behDiligence", "Diligenza"],
    ["behAutonomy", "Autonomia"]
  ];

  // Colore del voto: da rosso (1, richiede attenzione) a oro (metà) a verde (10, ottimo).
  function behaviorColorForValue(v) {
    const stops = [[1, [229, 57, 53]], [5.5, [243, 212, 36]], [10, [88, 188, 152]]];
    let lo = stops[0]; let hi = stops[stops.length - 1];
    for (let i = 0; i < stops.length - 1; i += 1) {
      if (v >= stops[i][0] && v <= stops[i + 1][0]) { lo = stops[i]; hi = stops[i + 1]; break; }
    }
    const t = (v - lo[0]) / (hi[0] - lo[0] || 1);
    const rgb = lo[1].map((c, idx) => Math.round(c + (hi[1][idx] - c) * t));
    return `rgb(${rgb.join(",")})`;
  }

  function behaviorButtonsHTML(value) {
    const val = parseInt(value, 10) || 0;
    let html = "";
    for (let i = 1; i <= 10; i += 1) {
      html += `<button type="button" class="behavior-rating-btn${i === val ? " is-selected" : ""}" data-behavior-value="${i}" style="--bar-color:${behaviorColorForValue(i)}" aria-label="Voto ${i} su 10">${i}</button>`;
    }
    return html;
  }

  function behaviorRowHTML(key, label, student, isGeneral) {
    const value = parseInt(student[key], 10) || 0;
    const noteField = `${key}Note`;
    const note = flattenValue(student[noteField]);
    return `
      <div class="behavior-row${isGeneral ? " behavior-row-general" : ""}">
        <div class="behavior-row-head">
          <span class="behavior-label">${escapeHtml(label)}</span>
          <span class="behavior-value">${value ? `${value}/10` : ""}</span>
        </div>
        <div class="behavior-rating" data-field="${key}">${behaviorButtonsHTML(value)}</div>
        <input type="text" class="behavior-note" data-field="${noteField}" value="${escapeHtml(note)}" placeholder="Annota comportamenti specifici che spiegano il voto…" />
      </div>`;
  }

  function renderBehavior(s) {
    const rows = BEHAVIOR_TRAITS.map(([key, label], i) => behaviorRowHTML(key, label, s, i === 0)).join("");
    return `<div class="behavior-list">${rows}</div>`;
  }

  const SECTION_RENDERERS = {
    habits: renderHabits,
    subjects: renderSubjects,
    lessons: renderLessons,
    rendimento: renderRendimento,
    behavior: renderBehaviorAndEvents
  };

  function renderBehaviorAndEvents(s) {
    return `<h3 class="page-subhead" style="margin-top:0">🗓️ Eventi</h3>` + renderEvents(s) + `<h3 class="page-subhead">🧭 Comportamento</h3>` + renderBehavior(s);
  }

  function renderSectionContent() {
    const student = getStudentById(currentStudentId);
    if (!student) return;
    const renderer = SECTION_RENDERERS[currentSectionId];
    sectionContentEl.innerHTML = renderer ? renderer(student) : "";
  }

  // ---------------------------------------------------------------------
  // MODIFICA IN LINEA: clic su testo/parola → campo di modifica
  // ---------------------------------------------------------------------
  function activateEditor(el) {
    if (el.classList.contains("editing")) return;
    const field = el.dataset.field;
    const type = el.dataset.type;
    const student = getStudentById(currentStudentId);
    if (!student) return;
    const rawValue = student[field];
    el.classList.add("editing");
    const originalHTML = el.innerHTML;
    let inputEl;

    if (type === "select") {
      const options = SELECT_OPTIONS_BY_FIELD[field] || [];
      inputEl = document.createElement("select");
      inputEl.innerHTML = `<option value="">—</option>` +
        options.map(([v, l]) => `<option value="${escapeHtml(v)}"${v === rawValue ? " selected" : ""}>${escapeHtml(l)}</option>`).join("");
    } else if (type === "time") {
      inputEl = document.createElement("input");
      inputEl.type = "time";
      inputEl.value = rawValue || "";
    } else if (type === "number") {
      inputEl = document.createElement("input");
      inputEl.type = "number";
      inputEl.min = "0";
      inputEl.step = "1";
      inputEl.value = rawValue || "";
    } else if (type === "textarea") {
      inputEl = document.createElement("textarea");
      inputEl.value = flattenValue(rawValue);
      inputEl.rows = Math.min(10, Math.max(3, Math.ceil(inputEl.value.length / 46)));
    } else if (type === "freetext") {
      inputEl = document.createElement("textarea");
      inputEl.value = el.classList.contains("empty") ? "" : el.textContent;
      inputEl.rows = Math.min(12, Math.max(2, Math.ceil(inputEl.value.length / 46)));
    } else {
      inputEl = document.createElement("input");
      inputEl.type = "text";
      inputEl.value = flattenValue(rawValue);
    }
    inputEl.className = "inline-editor";

    el.innerHTML = "";
    el.appendChild(inputEl);
    inputEl.focus();
    if (inputEl.select) inputEl.select();

    let settled = false;
    const finish = (save) => {
      if (settled) return;
      settled = true;
      el.classList.remove("editing");
      // Ripristino subito il testo originale: durante il salvataggio (asincrono)
      // il campo conteneva ancora la textarea, e un secondo clic (doppio click)
      // rileggeva da lì un testo vuoto e lo salvava, cancellando il contenuto.
      el.innerHTML = originalHTML;
      if (!save) return;
      // Nessuna modifica: niente scrittura (evita anche di salvare i testi
      // "di partenza" generati automaticamente solo per aver cliccato).
      if (type === "freetext" && !el.classList.contains("empty") && inputEl.value === el.textContent) return;
      commitFieldEdit(el, field, type, inputEl.value);
    };

    inputEl.addEventListener("blur", () => finish(true));
    inputEl.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") { ev.preventDefault(); finish(false); }
      else if (ev.key === "Enter" && type !== "textarea" && type !== "freetext") { ev.preventDefault(); inputEl.blur(); }
      else if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); inputEl.blur(); }
    });
  }

  function renderSlotDisplay(el, field, type) {
    const student = getStudentById(currentStudentId);
    const rawValue = student ? student[field] : "";
    const placeholder = el.dataset.placeholder || "…";
    if (el.matches(".quote-block, .editable-text, .notes-block")) {
      const value = flattenValue(rawValue);
      const isEmpty = !value;
      el.classList.toggle("empty", isEmpty);
      el.textContent = isEmpty ? placeholder : value;
      return;
    }
    const display = displayForField(field, type, rawValue);
    const isEmpty = !display;
    el.classList.toggle("empty", isEmpty);
    el.textContent = isEmpty ? placeholder : display;
  }

  function flashFooter(text, ms) {
    clearTimeout(footerHintTimeout);
    saveStatusEl.textContent = text;
    footerHintTimeout = setTimeout(() => { saveStatusEl.textContent = defaultFooterHint; }, ms || 2200);
  }

  function resetFooterHint() {
    clearTimeout(footerHintTimeout);
    saveStatusEl.textContent = defaultFooterHint;
  }

  async function commitFieldEdit(el, field, type, newValue) {
    if (!currentStudentId) return;
    const payload = { [field]: newValue };
    try {
      await window.FirebaseService.updateProfile(currentStudentId, payload);
      updateLocalStudent(currentStudentId, payload);
      renderSlotDisplay(el, field, type);
      renderTabs();
      el.classList.add("just-saved");
      setTimeout(() => el.classList.remove("just-saved"), 900);

      if (field === "className") {
        renderStudentHead();
        renderClassTabs();
        renderRoster();
        navContext = getStudentsForClass(currentClass).map((st) => st.id);
        updateNavArrowsState();
      } else if (field === "preferredName") {
        renderRoster();
      } else if (field === "nationality") {
        renderSectionContent();
      }
    } catch (error) {
      console.error(error);
      el.classList.add("save-error");
      setTimeout(() => el.classList.remove("save-error"), 1600);
      renderSlotDisplay(el, field, type);
      flashFooter("⚠️ Modifica non salvata: controlla la connessione o le regole di Firestore.", 3500);
    }
  }

  async function saveSimpleField(field, value, feedbackEl) {
    const studentId = currentStudentId; // l'alunno può cambiare mentre il salvataggio è in corso
    if (!studentId) return;
    const payload = { [field]: value };
    try {
      await window.FirebaseService.updateProfile(studentId, payload);
      updateLocalStudent(studentId, payload);
      renderTabs();
      if (feedbackEl) {
        feedbackEl.classList.add("just-saved");
        setTimeout(() => feedbackEl.classList.remove("just-saved"), 700);
      }
    } catch (error) {
      console.error(error);
      if (feedbackEl) {
        feedbackEl.classList.add("save-error");
        setTimeout(() => feedbackEl.classList.remove("save-error"), 1600);
      }
      flashFooter("⚠️ Modifica non salvata: controlla la connessione o le regole di Firestore.", 3500);
    }
  }

  detailViewEl.addEventListener("click", (e) => {
    const dotBtn = e.target.closest(".dot");
    if (dotBtn) {
      const group = dotBtn.closest(".dots-rating");
      const field = group.dataset.field;
      const clicked = parseInt(dotBtn.dataset.dotValue, 10);
      const student = getStudentById(currentStudentId);
      const current = parseInt(student[field], 10) || 0;
      const newValue = current === clicked ? "" : String(clicked);
      group.innerHTML = dotsButtonsHTML(newValue);
      saveSimpleField(field, newValue, group);
      return;
    }
    const behBtn = e.target.closest(".behavior-rating-btn");
    if (behBtn) {
      const group = behBtn.closest(".behavior-rating");
      const field = group.dataset.field;
      const clicked = parseInt(behBtn.dataset.behaviorValue, 10);
      const student = getStudentById(currentStudentId);
      const current = parseInt(student[field], 10) || 0;
      const newValue = current === clicked ? "" : String(clicked);
      group.innerHTML = behaviorButtonsHTML(newValue);
      saveSimpleField(field, newValue, group);
      const valueLabel = group.parentElement.querySelector(".behavior-value");
      if (valueLabel) valueLabel.textContent = newValue ? `${newValue}/10` : "";
      return;
    }
    const addEventBtn = e.target.closest(".event-add-btn");
    if (addEventBtn) {
      const card = addEventBtn.closest(".event-add-card");
      const dateInput = card.querySelector(".event-date-input");
      const textInput = card.querySelector(".event-text-input");
      const text = textInput.value.trim();
      if (!text) { textInput.focus(); return; }
      addEvent(dateInput.value, text);
      return;
    }
    const deleteEventBtn = e.target.closest(".event-delete-btn");
    if (deleteEventBtn) {
      deleteEvent(deleteEventBtn.dataset.eventId);
      return;
    }
    const eventTextEl = e.target.closest(".event-text");
    if (eventTextEl) {
      if (!eventTextEl.classList.contains("editing")) activateEventTextEditor(eventTextEl);
      return;
    }
    const el = e.target.closest(".edit-slot, .quote-block, .editable-text, .notes-block");
    if (!el || el.classList.contains("editing")) return;
    activateEditor(el);
  });

  detailViewEl.addEventListener("keydown", (e) => {
    const eventTextInput = e.target.closest(".event-text-input");
    if (eventTextInput && e.key === "Enter") {
      e.preventDefault();
      eventTextInput.closest(".event-add-card").querySelector(".event-add-btn").click();
      return;
    }
    if (e.key !== "Enter" && e.key !== " ") return;
    const eventTextEl = e.target.closest(".event-text");
    if (eventTextEl && !eventTextEl.classList.contains("editing")) {
      e.preventDefault();
      activateEventTextEditor(eventTextEl);
      return;
    }
    const el = e.target.closest(".edit-slot, .quote-block, .editable-text, .notes-block");
    if (!el || el.classList.contains("editing")) return;
    e.preventDefault();
    activateEditor(el);
  });

  detailViewEl.addEventListener("focusout", (e) => {
    const input = e.target.closest(".rate-comment, .perf-note, .behavior-note, .side-comment");
    if (!input) return;
    clearTimeout(input._saveTimer);
    if (input.classList.contains("side-comment") && !input.value.trim()) {
      // commento svuotato: l'angolino si richiude con una transizione
      const row = input.closest(".aspect-row");
      if (row) row.classList.remove("is-open");
      input.tabIndex = -1;
    }
    if (input.classList.contains("side-comment") && input.dataset.saved === input.value) return;
    input.dataset.saved = input.value;
    saveSimpleField(input.dataset.field, input.value, input);
  });

  // Commenti a lato: salvataggio automatico anche mentre scrivi (dopo una
  // breve pausa), così non si perde nulla se cambi pagina o alunno.
  detailViewEl.addEventListener("input", (e) => {
    const box = e.target.closest(".side-comment");
    if (!box) return;
    const studentId = currentStudentId;
    clearTimeout(box._saveTimer);
    box._saveTimer = setTimeout(() => {
      if (box.dataset.saved === box.value) return;
      box.dataset.saved = box.value;
      if (studentId === currentStudentId) saveSimpleField(box.dataset.field, box.value, box);
    }, 800);
  });

  detailViewEl.addEventListener("change", (e) => {
    const born = e.target.closest(".born-in-italy");
    if (born) {
      saveSimpleField("bornInItaly", born.checked, born).then(renderSectionContent);
      return;
    }
    const photoInput = e.target.closest("#testPhotoInput");
    if (photoInput) {
      const files = Array.from(photoInput.files || []);
      photoInput.value = "";
      handleTestPhotoFiles(files);
    }
  });

  detailViewEl.addEventListener("click", (e) => {
    const del = e.target.closest(".test-photo-delete");
    if (del) deleteTestPhoto(del.dataset.photoId);
    const toggle = e.target.closest(".comment-toggle");
    if (toggle) {
      const row = toggle.closest(".aspect-row");
      const box = row.querySelector(".side-comment");
      row.classList.add("is-open");
      box.tabIndex = 0;
      box.focus({ preventScroll: true });
    }
  });

  // Barre "Rendimento": aggiornamento live mentre si trascina, salvataggio al rilascio
  detailViewEl.addEventListener("input", (e) => {
    const slider = e.target.closest(".perf-slider");
    if (!slider) return;
    const val = parseInt(slider.value, 10);
    const pct = Math.round(((val - 1) / 9) * 100);
    slider.style.setProperty("--fill", `${pct}%`);
    const valueLabel = slider.closest(".perf-row")?.querySelector(".perf-value");
    if (valueLabel) valueLabel.textContent = `${val}/10`;
  });

  detailViewEl.addEventListener("change", (e) => {
    const slider = e.target.closest(".perf-slider");
    if (!slider) return;
    saveSimpleField(slider.dataset.field, slider.value, slider);
  });

  // ---------------------------------------------------------------------
  // CODA: risposte in sospeso da associare, profili non più in elenco
  // ---------------------------------------------------------------------
  function renderQueueView() {
    if (currentQueueMode === "pending") {
      queueTitleEl.textContent = "Risposte in sospeso";
      queueHintEl.textContent = "Il nome scritto nel questionario non corrisponde a nessun alunno del tuo elenco (o corrisponde a più di uno). Associa manualmente, oppure elimina se non pertinente.";
      queueListEl.innerHTML = pendingResponses.length
        ? pendingResponses.map(pendingCardHTML).join("")
        : `<p class="extra-note">Nessuna risposta in sospeso al momento.</p>`;
    } else {
      queueTitleEl.textContent = "Non più in Classroom Manager";
      queueHintEl.textContent = "Questi profili non risultano più nell'elenco reale (alunno rimosso o spostato). I dati restano salvati: puoi eliminarli definitivamente se non servono più.";
      queueListEl.innerHTML = archivedProfiles.length
        ? archivedProfiles.map(archivedCardHTML).join("")
        : `<p class="extra-note">Nessun profilo archiviato al momento.</p>`;
    }
  }

  function pendingCardHTML(r) {
    const name = `${r.firstName || ""} ${r.lastName || ""}`.trim() || "(nome non scritto)";
    const cls = r.className || "—";
    const date = r.submittedAt && typeof r.submittedAt.toDate === "function"
      ? r.submittedAt.toDate().toLocaleDateString("it-IT")
      : "";
    const note = r.matchNote ? ` — ${escapeHtml(r.matchNote)}` : "";
    return `
      <div class="queue-card">
        <div class="queue-card-header">
          <span class="queue-card-name">${escapeHtml(name)}</span>
          <span class="queue-card-meta">scritto: classe ${escapeHtml(cls)}${date ? " · " + escapeHtml(date) : ""}${note}</span>
        </div>
        <button type="button" class="queue-toggle-answers" data-toggle-answers="${r.id}">Vedi le risposte</button>
        <div class="queue-answers" hidden></div>
        <div class="queue-card-actions">
          <div class="queue-associate-wrap">
            <input type="text" class="queue-associate-input" placeholder="Associa a un alunno…" data-associate-for="${r.id}" autocomplete="off" />
            <div class="queue-associate-results" hidden></div>
          </div>
          <button type="button" class="link-danger" data-discard="${r.id}">Elimina risposta</button>
        </div>
      </div>`;
  }

  function archivedCardHTML(p) {
    return `
      <div class="queue-card">
        <div class="queue-card-header">
          <span class="queue-card-name">${escapeHtml(studentDisplayName(p))}</span>
          <span class="queue-card-meta">era in classe ${escapeHtml(getClassValue(p) || "—")}</span>
        </div>
        <div class="queue-card-actions">
          <button type="button" class="link-danger" data-purge="${p.id}">Elimina definitivamente</button>
        </div>
      </div>`;
  }

  queueListEl.addEventListener("click", (e) => {
    const toggleBtn = e.target.closest("[data-toggle-answers]");
    if (toggleBtn) { toggleAnswers(toggleBtn); return; }
    const discardBtn = e.target.closest("[data-discard]");
    if (discardBtn) { discardResponse(discardBtn.dataset.discard); return; }
    const purgeBtn = e.target.closest("[data-purge]");
    if (purgeBtn) { purgeProfile(purgeBtn.dataset.purge); return; }
    const resultItem = e.target.closest(".queue-associate-item[data-profile-id]");
    if (resultItem) { associateResponseToProfile(resultItem.dataset.responseId, resultItem.dataset.profileId); }
  });

  queueListEl.addEventListener("input", (e) => {
    const input = e.target.closest(".queue-associate-input");
    if (!input) return;
    const responseId = input.dataset.associateFor;
    const query = input.value.trim().toLowerCase();
    const resultsEl = input.parentElement.querySelector(".queue-associate-results");
    if (!query) { resultsEl.hidden = true; resultsEl.innerHTML = ""; return; }
    const matches = allStudents.filter((s) => studentDisplayName(s).toLowerCase().includes(query)).slice(0, 6);
    resultsEl.innerHTML = matches.length
      ? matches.map((s) => `<div class="queue-associate-item" data-response-id="${responseId}" data-profile-id="${s.id}">${escapeHtml(studentDisplayName(s))} <span style="opacity:.5">(${escapeHtml(getClassValue(s) || "—")})</span></div>`).join("")
      : `<div class="queue-associate-item" style="opacity:.5;cursor:default;">Nessun alunno trovato</div>`;
    resultsEl.hidden = false;
  });

  function toggleAnswers(btn) {
    const panel = btn.nextElementSibling;
    if (!panel) return;
    if (!panel.hidden) { panel.hidden = true; btn.textContent = "Vedi le risposte"; return; }
    const responseId = btn.dataset.toggleAnswers;
    const response = allResponses.find((r) => r.id === responseId);
    if (response) {
      const keys = Object.keys(response).filter((k) => !RESPONSE_META_KEYS.has(k));
      panel.innerHTML = keys.map((k) => `<div><b>${escapeHtml(k)}</b>${escapeHtml(flattenValue(response[k]))}</div>`).join("");
    }
    panel.hidden = false;
    btn.textContent = "Nascondi le risposte";
  }

  async function associateResponseToProfile(responseId, profileId) {
    const response = allResponses.find((r) => r.id === responseId);
    const profile = allProfiles.find((p) => p.id === profileId);
    if (!response || !profile) return;
    const fields = extractQuestionnaireFields(response);
    try {
      await Promise.all([
        window.FirebaseService.updateProfile(profileId, { ...fields, linkedResponseId: responseId }),
        window.FirebaseService.updateResponse(responseId, { matchStatus: "matched", matchedProfileId: profileId })
      ]);
      Object.assign(profile, fields, { linkedResponseId: responseId });
      response.matchStatus = "matched";
      response.matchedProfileId = profileId;
      computeDerivedLists();
      renderQueuePills();
      renderQueueView();
      renderRoster();
    } catch (error) {
      console.error(error);
      alert("Non sono riuscita ad associare questa risposta. Riprova.");
    }
  }

  async function discardResponse(responseId) {
    if (!confirm("Eliminare questa risposta del questionario? Non potrà più essere recuperata.")) return;
    try {
      await window.FirebaseService.deleteResponse(responseId);
      allResponses = allResponses.filter((r) => r.id !== responseId);
      computeDerivedLists();
      renderQueuePills();
      renderQueueView();
    } catch (error) {
      console.error(error);
      alert("Non sono riuscita a eliminare questa risposta.");
    }
  }

  async function purgeProfile(profileId) {
    const profile = allProfiles.find((p) => p.id === profileId);
    if (!profile) return;
    const confirmed = confirm(`Eliminare definitivamente la scheda di ${studentDisplayName(profile)}? Non si può annullare.`);
    if (!confirmed) return;
    try {
      await window.FirebaseService.deleteProfile(profileId);
      await window.FirebaseService.deletePhoto(profileId);
      allProfiles = allProfiles.filter((p) => p.id !== profileId);
      computeDerivedLists();
      renderQueuePills();
      renderQueueView();
    } catch (error) {
      console.error(error);
      alert("Non sono riuscita a eliminare questa scheda.");
    }
  }
})();