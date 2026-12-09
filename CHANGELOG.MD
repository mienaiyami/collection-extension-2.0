## v2.7.0

![Notes walkthrough](github/notes-feature.gif)

- feat: a collection item can carry a rich-text note ([#37](https://github.com/mienaiyami/collection-extension-2.0/issues/37)). Add it from the item menu, or start a note with no link from the toolbar. The note sits under the link and grows with its text, up to a cap, so a long list still only draws the rows on screen. Right-clicking the note opens the item menu and does not also open the editor. Dragging a row to reorder does not open the note.
- feat: the note editor has headings, lists, tasks, bold, italic, underline, strike, code, quote, alignment, a horizontal line, text color, and highlight. A pasted or typed link can show the page title. Images can be uploaded, embedded from a link, resized, and aligned. The note background is optional: pick a color, or leave it on the normal background. Closing with unsaved edits asks before discarding them. Copy sends the note as rich text or markdown, and copy format accepts `{{note}}`. Item search and collection search ("Title + items") include the note text.
- feat: store each collection in its own record, with a small index for the list, instead of one array of every collection and link. The list reads the index. Opening or copying from the collection list runs in the background, so closing the popup does not cancel it.
- feat: drag-reorder replaces the motion list with a simpler drag. It works on a list of any length, including a note. A long list only draws the rows on screen, and those rows can still be dragged into a new order.
- feat: move existing collections to that storage in the background after an update, including on browser startup. The old array stays until the new records are checked. If it cannot be parsed, it stays in use.
- feat: Google Drive sync still merges a file saved by an older version, then uploads it with a version number. A file stamped with a different version is left alone. The sync message says whether to update the extension on each device, or to open the extension again.
- fix: Screenshot this page on Firefox says when the browser blocked the capture. From the sidebar that needs the extension allowed on all websites, or the extension opened from the toolbar button. Saving a tab still uses the site icon when the page itself cannot be captured.
- dev: end-to-end tests for long lists, the storage move, and a mocked Google Drive sync live in the demo package, next to the tours.
- dev: the release script can submit to Edge, uses Chrome Web Store API v2, and submits Chrome, Edge, and Firefox together. Automated tests cover this. A real release is still needed to confirm each store.
- dev: `pnpm build` writes the Chromium background. `pnpm build:firefox` writes the Firefox event page, which is what `about:debugging` can load. `pnpm build:zip` is unchanged and is still what release uploads.

### For everyday use

You can write a note on a saved link, or add a note that is only a reminder. The note is formatted text, with an optional color and images. Search finds words that exist only in a note.

If you have a lot of saved links, the collection list should open and scroll faster. You do not have to open the extension for your collections to move over. That happens in the background, including the next time you start the browser, and your collections stay as they are until it finishes.

Drag to reorder no longer uses the motion list. The new drag is simpler, and it works on a long list and on a note. A long list only draws the rows on screen. Select, open, copy, and delete still work. Closing the popup no longer cancels opening or copying a collection from the list.

If you use Google Drive, a copy from an older version of the extension still syncs. If another device is on a different version, sync waits instead of mixing the two copies, and tells you what to do.

On Firefox, Screenshot this page from the sidebar needs the extension allowed on all websites. If Firefox blocks it, the button says so. Saving a tab can still keep the site icon.

## v2.6.1 hotfix

- fix: Collection View crash (`sortBy` of undefined) for users whose saved app settings predate search/sort fields — normalize `appSetting` on load and when writing/migrating settings so `collectionListView` / `collectionItemView` defaults are always present
- feat: danger-styled SyncStatus tooltip for signed-out users warning that collections are local-only (not browser online sync) and can be lost if the browser session ends or the extension is removed ([#42](https://github.com/mienaiyami/collection-extension-2.0/pull/42))

## v2.6.0

![v2.6.0 feature walkthrough](github/v2.6.0-changelog.gif)

### Localization & docs

- added: multi-language support with i18next (English / Spanish(incomplete) / French)
- added: French translation by [@swirti](https://github.com/swirti) ([#29](https://github.com/mienaiyami/collection-extension-2.0/issues/29), [#30](https://github.com/mienaiyami/collection-extension-2.0/pull/30))
- added: Discord invite link in the README

### Fixes

- fixed: sync alarm scheduling after the v2.5.1 release
- fixed: stale app setting UI when reverting to defaults ([#31](https://github.com/mienaiyami/collection-extension-2.0/issues/31))
- fixed: invalid `items-center` on collection item title layouts ([#32](https://github.com/mienaiyami/collection-extension-2.0/issues/32))

### Collections — search, sort & multi-select

- added: search and sort on the collections list and inside a collection, with a collapsible filters panel (based on work by [@shanksxz](https://github.com/shanksxz) in `feat/search-and-sort`)
- added: collection list search modes — title only, or title + items (deep), with a hint when the match is from nested items only
- added: sort by default (manual), name, modified, date (plus item count on the list), with ascending/descending; drag-reorder only when search is empty and sort is default
- added: multi-select collections (checkbox, Shift+click range, Ctrl+A for visible rows) with batch open, copy, and delete (delete requires confirmation)
- added: warning dialog before opening many links at once (≥20; may lag or crash the browser)
- added: persist list/item search mode, sort, sort direction, and filters-panel open state in app settings; keep collection list search text for the session when opening a collection and going back

### Collections — edit item

- added: edit collection item title, URL, and image (URL, file upload, or clipboard paste) from the item context menu ([#35](https://github.com/mienaiyami/collection-extension-2.0/issues/35)); closes [#22](https://github.com/mienaiyami/collection-extension-2.0/issues/22)

### Collections — duplicates

- added: remove duplicate URLs within a collection (keep most recent or oldest) from selection overflow menus and collection context menu ([#10](https://github.com/mienaiyami/collection-extension-2.0/issues/10))
- added: settings toggle to auto-remove older duplicate URLs when adding a link to a collection ([#10](https://github.com/mienaiyami/collection-extension-2.0/issues/10))

## v2.5.1

- fixed: sync behavior, prevent fake sync loops.
- fixed: ui for format copy data, #7.
- added: MSEdge collection importer, <https://github.com/mienaiyami/collection-extension-msedge-exporter>
- improved: replaced timeouts with alarms for better reliability.
- improved: format copy data.
- improved: focus title on new collection.

## v2.5.0

- added: Google Drive sync support for syncing collections across / backup online.
- added: enhanced backup management
- added: privacy policy and improved documentation
- improved: collection and item ordering with better timestamp tracking
- improved: sync and authentication error handling
- improved: local backup creation and restore functionality
- fixed: context menu handling for links and pages in different contexts
- fixed: collection data filtering during sync operations
- fixed: various UI components and error management

## v2.4.2

- fixed: unable to add some pages to collection (document not defined error).
- fixed: cover image not generating for some pages.

## v2.4.1

- fixed: context menu not working in production build.
- fixed: invalid export data format
- added: item limit on context menu. it will show most recently updated 10 collections.
- update: updated context menu on import and backup restore.

## v2.4.0

- fixed: extension version showing as "dev" in firefox.
- fixed: dark theme flickering on load when light mode is enabled (you need to toggle theme once to apply new changes).
- added: apply appSetting to all instances on change
- added: context menu option to add current tab to collection.
- refactor: major code cleanup and optimization.
  - moved most storage operations to background script.

## v2.3.0

### **Dropping support for Microsoft Add-ons store.**

Microsoft Add-ons store support was dropped due to their 1 week review process, while Chrome and Firefox only takes less than a day. You can still use the extension from chrome web store, it works in Edge as well.

Chrome Store (works on all chromium browsers) : <https://chromewebstore.google.com/detail/collections/kcijpmmfajideceadmcihckmodaiehpm>

Extension version in firefox is showing "dev", it is not a dev version, it is just something I missed while adding firefox support. It has been fixed for next scheduled update.

- added: new app font settings and additional settings for more customization.
- added: option to format copied data.
- added: option to manually add items to collection.
- added: changelog popup displayed on install and update.
- fixed: backup not creating unless manually started first.
- fixed: primary button hover color and font size adjustments for better clarity.
- fixed: empty items appearing when tabs are added during loading.
- improved: collection handling and optimized post collection data update fn.
- improved: UI for add-to-collection buttons and url img preview display.
- changed: change in toast notification durations.
- updated: optimized tab management, ensuring tabs are added in correct order with enhanced image retrieval for best performance.

## v2.2.0

**Collections now work in Firefox!!**

- added : Firefox support.
- improved performance, sidebar experience.
- fixed: random loops when updating collection data.

## v2.1.0

- added : select/de-select multiple items easily by holding shift and click start and ending item, also works with shift+enter/space.
- added : shortcut key to add current tab to active collection in side-panel.
- fixed : scroll back to old position after exiting collection
- fixed : importing data getting reversed.

## v2.0.18

- fixed: disable key shortcut when input on focus
- moved toast to bottom
- removed unnecessary permission

## v2.0.17

- improved items reordering.
- added side-panel options
- shortcut keys
- icon color change to fit both light and dark themes
