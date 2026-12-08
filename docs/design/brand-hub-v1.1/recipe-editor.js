import { recipeUnits, ingredientAsset, ingredientKey, rankRecipeProducts } from './recipe-presentation.js';
import { recipePhoto } from './recipe-preview.js';

const H = window.Hub;
const { h, icon, button, link } = H;
const base = '/brand/resources/recipes';
const byId = id => document.getElementById(id);
const recipeUploadPending = context => context.upload.pending || context.data.ingredients.some(row => row.imageUpload?.pending);
const createLink = () => link('Create Recipe', base + '/new', { variant: 'primary', icon: 'plus' });
const option = (value, label, current) => '<option value="' + h(value) + '"' + (value === current ? ' selected' : '') + '>' + h(label) + '</option>';
const error = (id, message = '') => '<p id="' + h(id) + '" class="recipe-error" role="alert"' + (message ? '' : ' hidden') + '>' + h(message) + '</p>';
const input = (id, name, value, attrs = '') => '<input id="' + id + '" data-recipe-field="' + name + '" value="' + h(value) + '" ' + attrs + '>';
const textarea = (id, name, value, attrs = '') => '<textarea id="' + id + '" data-recipe-field="' + name + '" ' + attrs + '>' + h(value) + '</textarea>';
const field = (id, label, control, required = false) => '<div class="recipe-field"><label class="field" for="' + id + '">' +
  '<span>' + h(label) + (required ? ' <small aria-hidden="true">Required</small>' : '') + '</span></label>' + control + error(id + '-error') + '</div>';
const labelAttrs = (id, label, attrs) => 'aria-label="' + label + '" aria-describedby="' + id + '-error" ' + attrs;
const section = (title, content, footer = '') => '<section class="panel recipe-section"><h2>' + title + '</h2>' + content + footer + '</section>';
const rowButton = (label, command, row, options = {}) => button(label, command, { ...options, attrs: { ...options.attrs, 'data-key': row.key } });

let editor, list, leave, parkedEditor, dragging, sequence = 0;
const makeKey = () => 'row-' + ++sequence;
const blankIngredient = () => ({ key: makeKey(), name: '', quantity: '', unit: '', note: '', aliases: [], productId: '', hint: '', imageUrl: null });
const step = (description = '') => ({ key: makeKey(), description });
const editPath = id => base + '/' + encodeURIComponent(id) + '/edit';
const reading = '<p class="recipe-page-state" role="status">Loading recipes…</p>';

async function request(channel, query, payload) {
  const url = '/api/admin/recipes?view=published' + query + '&channel=' + encodeURIComponent(channel);
  const preloaded = payload ? null : window.takeInitialBrandRead?.(url);
  const response = (preloaded && await preloaded) || await fetch(url, {
    credentials: 'same-origin', cache: 'no-store',
    ...(payload && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, channel }) }),
  });
  const result = await response.json().catch(() => null);
  if (response.status === 401) throw new Error('Sign in to manage recipes for your brand.');
  if (!response.ok || !result) throw new Error(result?.error || 'Could not complete the recipe request. Try again.');
  return result;
}

const statusFilter = '<select aria-label="Status" aria-controls="recipe-page" data-change="recipe-filter" disabled>' +
  '<option value="">All statuses</option><option value="draft">Draft</option><option value="published">Published</option></select>';
const listSearch = () => document.querySelector('[data-input="recipe-filter"]');
const listStatus = () => document.querySelector('[data-change="recipe-filter"]');

function listRows() {
  const status = listStatus().value;
  const search = listSearch().value.trim().toLowerCase();
  const rows = list.recipes.filter(row => row.title.toLowerCase().includes(search) && (!status || status === (row.enabled ? 'published' : 'draft')));
  rows.sort((a, b) => {
    if (!a.updatedAt) return b.updatedAt ? 1 : a.title.localeCompare(b.title);
    if (!b.updatedAt) return -1;
    return b.updatedAt.localeCompare(a.updatedAt) || a.title.localeCompare(b.title);
  });
  const markup = rows.map(row => {
    const name = row.title || 'Untitled recipe';
    const date = row.updatedAt && new Date(row.updatedAt);
    return '<tr data-list-item><td><div class="recipe-table-name">' + recipePhoto(row.thumbnailUrl || row.imageUrl, 'recipe-thumb') +
      '<a class="order-link" href="' + h(H.href(editPath(row.id))) + '">' + h(name) + '</a></div></td>' +
      '<td>' +
      (date ? '<time datetime="' + h(row.updatedAt) + '">' + h(date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })) + '</time>' : '—') +
      '</td><td>' + H.badge(row.enabled ? 'Published' : 'Draft') + '</td>' +
      '<td><div class="recipe-list-actions">' + (row.enabled ? '' : button('Publish', 'recipe-list-publish', { variant: 'primary', size: 'sm',
        attrs: { 'data-id': row.id, 'aria-label': 'Publish ' + name, disabled: Boolean(list.publishing) } })) +
      H.rowActionMenu(name, link('Edit', editPath(row.id), { size: 'sm', attrs: { 'aria-label': 'Edit ' + name } }),
        button('Preview', 'recipe-list-preview', { size: 'sm', attrs: { 'data-id': row.id, 'aria-label': 'Preview ' + name } }),
        row.enabled ? button('Unpublish', 'recipe-unpublish', { variant: 'danger', size: 'sm', attrs: { 'data-id': row.id, 'aria-label': 'Unpublish ' + name } }) : '') + '</div></td></tr>';
  }).join('');
  const results = byId('recipe-list-rows');
  results.innerHTML = '<div class="table-scroll" role="region" tabindex="0" aria-label="Recipes">' +
    '<table class="data-table recipe-table"><thead><tr>'+H.columnHeaders([
      ['Recipe name','The saved title of the recipe. Select it to edit the recipe.'],
      ['Last updated','The most recent recorded update date for the recipe.'],
      ['Status','Whether the recipe is published to customers or saved as a draft.'],
      ['Actions','The available recipe controls, such as editing, previewing, or publishing.']
    ])+'</tr></thead>' +
    '<tbody>' + markup + '</tbody></table></div><p class="recipe-page-state" role="status"' + (rows.length ? ' hidden' : '') + '>No recipes match these filters.</p>' + H.listFooter(rows.length,'recipe');
  H.filterList(results);
}

