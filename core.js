/* ======================================
   CLOUT 2.0
   Core engine · Phase 1A
   ====================================== */

(function () {
  "use strict";

  const ROUTER_URL = "https://openrouter.ai/api/v1";
  const PREF_KEY = "clout_preferences_v2";
  const SESSION_KEY = "clout_openrouter_session";

  let availableModels = [];
  let displayedModels = [];

  let prefs;

  try {
    prefs = JSON.parse(
      localStorage.getItem(PREF_KEY) || "{}"
    );
  } catch {
    prefs = {};
  }

  prefs = {
    theme: "dark",
    generation: "balanced",
    model: "",
    useOpenRouter: true,
    ...prefs
  };

  let routerKey = "";

  try {
    routerKey = sessionStorage.getItem(SESSION_KEY) || "";
  } catch {}

  const originalAI = ai;
  const originalRender = render;
  const originalProfileView = profileView;
  const originalSettingsView = settingsView;
  const originalSetupView = setupView;
  const originalFinishSetup = finishSetup;

  function savePrefs() {
    try {
      localStorage.setItem(
        PREF_KEY,
        JSON.stringify(prefs)
      );
    } catch {
      alert("Unable to save preferences.");
    }
  }

  /* ----------------------------------
     THEME
     ---------------------------------- */

  function applyTheme() {
    let theme = prefs.theme;

    if (theme === "system") {
      theme = matchMedia(
        "(prefers-color-scheme: light)"
      ).matches ? "light" : "dark";
    }

    document.documentElement.dataset.theme = theme;

    const meta = document.querySelector(
      'meta[name="theme-color"]'
    );

    if (meta) {
      meta.content = theme === "light"
        ? "#ffffff"
        : "#09090d";
    }
  }

  const systemTheme = matchMedia(
    "(prefers-color-scheme: light)"
  );

  systemTheme.addEventListener?.("change", () => {
    if (prefs.theme === "system") applyTheme();
  });

  function changeTheme(value) {
    if (!["dark", "light", "system"].includes(value)) {
      return;
    }

    prefs.theme = value;

    savePrefs();
    applyTheme();
  }

  /* ----------------------------------
     OPENROUTER
     ---------------------------------- */

  async function routerRequest({
    key,
    model,
    system,
    messages,
    maxTokens
  }) {
    if (!key) {
      throw new Error(
        "Add your OpenRouter key in Profile → AI & Appearance."
      );
    }

    if (!model) {
      throw new Error("Select an AI model first.");
    }

    const controller = new AbortController();

    const timer = setTimeout(
      () => controller.abort(),
      90000
    );

    try {
      const response = await fetch(
        ROUTER_URL + "/chat/completions",
        {
          method: "POST",

          signal: controller.signal,

          headers: {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + key,
            "X-OpenRouter-Title": "Clout"
          },

          body: JSON.stringify({
            model,

            messages: [
              {
                role: "system",
                content: system
              },
              ...messages
            ],

            max_tokens: maxTokens
          })
        }
      );

      const data = await response.json();

      if (!response.ok || data.error) {
        throw new Error(
          data.error?.message ||
          "OpenRouter error " + response.status
        );
      }

      const text = data.choices?.[0]?.message?.content;

      if (typeof text !== "string" || !text.trim()) {
        throw new Error(
          "The selected model returned no usable text."
        );
      }

      return text;

    } catch (error) {
      if (error.name === "AbortError") {
        throw new Error(
          "The AI took too long to respond. Please retry."
        );
      }

      throw error;

    } finally {
      clearTimeout(timer);
    }
  }

  ai = async function (
    system,
    messages,
    maxTokens = 1500
  ) {
    if (!prefs.useOpenRouter) {
      return originalAI(system, messages, maxTokens);
    }

    const modeInstruction = {
      economy:
        "Use concise natural dialogue. Avoid unnecessary filler.",

      balanced:
        "Balance realistic dialogue, personality and continuity.",

      immersive:
        "Emphasize emotional nuance, distinct personalities and continuity."
    };

    const enhancedSystem = `
${system}

Writing preference:
${modeInstruction[prefs.generation] || ""}

Follow the requested output format exactly.
If JSON is requested, return valid JSON only.
`;

    return routerRequest({
      key: routerKey,
      model: prefs.model,

      system: enhancedSystem,
      messages,
      maxTokens
    });
  };

  /* Match image format to OpenRouter */

  const originalContent = content;

  content = function (text, image) {
    if (!prefs.useOpenRouter) {
      return originalContent(text, image);
    }

    if (!image) return text;

    return [
      {
        type: "text",
        text
      },
      {
        type: "image_url",
        image_url: {
          url: image
        }
      }
    ];
  };

  /* ----------------------------------
     MODEL BROWSER
     ---------------------------------- */

  function setStatus(message, type = "") {
    const el = $("#routerStatus");

    if (!el) return;

    el.className = "clout-status " + type;
    el.textContent = message;
  }

  async function loadRouterModels() {
    const button = $("#loadModelsButton");

    if (button) button.disabled = true;

    setStatus("Loading available models…");

    try {
      const response = await fetch(
        ROUTER_URL + "/models"
      );

      if (!response.ok) {
        throw new Error("Unable to load models.");
      }

      const data = await response.json();

      if (!Array.isArray(data.data)) {
        throw new Error("Invalid model list.");
      }

      availableModels = data.data.filter(model => {
        if (!model.id) return false;

        const outputs =
          model.architecture?.output_modalities;

        return !Array.isArray(outputs) ||
          outputs.includes("text");
      });

      availableModels.sort((a, b) =>
        String(a.name || a.id).localeCompare(
          String(b.name || b.id)
        )
      );

      showRouterModels();

      setStatus(
        `${availableModels.length} models loaded. Search below.`,
        "success"
      );

    } catch (error) {
      setStatus(error.message, "error");

    } finally {
      if (button) button.disabled = false;
    }
  }

  function showRouterModels() {
    const list = $("#routerModels");

    if (!list) return;

    const search = (
      $("#modelSearch")?.value || ""
    ).trim().toLowerCase();

    displayedModels = availableModels
      .filter(model => {
        const text = `${model.name} ${model.id}`;

        return text.toLowerCase().includes(search);
      })
      .slice(0, 40);

    list.innerHTML = displayedModels.map((model, i) => {
      const imageSupport =
        model.architecture?.input_modalities?.includes(
          "image"
        );

      const free =
        Number(model.pricing?.prompt) === 0 &&
        Number(model.pricing?.completion) === 0;

      return `
        <button class="clout-model"
          onclick="selectRouterModel(${i})">

          <b>${esc(model.name || model.id)}</b>

          <small>${esc(model.id)}</small>

          <small>
            ${imageSupport ? "Image support · " : ""}
            ${free ? "Free token pricing" : "Paid / check pricing"}
          </small>

        </button>
      `;
    }).join("");

    if (availableModels.length && !displayedModels.length) {
      list.textContent = "No matching models.";
    }
  }

  function selectRouterModel(index) {
    const model = displayedModels[index];

    if (!model) return;

    $("#routerModel").value = model.id;

    setStatus(
      "Selected " + (model.name || model.id),
      "success"
    );
  }

  async function testRouterConnection() {
    const key = $("#routerKey").value.trim();
    const model = $("#routerModel").value.trim();

    const button = $("#testRouterButton");

    button.disabled = true;

    setStatus("Testing connection…");

    try {
      await routerRequest({
        key,
        model,

        system: "Respond briefly.",

        messages: [{
          role: "user",
          content: "Reply with: Connected"
        }],

        maxTokens: 128
      });

      setStatus(
        "Connected successfully! Your model is responding.",
        "success"
      );

    } catch (error) {
      setStatus(error.message, "error");

    } finally {
      button.disabled = false;
    }
  }

  function saveRouterPreferences() {
    const enabled = $("#useRouter").checked;

    const key = $("#routerKey").value.trim();

    const model = $("#routerModel").value.trim();

    if (enabled && !key) {
      setStatus("Enter an OpenRouter API key.", "error");
      return;
    }

    if (enabled && !model) {
      setStatus("Choose an AI model.", "error");
      return;
    }

    prefs.useOpenRouter = enabled;
    prefs.model = model;
    prefs.generation = $("#generationMode").value;

    routerKey = key;

    try {
      if ($("#rememberSession").checked && key) {
        sessionStorage.setItem(SESSION_KEY, key);
      } else {
        sessionStorage.removeItem(SESSION_KEY);
      }
    } catch {}

    savePrefs();

    setStatus("Preferences saved successfully.", "success");
  }

  function clearRouterKey() {
    routerKey = "";

    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {}

    const field = $("#routerKey");

    if (field) field.value = "";

    setStatus("OpenRouter key removed.");
  }

  /* ----------------------------------
     PREFERENCES SCREEN
     ---------------------------------- */

  function preferencesView() {
    const selected = (current, value) =>
      current === value ? "selected" : "";

    return `
      <header class="top">

        <button class="back"
          onclick="go('profile')">‹</button>

        <b>AI & Appearance</b>

        <span style="width:32px"></span>

      </header>

      <div class="pad form">

        <div class="clout-card">

          <h3>Appearance</h3>

          <label>

            Theme

            <select onchange="changeTheme(this.value)">

              <option value="dark"
                ${selected(prefs.theme, "dark")}>
                Dark
              </option>

              <option value="light"
                ${selected(prefs.theme, "light")}>
                Light
              </option>

              <option value="system"
                ${selected(prefs.theme, "system")}>
                Follow iPhone
              </option>

            </select>

          </label>

        </div>

        <div class="clout-card">

          <h3>OpenRouter</h3>

          <span class="clout-pill">
            AI provider
          </span>

          <label class="chk">

            <input id="useRouter"
              type="checkbox"
              ${prefs.useOpenRouter ? "checked" : ""}>

            Use OpenRouter

          </label>

          <label>

            API key

            <input
              id="routerKey"
              type="password"
              autocomplete="off"
              autocapitalize="none"
              autocorrect="off"
              spellcheck="false"
              placeholder="Enter your OpenRouter key">

          </label>

          <label class="chk">

            <input id="rememberSession"
              type="checkbox" checked>

            Remember during this browser session

          </label>

          <div class="clout-note">

            The key is not written into your GitHub
            files or included in Clout backups.
            Browser-based keys are not fully secure.

          </div>

          <button class="btn ghost"
            onclick="clearRouterKey()">

            Remove key

          </button>

        </div>

        <div class="clout-card">

          <h3>AI model</h3>

          <label>

            Model ID

            <input
              id="routerModel"
              placeholder="provider/model-name"
              autocapitalize="none"
              autocorrect="off"
              spellcheck="false"
              value="${esc(prefs.model)}">

          </label>

          <button class="btn ghost"
            id="loadModelsButton"
            onclick="loadRouterModels()">

            Browse available models

          </button>

          <label>

            Search models

            <input
              id="modelSearch"
              placeholder="Search GPT, Claude, Gemini…"
              oninput="showRouterModels()">

          </label>

          <div class="clout-model-list"
            id="routerModels"></div>

          <div class="clout-note">

            For photo reactions, select a model
            that supports image input.

          </div>

        </div>

        <div class="clout-card">

          <h3>Generation style</h3>

          <select id="generationMode">

            <option value="economy"
              ${selected(prefs.generation, "economy")}>
              Economy — concise writing
            </option>

            <option value="balanced"
              ${selected(prefs.generation, "balanced")}>
              Balanced — recommended
            </option>

            <option value="immersive"
              ${selected(prefs.generation, "immersive")}>
              Immersive — detailed roleplay
            </option>

          </select>

          <div class="clout-note">

            These preferences currently change
            writing instructions, not billing limits.

          </div>

        </div>

        <button class="btn ghost"
          id="testRouterButton"
          onclick="testRouterConnection()">

          Test AI connection

        </button>

        <button class="btn"
          onclick="saveRouterPreferences()">

          Save preferences

        </button>

        <div class="clout-status"
          id="routerStatus">

          ${routerKey
            ? "API key entered. Test your connection."
            : "Enter your OpenRouter API key."}

        </div>

        <div class="clout-note">

          AI requests may incur charges.
          Review your OpenRouter balance and
          model pricing before playing.

        </div>

      </div>
    `;
  }

  /* ----------------------------------
     PROFILE
     ---------------------------------- */

  profileView = function () {
    const html = originalProfileView();

    return html.replace(
      "</header>",
      `</header>

      <div style="padding:0 16px">

        <button class="clout-setting-link"
          onclick="go('preferences')">

          AI & Appearance

          <span>›</span>

        </button>

      </div>`
    );
  };

  settingsView = function () {
    const html = originalSettingsView();

    return html.replace(
      "<h3>AI</h3>",

      `<h3>AI</h3>

      <button class="clout-setting-link"
        onclick="go('preferences')">

        OpenRouter & Appearance

        <span>›</span>

      </button>

      <p class="clout-note">

        The legacy provider settings below are
        used only when OpenRouter is disabled.

      </p>`
    );
  };

  /* ----------------------------------
     NEW USER SETUP
     ---------------------------------- */

  setupView = function () {
    const html = originalSetupView();

    const start = html.indexOf(
      '<p class="muted">AI key powers'
    );

    const end = html.indexOf(
      '<button class="btn" onclick="finishSetup()">'
    );

    if (start === -1 || end === -1) return html;

    return html.slice(0, start) + `

      <div class="clout-card">

        <h3>AI setup</h3>

        <p class="clout-note">

          You can connect OpenRouter after
          creating your profile.

        </p>

        <select id="sProv" hidden>
          <option value="openai">OpenAI</option>
        </select>

        <input id="sKey" type="hidden">

      </div>

    ` + html.slice(end);
  };

  finishSetup = function () {
    originalFinishSetup();

    if (S.profile) {
      go("preferences");
    }
  };

  /* ----------------------------------
     SVG NAVIGATION
     ---------------------------------- */

  const icons = {
    home: `
      <path d="M3 10L12 3L21 10V20
        A1 1 0 0 1 20 21H15V14H9V21H4
        A1 1 0 0 1 3 20Z"/>
    `,

    notifs: `
      <path d="M18 8A6 6 0 0 0 6 8
        C6 15 3 15 3 17H21
        C21 15 18 15 18 8Z"/>
      <path d="M10 21H14"/>
    `,

    dms: `
      <path d="M21 11.5A9 9 0 0 1
        12 20.5A9 9 0 0 1 7 19
        L3 21L4.5 16.5A9 9 0 1 1 21 11.5Z"/>
      <path d="M8 10H16M8 14H13"/>
    `,

    profile: `
      <circle cx="12" cy="7.5" r="4"/>
      <path d="M4 21V19A6 6 0 0 1
        10 13H14A6 6 0 0 1 20 19V21"/>
    `
  };

  tabbar = function () {
    const notifications = S.notifs.filter(
      n => !n.seen
    ).length;

    const messages = Object.values(S.dms).filter(
      t => t.unread
    ).length;

    function tab(id, label, count = 0) {
      const active =
        view.v === id ||
        (
          id === "profile" &&
          ["settings", "preferences"].includes(view.v)
        );

      return `
        <button
          class="${active ? "on" : ""}"
          aria-label="${label}"
          onclick="go('${id}')">

          <svg viewBox="0 0 24 24"
            aria-hidden="true">

            ${icons[id]}

          </svg>

          <span class="tab-label">
            ${label}
          </span>

          ${count ? `
            <span class="badge">
              ${count > 99 ? "99+" : count}
            </span>
          ` : ""}

        </button>
      `;
    }

    return `
      <nav class="tabs">

        ${tab("home", "Home")}

        ${tab("notifs", "Activity", notifications)}

        ${tab("dms", "Messages", messages)}

        ${tab("profile", "Profile")}

      </nav>
    `;
  };

  /* ----------------------------------
     BACKUP WITHOUT LEGACY API KEY
     ---------------------------------- */

  exportData = function () {
    const backup = structuredClone(S);

    if (backup.settings) {
      delete backup.settings.apiKey;
    }

    const blob = new Blob(
      [JSON.stringify(backup, null, 2)],
      { type: "application/json" }
    );

    const url = URL.createObjectURL(blob);

    const a = document.createElement("a");

    a.href = url;

    a.download = "clout-backup-" +
      new Date().toISOString().slice(0, 10) +
      ".json";

    document.body.appendChild(a);
    a.click();
    a.remove();

    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  /* ----------------------------------
     RESET
     ---------------------------------- */

  resetAll = function () {
    if (!confirm(
      "Delete your Clout profile, posts, chats and preferences?"
    )) return;

    localStorage.removeItem(KEY);
    localStorage.removeItem(PREF_KEY);

    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {}

    location.reload();
  };

  /* ----------------------------------
     CONNECT TO EXISTING RENDERER
     ---------------------------------- */

  render = function () {
    if (S.profile && view.v === "preferences") {
      document.body.classList.remove("inchat");

      const app = $("#app");

      if ($("#routerStatus")) return;

      app.innerHTML = preferencesView() + tabbar();

      $("#routerKey").value = routerKey;

      showRouterModels();

      return;
    }

    originalRender();
  };

  Object.assign(window, {
    changeTheme,
    loadRouterModels,
    selectRouterModel,
    showRouterModels,
    testRouterConnection,
    saveRouterPreferences,
    clearRouterKey
  });

  applyTheme();
  render();

})();
