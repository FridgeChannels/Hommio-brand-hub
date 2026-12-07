const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { revealAction } = require('./action-menu-test.cjs');

const origin = 'http://127.0.0.1:4180';
const path = '/brand/resources/surveys';
const shell = readFileSync(resolve(__dirname, 'index.html'), 'utf8')
  .replace('<head>', '<head><base href="/brand-ui-assets/">');
const historical = {
  id: '10000000-0000-4000-8000-000000000001', title: 'Existing survey', revision: 1,
  lifecycleState: 'draft', audience: [], summary: { filled: 0, questions: [] },
  questions: [{ id: 'legacy', prompt: 'Which size?', options: ['1', '2'], required: true, audienceKey: 'household_size' }],
};
const restock = 'How often do you typically restock this product?';
const household = 'How many people, including yourself, live in your household?';
const subscription = 'How interested would you be in receiving this product on a regular subscription?';
const price = 'Which price tier do you usually prefer when shopping for products like this?';
const sensitivity = 'If the price of this product increased by 10%, how likely would you be to switch to a lower-priced alternative?';
const recipes = 'How interested are you in discovering new recipes featuring this product?';

async function withPage(run, viewport = { width: 1280, height: 800 }) {
  const browser = await chromium.launch({ channel: process.env.HUB_CHROME_CHANNEL || 'chrome' });
  const page = await browser.newPage({ viewport });
  const errors = [];
  let surveys = [historical];
  const posts = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(2200);
  try {
    await page.route(origin + '/brand/**', route => route.request().resourceType() === 'document'
      ? route.fulfill({ contentType: 'text/html', body: shell }) : route.continue());
    await page.route(origin + '/api/**', route => route.fulfill({ json: {} }));
    await page.route('**/api/auth/me?*', route => route.fulfill({ json: {
      customer: { id: 826, nickname: 'Survey QA' }, authUser: { email: 'operator@example.test' }, access: { canWriteConfig: true },
    } }));
    await page.route('**/api/admin/products?*', route => route.fulfill({
      json: { products: [{ id: 'product-1', title: 'Coastal Coffee', tags: [], status: 'active' }] },
    }));
    await page.route('**/api/admin/surveys?*', route => {
      if (new URL(route.request().url()).searchParams.get('view') === 'options') {
        return route.fulfill({ json: { dimensions: [{ key: 'household_size', label: 'Household size', answerChoices: ['1', '2'] }] } });
      }
      if (route.request().method() === 'GET') return route.fulfill({ json: { surveys } });
      const submitted = route.request().postDataJSON();
      posts.push(submitted);
      const id = submitted.id || '10000000-0000-4000-8000-000000000002';
      const previous = surveys.find(row => row.id === id);
      const updated = { ...submitted.data, id, revision: (previous?.revision || 0) + 1, lifecycleState: submitted.data.state,
        questions: submitted.data.questions.map((q, i) => ({ ...q, id: 'server-' + i })),
        summary: { filled: 0, questions: [] } };
      surveys = [...surveys.filter(row => row.id !== id), updated];
      return route.fulfill({ json: { id, revision: updated.revision } });
    });
    await run(page, posts);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const library = page => page.getByRole('dialog', { name: 'Add question' });
const check = (scope, name) => scope.getByRole('checkbox', { name, exact: true });
const cards = page => page.locator('#res-questions fieldset');
const isFocused = locator => locator.evaluate(el => el === document.activeElement);
const cardPrompts = page => cards(page).locator('[data-prompt]').evaluateAll(inputs => inputs.map(input => input.value));

async function assertCenteredAddQuestion(page) {
  const trigger = page.locator('[data-do="res-add-question"]');
  const buttonBounds = await trigger.boundingBox();
  const questions = await page.locator('#res-questions').boundingBox();
  assert.ok(Math.abs(buttonBounds.x + buttonBounds.width/2 - questions.x - questions.width/2) <= 1,
    'Add question is horizontally centered in Question builder');
  assert.ok(buttonBounds.y >= questions.y + questions.height, 'Add question follows the question list');
}

async function openLibrary(page) {
  await button(page, 'Add question').click();
  const panel = library(page);
  await panel.waitFor();
  await check(panel, restock).waitFor();
  return panel;
}

test('question library searches, appends in seed order, prevents duplicates, and creates custom questions', () => withPage(async page => {
  await page.goto(origin + path + '/new');
  const colors = locator => locator.evaluate(el => {
    const style = getComputedStyle(el);
    return {background:style.backgroundColor, text:style.color};
  });
  assert.deepEqual(await colors(button(page,'Add question')),await colors(button(page,'Continue to configuration')));
  const panel = await openLibrary(page);
  const search = panel.getByRole('searchbox', { name: 'Search questions' });
  assert.equal(await cards(page).count(), 0);
  assert.equal(await isFocused(search), true);
  assert.deepEqual(await panel.getByRole('checkbox').evaluateAll(inputs => inputs.map(input =>
    input.getAttribute('aria-label'))), [restock, subscription, price, sensitivity, household, recipes]);
  assert.deepEqual(await panel.getByText(/Single choice · \d options/).allTextContents(), [7,5,5,6,5,5].map(n => 'Single choice · ' + n + ' options'));
  assert.equal(await button(panel, 'Add question').isDisabled(), true);
  await search.press('Tab');
  assert.equal(await isFocused(check(panel, restock)), true);
  await page.keyboard.press('Space');
  await panel.getByText('1 selected', { exact: true }).waitFor();
  await page.keyboard.press('Space');
  await panel.getByText('0 selected', { exact: true }).waitFor();

  await check(panel, household).check();
  await search.fill('PRODUCT RESTOCK');
  assert.equal(await panel.getByRole('checkbox').count(), 1);
  await search.press('Enter');
  assert.equal(await panel.isVisible(), true);
  await check(panel, restock).check();
  await search.fill('unmatched search');
  await panel.getByText('No matching questions.', { exact: true }).waitFor();
  await panel.getByText('2 selected', { exact: true }).waitFor();
  assert.equal(await cards(page).count(), 0);
  await button(panel, 'Add 2 questions').click();
  await panel.waitFor({ state: 'hidden' });
  assert.deepEqual(await cardPrompts(page), [restock, household]);
  await assertCenteredAddQuestion(page);
  assert.deepEqual(await cards(page).first().locator('[data-option]').evaluateAll(inputs => inputs.map(input => input.value)),
    ['Less than 7 days', 'Every 7–13 days', 'Every 14–29 days', 'Every 30–59 days',
      'Every 60 days or more', "I don't have a regular schedule", "I'm not sure"]);
  assert.equal(await cards(page).first().getByLabel('Question text').isEditable(), false);
  assert.equal(await cards(page).first().getByLabel('Use answer for card targeting').count(), 0);

  await openLibrary(page);
  assert.equal(await search.inputValue(), '');
  assert.equal(await check(panel, restock).isDisabled(), true);
  assert.equal(await panel.getByText('Added', { exact: true }).count(), 2);
  await check(panel, subscription).check();
  await button(panel, 'Cancel').click();
  await openLibrary(page);
  await panel.getByText('0 selected', { exact: true }).waitFor();
  await check(panel, subscription).check();
  await page.keyboard.press('Escape');
  assert.equal(await isFocused(button(page, 'Add question')), true);
  await openLibrary(page);
  await check(panel, subscription).check();
  await page.getByRole('heading', { name: 'New survey' }).click();
  await panel.waitFor({ state: 'hidden' });
  assert.deepEqual(await cardPrompts(page), [restock, household]);
  await openLibrary(page);
  await check(panel, subscription).check();
  await page.locator('[data-do="res-add-question"]').click();
  await panel.waitFor({ state: 'hidden' });
  await openLibrary(page);
  await panel.getByText('0 selected', { exact: true }).waitFor();
  await check(panel, subscription).check();
  await search.fill('question of my own');
  await button(panel, 'Add 1 & write your own question').click();
  assert.deepEqual(await cardPrompts(page), [restock, household, subscription, '']);
  assert.equal(await isFocused(cards(page).last().getByLabel('Question text')), true);
  assert.equal(await cards(page).last().getByLabel('Use answer for card targeting').count(), 0);
  await openLibrary(page);
  await search.fill('something new');
  await search.press('Tab');
  const write = button(panel, 'Write your own question');
  assert.equal(await isFocused(write), true);
  await page.keyboard.press('Enter');
  assert.deepEqual(await cardPrompts(page), [restock, household, subscription, '', '']);
  assert.equal(await isFocused(cards(page).last().getByLabel('Question text')), true);
}));

test('preset conversion confirms first, removal restores availability, and legacy mapping survives', () => withPage(async page => {
  await page.goto(origin + path + '/' + historical.id);
  const legacy = cards(page).first();
  assert.equal(await legacy.getByLabel('Use answer for card targeting').inputValue(), 'household_size');
  const panel = await openLibrary(page);
  await check(panel, household).check();
  await button(panel, 'Add question').click();
  const preset = cards(page).last();
  const convert = async () => {
    await (await revealAction(preset, 'button', 'Edit as custom question')).click();
    return page.getByRole('dialog', { name: 'Edit as custom question' });
  };
  let dialog = await convert();
  await dialog.getByText('Editing this question will let you change its wording and answers, but responses will no longer be used for card targeting.').waitFor();
  await button(dialog, 'Cancel').click();
  assert.equal(await preset.getByLabel('Question text').isEditable(), false);
  dialog = await convert();
  await button(dialog, 'Edit as custom question').click();
  assert.equal(await preset.getByLabel('Question text').isEditable(), true);
  assert.equal(await preset.getByLabel('Question text').inputValue(), household);
  assert.equal(await preset.getByLabel('Option 2').inputValue(), '2 people');
  await openLibrary(page);
  await check(panel, household).check();
  await button(panel, 'Add question').click();
  await (await revealAction(cards(page).last(), 'button', 'Remove question')).click();
  await openLibrary(page);
  assert.equal(await check(panel, household).isEnabled(), true);
  await page.keyboard.press('Escape');
  assert.equal(await legacy.getByLabel('Use answer for card targeting').inputValue(), 'household_size');
}));

test('product-dependent presets can be saved locally before context, then use the selected product in review', () => withPage(async (page, posts) => {
  await page.goto(origin + path + '/new');
  const panel = await openLibrary(page);
  await check(panel, restock).check();
  await button(panel, 'Add question').click();
  await button(page, 'Continue to configuration').click();
  await page.getByLabel('Survey name').fill('Restock survey');
  await button(page, 'Review survey').click();
  await page.getByText('Choose a product or category before publishing.', { exact: true }).waitFor();
  await button(page, 'Save survey').click();
  await page.getByText('Draft saved in this browser.', { exact: true }).waitFor();
  assert.equal(posts.length, 0);
  await page.reload();
  await page.getByText('Choose a product or category before publishing.', { exact: true }).waitFor();
  await button(page, 'Back').click();
  await button(page, 'Select product').click();
  await page.getByRole('button', { name: /Coastal Coffee/ }).click();
  await button(page, 'Review survey').click();
  await page.locator('[data-survey-review]').getByText('How often do you typically restock Coastal Coffee?', { exact: true }).waitFor();
  await button(page, 'Save survey').click();
  await page.waitForURL(origin + path + '/10000000-0000-4000-8000-000000000002');
  assert.equal(posts[0].data.questions[0].prompt, 'How often do you typically restock Coastal Coffee?');
  assert.equal(posts[0].data.questions[0].audienceKey, undefined);
  await page.reload();
  assert.equal(await cards(page).first().getByLabel('Question text').isEditable(), false);
}));

test('a missing catalog can retry and the combined action keeps every selection after an add error', () => withPage(async page => {
  let attempts = 0;
  await page.route('**/survey-question-presets.js', async route => {
    if(++attempts>1)return route.continue();
    await new Promise(resolve => setTimeout(resolve,200));
    return route.abort();
  });
  await page.goto(origin + path + '/new');
  await button(page,'Add question').click();
  const panel = library(page);
  await panel.getByText('Loading questions…',{exact:true}).waitFor();
  await panel.getByText("Couldn't load questions.",{exact:false}).waitFor();
  assert.equal(await button(panel,'Write your own question').isEnabled(),true);
  await button(panel,'Retry').click();
  await check(panel,household).check();
  await check(panel,recipes).check();
  await panel.getByRole('searchbox').fill('recipes');
  await page.evaluate(() => {
    const original = crypto.randomUUID.bind(crypto);
    let calls = 0;
    crypto.randomUUID = () => {
      if(++calls === 2)throw Error('Test failure');
      return original();
    };
  });
  const combined = button(panel,'Add 2 & write your own question');
  await combined.click();
  await panel.getByRole('alert').getByText("Couldn't add questions. Try again.").waitFor();
  assert.equal(await cards(page).count(),0);
  assert.equal(await panel.getByRole('searchbox').inputValue(),'recipes');
  assert.equal(await check(panel,recipes).isChecked(),true);
  await combined.click();
  assert.deepEqual(await cardPrompts(page),[household,recipes,'']);
}));

test('using a category replaces all product-dependent wording and leaves household wording unchanged', () => withPage(async page => {
  await page.goto(origin + path + '/new');
  const panel = await openLibrary(page);
  for(const row of await panel.getByRole('checkbox').all())await row.check();
  await button(panel,'Add 6 questions').click();
  await openLibrary(page);
  assert.equal(await panel.getByText('Added',{exact:true}).count(),6);
  assert.equal(await button(panel,'Add question').isDisabled(),true);
  await page.keyboard.press('Escape');
  await button(page,'Continue to configuration').click();
  await button(page,'Use a category').click();
  const dialog = page.getByRole('dialog',{name:'Use a category'});
  await dialog.getByLabel('Product category').fill('Ground coffee');
  await button(dialog,'Use category').click();
  await page.getByText('Ground coffee',{exact:true}).waitFor();
  assert.equal((await cardPrompts(page)).filter(text=>text.includes('Ground coffee')).length,5);
  assert.equal((await cardPrompts(page))[4],household);
}));

test('an empty catalog keeps the custom entry and household questions need no product context', () => withPage(async page => {
  await page.route('**/survey-question-presets.js', route=>route.fulfill({
    contentType:'text/javascript', body:'window.surveyQuestionPresetSeed = {presets: []};',
  }));
  await page.goto(origin + path + '/new');
  await button(page,'Add question').click();
  const panel = library(page);
  await panel.getByText('No questions available.',{exact:true}).waitFor();
  await button(panel,'Write your own question').click();
  assert.equal(await isFocused(cards(page).last().getByLabel('Question text')),true);

  await page.unroute('**/survey-question-presets.js');
  await page.reload();
  await openLibrary(page);
  await check(panel,household).check();
  await button(panel,'Add question').click();
  await button(page,'Continue to configuration').click();
  assert.equal(await page.getByRole('heading',{name:'Product context'}).count(),0);
  await page.getByLabel('Survey name').fill('Household survey');
  await button(page,'Review survey').click();
  await page.locator('[data-survey-review]').getByText(household,{exact:true}).waitFor();
  assert.equal(await page.getByText('Choose a product or category before publishing.',{exact:true}).count(),0);
}));

for(const [width,height,zoom] of [[1024,768,1],[1440,900,1],[1920,1080,1],[890,720,1.5]]) {
  test('question library fits '+width+'×'+height+' at '+zoom*100+'%', t => withPage(async page => {
    if(zoom!==1)await page.addInitScript(value=>{
      document.addEventListener('DOMContentLoaded',()=>{document.documentElement.style.zoom=value;});
    },zoom);
    const directStart = performance.now();
    await page.goto(origin + path + '/new',{waitUntil:'domcontentloaded'});
    const panel = await openLibrary(page);
    await assertCenteredAddQuestion(page);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const direct = Math.round(performance.now()-directStart);
    const geometry = await panel.evaluate(node=>{
      const popover = node.getBoundingClientRect();
      const list = node.querySelector('.survey-library-list');
      const footer = node.querySelector('.survey-library-footer').getBoundingClientRect();
      const search = node.querySelector('.survey-library-search').getBoundingClientRect();
      list.scrollTop = list.scrollHeight;
      return {
        fits:popover.top>=0 && popover.left>=0 && popover.right<=document.documentElement.clientWidth+1 &&
          popover.bottom<=document.documentElement.clientHeight+1,
        footerVisible:footer.bottom<=popover.bottom && footer.top>=list.getBoundingClientRect().bottom-1,
        searchVisible:search.top>=popover.top && search.bottom<=popover.bottom,
        scrolls:list.scrollTop>0,
        shellFits:document.documentElement.scrollWidth<=document.documentElement.clientWidth+1,
      };
    });
    assert.deepEqual(geometry,{fits:true,footerVisible:true,searchVisible:true,scrolls:true,shellFits:true});
    await page.keyboard.press('Escape');
    await page.getByRole('link',{name:'Survey list',exact:true}).click();
    const newSurvey = button(page,'New survey');
    await newSurvey.waitFor();
    const switchStart = performance.now();
    await newSurvey.click();
    await openLibrary(page);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const switched = Math.round(performance.now()-switchStart);
    t.diagnostic('First preset drawn after direct navigation / list entry: '+direct+' / '+switched+' ms.');
    assert.ok(direct<1000 && switched<1000);
  },{width,height}));
}
