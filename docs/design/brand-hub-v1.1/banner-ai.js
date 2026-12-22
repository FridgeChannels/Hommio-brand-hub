(() => {
  "use strict";
  if (new URL(document.baseURI).pathname !== "/brand-ui-assets/") return;
  const H = window.Hub,
    { h } = H,
    time = window.WorkspaceTime;
  const base = "/brand/magnets/campaigns",
    root = base + "/ai";
  const sampleMode = document.documentElement.dataset.bannerMock === "workspace";
  // Only the explicit AI workspace and the local demo need background job reads.
  const readsJobs = path => sampleMode || path === root || path.startsWith(root + "/");
  const browserPreview = () => H.ctx.path.startsWith(base + "/") &&
    !H.ctx.path.startsWith(root + "/") && H.ctx.query.get("preview") === "local";
  const canWrite = () => window.brandAccount?.access?.canWriteConfig === true;
  const key = () => [window.brandAccount?.customer?.id, window.brandAccount?.authUser?.id, H.channel()].join(".");
  const go = (page, id = "") => H.go(root + "/" + page + (id ? "?id=" + id : ""));
  const back = () => H.backLink("Back to Banners", base);
  const button = (title, action, id = "", variant = "secondary", disabled = false) =>
    H.button(title, "ai-" + action, { variant, attrs: { "data-id": id, disabled } });
  const error = (text) => '<p class="ai-note" role="alert">' + h(text) + "</p>";
  const date = (value) => h(time.formatSchedule(value) || "Pending");
  const states = {
    pending: "Pending Review",
    adopted: "Adopted",
    expired: "Expired",
  };
  const phases = {
    queued: "Queued",
    running: "Generating",
    clarify: "Needs clarification",
    partial: "Needs completion",
    ready: "Ready to review",
    failed: "Failed",
  };
  const steps = [
    "Understanding your goal",
    "Analyzing products and audiences",
    "Selecting relevant products",
    "Generating banner creative",
    "Configuring CTA and destination",
    "Preparing schedule and preview",
    "Validating banner settings",
  ];
  const group = (items) => '<div class="ai-actions">' + items + "</div>";
  const store = new Map();
  function state() {
    if (!store.has(key())) store.set(key(), { rows: [], fresh: 0 });
    return store.get(key());
  }
  const expiry = (r) => r.brief.validUntil ? Date.parse(r.brief.validUntil) : Infinity;
  const active = (r) => r.state === "pending" && !r.result?.discardedAt && r.campaign_id && expiry(r) > Date.now() &&
    (sampleMode ? r.sampleRecommendation && r.bannerStatus === "draft" : Number.isFinite(expiry(r)));
  const running = (r) => ["running", "queued"].includes(r.phase) && ["manual", "waiting"].includes(r.state);
  const bannerName = (r) => r.bannerName || r.result?.plan?.name || r.brief.goal;
  const row = (id) => state().rows.find((r) => r.id === id);
  const api = (body, query) => H.bannerEditor.request("/ai", body, query);
  const product = (r) => r.result?.product;
  const thumb = (r) =>
    product(r)?.image
      ? '<img class="ai-thumb" alt="' + h(product(r).title) + '" src="' + h(product(r).image) + '">'
      : "";
  function recommendations() {
    const now = Date.now();
    const drafts = new Map(H.bannerEditor.listDrafts().map(draft => [draft.id, draft]));
    const rows = state().rows;
    const discarded = new Set(rows.filter(r => r.result?.discardedAt || r.state === "ignored").map(r => r.campaign_id));
    const seen = new Set();
    const created = r => Date.parse(r.recommended_at || r.created_at || r.sent_at) || 0;
    return rows
      .filter(r => r.phase === "ready" && ["pending", "adopted"].includes(r.state) &&
        (!sampleMode || (r.sampleRecommendation && r.bannerStatus === "draft")) &&
        drafts.has(r.campaign_id) && !discarded.has(r.campaign_id) && expiry(r) > now)
      .sort((a,b) => (expiry(a) - expiry(b)) || (created(b) - created(a)) || a.id.localeCompare(b.id))
      .filter(r => {
        if (seen.has(r.campaign_id)) return false;
        seen.add(r.campaign_id);
        return true;
      })
      .map(r => ({...r, draft: drafts.get(r.campaign_id)}));
  }
  function selectedIndex(items) {
    const s = state();
    const storageKey = "banner.recommendation-selection." + key();
    if (!s.deck) {
      let saved;
      try {
        s.savedDeck = sessionStorage.getItem(storageKey);
        saved = JSON.parse(s.savedDeck || "null");
      } catch {}
      s.deck = Array.isArray(saved?.order) ? saved : {id: "", order: []};
    }
    const order = items.map(r => r.id);
    let id = s.deck.id;
    if (!order.includes(id)) {
      const previousIndex = s.deck.order.indexOf(id);
      id = (previousIndex < 0 ? order[0] :
        s.deck.order.slice(previousIndex + 1).find(candidate => order.includes(candidate)) || order.at(-1)) || "";
    }
    s.deck = {id, order};
    const saved = JSON.stringify(s.deck);
    if (s.savedDeck !== saved) {
      s.savedDeck = saved;
      try { sessionStorage.setItem(storageKey, saved); } catch {}
    }
    return order.indexOf(id);
  }
  function card(r) {
    const action = active(r) && canWrite() ? "adopt" : "view";
    const draft = r.draft.draft;
    const title = draft?.name || r.draft.name || bannerName(r);
    const startsAt = draft?.startsAt || r.draft.startsAt || r.brief.startsAt;
    const launch = time.format(startsAt);
    const localLaunch = startsAt && time.displayZone()!==time.zone ? time.formatDisplay(startsAt) : '';
    const banner = draft?.banner;
    const suggestedProduct = product(r);
    const productTitle = banner?.productTitle ||
      (!banner || banner.productId === suggestedProduct?.id ? suggestedProduct?.title : "");
    const suffix = " · " + r.id.slice(0, 8);
    const audienceNames = (draft?.audienceGroups || []).map(group => {
      const name = group.name?.trim() || "";
      return name.endsWith(suffix) ? name.slice(0, -suffix.length) : name;
    }).filter(Boolean);
    const audience = [...new Set(audienceNames)].join(", ") || r.result?.audience;
    const schedule = launch ? " on " + h(launch) : "";
    const message = productTitle ? " to introduce " + h(productTitle) + (audience ? " to " + h(audience) : "") :
      audience ? " for " + h(audience) : "";
    const image = banner?.imageUrl || r.result?.image?.imageUrl || suggestedProduct?.image;
    const actions = button("View Recommendation", action, r.id) +
      (canWrite() ? button("Discard", "discard", r.id, "ghost") : "");
    return (
      '<article class="ai-card"><div class="ai-card-copy"><h3>We recommend launching “<strong>' + h(title) +
      "</strong>”" + schedule + message + ".</h3>" +
      (localLaunch?'<p class="workspace-local-time">Your time: '+h(localLaunch)+'</p>':'')+
      "<p>The image, headline, and banner draft are ready for you to review and edit.</p>" +
      group(actions) + "</div>" +
      (image ? '<img class="ai-card-artwork" src="' + h(image) + '" alt="">' : "") + "</article>"
    );
  }
  function section(items) {
    const index = state().loaded ? selectedIndex(items) : -1;
    const multiple = items.length > 1;
    const pageButton = (title, icon, target) => H.button(title, "ai-card-page", {
      variant: "ghost", icon, iconOnly: true,
      attrs: {"data-id": target?.id || "", disabled: !target, title},
    });
    const controls = multiple ? '<div class="ai-actions" role="group" aria-label="Browse recommendations">' +
      pageButton("Previous recommendation", "arrow-left", items[index - 1]) +
      '<span class="ai-position" role="status">' + (index + 1) + " / " + items.length + "</span>" +
      pageButton("Next recommendation", "arrow-right", items[index + 1]) + "</div>" : "";
    const layers = items.slice(1).map((_, i) =>
      '<span class="ai-deck-layer" aria-hidden="true" style="--deck-layer:' + (i + 1) + '"></span>',
    ).join("");
    const deck = '<div class="ai-deck' + (multiple ? " ai-deck-stacked" : "") +
      '" style="--deck-depth:' + (items.length - 1) + '">';
    const pending = state().rows.filter(r => !r.campaign_id && r.state === "manual");
    return (
      (index >= 0
        ? '<section class="ai-strip" aria-labelledby="ai-recommendations-heading"><div class="ai-row"><h2 id="ai-recommendations-heading">AI Recommendations</h2>' +
          controls + "</div>" + deck + layers + card(items[index]) + "</div></section>"
        : "") +
      pending
        .map(
          (r) =>
            '<div class="ai-row ai-note"><span>' +
            h(r.brief.goal) +
            " · " +
            h(phases[r.phase]) +
            "</span>" +
            button("Resume", "resume", r.id) +
            "</div>",
        )
        .join("")
    );
  }
  const paintedSlots = new WeakMap();
  let expiryTimer;
  function paint() {
    const s = state();
    const slot = document.querySelector("[data-ai-section]");
    clearTimeout(expiryTimer);
    if (slot) {
      const items = recommendations();
      const markup = section(items);
      if (paintedSlots.get(slot) !== markup) {
        paintedSlots.set(slot, markup);
        slot.innerHTML = markup;
      }
      if (items.length && Number.isFinite(expiry(items[0]))) {
        expiryTimer = setTimeout(paint, Math.max(1, Math.min(2147483647, expiry(items[0]) - Date.now())));
      }
    }
    const top = document.getElementById("topbar");
    if (!top) return;
    if (sampleMode && !document.getElementById("ai-sample-label")) {
      const spot = document.createElement("span");
      spot.id = "ai-sample-label";
      spot.className = "mock-tag";
      spot.textContent = "Sample data";
      spot.title = "Changes are stored in this browser. Publishing is simulated.";
      top.append(spot);
    }
    for (const el of document.querySelectorAll("[data-ai-origin]")) {
      const r = s.rows.find((j) => j.campaign_id === el.dataset.aiOrigin);
      if (r) el.textContent = r.state === "manual" ? "AI Generated" : "AI Recommended";
    }
  }
  async function refresh(force = false) {
    const s = state(),
      before = s.rows;
    if (s.loading || (!force && Date.now() - s.fresh < 15000)) return;
    const previouslyLoaded = Boolean(s.fresh);
    s.loading = true;
    try {
      const result = await api();
      if (s.rows === before) s.rows = result.rows || [];
      s.loaded = true;
      s.error = "";
    } catch (e) {
      s.error = e.message;
    } finally {
      s.loading = false;
      s.fresh = Date.now();
    }
    if (s !== state()) return;
    if (sampleMode && previouslyLoaded) {
      const known = new Map(before.map(r => [r.campaign_id, r.bannerStatus]));
      if (s.rows.some(r => r.campaign_id && (!known.has(r.campaign_id) || known.get(r.campaign_id) !== r.bannerStatus))) s.listStale = true;
    }
    paint();
    refreshSampleList();
    if (document.querySelector("[data-ai-review]")) void runChecks();
    if (H.ctx.path.startsWith(root) && !document.querySelector("#ai-form")) H.render();
  }
  const note = () => (state().error ? error(state().error) + button("Retry", "refresh") : "");
  H.action("ai-card-page", (el) => {
    state().deck.id = el.dataset.id;
    const label = el.getAttribute("aria-label");
    const slot = el.closest("[data-ai-section]");
    paint();
    const controls = [...slot.querySelectorAll('[data-do="ai-card-page"]:enabled')];
    (controls.find(control => control.getAttribute("aria-label") === label) || controls[0])?.focus();
  });
  H.action("ai-refresh", () => {
    H.close();
    void refresh(true);
  });
  H.action("ai-resume", (el) => go("progress", el.dataset.id));
  H.action("ai-view", (el) => {
    const campaignId = row(el.dataset.id)?.campaign_id;
    if (campaignId) H.go(base + "/" + campaignId);
  });
  H.action("ai-close", () => H.close());
  async function mutate(action, id, extra = {}) {
    const s = state();
    const r = (await api({ action, id, ...extra })).rows[0];
    s.rows = [r, ...s.rows.filter((j) => j.id !== r.id)];
    if (s !== state()) return;
    paint();
    return r;
  }
  H.action("ai-discard", async (el) => {
    if (!canWrite() || el.disabled) return;
    el.disabled = true;
    try {
      if (!(await mutate("discard", el.dataset.id))) return;
      H.toast("Recommendation discarded.");
      document.querySelector('[data-ai-section] [data-do="ai-discard"]')?.focus();
    } catch (e) {
      el.disabled = false;
      H.toast(e.message);
    }
  });
  for (const [name, action] of [
    ["adopt", "adopt"],
    ["retry", "retry"],
  ]) {
    H.action("ai-" + name, async (el) => {
      el.disabled = true;
      try {
        const r = await mutate(action, el.dataset.id);
        if (!r) return;
        H.close();
        if (action === "adopt") H.go(base + "/" + r.campaign_id);
        else H.render();
      } catch (e) {
        el.disabled = false;
        H.toast(e.message);
      }
    });
  }
  function field(label, name, type = "text", value = "") {
    return (
      '<label class="field"><span>' +
      h(label) +
      '</span><input type="' +
      type +
      '" name="' +
      name +
      '" value="' +
      h(value || "") +
      '"></label>'
    );
  }
  const label = (name, content) => '<label class="field"><span>' + name + "</span>" + content + "</label>";
  function form(r) {
    const b = r?.brief || state().brief || {};
    const title = r ? "Let’s clarify a few details." : "Create Banner with AI";
    const dt = (name, title) => {
      const value=time.toInput(b[name]);
      return H.easternScheduleField(title,'<input type="datetime-local" name="'+h(name)+'" value="'+h(value)+
        '" data-saved-instant="'+h(b[name]||'')+'">',{value,previous:b[name]||null,showAbbreviation:false});
    };
    return (
      '<div class="ai-center">' +
      H.head({ title, back: back() }) +
      '<form class="ai-block" id="ai-form" data-id="' +
      h(r?.id || "") +
      '">' +
      (r ? error(r.problem) : "") +
      '<label for="ai-goal"><h2>What would you like to achieve?</h2></label>' +
      '<p id="ai-goal-overview">AI will prepare the banner objective, audience, product selection, creative, CTA and destination, schedule, placement, and consumer preview.</p>' +
      '<textarea id="ai-goal" rows="5" maxlength="2000" name="goal" data-input="ai-goal" aria-describedby="ai-goal-overview" placeholder="e.g. Help families who recently showed interest in our berry products discover our new flavor.">' +
      h(b.goal || "") +
      "</textarea>" +
      "<details " +
      (r || b.expanded ? "open" : "") +
      "><summary>Additional Preferences (Optional)" +
      '</summary><div class="ai-fields">' +
      '<div id="ai-options" role="status">Loading products and audiences…</div><p>' +
      time.zone +
      '</p><div class="grid-2">' +
      dt("startsAt", "Start Date") +
      dt("endsAt", "End Date") +
      "</div>" +
      label("Placement", '<select name="placement"><option>For You</option></select>') +
      field("Creative Direction", "direction", "text", b.direction) +
      "</div></details>" +
      '<div id="ai-problem" role="alert"></div>' +
      group(
        button(r ? "Continue" : "Generate Banner", "submit", "", "primary", !b.goal?.trim()),
      ) +
      "<small>Your banner will remain a draft until you review and approve it.</small></form></div>"
    );
  }
  async function fillOptions(form) {
    const slot = form.querySelector("#ai-options");
    if (!slot || slot.dataset.loading) return;
    slot.dataset.loading = "true";
    const b = row(form.dataset.id)?.brief || state().brief || {};
    try {
      const { products, audiences } = await api(undefined, { options: 1 });
      slot.innerHTML =
        '<fieldset><legend>Products · Choose candidates for one primary destination</legend><div class="ai-products">' +
        (products
          .map(
            (p) =>
              '<label><input type="checkbox" name="products" value="' +
              h(p.id) +
              '" ' +
              (b.products?.includes(p.id) ? "checked" : "") +
              ">" +
              (p.image ? '<img src="' + h(p.image) + '" alt="">' : "") +
              "<span>" +
              h(p.title) +
              "<small>" +
              h(p.description || "") +
              "</small></span></label>",
          )
          .join("") || "No available products in this channel.") +
        "</div></fieldset>" +
        label(
          "Audience",
          '<select name="audience">' +
            [{ name: "Suggest an audience", key: "" }, { name: "All cards", key: "all" }, ...audiences]
              .map(
                (a) =>
                  '<option value="' +
                  h(a.key) +
                  '" ' +
                  (b.audience === a.key ? "selected" : "") +
                  ">" +
                  h(a.name) +
                  "</option>",
              )
              .join("") +
            "</select>",
        );
    } catch {
      slot.innerHTML =
        error("Product and audience information is temporarily unavailable.") + button("Retry", "options");
    }
  }
  H.action("ai-options", () => {
    delete document.querySelector("#ai-options").dataset.loading;
    void fillOptions(document.querySelector("#ai-form"));
  });
  H.action("ai-goal", (el) => {
    el.style.height = "auto";
    el.style.height = el.scrollHeight + 4 + "px";
    el.form.querySelector('[data-do="ai-submit"]').disabled = !el.value.trim();
  });
  H.action("ai-submit", async (el) => {
    const form = el.form,
      id = form.dataset.id;
    const values = new FormData(form);
    const b = Object.fromEntries(values);
    if (!b.goal?.trim()) return;
    const s = state();
    const previous = row(id)?.brief || s.brief || {};
    b.products = values.getAll("products");
    b.expanded = form.querySelector("details").open;
    el.disabled = true;
    try {
      for (const field of ["startsAt", "endsAt"]) {
        if (b[field] && !(b[field] = time.toInstant(b[field],form.elements[field]?.dataset.savedInstant)))
          throw Error("Choose a valid time in " + time.zone + ".");
      }
      if ((previous.products?.length || previous.audience) && !form.elements.audience)
        throw Error("Wait for your product and audience choices to load.");
      s.brief = b;
      const request = id || s.briefId || crypto.randomUUID();
      s.briefId = request;
      const r = await mutate(id ? "retry" : "create", request, b);
      if (!r) return;
      delete s.brief;
      delete s.briefId;
      if (!form.isConnected) return;
      go("progress", r.id);
    } catch (e) {
      form.querySelector("#ai-problem").innerHTML = error(e.message);
      el.disabled = false;
    }
  });
  function progress(r) {
    if (r.phase === "clarify") return form(r);
    return (
      '<div class="ai-center">' +
      H.head({ title: "Creating your banner", desc: r.brief.goal, back: back() }) +
      '<section class="ai-block" aria-live="polite">' +
      steps
        .map((step, i) => {
          const current = i === r.step;
          const status =
            i === 3 && r.step > 3 && !r.result?.image
              ? "Needs image"
              : i < r.step
                ? "✓ Completed"
                : current
                  ? r.phase === "failed"
                    ? "Failed"
                    : "In progress"
                  : "Pending";
          return (
            '<div class="ai-row ' +
            (current ? "ai-current" : "") +
            '"><strong>' +
            step +
            "</strong><span>" +
            status +
            "</span></div>"
          );
        })
        .join("") +
      (product(r) ? group(thumb(r) + h(product(r).title) + " · " + h(r.result.audience)) : "") +
      (r.problem ? error(r.problem) : "") +
      (r.phase === "failed" ? button("Retry", "retry", r.id) : "") +
      "</section></div>"
    );
  }
  function detail(r) {
    const b = r.brief,
      p = r.result?.plan;
    return (
      H.head({ title: bannerName(r), desc: r.bannerStatus === "published" ? "Published" : states[r.state], back: back() }) +
      '<div class="ai-columns"><section class="ai-block"><h2>Why We Recommend This</h2><p>' +
      h(b.goal) +
      "</p>" +
      "<h2>Suggested Banner</h2><p>" +
      h(p?.objective || b.goal) +
      "</p>" +
      group(
        thumb(r) + h(product(r)?.title || "Product pending") + " · " + h(r.result?.audience || "Audience pending"),
      ) +
      "<p>For You · " +
      date(b.startsAt) +
      " – " +
      date(b.endsAt) +
      "</p>" +
      (r.problem ? error(r.problem) : "") +
      group(
        (active(r) && canWrite()
          ? button("Review & Edit Banner", "adopt", r.id, "primary")
          : r.campaign_id
            ? H.link(r.bannerStatus === "published" ? "View banner" : "View draft", base + "/" + r.campaign_id)
            : ""),
      ) +
      "</section>" +
      preview({
        ai: p,
        bannerArtwork: r.result?.image?.imageUrl,
        productTitle: product(r)?.title,
        bannerCta: p?.cta,
        productId: p?.product,
      }) +
      "</div>"
    );
  }
  H.page(root, (path) => {
    const s = state(),
      r = row(H.ctx.query.get("id"));
    if (path === root + "/new")
      return canWrite() ? form() : error("Editing unavailable.");
    if ([root + "/date", root + "/recommendations"].includes(path)) return "";
    if (!r)
      return (
        H.head({ title: "Banner", back: back() }) +
        (note() || '<p role="status">' + (s.fresh ? "Record unavailable" : "Loading…") + "</p>")
      );
    return note() + (path.endsWith("/detail") ? detail(r) : progress(r));
  });
  function refreshSampleList() {
    const s = state();
    if (sampleMode && H.ctx.path === base && s.listStale) {
      s.listStale = false;
      H.bannerEditor.invalidate();
      H.render();
    }
  }
  H.afterRender(() => {
    const path = H.ctx.path,
      id = H.ctx.query.get("id"),
      r = row(id);
    if ([root + "/date", root + "/recommendations"].includes(path)) { queueMicrotask(() => H.go(base)); return; }
    paint();
    if (!readsJobs(path) || browserPreview()) return;
    const form = document.querySelector("#ai-form");
    if (sampleMode && path === base && state().listStale) queueMicrotask(refreshSampleList);
    if (form) {
      form.onsubmit = (e) => e.preventDefault();
      const details = form.querySelector("details");
      details.ontoggle = () => {
        if (details.open) void fillOptions(form);
      };
      if (details.open) void fillOptions(form);
    }
    if (path === root + "/progress" && r?.campaign_id) {
      H.bannerEditor.invalidate();
      queueMicrotask(() => (r.state === "manual" ? H.go(base + "/" + r.campaign_id) : go("detail", r.id)));
    }
    if (!state().fresh || (path.startsWith(root) && id && !r && !state().lookedUp)) {
      state().lookedUp = id;
      void refresh(true);
    }
  });
  setInterval(() => {
    const path = H.ctx.path;
    if (!readsJobs(path) || browserPreview() || document.hidden || document.querySelector("#ai-form") || document.getElementById("overlay").open) return;
    if (
      (path === root + "/progress" && running(row(H.ctx.query.get("id")) || {})) ||
      Date.now() - state().fresh > 30000
    )
      void refresh(true);
  }, 1600);
  if (sampleMode) {
    addEventListener("storage", event => {
      if (event.key === "hommio.banner-mock.v1." + H.channel() && !document.hidden) void refresh(true);
    });
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) void refresh(true);
    });
  }
  const editor = () => H.bannerEditor;
  const saves = new Map();
  function saving(c) {
    if (!saves.has(c.id)) saves.set(c.id, { revision: c.revision, status: "Saved", scope: key() });
    return saves.get(c.id);
  }
  const saveError = (s) => s.error ? "<span>" + h(s.error) + "</span> " + button("Retry", "save") : "";
  function paintSave(id, s) {
    const node = document.getElementById("ai-save-" + id);
    if (!node) return;
    node.dataset.state = s.status;
    node.innerHTML = saveError(s);
    node.hidden = !s.error;
  }
  async function flush(id) {
    const s = saves.get(id);
    if (!s) return true;
    clearTimeout(s.timer);
    if (s.promise) return s.promise;
    if (!s.pending) return !s.error;
    s.promise = (async () => {
      try {
        while (s.pending) {
          const c = s.pending;
          s.status = "Saving…";
          s.error = "";
          paintSave(id, s);
          if (key() !== s.scope) throw Error("Return to this channel to save your edits.");
          if (!c.name?.trim() || !editor().valid(c)) throw Error("Complete the name and schedule to save.");
          const data = editor().payload(c);
          const result = await editor().request("", { action: "draft", id, revision: s.revision, data });
          if (result.id !== id || !Number.isInteger(result.revision))
            throw Error("Save not confirmed. Reload the latest version before retrying.");
          s.revision = result.revision;
          editor().saved(id, s.revision, data);
          if (s.pending === c) s.pending = null;
        }
        s.status = "Saved";
        return true;
      } catch (e) {
        s.status = "Save failed";
        s.error = e.message;
        return false;
      } finally {
        paintSave(id, s);
      }
    })();
    try {
      return await s.promise;
    } finally {
      s.promise = null;
    }
  }
  const copyFields = ["name", "description", "bannerCta", "bannerArtwork"];
  function value(c, k) {
    if (k === "audienceGroups") return c.audienceGroups?.map(({id,name,cardScope,batchIds,filters,exclusions}) =>
      ({id,name,cardScope,batchIds,filters,exclusions}));
    return c[k];
  }
  function changed(c, old) {
    if (!c.ai || c.status !== "Draft" || !canWrite() || sessionStorage.getItem(pendingKey(c.id))) return;
    const s = saving(c);
    if (old) {
      for (const field of [...copyFields, "productId", "start", "end", "startTime", "endTime", "audienceGroups"]) {
        if (JSON.stringify(value(c, field)) !== JSON.stringify(value(old, field))) {
          c.ai.edited = { ...c.ai.edited, [field]: true };
        }
      }
    }
    s.pending = structuredClone(c);
    s.status = "Unsaved Changes";
    s.error = "";
    clearTimeout(s.timer);
    s.timer = setTimeout(() => void flush(c.id), 600);
    paintSave(c.id, s);
  }
  H.action("ai-save", () => void flush(editor().draft().id));
  H.beforeNavigate((next) => {
    const id = editor().current(),
      s = saves.get(id);
    if (!s?.pending || !document.getElementById("ai-save-" + id)) return false;
    void flush(id).then((ok) => {
      if (ok) next();
    });
    return true;
  });
  addEventListener("beforeunload", (e) => {
    if ([...saves.values()].some((s) => s.pending)) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  function previewBody(c) {
    const title = c.ai?.title?.trim() || c.name || "Banner",
      detail = c.ai?.detail?.trim();
    return (
      '<div class="ai-phone">' +
      (c.bannerArtwork
        ? '<img alt="' + h(title) + '" src="' + h(c.bannerArtwork) + '">'
        : "<p>Image pending</p>") +
      "<div><strong>" +
      h(title) +
      "</strong>" +
      (detail ? "<p>" + h(detail) + "</p>" : "") +
      "<small>" +
      h(c.destinationType === "activity" ? "" : c.productTitle || c.ai?.productTitle || "") +
      "</small>" +
      (c.bannerCta
        ? button(
            c.bannerCta,
            "destination",
            c.destinationType === "activity"
              ? c.bannerUrl
              : c.productId
                ? c.productTitle || c.ai?.productTitle || c.productId
                : "",
            "primary",
          )
        : "<p>CTA needed</p>") +
      "</div></div>"
    );
  }
  function preview(c) {
    return (
      '<aside class="ai-preview"><div class="ai-row"><h3>Consumer Preview</h3>' +
      button("Expand", "expand", "", "ghost") +
      "</div><div data-ai-preview>" +
      previewBody(c) +
      "</div></aside>"
    );
  }
  document.addEventListener(
    "error",
    (e) => {
      if (e.target.matches?.(".ai-phone img"))
        e.target.outerHTML = error("Image unavailable.") + button("Retry image", "retry-image", e.target.src);
    },
    true,
  );
  H.action("ai-retry-image", (el) => {
    const image = new Image();
    image.alt = "Banner creative";
    image.src = el.dataset.id;
    el.previousElementSibling.remove();
    el.replaceWith(image);
  });
  H.action("ai-expand", (el) => {
    H.dialog("Consumer Preview", el.closest(".ai-preview").querySelector("[data-ai-preview]").innerHTML);
  });
  H.action("ai-destination", (el) =>
    H.dialog("Destination", "<p>" + h(el.dataset.id || "Select a valid destination.") + "</p>"),
  );
  function validation(c) {
    const reach = c.audienceSummary?.unique;
    const linked = row(c.ai.id);
    return [
      ["Schedule", editor().valid(c) && Date.parse(editor().end(c)) > Date.now(), 0],
      [
        "Recommendation approval",
        c.ai.source !== "recommended" || (linked?.state === "adopted" && (sampleMode ? linked.sampleRecommendation : Date.parse(c.ai.validUntil) > Date.now())),
        0,
      ],
      [
        "Audience · " + (reach == null ? "Unknown" : reach === 0 ? "No matching magnets" : reach + " matching magnets"),
        reach > 0,
        1,
      ],
      ["Banner image", !!c.bannerArtwork, 2],
      ["CTA and destination", !!c.bannerCta?.trim() && !editor().creativeError(c), 2],
    ];
  }
  async function runChecks() {
    const target = document.querySelector("[data-ai-review]");
    const control = document.querySelector('[data-do="mx-publish"]');
    if (!target || !control) return;
    control.disabled = true;
    const c = editor().draft();
    try {
      const result = await api({ action: "validate", id: c.id, data: editor().payload(c) });
      if (!target.isConnected) return;
      if (!result.checks?.length) throw Error("Checks unavailable.");
      const checks = validation(c)
        .filter(([label]) => label !== "Banner image")
        .map(([label, valid, step]) => ({
          label,
          status: valid ? "Passed" : "Blocked",
          step,
        }))
        .concat(result.checks);
      const blocked = checks.some((check) => check.status === "Blocked");
      const issues = checks.filter((check) => check.status !== "Passed");
      target.innerHTML = issues.map((check) =>
        '<div class="' + (check.status === "Blocked" ? "mx-validation" : "ai-note") + '">' +
        "<span>" + h(check.message || check.label + " needs attention.") + "</span> " +
        H.button(check.status === "Blocked" ? "Fix" : "Review", "mx-step", {
          attrs: { "data-step": check.step },
        }) +
        "</div>",
      ).join("");
      target.hidden = !issues.length;
      control.disabled = blocked || !canWrite() || !!sessionStorage.getItem(pendingKey(c.id)) || editor().writing();
    } catch (e) {
      if (!target.isConnected) return;
      target.innerHTML = error(e.message) + button("Retry", "check");
      target.hidden = false;
    }
  }
  H.action("ai-check", runChecks);
  H.afterRender(() => void runChecks());
  const pendingKey = (id) => "banner.publish." + key() + "." + id;
  const unknown = "We're checking your banner status. Please wait before trying again.";
  async function outcome(c) {
    const result = await editor().request("", undefined, { id: c.id });
    const current = result.campaigns?.find((r) => r.id === c.id);
    if (!current) throw Error(unknown);
    if (current.status === "published" && current.revision > c.revision) {
      sessionStorage.removeItem(pendingKey(c.id));
      if (sampleMode) void refresh(true);
      return current;
    }
    if (current.status === "draft" && current.revision === c.revision) {
      sessionStorage.removeItem(pendingKey(c.id));
      throw Error("The saved banner is still a draft. Review it before retrying.");
    }
    throw Error("This banner changed. Reload the latest version before continuing.");
  }
  async function publish(c, request) {
    if (sessionStorage.getItem(pendingKey(c.id))) return outcome(c);
    sessionStorage.setItem(pendingKey(c.id), JSON.stringify({ revision: c.revision, submittedAt: Date.now() }));
    try {
      const result = await editor().request("", request, {}, AbortSignal.timeout(30000));
      if (result.id !== c.id || result.status !== "published") throw Error(unknown);
      sessionStorage.removeItem(pendingKey(c.id));
      if (sampleMode) void refresh(true);
      return result;
    } catch (e) {
      if (e.status >= 400 && e.status < 500 && e.status !== 408) {
        sessionStorage.removeItem(pendingKey(c.id));
        throw e;
      }
      H.close();
      H.toast(unknown);
      try {
        return await outcome(c);
      } catch (error) {
        throw sessionStorage.getItem(pendingKey(c.id)) ? Error(unknown) : error;
      }
    }
  }
  H.action("ai-status", async () => {
    const c = editor().draft();
    try {
      await outcome(c);
      editor().invalidate();
      H.go(base);
    } catch (e) {
      H.toast(e.message);
      H.render();
    }
  });
  async function confirm(c) {
    if (sessionStorage.getItem(pendingKey(c.id))) {
      H.toast(unknown);
      return;
    }
    if (!(await flush(c.id)) || editor().current() !== c.id) return;
    const current = editor().draft();
    if (validation(current).some(([, ok]) => !ok)) {
      H.toast("Resolve the issues shown on the Review step.");
      return;
    }
    showConfirmation(current, false);
  }
  function showConfirmation(c, immediate) {
    const data = editor().payload(c),
      later = Date.parse(data.startsAt) > Date.now();
    const schedule = later && !immediate;
    const switchMode = later
      ? button(immediate ? "Schedule Banner" : "Publish Now", immediate ? "schedule" : "now")
      : "";
    H.dialog(
      "Review Your Banner",
      "<h3>" +
        h(c.name) +
        "</h3><p>" +
        h(c.audienceGroups.map((g) => g.name).join(", ")) +
        "</p>" +
        previewBody(c) +
        "<p>For You · " +
        h(c.bannerUrl || c.productTitle || c.ai.productTitle) +
        "</p><p>" +
        (schedule ? date(data.startsAt) : "Starts immediately") +
        " – " +
        date(data.endsAt) +
        " · " +
        time.zone +
        "</p>",
      button("Cancel", "close") +
        switchMode +
        H.button(schedule ? "Confirm Schedule" : "Confirm & Publish", "mx-confirm", {
          variant: "primary",
          attrs: { "data-immediate": immediate ? "yes" : "no" },
        }),
    );
  }
  H.action("ai-now", () => showConfirmation(editor().draft(), true));
  H.action("ai-schedule", () => showConfirmation(editor().draft(), false));
  function feedback(c, review) {
    const s = saving(c);
    return (
      '<div class="mx-validation" role="alert" id="ai-save-' + h(c.id) +
      '" data-state="' + h(s.status) + '"' + (s.error ? "" : " hidden") + ">" + saveError(s) + "</div>" +
      (sessionStorage.getItem(pendingKey(c.id)) ? error(unknown) + button("Check status", "status") : "") +
      (review ? '<div data-ai-review role="status" hidden></div>' : "")
    );
  }
  H.bannerAI = {
    changed,
    flush,
    feedback,
    confirm,
    publish,
    slot: () => "<div data-ai-section></div>",
    origin: (c) =>
      '<small class="mx-meta" data-ai-origin="' +
      h(c.id) +
      '">' +
      (c.ai ? (c.ai.source === "recommended" ? "AI Recommended" : "AI Generated") : "Manual") +
      "</small>",
  };
})();