function loadFailure(root, problem) {
  root.innerHTML = '<div class="panel recipe-page-state"><p role="alert">' + h(problem.message) + '</p>' +
    (problem.message.startsWith('Sign in') ? link('Sign in', '/login') : button('Try again', 'recipe-retry')) + '</div>';
}

async function loadList(root) {
  const search = listSearch();
  const status = listStatus();
  search.disabled = true;
  search.value = '';
  status.disabled = true;
  status.value = '';
  root.innerHTML = reading;
  const channel = H.channel();
  try {
    const data = await request(channel, '&scope=list');
    if (!root.isConnected || H.channel() !== channel) return;
    list = { channel, recipes: data.recipes };
    if (!list.recipes.length) {
      root.innerHTML = H.empty('No recipes yet', 'Create your first recipe to inspire your customers.', createLink()) +
        H.listFooter(0,'recipe',{size:null});
      return;
    }
    root.innerHTML = '<section class="panel recipe-list-panel">' +
      '<div id="recipe-list-publish-error" class="recipe-error" role="alert" hidden><span></span></div><div id="recipe-list-rows"></div></section>';
    status.disabled = false;
    search.disabled = false;
    listRows();
  } catch (problem) {
    if (root.isConnected) loadFailure(root, problem);
  }
}

const fractionValues = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875, '⅓': 1 / 3, '⅔': 2 / 3 };
function legacyIngredient(row) {
  const amount = (row.amount || '').trim();
  const match = /^(?:(\d+(?:\.\d+)?)\s*)?(?:(\d+)\/(\d+)|([¼½¾⅛⅜⅝⅞⅓⅔]))?\s+(.+)$/.exec(amount);
  const unit = match?.[5] || '';
  const singular = Object.entries(recipeUnits).find(([name, plural]) => [name, plural].some(item => item.toLowerCase() === unit.toLowerCase()))?.[0];
  const quantity = match && (Number(match[1] || 0) + (match[2] ? Number(match[2]) / Number(match[3]) : fractionValues[match[4]] || 0));
  return { ...blankIngredient(), ...row, quantity: quantity > 0 && Number.isFinite(quantity) ? String(quantity) : '',
    unit: singular || unit, legacyAmount: amount, productId: row.product?.id || '', hint: row.hint || '' };
}

function legacyInstructions(body) {
  if (!body) return [];
  return body.split(/\n\s*\n/).flatMap(paragraph => paragraph.match(/[\s\S]{1,500}/g) || []).map(step);
}

function formData(record, creating = false) {
  const saved = record?.content;
  const ingredients = saved ? saved.ingredients.map((row, index) => ({
    ...blankIngredient(), ...row, product: row.product ?? record.ingredients[index]?.product,
  })) : record?.ingredients.map(legacyIngredient) || [];
  return { title: record?.title || '', description: saved?.description || '', imageUrl: record?.imageUrl || null,
    thumbnailUrl: saved?.thumbnailUrl || null, totalTime: saved?.totalTime || '', servings: saved ? saved.servings : '1',
    ingredients: creating ? [blankIngredient()] : ingredients,
    instructions: saved ? saved.instructions.map(step) : creating ? [step()] : legacyInstructions(record?.body) };
}

function refreshIngredientImageFeedback(context) {
  if (context !== editor) return;
  for (const row of context.data.ingredients) {
    const status = byId('recipe-' + row.key + '-image-status');
    if (status) status.textContent = ingredientImageFeedback(context, row);
  }
}

function ingredientImageFeedback(context, row) {
  return row.imageUrl || row.imageRemoved ? '' : context.assets.get(ingredientKey(row.name))?.message || '';
}

function findImages(context) {
  if (context !== editor) return;
  refreshIngredientImageFeedback(context);
  window.clearTimeout(context.assetTimer);
  context.assetTimer = window.setTimeout(() => {
    for (const row of context.data.ingredients) {
      const key = ingredientKey(row.name);
      if (!key || row.product?.imageUrl || ingredientAsset(row.name) || row.imageUrl || row.imageRemoved || context.assets.has(key)) continue;
      context.assets.set(key, { message: 'Finding an ingredient image…' });
      refreshIngredientImageFeedback(context);
      void request(context.channel, '', { action: 'ingredient-image', name: row.name.trim() }).then(result => {
        context.assets.set(key, { url: result.imageUrl, message: result.message });
      }).catch(() => {
        context.assets.set(key, { message: 'Ingredient image unavailable. A placeholder is shown.' });
      }).finally(() => refreshIngredientImageFeedback(context));
    }
  }, 650);
}

function recipePayload(context) {
  const { title, imageUrl, thumbnailUrl, description, totalTime, servings, ingredients, instructions } = context.data;
  return { id: context.id || null, title, imageUrl, content: {
    thumbnailUrl, description, totalTime, servings, instructions: instructions.map(row => row.description),
    ingredients: ingredients.map(({ name, quantity, unit, note, aliases, productId, hint, imageUrl, imageRemoved, legacyAmount }) =>
      ({ name, quantity, unit, note, aliases, productId, hint, legacyAmount,
        imageUrl: imageRemoved ? null : imageUrl || context.assets.get(ingredientKey(name))?.url || null })),
  } };
}

