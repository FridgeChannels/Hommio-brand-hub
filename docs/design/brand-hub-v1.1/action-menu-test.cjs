async function revealAction(scope, role, name) {
  const action = scope.getByRole(role, { name, exact: true, includeHidden: true });
  await action.waitFor({ state: 'attached' });
  if (await action.isHidden()) {
    const trigger = action.locator('xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " hub-actions-menu ")]/preceding-sibling::button[1]');
    if (await trigger.count()) await trigger.click();
  }
  await action.waitFor({ state: 'visible' });
  return action;
}

module.exports = { revealAction };
