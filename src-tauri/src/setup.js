(() => {
  if (window.top !== window || location.hostname !== "developer.spotify.com") return;

  const NAME = "Rustune";
  const REDIRECT = "http://127.0.0.1:8888/callback";
  const APP_LINK = /\/dashboard\/[0-9a-f]{32}(?:[/?#]|$)/i;
  let path = "";
  let since = Date.now();
  let filled = false;
  let redirectTries = 0;

  function banner(text) {
    let el = document.getElementById("rustify-help");
    if (!el) {
      el = document.createElement("div");
      el.id = "rustify-help";
      el.style.cssText =
        "position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:2147483647;max-width:560px;" +
        "background:#fa2d48;color:#fff;font:600 15px/1.4 Segoe UI,sans-serif;padding:14px 20px;border-radius:10px;" +
        "box-shadow:0 8px 30px #000a;pointer-events:none";
      document.body.appendChild(el);
    }
    if (el.textContent !== text) el.textContent = text;
  }

  function type(el, value) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
  }

  function onList() {
    const links = [...document.querySelectorAll('a[href*="/dashboard/"]')].filter((a) => APP_LINK.test(a.href));
    const mine = links.find((a) => /\b(rustune|rustify)\b/i.test(a.textContent));
    if (mine) {
      banner("App Rustune trouvée, récupération du Client ID…");
      mine.click();
      return;
    }
    const create = document.querySelector('a[href$="/dashboard/create"]');
    if (create && Date.now() - since > 4000) {
      if (sessionStorage.getItem("rustify-create")) {
        banner("Clique sur « Create app », ou ouvre une app existante pour l'utiliser avec Rustune.");
      } else {
        sessionStorage.setItem("rustify-create", "1");
        create.click();
      }
    } else if (!create && Date.now() - since > 8000) {
      banner("Connecte-toi à Spotify. Si tu ne peux pas créer d'app, ouvre une app existante contenant la Redirect URI " + REDIRECT);
    } else {
      banner("Recherche de l'app Rustune…");
    }
  }

  function onCreate() {
    const name = document.querySelector("#name");
    const desc = document.querySelector("#description");
    const uri = document.querySelector("#newRedirectUri");
    if (!name || !desc || !uri) return;
    if (!filled) {
      filled = true;
      type(name, NAME);
      type(desc, "Client de bureau personnel");
      for (const label of document.querySelectorAll("form label")) {
        if (/^(Web API|Web Playback SDK)$/.test(label.textContent.trim())) {
          const box = label.control;
          if (box && box.type === "checkbox" && !box.checked) label.click();
        }
      }
      return;
    }
    const form = name.closest("form");
    const added = [...form.querySelectorAll("li")].some((li) => li.textContent.includes(REDIRECT) ||
      [...li.querySelectorAll("input")].some((i) => i.value === REDIRECT));
    if (!added && redirectTries < 5) {
      redirectTries++;
      type(uri, REDIRECT);
      setTimeout(() => document.querySelector('button[aria-label="Add redirect URI"]')?.click(), 150);
      return;
    }
    const terms = document.querySelector("#termsAccepted");
    if (terms && !terms.checked) {
      if (!terms.dataset.seen) {
        terms.dataset.seen = "1";
        terms.closest("form").querySelector('button[type="submit"]')?.scrollIntoView({ block: "center" });
      }
      banner("Tout est rempli. Lis et coche les conditions Spotify, puis clique sur « Save ».");
    } else {
      banner("Clique sur « Save » : Rustune récupère le Client ID tout seul.");
    }
  }

  setInterval(() => {
    if (!document.body) return;
    if (location.pathname !== path) {
      path = location.pathname;
      since = Date.now();
      filled = false;
      redirectTries = 0;
    }
    const p = path.replace(/\/$/, "");
    if (p === "/dashboard") onList();
    else if (p === "/dashboard/create") onCreate();
    else if (p === "" && !sessionStorage.getItem("rustify-home")) {
      sessionStorage.setItem("rustify-home", "1");
      location.href = "/dashboard";
    }
  }, 600);
})();