function openRecipeDraft() {
  if (!editor || editor.saving || recipeUploadPending(editor)) return;
  const { channel } = editor;
  const payload = recipePayload(editor);
  parkedEditor = { path: H.ctx.path, editor };
  H.openExperiencePreview({ label: 'Recipe draft', open: async () => {
    const { sn, recipeId, origin } = await request(channel, '&scope=preview', { ...payload, brand: H.previewBrand().name });
    if (!sn || !recipeId) throw new Error('Could not open the consumer recipe. Try again.');
    return { path: '/p/' + encodeURIComponent(sn) + '/shopping/recipes/' + encodeURIComponent(recipeId), origin };
  } }, true);
}

function editorFields(model) {
  const desc = field('recipe-description', 'Description', textarea('recipe-description', 'description', model.description,
    labelAttrs('recipe-description', 'Description', 'rows="3" maxlength="250"')));
  return section('Recipe information',
    field('recipe-name', 'Recipe Name', input('recipe-name', 'title', model.title,
      labelAttrs('recipe-name', 'Recipe Name', 'maxlength="80" placeholder="Enter recipe name" aria-required="true"')), true) +
    '<div class="recipe-field"><label class="field" for="recipe-image"><span>Recipe Image <small aria-hidden="true">Required</small></span></label>' +
    '<div id="recipe-image-controls"></div>' + error('recipe-image-error') + '</div>' +
    '<div class="recipe-description">' + desc + '<div class="recipe-description-actions">' +
    button('Generate with AI', 'recipe-generate-description', { size: 'sm' }) + '<span id="recipe-description-status" role="status"></span></div>' +
    error('recipe-ai-error') + '<div id="recipe-ai-suggestion"></div></div>' +
    '<div class="recipe-field-pair">' +
    field('recipe-time', 'Total Time (minutes)', input('recipe-time', 'totalTime', model.totalTime,
      labelAttrs('recipe-time', 'Total Time (minutes)', 'type="number" min="1" step="any" placeholder="e.g. 15" aria-required="true"')), true) +
    field('recipe-servings', 'Servings', input('recipe-servings', 'servings', model.servings,
      labelAttrs('recipe-servings', 'Servings', 'type="number" min="1" step="1" aria-required="true"')), true) + '</div>');
}

function drawImageControls(context) {
  const root = byId('recipe-image-controls');
  if (!root || context !== editor) return;
  const { data, upload } = context;
  root.innerHTML = '<div class="recipe-upload' + (data.imageUrl ? ' has-image' : '') + '">' +
    (data.imageUrl ? recipePhoto(data.imageUrl, 'recipe-upload-photo', 'Uploaded recipe image', 'book') : icon('upload', 23)) +
    '<div><input hidden id="recipe-image" type="file" aria-label="Recipe Image" aria-required="true" aria-describedby="recipe-image-error" accept="image/jpeg,image/png,image/webp"' +
    (upload.pending ? ' disabled' : '') + '>' + H.actionMenu('recipe image',
      button(data.imageUrl ? 'Replace image' : 'Upload image','recipe-choose-image',{ size:'sm',attrs:{disabled:upload.pending} }),
      data.imageUrl ? button('Remove image','recipe-remove-image',{ variant:'danger',size:'sm',attrs:{disabled:upload.pending} }) : '') +
    '<small>JPG, PNG or WebP · up to 10 MB · 4:3 recommended</small>' +
    '<div role="status" class="recipe-upload-status">' + (upload.pending ? 'Uploading image…' : upload.success ? 'Image uploaded.' : '') + '</div>' +
    (upload.file && upload.problem ? button('Retry upload', 'recipe-retry-upload', { size: 'sm' }) + ' ' + button('Dismiss upload error', 'recipe-dismiss-upload', { size: 'sm', variant: 'ghost' }) : '') + '</div></div>';
  if (upload.problem) setError('recipe-image', upload.problem);
  updateActions();
}

function rowHeader(title, key, index, count, inline = false) {
  const row = { key };
  const label = title.toLowerCase();
  const size = inline ? 'sm' : undefined;
  const moveVariant = inline ? 'secondary' : 'ghost';
  const moveUp = rowButton('Move up', 'recipe-up', row, { size, variant: moveVariant, attrs: { disabled: index === 0, 'aria-label': 'Move ' + label + ' up' } });
  const moveDown = rowButton('Move down', 'recipe-down', row, { size, variant: moveVariant, attrs: { disabled: index === count - 1, 'aria-label': 'Move ' + label + ' down' } });
  const remove = rowButton('Remove', 'recipe-delete', row, { size, variant: 'danger', attrs: { 'aria-label': 'Remove ' + label } });
  const actions = inline
    ? '<div class="recipe-row-actions">' + (index > 0 ? moveUp : '') + (index < count - 1 ? moveDown : '') + remove + '</div>'
    : H.actionMenu(title, moveUp, moveDown, remove);
  return '<div class="recipe-row-head"><span class="recipe-drag" draggable="true" aria-hidden="true" title="Drag to reorder">⠿</span><strong>' + title + '</strong>' +
    actions + '</div>';
}

