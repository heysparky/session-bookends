import { ID } from "./constants.js";
import { groupByFolder } from "./folders.js";
import { getMenu } from "./menu-data.js";
import { aboutActor, isArchived, isPersonal } from "./personal-journal.js";
import { applyLook } from "./startup.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/** Up to this many pages are all named along the bottom. A longer journal gets a list of contents too. */
const MAX_NAMES = 6;

/** How many pages a longer journal names beside its contents. */
const NAMES_BESIDE_CONTENTS = 4;

/** Stands in for a page's id while the list of contents is on screen. */
const CONTENTS = "contents";

/** A picture with a side shorter than this is an icon or a token, which would look poor at full size. */
const SMALLEST_PICTURE = 400;

const canRead = (doc) => doc.testUserPermission(game.user, "OBSERVER");

/** The pages of a journal that this user may read, in Foundry's order, with archived opinion pages at the back. */
function readablePages(journal) {
  const categoryOrder = (page) => journal.categories.get(page.category)?.sort ?? Infinity;
  return journal.pages.contents.filter(canRead).sort((a, b) => {
    if (isArchived(a) !== isArchived(b)) return isArchived(a) ? 1 : -1;
    const [first, second] = [categoryOrder(a), categoryOrder(b)];
    return first === second ? a.sort - b.sort : first - second;
  });
}

/** The journals behind the Journal entry. A player's personal journal has an entry of its own. */
const listedJournals = () => game.journal.filter((journal) => !isPersonal(journal));

/** Whether this user can read some of a journal, or can write in it. Nobody gets to see one that Foundry hides from them. */
export const canOpen = (journal) => journal.visible && (journal.isOwner || readablePages(journal).length > 0);

/** The journals this user can read, for the Journal entry. */
export const openJournals = () => listedJournals().filter(canOpen);

/** Whether another user can read some of a journal, for the GM's editor. */
export const canOpenAs = (journal, user) => journal.testUserPermission(user, "OWNER")
  || journal.pages.contents.some((page) => page.testUserPermission(user, "OBSERVER"));

/** Whether another user has anything to read behind the Journal entry. */
export const hasJournals = (user) => listedJournals().some((journal) => canOpenAs(journal, user));

/** The list of journals this user can read, under their folders. */
const listJournals = () => groupByFolder(game.journal, openJournals())
  .map(({ name, documents }) => ({ name, journals: documents.map(({ id, name }) => ({ id, name })) }));

/**
 * Foundry's own journals, shown one page
 * at a time over a picture beside the menu.
 */
