import { readDashboard } from "../lib/page-data.js";
// Brand recipe and Mate config. Shopping list stays on. Card lists stay on the SN.
const { useState: useStateBrandRecipes, useEffect: useEffectBrandRecipes } = React;

function BrandRecipesPage({ channel = "dtc" }) {
  const [data, setData] = useStateBrandRecipes(null);
  const [loading, setLoading] = useStateBrandRecipes(true);
  const [error, setError] = useStateBrandRecipes("");
  const [title, setTitle] = useStateBrandRecipes("");
  const [mate, setMate] = useStateBrandRecipes("");
  const [saving, setSaving] = useStateBrandRecipes(false);
  const [adding, setAdding] = useStateBrandRecipes(false);

  useEffectBrandRecipes(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    readDashboard(`/api/admin/recipes?channel=${encodeURIComponent(channel)}`, { credentials: "same-origin" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || "Failed to load recipes");
        return body;
      })
      .then((body) => {
        if (!cancelled) setData(body);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Failed to load recipes");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [channel]);

  const saveRecipe = async (event) => {
    event.preventDefault();
    if (saving) return;
    const nextTitle = title.trim();
    const nextMate = mate.trim();
    if (!nextTitle || !nextMate) {
      setError("Enter a recipe title and a Mate product.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await readDashboard("/api/admin/recipes", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "add-recipe",
          channel,
          title: nextTitle,
          mate: nextMate,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not save the recipe");
      setData(body);
      setTitle("");
      setMate("");
      setAdding(false);
    } catch (err) {
      setError(err.message || "Could not save the recipe");
    } finally {
      setSaving(false);
    }
  };

  const channelLabel = channel === "amazon" ? "Amazon" : "DTC";
  const recipes = data?.recipes || [];
  const pairings = data?.pairings || [];
  const products = data?.products || [];
  const hommioRecipes = recipes.filter((recipe) => recipe.owner === "hommio");
  const brandRecipes = recipes.filter((recipe) => recipe.owner === "brand");

  const recipeCard = (recipe) => {
    const mates = pairings.filter((item) => item.recipeId === recipe.id);
    return (
      <article
        key={recipe.id}
        role="listitem"
        className="brand-list-card is-static"
        data-recipe-id={recipe.id}
        data-recipe-owner={recipe.owner}
      >
        <header className="brand-list-card-head">
          <h3 className="brand-list-card-title">{recipe.title}</h3>
          <span>{recipe.owner === "hommio" ? "Included for every brand" : "Your recipe"}</span>
        </header>
        <dl className="brand-list-card-facts">
          <div>
            <dt>Owner</dt>
            <dd>{recipe.owner === "hommio" ? "Hommio" : "Brand"}</dd>
          </div>
          <div>
            <dt>Mate count</dt>
            <dd>{mates.length}</dd>
          </div>
          <div>
            <dt>Mate product</dt>
            <dd>
              {mates.length > 0
                ? mates.map((item) => item.ingredient).join(", ")
                : "No product mate"}
            </dd>
          </div>
        </dl>
      </article>
    );
  };

  return (
    <main className="admin-content">
      <div className="cfg-page brand-inserts-page">
        <CfgSection
          title="Recipes"
          desc={`What you do here: keep shopping-list recipes for ${channelLabel}. Hommio defaults stay on. You only add recipes that pair with your own products.`}
          action={!loading && data && !adding ? (
            <button type="button" className="btn accent" data-add-recipe="" onClick={() => setAdding(true)}>
              Add recipe
            </button>
          ) : null}
        >
          <p className="brand-task-lead" data-shopping-list-enabled="true">
            Shopping list is always on for cardholders. This page only manages recipes.
          </p>
          {loading && <PageLoading />}
          {error && <p role="alert">{error}</p>}
          {!loading && data && (
            <>
              <section className="brand-task-panel" data-recipe-defaults="">
                <h3>Hommio defaults</h3>
                <p className="brand-campaign-note">These stay available for every brand. You do not edit them here.</p>
                {hommioRecipes.length === 0 ? (
                  <p>No Hommio defaults in this workspace.</p>
                ) : (
                  <div className="brand-insert-list" role="list">
                    {hommioRecipes.map(recipeCard)}
                  </div>
                )}
              </section>

              <section className="brand-task-panel" data-recipe-brand="">
                <header className="brand-task-panel-head">
                  <div>
                    <h3>Your recipes</h3>
                    <p className="brand-campaign-note">Each recipe needs a Mate: the product it pairs with on the card.</p>
                  </div>
                </header>
                {brandRecipes.length === 0 && !adding && (
                  <div className="brand-empty-state" data-recipe-empty="">
                    <p>You have not added a brand recipe yet.</p>
                    <button type="button" className="btn accent" onClick={() => setAdding(true)}>
                      Add your first recipe
                    </button>
                  </div>
                )}
                {brandRecipes.length > 0 && (
                  <div className="brand-insert-list" role="list">
                    {brandRecipes.map(recipeCard)}
                  </div>
                )}
              </section>

              {adding && (
                <section className="brand-task-panel is-active" data-recipe-compose="">
                  <header className="brand-task-panel-head">
                    <div>
                      <h3>Add a recipe</h3>
                      <p className="brand-campaign-note">
                        Mate means the product this recipe pairs with (pick from your catalog or type a name).
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        setAdding(false);
                        setTitle("");
                        setMate("");
                        setError("");
                      }}
                    >
                      Cancel
                    </button>
                  </header>
                  <form className="brand-recipe-form" onSubmit={saveRecipe}>
                    <label htmlFor="brand-recipe-title">
                      Recipe title
                      <input
                        id="brand-recipe-title"
                        className="cfg-input"
                        data-recipe-title=""
                        value={title}
                        onChange={(event) => setTitle(event.target.value)}
                        autoComplete="off"
                        placeholder="e.g. Strawberry bar bowl"
                      />
                    </label>
                    <label htmlFor="brand-recipe-mate">
                      Mate product
                      <input
                        id="brand-recipe-mate"
                        className="cfg-input"
                        data-recipe-mate=""
                        list="brand-recipe-products"
                        value={mate}
                        onChange={(event) => setMate(event.target.value)}
                        placeholder="Your product name"
                        autoComplete="off"
                      />
                    </label>
                    <datalist id="brand-recipe-products">
                      {products.map((product) => (
                        <option key={product.id} value={product.title} />
                      ))}
                    </datalist>
                    <button type="submit" className="btn accent" data-save-recipe="">
                      {saving ? "Saving…" : "Save recipe"}
                    </button>
                  </form>
                </section>
              )}
            </>
          )}
        </CfgSection>
      </div>
    </main>
  );
}

window.BrandRecipesPage = BrandRecipesPage;