function ingredientImageControls(row) {
  const { pending, problem, file } = row.imageUpload || {};
  const id = 'recipe-' + row.key + '-image';
  const photo = row.imageUrl ? recipePhoto(row.imageUrl, 'recipe-ingredient-photo', 'Ingredient image') : icon('upload', 23);
  return '<div class="recipe-upload recipe-ingredient-upload' + (row.imageUrl ? ' has-image' : '') + '">' + photo +
    '<div class="recipe-ingredient-upload-fields"><strong>Ingredient image</strong>' +
    '<input hidden id="' + id + '" data-ingredient-image="' + row.key + '" type="file" aria-label="Ingredient image" aria-describedby="' + id + '-error" accept="image/jpeg,image/png,image/webp"' + (pending ? ' disabled' : '') + '>' +
    '<div class="recipe-row-actions">' +
    rowButton(row.imageUrl ? 'Replace ingredient image' : 'Upload ingredient image', 'recipe-choose-ingredient-image', row,
      { size: 'sm', attrs: { disabled: Boolean(pending) } }) +
    (row.imageUrl ? rowButton('Remove image', 'recipe-remove-ingredient-image', row,
      { size: 'sm', variant: 'ghost', attrs: { 'aria-label': 'Remove ingredient image', disabled: Boolean(pending) } }) : '') +
    (problem && file ? rowButton('Retry upload', 'recipe-retry-ingredient-image', row,
      { size: 'sm', attrs: { 'aria-label': 'Retry ingredient image upload' } }) : '') + '</div>' +
    '<div class="recipe-upload-status" role="status" tabindex="-1">' + (pending ? 'Uploading image…' : '') + '</div>' +
    error(id + '-error', problem) + '</div></div>';
}

function drawIngredientImage(context, row) {
  const root = byId('recipe-' + row.key + '-image-controls');
  if (!root || context !== editor) return;
  const hadFocus = root.contains(document.activeElement);
  root.innerHTML = ingredientImageControls(row);
  if (hadFocus) root.querySelector(row.imageUpload?.pending ? '[role="status"]' : '[data-do="recipe-choose-ingredient-image"]')?.focus({ preventScroll: true });
  refreshIngredientImageFeedback(context);
  updateActions();
}

function ingredientFields(row, index, count) {
  const id = 'recipe-' + row.key;
  const generic = (key, label, attrs, required = false) => field(id + '-' + key, label,
    input(id + '-' + key, key, row[key], labelAttrs(id + '-' + key, label, attrs)), required);
  const other = row.custom || (row.unit && !Object.hasOwn(recipeUnits, row.unit));
  return '<div class="recipe-row" data-key="' + row.key + '" data-kind="ingredients">' +
    rowHeader('Ingredient ' + (index + 1), row.key, index, count) +
    generic('name', 'Ingredient Name', 'maxlength="160" placeholder="Enter ingredient name" aria-required="true"', true) +
    '<small class="recipe-ingredient-image-status" id="' + id + '-image-status" role="status">' +
    h(ingredientImageFeedback(editor, row)) + '</small>' +
    '<div class="recipe-field-pair">' + generic('quantity', 'Quantity', 'type="number" min="0" step="any" aria-required="true"', true) +
    field(id + '-unit', 'Unit', '<select id="' + id + '-unit" data-recipe-field="unit" ' + labelAttrs(id + '-unit', 'Unit', 'aria-required="true"') + '>' +
      (row.unit ? '' : H.emptySelectOption()) + Object.keys(recipeUnits).map(unit => option(unit, unit, other ? 'Other' : row.unit)).join('') +
      option('Other', 'Other', other ? 'Other' : row.unit) + '</select>', true) + '</div>' +
    (other ? generic('unit', 'Custom Unit', 'maxlength="50" placeholder="Enter custom unit" aria-required="true"', true)
      .replaceAll(id + '-unit', id + '-custom-unit') : '') +
    generic('note', 'Preparation Note', 'maxlength="160" placeholder="e.g. Chopped"') +
    '<div id="' + id + '-image-controls">' + ingredientImageControls(row) + '</div>' +
    '<div class="recipe-linked">' +
    (row.productId ? '<span>' + recipePhoto(row.product?.imageUrl, 'recipe-thumb') + h(row.product?.title || 'Linked product') + '</span>' : '') +
    H.actionMenu('linked product for ingredient ' + (index + 1),
      rowButton(row.productId ? 'Change product' : 'Link Product', 'recipe-product', row, { size: 'sm' }),
      row.productId ? rowButton('Unlink', 'recipe-unlink', row, { variant: 'ghost', size: 'sm' }) : '') + '</div>' +
    (row.aliases?.length || row.hint ? '<details class="recipe-legacy"><summary>Existing matching details</summary>' +
      field(id + '-aliases', 'Shopping list aliases', input(id + '-aliases', 'aliases', row.aliases.join(', '))) +
      (row.productId ? generic('hint', 'Pairing note', 'maxlength="250"') : '') + '</details>' : '') + '</div>';
}

function instructionFields(row, index, count) {
  const id = 'recipe-' + row.key + '-description';
  return '<div class="recipe-row" data-key="' + row.key + '" data-kind="instructions">' +
    rowHeader('Step ' + (index + 1), row.key, index, count, true) +
    field(id, 'Step Description', textarea(id, 'description', row.description,
      labelAttrs(id, 'Step Description', 'rows="3" maxlength="500" aria-required="true"')), true) + '</div>';
}

function drawRows(kind, focusId) {
  const root = byId('recipe-' + kind);
  const rows = editor.data[kind];
  const render = kind === 'ingredients' ? ingredientFields : instructionFields;
  root.innerHTML = rows.map((row, index) => render(row, index, rows.length)).join('');
  if (kind === 'ingredients') {
    byId('recipe-add-ingredient').disabled = rows.length >= 30;
    updateActions();
  }
  if (focusId) byId(focusId)?.focus({ preventScroll: true });
}

function editorHeader(published) {
  return '<div id="recipe-editor-actions" class="recipe-editor-actions" role="group" aria-label="Recipe actions">' +
    button(published ? 'Save Changes' : 'Save Draft', 'recipe-save', { variant: published ? 'primary' : 'secondary', attrs: { id: 'recipe-save' } }) +
    button('Preview', 'recipe-open-preview', { attrs: { id: 'recipe-preview' } }) +
    (published ? '' : button('Publish', 'recipe-publish', { variant: 'primary', attrs: { id: 'recipe-publish' } })) + '</div>';
}