export class JournalView extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: `${ID}-journal`,
    classes: [`${ID}-journal`],
    window: { frame: false, positioned: false },
    actions: {
      openJournal: JournalView.#onOpenJournal,
      openPage: JournalView.#onOpenPage,
      turnPage: JournalView.#onTurnPage,
      openElsewhere: JournalView.#onOpenElsewhere,
      showPicture: JournalView.#onShowPicture,
      edit: JournalView.#onEdit,
      closeJournal: JournalView.#onClose
    }
  };

  static PARTS = {
    journal: { template: `modules/${ID}/templates/journal-view.hbs`, scrollable: [`.${ID}-journal-text`] }
  };

  static #current = null;

  static get #instance() {
    return (this.#current ??= new JournalView());
  }

  /** The open journal's id, or null for the list of journals. */
  #journalId = null;

  /** The open page's id, `CONTENTS`, or null to start where the journal does. */
  #pageId = null;

  /** The last page that was open, which the contents mark. */
  #lastPageId = null;

  /** The names along the bottom, and the ids of all the pages, in order. */
  #names = [];
  #order = [];

  /** Whether the user still wants the view. They can leave the menu while its first picture is loading. */
  #isWanted = false;

  /** What was on screen before, so that only what changes fades in. */
  #shown = {};

  /** Open one journal and page, or the list of journals if there are several. */
  static open(journalId = null, pageId = null) {
    const view = this.#instance;
    const journals = openJournals();
    view.#journalId = journalId ?? (journals.length === 1 ? journals[0].id : null);
    view.#lastPageId = null;
    return view.#goTo(pageId);
  }

  static get isOpen() {
    return this.#instance.rendered;
  }

  /** Whether an element is part of the view. */
  static contains(element) {
    return !!this.#instance.element?.contains(element);
  }

  static close() {
    this.#instance.#isWanted = false;
    return this.#instance.rendered ? this.#instance.close() : null;
  }

  /** Redraw the page if it is on screen. */
  static refresh() {
    if (this.#instance.rendered) this.#instance.render();
  }

  async #goTo(pageId) {
    this.#isWanted = true;
    this.#pageId = pageId;
    await this.render({ force: true });
    if (!this.#isWanted && this.rendered) await this.close();
  }

  async _prepareContext() {
    const menu = getMenu();
    const base = { fade: menu.fade, picture: menu.image ? { src: menu.image, kind: "menu" } : null };
    const found = game.journal.get(this.#journalId);
    const journal = found && canOpen(found) ? found : null;
    this.#names = [];
    this.#order = [];
    if (!journal) {
      this.#journalId = this.#pageId = null;
      return { ...base, isList: true, folders: listJournals() };
    }

    const pages = readablePages(journal);
    const hasContents = pages.length > MAX_NAMES;
    const start = pages[0];
    // Long journals start at the contents, except the player's own.
    if (hasContents && !isPersonal(journal)) this.#pageId ??= CONTENTS;
    const isContents = hasContents && this.#pageId === CONTENTS;
    const page = isContents ? null : pages.find(({ id }) => id === this.#pageId) ?? start;
    this.#pageId = isContents ? CONTENTS : page?.id ?? null;
    if (page) this.#lastPageId = page.id;
    const last = pages.find(({ id }) => id === this.#lastPageId) ?? start;

    this.#order = pages.map(({ id }) => id);
    this.#names = pages.map(({ id, name }) => ({ id, name, isOpen: id === this.#pageId }));
    const context = {
      ...base,
      journal: { name: journal.name, canEdit: journal.isOwner },
      contents: isContents ? pages.map(({ id, name }) => ({ id, name, isLast: id === this.#lastPageId })) : null
    };
    if (hasContents) {
      const from = Math.clamp(pages.indexOf(last) - 2, 0, pages.length - NAMES_BESIDE_CONTENTS);
      const label = game.i18n.localize("SESSION_BOOKENDS.Journal.Contents");
      this.#order.unshift(CONTENTS);
      this.#names = [
        { id: CONTENTS, name: label, isOpen: isContents },
        ...this.#names.slice(from, from + NAMES_BESIDE_CONTENTS)
      ];
    }
    if (this.#names.length > 1) {
      context.names = this.#names;
      const at = this.#order.indexOf(this.#pageId);
      Object.assign(context, { isFirstPage: at === 0, isLastPage: at === this.#order.length - 1 });
    }
    if (page) {
      context.page = await preparePage(page);
      context.picture = context.page.picture ?? context.picture;
    }
    return context;
  }

  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.element.setAttribute("role", "dialog");
    this.element.addEventListener("click", (event) => this.#onClick(event));
    this.#text.focus();
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    this.element.setAttribute("aria-label", context.journal?.name ?? game.i18n.localize("SESSION_BOOKENDS.Target.Journal"));
    applyLook(this.element, getMenu());
    for (const img of this.#text.querySelectorAll("img")) {
      if (img.closest("a, button")) continue;
      img.tabIndex = 0;
      img.setAttribute("role", "button");
    }
    const now = { page: `${this.#journalId} ${this.#pageId}`, picture: context.picture?.src };
    if (now.page !== this.#shown.page) {
      this.#text.scrollTop = 0;
      this.#text.classList.add(`${ID}-arriving`);
    }
    if (now.picture !== this.#shown.picture) this.element.querySelector(`.${ID}-picture img`)?.classList.add(`${ID}-arriving`);
    this.#shown = now;
    // In a narrow window the names slide sideways, so bring the open one into sight.
    const name = this.element.querySelector("nav [aria-current]");
    if (name) name.parentElement.scrollLeft = name.offsetLeft - (name.parentElement.clientWidth - name.offsetWidth) / 2;
    // Redrawing drops the focus. On the text, the keys that scroll work at once, and none reach the map.
    if (document.activeElement === document.body) this.#text.focus();
  }

  /** Foundry's closing animation shrinks a window toward its title bar. Without one, that flashes at the top of the screen. */
  close(options = {}) {
    this.#isWanted = false;
    return super.close({ ...options, animate: false });
  }

  _onClose(options) {
    super._onClose(options);
    this.#shown = {};
    document.getElementById(`${ID}-menu`)?.focus();
  }

  get #text() {
    return this.element.querySelector(`.${ID}-journal-text`);
  }

  /** Go to the page before or after this one. From the contents, forward goes to the first page named beside them. */
  #step(by) {
    const next = this.#pageId === CONTENTS && by > 0 ? this.#names[1].id : this.#order[this.#order.indexOf(this.#pageId) + by];
    if (next) this.#goTo(next);
  }

  /** Turn the page with the arrow keys. The menu passes key presses on, and is told whether one was used. */
  static handleKey(event) {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!by || !this.isOpen) return false;
    this.#instance.#step(by);
    return true;
  }

  /** Links to other journals stay here, and a picture opens at full size. */
  #onClick(event) {
    const link = event.target.closest("a.content-link[data-uuid]");
    if (link) {
      const doc = fromUuidSync(link.dataset.uuid);
      const page = doc?.documentName === "JournalEntryPage" ? doc : null;
      const journal = page?.parent ?? doc;
      if (journal?.documentName !== "JournalEntry" || !canOpen(journal) || (page && !canRead(page))) return;
      event.preventDefault();
      event.stopPropagation();
      JournalView.open(journal.id, page?.id);
      return;
    }
    if (event.target.matches("img[role='button']")) this.#showPicture(event.target.src, event.target.alt);
  }

  #showPicture(src, alt) {
    const title = alt || game.journal.get(this.#journalId)?.name;
    new foundry.applications.apps.ImagePopout({ src, window: { title } }).render({ force: true });
  }

  static #onOpenJournal(event, button) {
    return JournalView.open(button.dataset.id);
  }

  static #onOpenPage(event, button) {
    return this.#goTo(button.dataset.id);
  }

  static #onTurnPage(event, button) {
    this.#step(Number(button.dataset.by));
  }

  static #onOpenElsewhere() {
    game.journal.get(this.#journalId)?.sheet.render(true, { pageId: this.#pageId });
  }

  static #onShowPicture(event, button) {
    this.#showPicture(button.dataset.src, button.dataset.alt);
  }

  /** Close the view, and open what was being read in Foundry's own window. One that is already open is left alone, as someone may be writing in it. */
  static async moveToFoundry() {
    const view = this.#instance;
    if (!view.rendered) return;
    const sheet = game.journal.get(view.#journalId)?.sheet;
    if (sheet && !sheet.rendered) await view.#openInFoundry();
    await this.close();
  }

  #openInFoundry() {
    const pageId = this.#pageId === CONTENTS ? this.#lastPageId : this.#pageId;
    return game.journal.get(this.#journalId)?.sheet.render(true, pageId ? { pageId } : {});
  }

  static #onEdit() {
    return this.#openInFoundry();
  }

  static #onClose() {
    return this.close();
  }
}

