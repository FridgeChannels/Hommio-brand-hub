import { readDashboard } from "../lib/page-data.js";
const { useEffect: useRecipeEffect, useState: useRecipeState } = React;

function newRecipeIngredient() {
  return { name: "", amount: "", aliases: "", productId: "", hint: "" };
}

function recipeDraft(recipe) {
  return recipe ? {
    ...recipe,
    imageUrl: recipe.imageUrl ?? "",
    ingredients: recipe.ingredients.map(row => ({
      ...row, aliases: row.aliases.join(", "), productId: row.product?.id ?? "", hint: row.hint ?? "",
    })),
  } : { title: "", body: "", imageUrl: "", enabled: true, ingredients: [newRecipeIngredient()] };
}

function BrandRecipesPage({ channel = "dtc" }) {
  const [data, setData] = useRecipeState(null);
  const [error, setError] = useRecipeState("");
  const [draft, setDraft] = useRecipeState(null);
  const [saving, setSaving] = useRecipeState(false);
  const [saved, setSaved] = useRecipeState("");
  const endpoint = "/api/admin/recipes?view=published&channel=" + channel;

  async function read(options) {
    const response = await readDashboard(endpoint, options);
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || "Could not load recipes");
    return body;
  }

  useRecipeEffect(() => {
    let current = true;
    setData(null);
    setDraft(null);
    setSaved("");
    setError("");
    void read().then(result => { if (current) setData(result); })
      .catch(err => { if (current) setError(err.message); });
    return () => { current = false; };
  }, [channel]);

  function editRecipe(recipe) {
    setDraft(recipeDraft(recipe));
    setError("");
    setSaved("");
  }

  async function save(event) {
    event.preventDefault();
    setError("");
    setSaving(true);
    try {
      const result = await read({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...draft,
          channel,
          ingredients: draft.ingredients.map(row => ({
            name: row.name, amount: row.amount, hint: row.hint, productId: row.productId,
            aliases: row.aliases.split(",").map(alias => alias.trim()).filter(Boolean),
          })),
        }),
      });
      setData(result);
      setDraft(null);
      setSaved(draft.enabled ? "Recipe published to this channel." : "Recipe saved as a draft.");
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  function editIngredient(index, key, value) {
    setDraft(current => ({
      ...current,
      ingredients: current.ingredients.map((row, i) => i === index ? { ...row, [key]: value } : row),
    }));
  }

  function showRecipes(recipes, heading) {
    return (
      <section className="brand-task-panel">
        <h3>{heading}</h3>
        {recipes.length === 0 && <p>No recipes on this channel yet.</p>}
        <div className="brand-insert-list">
          {recipes.map(recipe => (
            <article className="brand-list-card is-static" key={recipe.id} data-recipe-id={recipe.id}>
              <header className="brand-list-card-head">
                <h4 className="brand-list-card-title">{recipe.title}</h4>
                <button type="button" className="btn" onClick={() => editRecipe(recipe)}>Edit</button>
              </header>
              <dl className="brand-list-card-facts">
                <div><dt>Status</dt><dd>{recipe.enabled ? "Published" : "Draft"}</dd></div>
                <div><dt>Ingredients</dt><dd>{recipe.ingredients.length}</dd></div>
                <div><dt>Mate product</dt><dd>{recipe.ingredients.map(row => row.product?.title).filter(Boolean).join(", ") || "None"}</dd></div>
              </dl>
            </article>
          ))}
        </div>
      </section>
    );
  }

  const label = channel === "amazon" ? "Amazon" : "DTC";
  return (
    <main className="admin-content">
      <div className="cfg-page brand-inserts-page">
        <CfgSection title="Shopping List" desc={`Manage the recipes and product pairings visible on ${label} cards.`}
          action={data && !draft && <button type="button" className="btn accent" data-add-recipe="" onClick={() => editRecipe()}>Add recipe</button>}>
          <p className="brand-task-lead" data-shopping-list-enabled="true">Shopping list is always on. Publish recipes to show them on this channel.</p>
          {!data && !error && <PageLoading />}
          {error && <p role="alert">{error}</p>}
          {saved && <p role="status">{saved}</p>}
          {data && draft && (
            <form className="brand-campaign-form" data-recipe-compose="" onSubmit={save}>
              <label className="cfg-field">Recipe title
                <input className="cfg-input" data-recipe-title="" required maxLength={160} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} />
              </label>
              <label className="cfg-field">Cover image URL
                <input className="cfg-input" inputMode="url" maxLength={1500} value={draft.imageUrl} onChange={e => setDraft({ ...draft, imageUrl: e.target.value })} />
              </label>
              <label className="cfg-field">Instructions
                <textarea className="cfg-input" required rows={4} maxLength={5000} value={draft.body} onChange={e => setDraft({ ...draft, body: e.target.value })} />
              </label>
              {draft.ingredients.map((row, index) => (
                <fieldset className="brand-task-panel" key={index}>
                  <legend>Ingredient {index + 1}</legend>
                  <label className="cfg-field">Name
                    <input className="cfg-input" required maxLength={160} value={row.name} onChange={e => editIngredient(index, "name", e.target.value)} />
                  </label>
                  <label className="cfg-field">Amount
                    <input className="cfg-input" placeholder="1 cup" maxLength={80} value={row.amount} onChange={e => editIngredient(index, "amount", e.target.value)} />
                  </label>
                  <label className="cfg-field">Other names, separated by commas
                    <input className="cfg-input" value={row.aliases} onChange={e => editIngredient(index, "aliases", e.target.value)} />
                  </label>
                  <label className="cfg-field">Mate product
                    <select className="cfg-input" data-recipe-mate="" value={row.productId} onChange={e => editIngredient(index, "productId", e.target.value)}>
                      <option value="">No product pairing</option>
                      {row.productId && !data.products.some(product => product.id === row.productId) &&
                        <option value={row.productId}>{row.product?.title ?? "Unavailable product"}</option>}
                      {data.products.map(product => <option key={product.id} value={product.id}>{product.title}</option>)}
                    </select>
                  </label>
                  {row.productId && <label className="cfg-field">Pairing message
                    <input className="cfg-input" maxLength={250} value={row.hint} onChange={e => editIngredient(index, "hint", e.target.value)} />
                  </label>}
                  {draft.ingredients.length > 1 && <button type="button" className="btn" onClick={() => setDraft({ ...draft, ingredients: draft.ingredients.filter((_, i) => i !== index) })}>Remove ingredient</button>}
                </fieldset>
              ))}
              <button type="button" className="btn" disabled={draft.ingredients.length >= 30} onClick={() => setDraft({ ...draft, ingredients: [...draft.ingredients, newRecipeIngredient()] })}>Add ingredient</button>
              <label className="cfg-field">Publication
                <select className="cfg-input" value={draft.enabled ? "published" : "draft"}
                  onChange={e => setDraft({ ...draft, enabled: e.target.value === "published" })}>
                  <option value="published">Published on {label}</option>
                  <option value="draft">Draft</option>
                </select>
              </label>
              <CfgActions>
                <button className="btn accent" disabled={saving}>{saving ? "Saving…" : "Save recipe"}</button>
                <button type="button" className="btn" disabled={saving} onClick={() => setDraft(null)}>Cancel</button>
              </CfgActions>
            </form>
          )}
          {data && !draft && (
            <>
              {showRecipes(data.recipes.filter(recipe => recipe.owner !== "hommio"), "Your recipes")}
              {data.recipes.some(recipe => recipe.owner === "hommio") &&
                showRecipes(data.recipes.filter(recipe => recipe.owner === "hommio"), "Hommio defaults")}
            </>
          )}
        </CfgSection>
      </div>
    </main>
  );
}

window.BrandRecipesPage = BrandRecipesPage;