function mountEditor(root, record, channel) {
  const parked = parkedEditor?.path === H.ctx.path && parkedEditor.editor.channel === channel ? parkedEditor.editor : null;
  if (parked) parkedEditor = null;
  editor = parked ? { ...parked, root } : { root, channel, id: record?.id, published: Boolean(record?.enabled),
    data: formData(record, !record), upload: {}, assets: new Map(), dirty: false, saving: false };
  root.innerHTML = editorHeader(editor.published) + error('recipe-save-error') +
    '<div class="recipe-workspace"><form id="recipe-form" novalidate><fieldset id="recipe-fields">' +
    editorFields(editor.data) +
    section('Ingredients', error('recipe-ingredients-error') + '<div id="recipe-ingredients" class="recipe-rows"></div>',
      '<div class="recipe-section-foot">' + button('Add Ingredient', 'recipe-add', { icon: 'plus', attrs: { id: 'recipe-add-ingredient', 'data-kind': 'ingredients' } }) +
      '<small>Up to 30 ingredients</small></div>') +
    section('Cooking instructions', error('recipe-instructions-error') + '<div id="recipe-instructions" class="recipe-rows"></div>',
      '<div class="recipe-section-foot">' + button('Add Step', 'recipe-add', { icon: 'plus', attrs: { 'data-kind': 'instructions' } }) + '</div>') +
    '</fieldset></form></div>';
  drawImageControls(editor);
  drawRows('ingredients');
  drawRows('instructions');
  findImages(editor);
}

async function loadEditor(root, id) {
  const channel = H.channel();
  if (!id || (parkedEditor?.path === H.ctx.path && parkedEditor.editor.channel === channel)) return mountEditor(root, null, channel);
  root.innerHTML = '<p role="status">Loading recipe…</p>';
  try {
    const record = await readRecipe(channel, id);
    if (!root.isConnected || H.channel() !== channel) return;
    mountEditor(root, record, channel);
    if (!record.enabled && H.ctx.query.get('validate') === 'publish') validate(editor.data);
  } catch (problem) {
    if (root.isConnected) loadFailure(root, problem);
  }
}

async function readRecipe(channel, id) {
  const result = await request(channel, '&scope=detail&id=' + encodeURIComponent(id));
  const recipe = result.recipe || result.recipes?.find(row => row.id === id);
  if (!recipe) throw new Error('Recipe is unavailable on this channel.');
  return recipe;
}

function editId(path) {
  return /^\/brand\/resources\/recipes\/([^/]+)\/edit$/.exec(path)?.[1];
}

function loadPage() {
  const root = byId('recipe-page');
  if (editor?.root !== root) {
    window.clearTimeout(editor?.assetTimer);
    editor = null;
  }
  if (!root) return;
  if (location.protocol === 'file:') {
    root.innerHTML = '<p>Open the signed-in Brand Hub to manage recipes.</p>';
    return;
  }
  if (H.ctx.path === base) void loadList(root);
  else if (H.ctx.path === base + '/new' || editId(H.ctx.path)) void loadEditor(root, editId(H.ctx.path));
}

H.page(base, path => {
  if (path === base) return H.head({ title: 'Recipes', desc: 'Create and manage recipes for your customers.', actions: createLink(),
    filters: statusFilter, search: H.pageSearch('Search recipes','recipe-filter',{attrs:{disabled:true,'aria-controls':'recipe-page'}}) }) + '<div id="recipe-page"></div>';
  if (path === base + '/new' || editId(path))
    return H.head({ title: path.endsWith('/new') ? 'Create Recipe' : 'Edit Recipe', back: H.backLink('Back to Recipes', base) }) + '<div id="recipe-page"></div>';
  return H.empty('Recipe unavailable', 'Open an existing recipe or create a new one.', H.backLink('Back to Recipes', base, { iconOnly: false }));
});
H.afterRender(loadPage);
H.action('recipe-retry', loadPage);
H.action('recipe-filter', listRows);
H.action('recipe-open-preview', openRecipeDraft);
H.action('recipe-list-preview', el => H.go(H.previewPath({ mode: 'recipe', id: el.dataset.id })));

function setError(id, message) {
  const target = byId(id);
  const alert = byId(id + '-error');
  if (alert) { alert.textContent = message; alert.hidden = !message; }
  if (target) {
    if (message) target.setAttribute('aria-invalid', 'true');
    else target.removeAttribute('aria-invalid');
  }
}

function updateActions() {
  if (!editor) return;
  const disabled = Boolean(editor.saving || recipeUploadPending(editor));
  byId('recipe-save').disabled = disabled;
  byId('recipe-preview').disabled = disabled;
  if (byId('recipe-publish')) byId('recipe-publish').disabled = disabled;
  const saveOnLeave = document.querySelector('#overlay[open] [data-do="recipe-save-leave"]');
  if (saveOnLeave) saveOnLeave.disabled = disabled;
}

function edited() {
  editor.dirty = true;
}

function lookupRow(key, editorState = editor) {
  for (const kind of ['ingredients', 'instructions']) {
    const index = editorState.data[kind].findIndex(item => item.key === key);
    if (index !== -1) return { row: editorState.data[kind][index], kind, index, rows: editorState.data[kind] };
  }
  return null;
}

document.addEventListener('input', event => {
  const el = event.target;
  const fieldName = el.dataset?.recipeField;
  if (!editor || !fieldName || el.tagName === 'SELECT') return;
  const key = el.closest('.recipe-row')?.dataset.key;
  const model = key ? lookupRow(key).row : editor.data;
  model[fieldName] = fieldName === 'aliases' ? el.value.split(',').map(item => item.trim()).filter(Boolean) : el.value;
  if (fieldName === 'name') findImages(editor);
  else if (fieldName === 'quantity' || fieldName === 'unit') model.legacyAmount = '';
  setError(el.id, '');
  edited();
});

