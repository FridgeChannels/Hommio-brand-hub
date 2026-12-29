/* Generated from src/dashboard/lib/metric-library.js for offline prototype use. */
"use strict";
(() => {
  // src/dashboard/lib/metric-library.js
  function metric(key, label, board, channels, purchaseBacked, description, presentation = "number") {
    return { key, label, board, channels, purchaseBacked, description, presentation };
  }
  var BOTH = ["dtc", "amazon"];
  var METRIC_CATALOG = [
    metric("active_household", "Active Household", "Overview", BOTH, false, "Households that opened a card in the selected range."),
    metric("total_card_opens", "Total card opens", "Overview", BOTH, false, "Recorded card opens, including repeat opens of the same card."),
    metric("revenue_household", "Revenue Household", "Overview", ["dtc"], true, "Households with a purchase click in the selected range."),
    metric("cumulative_revenue", "Cumulative revenue", "Overview", BOTH, true, "Revenue estimated from purchase events. Empty until those events exist."),
    metric("product_impressions", "Product impressions", "Conversion", BOTH, false, "Times a recommended product was shown."),
    metric("recommendation_clicks", "Recommendation clicks", "Conversion", BOTH, false, "Clicks on recommended products."),
    metric("dtc_jump", "DTC jump", "Conversion", ["dtc"], false, "Jumps from Hommio to the DTC store."),
    metric("checkout_starts", "Checkout starts", "Conversion", ["dtc"], false, "Recorded checkout clicks from a registered card’s cart."),
    metric("amazon_visiting_cards", "Unique visiting cards", "Overview", ["amazon"], false, "Distinct cards that opened Amazon."),
    metric("repeat_visit_rate", "Repeat store visit rate", "Conversion", ["amazon"], false, "Share of visiting cards with at least two visits."),
    metric("amazon_orders", "Attributed orders", "Business", ["amazon"], false, "Orders from complete Amazon Attribution reports."),
    metric("amazon_jump", "Amazon store visits", "Conversion", ["amazon"], false, "Jumps from Hommio to Amazon."),
    metric("product_ranking", "Product ranking", "Conversion", BOTH, false, "Products ranked by impression, click, jump, or conversion rate.", "panel"),
    metric("search_volume", "Search volume", "Quikr", BOTH, false, "Quikr searches and their trend."),
    metric("top_search_terms", "Top search terms", "Quikr", BOTH, false, "Most common Quikr searches.", "panel"),
    metric("no_result_searches", "No-result searches", "Quikr", BOTH, false, "Searches that matched nothing in the library.", "panel"),
    metric("search_hit_rate", "Search hit rate", "Quikr", BOTH, false, "Searches that returned a candidate."),
    metric("search_jump_rate", "Search jump rate", "Quikr", BOTH, false, "Searches where the customer opened a candidate."),
    metric("tool_usage", "Tool usage", "Utility", BOTH, false, "Uses of each household tool.", "panel"),
    metric("survey_completion", "Survey submissions", "Utility", BOTH, false, "Submitted survey responses."),
    metric("survey_results", "Survey results", "Utility", BOTH, false, "Aggregated survey answers.", "panel"),
    metric("synced_posts", "Synced posts", "Belonging", BOTH, false, "Posts synced from each platform.", "panel"),
    metric("related_product_clicks", "Related product clicks", "Belonging", BOTH, false, "Clicks on products attached to community posts."),
    metric("points_issued", "Points issued", "Rewards", ["dtc"], false, "Points issued from Hommio actions."),
    metric("points_action_completion", "Points action completion", "Rewards", ["dtc"], false, "Completed point-earning actions.", "panel"),
    metric("coupon_funnel", "Coupon funnel", "Rewards", ["dtc"], false, "Coupon unlock, claim, and use clicks.", "panel"),
    metric("verified_attributed_sales", "Verified attributed sales", "Business", BOTH, true, "Attributed orders that can be verified. Empty until purchase events exist."),
    metric("repurchase_rate", "Repurchase rate", "Business", ["dtc"], true, "Repeat purchase rate. Empty until purchase events exist."),
    metric("revenue_report", "Revenue report", "Business", BOTH, true, "Revenue report. Empty until purchase events exist.", "panel")
  ];
  var DEFAULT_LAYOUT = {
    dtc: ["active_household", "revenue_household", "cumulative_revenue"],
    amazon: ["active_household", "amazon_visiting_cards", "cumulative_revenue"]
  };
  function catalogFor(channel) {
    const normalized = channel === "amazon" ? "amazon" : "dtc";
    return METRIC_CATALOG.filter((metric2) => metric2.channels.includes(normalized));
  }
  function defaultLayout(channel) {
    return (DEFAULT_LAYOUT[channel === "amazon" ? "amazon" : "dtc"] || DEFAULT_LAYOUT.dtc).slice();
  }
  function toggleMetric(layout, key) {
    if (layout.includes(key)) return layout.filter((item) => item !== key);
    return [...layout, key];
  }
  function layoutBoards(layout, catalog) {
    const byKey = new Map(catalog.map((item) => [item.key, item]));
    const boards = [];
    for (const key of layout) {
      const item = byKey.get(key);
      if (!item) continue;
      let board = boards.find((entry) => entry.board === item.board);
      if (!board) {
        board = { board: item.board, numbers: [], panels: [] };
        boards.push(board);
      }
      if (item.presentation === "panel") board.panels.push(item);
      else board.numbers.push(item);
    }
    return boards;
  }
  function moveMetric(layout, key, direction, catalog) {
    const index = layout.indexOf(key);
    if (index < 0) return layout.slice();
    const board = catalog?.find((item) => item.key === key)?.board;
    if (!board) {
      const next = direction === "earlier" ? index - 1 : index + 1;
      if (next < 0 || next >= layout.length) return layout.slice();
      const copy2 = layout.slice();
      const [item] = copy2.splice(index, 1);
      copy2.splice(next, 0, item);
      return copy2;
    }
    const sameBoard = layout.map((item, itemIndex) => ({ item, itemIndex })).filter(({ item }) => catalog.find((metric2) => metric2.key === item)?.board === board);
    const position = sameBoard.findIndex(({ item }) => item === key);
    const target = direction === "earlier" ? position - 1 : position + 1;
    if (target < 0 || target >= sameBoard.length) return layout.slice();
    const copy = layout.slice();
    const from = sameBoard[position].itemIndex;
    const to = sameBoard[target].itemIndex;
    [copy[from], copy[to]] = [copy[to], copy[from]];
    return copy;
  }
  function readingFor(metric2, hasPurchaseEvents) {
    if (metric2?.purchaseBacked && !hasPurchaseEvents) return { state: "no_purchase_data" };
    if (!hasPurchaseEvents) return { state: "no_activity" };
    return { state: "ready" };
  }
  var LAYOUT_STORAGE_KEY = "hommio-dashboard-layout-v2";
  function readStoredLayout(channel, storage) {
    const raw = storage?.getItem?.(LAYOUT_STORAGE_KEY);
    if (!raw) return defaultLayout(channel);
    try {
      const parsed = JSON.parse(raw);
      const saved = parsed?.[channel === "amazon" ? "amazon" : "dtc"];
      if (!Array.isArray(saved)) return defaultLayout(channel);
      const allowed = new Set(catalogFor(channel).map((metric2) => metric2.key));
      const layout = saved.filter((key) => allowed.has(key));
      return layout.length ? layout : defaultLayout(channel);
    } catch {
      return defaultLayout(channel);
    }
  }
  function writeStoredLayout(channel, layout, storage) {
    const current = (() => {
      try {
        return JSON.parse(storage.getItem(LAYOUT_STORAGE_KEY) || "{}");
      } catch {
        return {};
      }
    })();
    current[channel === "amazon" ? "amazon" : "dtc"] = layout;
    storage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(current));
  }
  if (typeof window !== "undefined") {
    window.MetricLibrary = {
      catalogFor,
      defaultLayout,
      layoutBoards,
      toggleMetric,
      moveMetric,
      readingFor,
      readStoredLayout,
      writeStoredLayout
    };
  }
})();