/** What to show for one journal page. Kinds other than text and images, such as video, get a button that opens Foundry's own view. */
async function preparePage(page) {
  const shown = { name: page.name, showTitle: page.title.show };
  if (page.type === "image") {
    return { ...shown, image: page.src, caption: page.image.caption, picture: page.src ? { src: page.src, kind: "blurred" } : null };
  }
  if (page.type !== "text") return { ...shown, showTitle: true, elsewhere: true };
  const text = document.createElement("template");
  text.innerHTML = await foundry.applications.ux.TextEditor.implementation.enrichHTML(page.text.content ?? "", {
    relativeTo: page,
    secrets: page.isOwner
  });
  const picture = await portraitOf(aboutActor(page)) ?? await takePicture(text.content);
  return { ...shown, text: text.innerHTML, picture };
}

/** The portrait of the character that an opinion page is about. Foundry's default ones are drawings, not pictures. */
async function portraitOf(actor) {
  if (!actor?.img || actor.img.endsWith(".svg")) return null;
  return await measure(actor.img) ? { src: actor.img, kind: "portrait" } : null;
}

/** The first picture in a page's text goes behind the words, unless it is in a secret block. If the text starts with it, it leaves the text. */
async function takePicture(text) {
  const img = [...text.querySelectorAll("img[src]")].find((img) => !img.closest("section.secret"));
  if (!img || img.closest("a")) return null;
  const src = img.getAttribute("src");
  const size = await measure(src);
  if (!size || Math.min(size.width, size.height) < SMALLEST_PICTURE) return null;
  const before = document.createRange();
  before.setStart(text, 0);
  before.setEndBefore(img);
  if (!before.toString().trim()) {
    const parent = img.parentElement;
    img.remove();
    if (parent && !parent.childElementCount && !parent.textContent.trim()) parent.remove();
  }
  return { src, alt: img.alt, kind: size.height > size.width ? "portrait" : "wide", canOpen: true };
}

/** Load a picture to learn its size, or null if it does not load. */
async function measure(src) {
  const img = new Image();
  img.src = src;
  try {
    await img.decode();
    return { width: img.naturalWidth, height: img.naturalHeight };
  } catch {
    return null;
  }
}