document.addEventListener('change', event => {
  const el = event.target;
  if (!editor) return;
  if (el.id === 'recipe-image' && el.files?.[0]) {
    void uploadImage(editor, el.files[0]);
    return;
  }
  if (el.dataset?.ingredientImage && el.files?.[0]) {
    const row = lookupRow(el.dataset.ingredientImage)?.row;
    if (row) void uploadIngredientImage(editor, row, el.files[0]);
    return;
  }
  if (el.tagName !== 'SELECT' || el.dataset.recipeField !== 'unit') return;
  const row = lookupRow(el.closest('.recipe-row').dataset.key).row;
  row.custom = el.value === 'Other';
  row.unit = row.custom ? '' : el.value;
  row.legacyAmount = '';
  drawRows('ingredients', 'recipe-' + row.key + (row.custom ? '-custom-unit' : '-unit'));
  edited();
});

document.addEventListener('error', event => {
  const img = event.target;
  if (img instanceof HTMLImageElement && img.closest('.recipe-photo')) img.hidden = true;
}, true);

function readImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read this file. Try again.'));
    reader.readAsDataURL(file);
  });
}

const validUploadImage = file => ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) && file.size <= 10 * 1024 * 1024;

async function uploadImage(context, file) {
  if (context.upload.pending) return;
  const upload = context.upload = { file };
  setError('recipe-image', '');
  if (!validUploadImage(file)) {
    upload.problem = 'Choose a JPG, PNG or WebP image up to 10 MB.';
    upload.file = null;
    drawImageControls(context);
    return;
  }
  upload.pending = true;
  context.dirty = true;
  drawImageControls(context);
  try {
    const media = await request(context.channel, '&asset=cover', { image: await readImageFile(file) });
    if (!media.imageUrl || !media.thumbnailUrl) throw new Error('Image upload did not finish. Try again.');
    Object.assign(context.data, media);
    upload.success = true;
    upload.file = null;
  } catch (problem) {
    upload.problem = problem.message;
  } finally {
    upload.pending = false;
    drawImageControls(context);
  }
}

async function uploadIngredientImage(context, row, file) {
  if (!file || row.imageUpload?.pending || context.saving) return;
  if (!validUploadImage(file)) {
    row.imageUpload = { problem: 'Choose a JPG, PNG or WebP image up to 10 MB.' };
    drawIngredientImage(context, row);
    return;
  }
  const upload = row.imageUpload = { pending: true, file };
  context.dirty = true;
  drawIngredientImage(context, row);
  try {
    const media = await request(context.channel, '&asset=ingredient', { image: await readImageFile(file) });
    if (!media.imageUrl) throw new Error('Image upload did not finish. Try again.');
    row.imageUrl = media.imageUrl;
    row.imageRemoved = false;
    upload.file = null;
  } catch (problem) {
    upload.problem = problem.message;
  } finally {
    upload.pending = false;
    drawIngredientImage(context, row);
  }
}

H.action('recipe-choose-ingredient-image', el => byId('recipe-' + el.dataset.key + '-image')?.click());
H.action('recipe-retry-ingredient-image', el => {
  const row = lookupRow(el.dataset.key)?.row;
  if (row) void uploadIngredientImage(editor, row, row.imageUpload?.file);
});
H.action('recipe-remove-ingredient-image', el => {
  const row = lookupRow(el.dataset.key)?.row;
  if (!row || row.imageUpload?.pending) return;
  row.imageUrl = null;
  row.imageRemoved = true;
  row.imageUpload = null;
  edited();
  drawIngredientImage(editor, row);
});

H.action('recipe-retry-upload', () => void uploadImage(editor, editor.upload.file));
H.action('recipe-dismiss-upload', () => { editor.upload = {}; setError('recipe-image', ''); drawImageControls(editor); });
H.action('recipe-choose-image',()=>byId('recipe-image')?.click());
H.action('recipe-remove-image', () => {
  editor.data.imageUrl = editor.data.thumbnailUrl = null;
  editor.upload = {};
  setError('recipe-image', '');
  drawImageControls(editor);
  edited();
});

H.action('recipe-generate-description', el => {
  const context = editor;
  const data = context.data;
  el.disabled = true;
  byId('recipe-description-status').textContent = 'Generating…';
  byId('recipe-ai-error').hidden = true;
  byId('recipe-ai-suggestion').replaceChildren();
  void request(context.channel, '', { action: 'description', title: data.title,
    ingredients: data.ingredients.map(row => row.name), instructions: data.instructions.map(row => row.description) }).then(result => {
    if (editor !== context) return;
    if (!result.description) throw new Error('The description service did not return a suggestion. Try again.');
    context.suggestion = result.description;
    byId('recipe-ai-suggestion').innerHTML = '<div class="recipe-suggestion"><strong>Suggested description</strong><p>' + h(result.description) + '</p>' +
      button('Use description', 'recipe-use-description', { size: 'sm' }) + ' ' + button('Dismiss', 'recipe-dismiss-description', { size: 'sm', variant: 'ghost' }) + '</div>';
  }).catch(problem => {
    if (editor !== context) return;
    const alert = byId('recipe-ai-error');
    alert.textContent = problem.message;
    alert.hidden = false;
  }).finally(() => {
    if (editor !== context) return;
    byId('recipe-description-status').textContent = '';
    el.disabled = false;
  });
});
H.action('recipe-dismiss-description', () => { byId('recipe-ai-suggestion').replaceChildren(); byId('recipe-description').focus(); });
H.action('recipe-use-description', () => {
  byId('recipe-description').value = editor.data.description = editor.suggestion;
  byId('recipe-ai-suggestion').replaceChildren();
  byId('recipe-description').focus();
  edited();
});

