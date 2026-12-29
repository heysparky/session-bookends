import { ID } from "./constants.js";
import { getMenu } from "./menu-data.js";
import { isArchived, isPersonal } from "./personal-journal.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/** Up to this many chapters are ribbons. A longer journal gets a list at the front instead. */
const MAX_RIBBONS = 6;

const byName = (a, b) => a.name.localeCompare(b.name, game.i18n.lang, { numeric: true });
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

/** The campaign journals that the GM chose for the book and that still exist, by name. */
export const campaignJournals = () => getMenu().journals.map((id) => game.journal.get(id)).filter(Boolean).sort(byName);

/** Whether this user can read some of a journal, or can write in it. */
export const canOpen = (journal) => journal.isOwner || readablePages(journal).length > 0;

/** Whether a journal opens in the book instead of Foundry's own window. */
export const belongsInBook = (journal) => isPersonal(journal) || campaignJournals().includes(journal);

const isInBook = (journal) => belongsInBook(journal) && canOpen(journal);

/**
 * The campaign and personal journals, which are ordinary Foundry journals, shown as an open book
 * beside the menu. The text runs through
 * CSS columns, one per paper page, and turning the page slides it along by two.
 */
export class JournalBook extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: `${ID}-book`,
    classes: [`${ID}-book`],
    window: { frame: false, positioned: false },
    actions: {
      openJournal: JournalBook.#onOpenJournal,
      openChapter: JournalBook.#onOpenChapter,
      openPage: JournalBook.#onOpenPage,
      turn: JournalBook.#onTurn,
      list: JournalBook.#onList,
      edit: JournalBook.#onEdit,
      readCloser: JournalBook.#onReadCloser,
      closeBook: JournalBook.#onClose
    }
  };

  static PARTS = { book: { template: `modules/${ID}/templates/journal-book.hbs` } };

  static #current = null;

  static get #instance() {
    return (this.#current ??= new JournalBook());
  }

  /** The open journal's id, or null for the list of journals. */
  #journalId = null;

  /** The chapter to open at once the book is drawn. */
  #startAt = null;

  /** Which two pages are showing, counted from 0. */
  #spread = 0;

  /** The chapter last chosen by its ribbon, while it is still on show. */
  #chosen = null;

  /** Whether the book fills the window. Kept for the next book this user opens. */
  #reading = false;

  #resize = new ResizeObserver(() => this.#show());

  /** Open the book at one journal and chapter, or at the list of campaign journals if there are several. */
  static open(journalId = null, pageId = null) {
    const book = this.#instance;
    const journals = campaignJournals().filter(canOpen);
    book.#journalId = journalId ?? (journals.length === 1 ? journals[0].id : null);
    book.#startAt = pageId;
    book.#chosen = null;
    book.#spread = 0;
    return book.render({ force: true });
  }

  static close() {
    return this.#instance.rendered ? this.#instance.close() : null;
  }

  /** Redraw the book, at the same place, if it is on screen. */
  static refresh() {
    if (this.#instance.rendered) this.#instance.render();
  }

  async _prepareContext() {
    const found = game.journal.get(this.#journalId);
    const journal = found && isInBook(found) ? found : null;
    if (!journal) {
      this.#journalId = null;
      return { journals: campaignJournals().filter(canOpen).map(({ id, name }) => ({ id, name })), closerLabel: this.#closerLabel };
    }
    const chapters = await Promise.all(readablePages(journal).map(prepareChapter));
    return {
      journal: { name: journal.name, canEdit: journal.isOwner },
      hasList: campaignJournals().filter(canOpen).length > 1,
      chapters,
      closerLabel: this.#closerLabel,
      ribbons: chapters.length > 1 && chapters.length <= MAX_RIBBONS,
      contents: chapters.length > MAX_RIBBONS
    };
  }

  get #closerLabel() {
    return this.#reading ? "SESSION_BOOKENDS.Book.StepBack" : "SESSION_BOOKENDS.Book.ReadCloser";
  }

  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    const element = this.element;
    element.tabIndex = -1;
    element.setAttribute("role", "dialog");
    element.addEventListener("keydown", (event) => this.#onKeyDown(event));
    element.addEventListener("click", (event) => this.#onClick(event));
    // Tabbing to a link on another page turns to it.
    element.addEventListener("focusin", (event) => {
      if (!event.target.closest(`.${ID}-book-text`)) return;
      this.#viewport.scrollLeft = 0;
      const spread = this.#spreadOf(event.target);
      if (spread !== this.#spread) this.#show(spread);
    });
    // Pictures change how many pages there are once they load.
    element.addEventListener("load", () => this.#show(), true);
    element.focus();
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    this.element.setAttribute("aria-label", context.journal?.name ?? game.i18n.localize("SESSION_BOOKENDS.Target.Journal"));
    this.element.classList.toggle(`${ID}-reading`, this.#reading);
    for (const img of this.element.querySelectorAll(`.${ID}-book-text img`)) {
      if (img.closest("a, button")) continue;
      img.tabIndex = 0;
      img.setAttribute("role", "button");
    }
    // Redrawing drops the focus, and without it key presses would reach the map.
    if (document.activeElement === document.body) this.element.focus();
    this.#resize.disconnect();
    this.#resize.observe(this.#viewport);
    const start = this.#startAt;
    this.#startAt = null;
    if (start) this.#goToChapter(start);
    else this.#show();
  }

  /** Foundry's closing animation shrinks a window towards its title bar. Without one, that flashes at the top of the screen. */
  close(options = {}) {
    return super.close({ ...options, animate: false });
  }

  _onClose(options) {
    super._onClose(options);
    this.#resize.disconnect();
    document.getElementById(`${ID}-menu`)?.focus();
  }

  get #viewport() {
    return this.element.querySelector(`.${ID}-book-viewport`);
  }

  get #text() {
    return this.element.querySelector(`.${ID}-book-text`);
  }

  /** How far the text moves for each turn of the page. */
  get #step() {
    return this.#text.clientWidth + parseFloat(getComputedStyle(this.#text).columnGap);
  }

  /** The pair of pages that an element starts on. */
  #spreadOf(element) {
    // Layout offsets, unlike on-screen positions, ignore the angle the book lies at.
    let start = 0;
    for (let node = element; node && node !== this.#text; node = node.offsetParent) start += node.offsetLeft;
    return Math.max(0, Math.floor((start + 1) / this.#step));
  }

  /** Show a pair of pages, and match the page corners and ribbons to it. */
  #show(spread = this.#spread) {
    if (!this.rendered || !this.#text) return;
    const last = Math.max(0, Math.ceil(this.#text.scrollWidth / this.#step - 0.01) - 1);
    this.#spread = Math.clamp(spread, 0, last);
    this.#text.style.transform = `translateX(${-this.#spread * this.#step}px)`;
    this.element.querySelector("[data-by='-1']").hidden = this.#spread === 0;
    this.element.querySelector("[data-by='1']").hidden = this.#spread === last;

    // The ribbon to mark is the first chapter to start on these pages, or else the one they are part of.
    const reached = [...this.element.querySelectorAll("article[data-chapter]")]
      .map((chapter) => ({ id: chapter.dataset.chapter, start: this.#spreadOf(chapter) }))
      .filter(({ start }) => start <= this.#spread);
    const current = this.#chosen ?? (reached.find(({ start }) => start === this.#spread) ?? reached.at(-1))?.id;
    for (const ribbon of this.element.querySelectorAll(`.${ID}-ribbon`)) {
      ribbon.toggleAttribute("aria-current", ribbon.dataset.id === current);
    }
  }

  #turnTo(spread) {
    const before = this.#spread;
    this.#show(spread);
    if (this.#spread === before) return;
    // Starting the animation again needs the class gone for one layout.
    const pages = this.element.querySelector(`.${ID}-book-pages`);
    pages.classList.remove(`${ID}-turn-next`, `${ID}-turn-back`);
    void pages.offsetWidth;
    pages.classList.add(this.#spread > before ? `${ID}-turn-next` : `${ID}-turn-back`);
  }

  #turnBy(pairs) {
    this.#chosen = null;
    this.#turnTo(this.#spread + pairs);
  }

  #goToChapter(id) {
    const chapter = this.element.querySelector(`article[data-chapter="${CSS.escape(id)}"]`);
    if (!chapter) return this.#show();
    this.#chosen = id;
    this.#turnTo(this.#spreadOf(chapter));
    this.#show();
  }

  /** Fill the window with the book or put it back beside the menu, at the same words. */
  #readCloser(reading) {
    const place = [...this.#text.querySelectorAll("article *, section *")].find((element) => this.#spreadOf(element) >= this.#spread);
    this.#reading = reading;
    this.element.classList.toggle(`${ID}-reading`, reading);
    this.element.querySelector("[data-action='readCloser']").textContent = game.i18n.localize(this.#closerLabel);
    this.#show(place ? this.#spreadOf(place) : 0);
  }

  #onKeyDown(event) {
    // Keep key presses from moving tokens or the map hidden behind the book.
    event.stopPropagation();
    const pairs = { ArrowLeft: -1, PageUp: -1, ArrowRight: 1, PageDown: 1 }[event.key];
    if (event.key === "Escape") this.#reading ? this.#readCloser(false) : this.close();
    else if (pairs) this.#turnBy(pairs);
    else if (["Enter", " "].includes(event.key) && event.target.matches("img[role='button']")) this.#onClick(event);
    else return;
    event.preventDefault();
  }

  /** Links to other journals of the book stay in the book, and a picture opens in full colour. */
  #onClick(event) {
    const link = event.target.closest("a.content-link[data-uuid]");
    if (link) {
      const doc = fromUuidSync(link.dataset.uuid);
      const page = doc?.documentName === "JournalEntryPage" ? doc : null;
      const journal = page?.parent ?? doc;
      if (journal?.documentName !== "JournalEntry" || !isInBook(journal) || (page && !canRead(page))) return;
      event.preventDefault();
      event.stopPropagation();
      JournalBook.open(journal.id, page?.id);
      return;
    }
    if (event.target.matches("img[role='button']")) {
      const { src, alt } = event.target;
      const title = alt || game.journal.get(this.#journalId)?.name;
      new foundry.applications.apps.ImagePopout({ src, window: { title } }).render({ force: true });
    }
  }

  static #onOpenJournal(event, button) {
    return JournalBook.open(button.dataset.id);
  }

  static #onOpenChapter(event, button) {
    this.#goToChapter(button.dataset.id);
  }

  static #onOpenPage(event, button) {
    game.journal.get(this.#journalId)?.sheet.render(true, { pageId: button.dataset.id });
  }

  static #onTurn(event, button) {
    this.#turnBy(Number(button.dataset.by));
  }

  static #onList() {
    return JournalBook.open();
  }

  static #onEdit() {
    game.journal.get(this.#journalId)?.sheet.render(true);
  }

  static #onReadCloser() {
    this.#readCloser(!this.#reading);
  }

  static #onClose() {
    return this.close();
  }
}

/** One journal page as a chapter. Kinds that don't suit paper, such as video, get a button that opens Foundry's own view. */
async function prepareChapter(page) {
  const chapter = { id: page.id, name: page.name, showTitle: page.title.show };
  if (page.type === "image") return { ...chapter, image: page.src, caption: page.image.caption };
  if (page.type !== "text") return { ...chapter, showTitle: true, elsewhere: true };
  const text = await foundry.applications.ux.TextEditor.implementation.enrichHTML(page.text.content ?? "", {
    relativeTo: page,
    secrets: page.isOwner
  });
  return { ...chapter, text };
}
