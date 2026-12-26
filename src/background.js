browser.action.onClicked.addListener(() => browser.sidebarAction.toggle());

// Right-click on selected text. The sidebar picks the request up from the session storage, also if it is only just opening.
async function showMenu() {
  await loadLanguage();
  for (const id of ["explain", "translate", "rewrite", "ask"]) {
    browser.menus.create({ id, title: t(id), contexts: ["selection"] }, () => { if (browser.runtime.lastError) browser.menus.update(id, { title: t(id) }); }); // the error: it exists already
  }
}
let ready = showMenu();
browser.storage.local.onChanged.addListener((c) => { if (c.language) ready = showMenu(); });
browser.menus.onClicked.addListener(async (info, tab) => {
  browser.sidebarAction.open(); // first, while this still counts as the user's click
  await ready;
  const text = info.menuItemId === "ask" ? "" : t(`${info.menuItemId}Text`);
  browser.storage.session.set({ request: { windowId: tab.windowId, text, quote: info.selectionText, at: Date.now() } });
});