H.action('recipe-product', el => {
  const context = editor;
  const key = el.dataset.key;
  H.dialog('Select from Products', '<p role="status">Loading products…</p>', button('Cancel', 'shell-close'));
  const root = byId('overlay').querySelector('.overlay-body');
  context.products ??= request(context.channel, '&scope=products').then(result => result.products.map(row => ({
    ...row, name: row.title, imageUrl: row.image_url || row.imageUrl, title: row.title,
  })));
  void context.products.then(products => {
    if (context !== editor || !root.isConnected || !byId('overlay').open) return;
    const row = lookupRow(key)?.row;
    if (!row) return;
    H.pickResource('products', product => {
      row.product = product;
      row.productId = product.id;
      drawRows('ingredients');
      const productAction=byId('recipe-form').querySelector('[data-do="recipe-product"][data-key="' + key + '"]');
      (productAction?.closest('.hub-actions-menu')?.previousElementSibling||productAction)?.focus();
      edited();
      findImages(context);
    }, row.productId, null, null, { rows: products, search: { query: row.name.trim(), rank: rankRecipeProducts } });
  }).catch(problem => {
    context.products = null;
    if (root.isConnected && byId('overlay').open) root.innerHTML = '<p role="alert">' + h(problem.message) + '</p>' +
      button('Try again', 'recipe-product', { attrs: { 'data-key': key } });
  });
});
H.action('recipe-unlink', el => {
  const row = lookupRow(el.dataset.key).row;
  row.product = null;
  row.productId = row.hint = '';
  drawRows('ingredients');
  edited();
  findImages(editor);
});

function reorder(key, destination) {
  const found = lookupRow(key);
  if (!found || destination === found.index || destination < 0 || destination >= found.rows.length) return;
  found.rows.splice(destination, 0, found.rows.splice(found.index, 1)[0]);
  drawRows(found.kind, 'recipe-' + key + (found.kind === 'ingredients' ? '-name' : '-description'));
  edited();
}
H.action('recipe-up', el => reorder(el.dataset.key, lookupRow(el.dataset.key).index - 1));
H.action('recipe-down', el => reorder(el.dataset.key, lookupRow(el.dataset.key).index + 1));
H.action('recipe-add', el => {
  const kind = el.dataset.kind;
  const row = kind === 'ingredients' ? blankIngredient() : step();
  editor.data[kind].push(row);
  drawRows(kind);
  byId('recipe-' + row.key + (kind === 'ingredients' ? '-name' : '-description')).focus();
  edited();
});
H.action('recipe-delete', el => {
  const { kind } = lookupRow(el.dataset.key);
  const name = kind === 'ingredients' ? 'ingredient' : 'step';
  H.dialog('Remove ' + name + '?', '<p>This ' + name + ' will be removed from the recipe.</p>',
    button('Cancel', 'shell-close') + button('Remove', 'recipe-confirm-delete', { variant: 'primary', attrs: { 'data-key': el.dataset.key } }));
});
H.action('recipe-confirm-delete', el => {
  const { rows, index, kind } = lookupRow(el.dataset.key);
  rows.splice(index, 1);
  H.close();
  drawRows(kind);
  document.querySelector('[data-do="recipe-add"][data-kind="' + kind + '"]')?.focus();
  edited();
});
document.addEventListener('dragstart', event => {
  const handle = event.target.closest('.recipe-drag');
  if (!handle || !editor || editor.saving) return;
  const row = handle.closest('.recipe-row');
  dragging = row.dataset.key;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', dragging);
});
document.addEventListener('dragover', event => {
  const row = event.target.closest('.recipe-row');
  if (!dragging || !row || lookupRow(dragging)?.kind !== row.dataset.kind) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  byId('recipe-form').querySelector('.recipe-drop-target')?.classList.remove('recipe-drop-target');
  row.classList.add('recipe-drop-target');
});
document.addEventListener('drop', event => {
  const row = event.target.closest('.recipe-row');
  if (!dragging || !row || lookupRow(dragging)?.kind !== row.dataset.kind) return;
  event.preventDefault();
  reorder(dragging, lookupRow(row.dataset.key).index);
  row.classList.remove('recipe-drop-target');
  dragging = null;
});
document.addEventListener('dragend', () => {
  byId('recipe-form')?.querySelector('.recipe-drop-target')?.classList.remove('recipe-drop-target');
  dragging = null;
});

function publicationErrors(data) {
  const errors = [];
  const require = (valid, id, message) => { if (!valid) errors.push([id, message]); };
  require(data.title.trim() && data.title.length <= 80, 'recipe-name', 'Enter a recipe name of up to 80 characters.');
  require(data.imageUrl, 'recipe-image', 'Upload a finished recipe image.');
  for (const [fieldName, id, label] of [['totalTime', 'recipe-time', 'total time in minutes'], ['servings', 'recipe-servings', 'servings']]) {
    const value = Number(data[fieldName]);
    const valid = fieldName === "servings" ? Number.isSafeInteger(value) : Number.isFinite(value);
    require(valid && value >= 1, id, 'Enter ' + label + (fieldName === "servings" ? ' as a whole number of at least 1.' : ' of at least 1.'));
  }
  require(data.ingredients.length, 'recipe-ingredients', 'Add at least one ingredient.');
  for (const row of data.ingredients) {
    const id = 'recipe-' + row.key;
    require(row.name.trim(), id + '-name', 'Enter an ingredient name.');
    require(Number.isFinite(Number(row.quantity)) && Number(row.quantity) > 0, id + '-quantity', 'Enter a quantity greater than zero.');
    require(row.unit.trim(), id + (row.custom ? '-custom-unit' : '-unit'), 'Choose or enter a unit.');
  }
  require(data.instructions.length, 'recipe-instructions', 'Add at least one cooking step.');
  for (const row of data.instructions)
    require(row.description.trim() && row.description.length <= 500, 'recipe-' + row.key + '-description', 'Enter a step description of up to 500 characters.');
  return errors;
}

