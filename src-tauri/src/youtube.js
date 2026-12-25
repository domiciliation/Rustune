(() => {
  if (window.top !== window || location.hostname !== "console.cloud.google.com") return;

  const KEY = /AIza[0-9A-Za-z_-]{35}/;
  const API = "youtube.googleapis.com";
  const ENABLE = /^(enable|activer)$/i;
  const NEW_KEY = /^(api key|clé api|clé d'api|create credentials|créer des identifiants)$/i;
  const FINAL = /^(create|créer|save|enregistrer)$/i;
  let path = "";
  let since = Date.now();
  let done = false;

  const visible = (el) => el.getClientRects().length > 0;
  const label = (el) => (el.innerText || el.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
  const find = (re) => [...document.querySelectorAll('button, a[role="button"], [role="menuitem"], a.mdc-button, cfc-menu-item')].find((b) => visible(b) && !b.disabled && b.getAttribute("aria-disabled") !== "true" && re.test(label(b)));

  function banner(text) {
    let el = document.getElementById("rustify-help");
    if (!el) {
      el = document.createElement("div");
      el.id = "rustify-help";
      el.style.cssText = "position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:2147483647;width:max-content;max-width:min(560px,90vw);box-sizing:border-box;background:#fa2d48;color:#fff;font:600 15px/1.4 Segoe UI,sans-serif;padding:14px 20px;border-radius:10px;box-shadow:0 8px 30px #000a;pointer-events:none";
      document.body.appendChild(el);
    }
    if (el.textContent !== text) el.textContent = text;
  }
  function mark(el) {
    if (!el || el.dataset.rustify) return;
    el.dataset.rustify = "1";
    el.style.outline = "3px solid #fa2d48";
    el.style.outlineOffset = "3px";
    el.scrollIntoView({ block: "center" });
  }
  function once(name, run) {
    if (sessionStorage.getItem("rustify-" + name)) return false;
    sessionStorage.setItem("rustify-" + name, "1");
    run();
    return true;
  }
  function type(el, value) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }
  function readKey() {
    for (const box of document.querySelectorAll('[role="dialog"], mat-dialog-container, cfc-panel')) {
      const text = [box.innerText, ...[...box.querySelectorAll("input")].map((i) => i.value)].join(" ");
      const k = text.match(KEY);
      if (k) return k[0];
    }
    return null;
  }

  setInterval(() => {
    if (!document.body || done) return;
    const key = readKey();
    if (key) {
      done = true;
      banner("Clé trouvée, Rustune s'occupe du reste.");
      history.replaceState(history.state, "", "#rustify-key=" + key);
      return;
    }
    if (location.pathname !== path) { path = location.pathname; since = Date.now(); }
    const waited = Date.now() - since;
    const terms = [...document.querySelectorAll('[role="dialog"], mat-dialog-container')].find((d) => visible(d) && /terms of service|conditions d'utilisation/i.test(d.innerText));
    if (terms) return banner("Lis et accepte les conditions de Google pour continuer.");

    if (path.startsWith("/projectcreate")) {
      const name = [...document.querySelectorAll("input")].find((i) => visible(i) && /project.?name|nom du projet/i.test([i.name, i.id, i.getAttribute("aria-label"), i.closest("mat-form-field")?.innerText].join(" ")));
      if (name) once("name", () => type(name, "Rustune"));
      mark(find(FINAL));
      return banner("Clique sur « Créer » : le projet est déjà nommé Rustune.");
    }
    if (path.startsWith("/apis/library") || path.startsWith("/flows/enableapi")) {
      const on = find(ENABLE);
      if (on) { mark(on); return banner("Clique sur « Activer »."); }
      if (path.startsWith("/apis/library") && find(/^(manage|gérer)$/i)) { location.href = "/apis/credentials" + location.search; return; }
      return banner(waited < 8000 ? "Chargement de la page Google…" : "Choisis ou crée un projet, puis continue.");
    }
    if (path.includes(API)) { location.href = "/apis/credentials" + location.search; return; }
    if (path.startsWith("/apis/credentials")) {
      const next = find(NEW_KEY);
      if (next && waited > 1500) {
        const step = /key|clé/i.test(label(next)) ? "key" : "menu";
        if (once(step, () => next.click())) return;
      }
      const end = find(FINAL);
      if (end) { mark(end); return banner("Dernière étape : clique sur « " + label(end) + " ». Rustune récupère la clé tout seul."); }
      return banner("Clique sur « Créer des identifiants », puis « Clé API ».");
    }
    banner("Connecte-toi à Google : Rustune t'emmène à la bonne page.");
    if (waited > 6000) once("home", () => { location.href = "/apis/library/" + API; });
  }, 700);
})();