function validate(data) {
  const errors = publicationErrors(data);
  for (const [id, message] of errors) setError(id, message);
  if (!errors.length) return true;
  H.close();
  const [first] = errors[0];
  const target = first === 'recipe-image'
    ? byId('recipe-image-controls').querySelector('[data-do="recipe-choose-image"]') : byId(first);
  if (!target.matches('input,select,textarea,button')) target.tabIndex = -1;
  if (first === 'recipe-image') target.setAttribute('aria-describedby', 'recipe-image-error');
  (byId(first + '-error') || target).scrollIntoView({ block: 'center' });
  target.focus({ preventScroll: true });
  return false;
}

function showSaveError(message, focus = true) {
  const alert = byId('recipe-save-error');
  alert.hidden = !message;
  alert.textContent = message;
  if (message && focus) { alert.tabIndex = -1; alert.focus(); }
}

async function persistRecipe(context, enabled) {
  const receipt = await request(context.channel, '&response=receipt', { ...recipePayload(context), enabled });
  if (!receipt.id) throw new Error('The server did not confirm the save. Try again.');
}

async function save(publish, afterSave) {
  const context = editor;
  if (!context || context.saving || recipeUploadPending(context)) return;
  const enabled = publish || context.published;
  showSaveError('');
  if (enabled && !validate(context.data)) return;
  if (context.upload.problem && context.upload.file) {
    H.close();
    showSaveError('Retry the image upload or choose a new image before saving.');
    return;
  }
  H.close();
  context.saving = true;
  updateActions();
  byId('recipe-fields').disabled = true;
  const ctl = byId(publish ? 'recipe-publish' : 'recipe-save');
  const label = ctl.textContent;
  ctl.textContent = publish ? 'Publishing…' : 'Saving…';
  ctl.setAttribute('aria-busy', 'true');
  try {
    await persistRecipe(context, enabled);
    context.dirty = false;
    context.saving = false;
    if (editor !== context) return;
    if (afterSave) afterSave();
    else H.go(base);
    H.toast(publish ? 'Recipe published.' : enabled ? 'Recipe changes saved.' : 'Draft saved.');
  } catch (problem) {
    if (editor === context) showSaveError(problem.message);
  } finally {
    context.saving = false;
    if (editor === context) {
      byId('recipe-fields').disabled = false;
      ctl.textContent = label;
      ctl.removeAttribute('aria-busy');
      updateActions();
    }
  }
}
H.action('recipe-save', () => void save(false));
H.action('recipe-publish', () => void save(true));
H.action('recipe-list-publish', async el => {
  const active = list;
  if (active.publishing) return;
  const root = byId('recipe-page');
  const alert = byId('recipe-list-publish-error');
  const { id } = el.dataset;
  const isCurrent = () => root.isConnected && list === active && H.channel() === active.channel;
  const disablePublish = disabled => root.querySelectorAll('[data-do="recipe-list-publish"]').forEach(button => { button.disabled = disabled; });
  active.publishing = true;
  disablePublish(true);
  alert.hidden = true;
  try {
    const record = await readRecipe(active.channel, id);
    if (!isCurrent()) return;
    if (!record.enabled) {
      const data = formData(record);
      if (publicationErrors(data).length) {
        H.go(editPath(id) + '?validate=publish');
        return;
      }
      await persistRecipe({ id, channel: active.channel, data, assets: new Map() }, true);
    }
    if (isCurrent()) {
      await loadList(root);
      if (root.isConnected && !record.enabled) H.toast('Recipe published.');
    }
  } catch (problem) {
    if (isCurrent()) {
      alert.firstElementChild.textContent = problem.message;
      alert.hidden = false;
    }
  } finally {
    active.publishing = false;
    if (isCurrent()) disablePublish(false);
  }
});

H.beforeNavigate(proceed => {
  if (!editor?.root.isConnected || !(editor.dirty || editor.saving)) return false;
  if (editor.saving) { H.toast('Wait for the recipe save to finish.'); return true; }
  leave = proceed;
  H.dialog('Unsaved Changes', '<p>Save your recipe edits before leaving?</p>',
    button('Stay', 'shell-close') + button('Discard', 'recipe-discard') +
    button('Save', 'recipe-save-leave', { variant: 'primary', attrs: { disabled: Boolean(recipeUploadPending(editor)) } }));
  return true;
});
H.action('recipe-discard', () => {
  editor.dirty = false;
  const proceed = leave;
  leave = null;
  H.close();
  proceed?.();
});
H.action('recipe-save-leave', () => {
  const proceed = leave;
  leave = null;
  void save(false, proceed);
});
window.addEventListener('beforeunload', event => {
  if (editor?.root.isConnected && (editor.dirty || editor.saving)) { event.preventDefault(); event.returnValue = true; }
});

H.action('recipe-unpublish', el => {
  const { id } = el.dataset;
  const name = list.recipes.find(row => row.id === id)?.title || 'This recipe';
  H.dialog('Unpublish recipe?', '<p>' + h(name) + ' will be hidden from customers on this channel and kept as a draft.</p>' + error('recipe-unpublish-error'),
    button('Cancel', 'shell-close') + button('Unpublish', 'recipe-confirm-unpublish', { variant: 'primary', attrs: { 'data-id': id } }));
});
H.action('recipe-confirm-unpublish', async el => {
  el.disabled = true;
  try {
    await request(list.channel, '&response=receipt', { action: 'unpublish', id: el.dataset.id });
    H.close();
    await loadList(byId('recipe-page'));
    H.toast('Recipe unpublished.');
  } catch (problem) {
    const alert = byId('recipe-unpublish-error');
    if (alert) { alert.hidden = false; alert.textContent = problem.message; }
    el.disabled = false;
  }
});
