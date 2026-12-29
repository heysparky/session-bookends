import { ID } from "./constants.js";
import { describeParty, findCharacters } from "./party.js";
import { applyLook } from "./startup.js";

/** The most room the preview of the Characters page takes, in pixels. */
const ROOM = { width: 570, height: 380 };

/** How far the slider goes. Below the size that fills a strip from side to side, a picture does not get smaller. */
const ZOOM = { min: 0.3, max: 4 };

const round = (value) => Math.round(value * 100) / 100;

/**
 * The part of the editor where the GM chooses and moves the picture of each character on
 * the Characters page. The preview is the page's own template at full size, shrunk to fit.
 */
export class PortraitEditor {
  /** The id of the character whose picture is being changed. */
  #selected = null;

  #root;
  #readMenu;
  #portraits;

  /** Whether the picture field is being filled in here. Foundry's field reports that as a change, as if the GM had chosen it. */
  #isShowing = false;

  /** Draws are async, so an older one must not replace a newer one. */
  #lastDraw = 0;

  /** `readMenu` gives the menu as it is in the form now, and `portraits` is the draft's own list, which this changes. */
  constructor(portraits, readMenu) {
    this.#portraits = portraits;
    this.#readMenu = readMenu;
  }

  /** Attach to a newly drawn form. */
  activate(root) {
    this.#root = root;
    const preview = this.#preview;
    preview.addEventListener("pointerdown", (event) => {
      const strip = event.target.closest(`.${ID}-strip`);
      if (event.button !== 0 || !strip) return;
      this.#select(strip.dataset.id);
      preview.setPointerCapture(event.pointerId);
    });
    preview.addEventListener("pointermove", (event) => {
      if (preview.hasPointerCapture(event.pointerId)) this.#move(event.movementX, event.movementY);
    });
    preview.addEventListener("wheel", (event) => {
      event.preventDefault();
      this.#zoom(Number(this.#slider.value) - Math.sign(event.deltaY) * 0.05);
    }, { passive: false });
    preview.addEventListener("keydown", (event) => {
      const step = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[event.key];
      if (!step) return;
      event.preventDefault();
      event.stopPropagation();
      this.#move(...step);
    });
    this.#choice.addEventListener("change", () => this.#select(this.#choice.value));
    this.#slider.addEventListener("input", () => this.#zoom(Number(this.#slider.value)));
    this.#file.addEventListener("change", () => {
      if (!this.#isShowing) this.#choosePicture(this.#file.value);
    });
    // Nothing in here changes the rest of the editor, so its previews need not redraw.
    for (const type of ["input", "change"]) {
      root.querySelector(`.${ID}-portraits`).addEventListener(type, (event) => event.stopPropagation());
    }
    root.querySelector(`.${ID}-portrait-reset`).addEventListener("click", () => {
      this.#remove();
      this.draw();
    });
  }

  get #preview() { return this.#root.querySelector(`.${ID}-portrait-preview`); }
  get #choice() { return this.#root.querySelector(`#${ID}-portrait-of`); }
  get #slider() { return this.#root.querySelector(`#${ID}-portrait-zoom`); }
  get #file() { return this.#root.querySelector(`.${ID}-portraits file-picker`); }
  get #strip() { return this.#preview.querySelector(`[data-id="${this.#selected}"]`); }

  /** Draw the page with the characters and colors that are in the form now. */
  async draw() {
    const draw = ++this.#lastDraw;
    const menu = { ...this.#readMenu(), portraits: this.#portraits };
    const characters = findCharacters(menu);
    this.#root.querySelector(`.${ID}-portraits`).hidden = !characters.length;
    if (!characters.length) return;
    if (!characters.some(({ id }) => id === this.#selected)) this.#selected = characters[0].id;
    this.#choice.replaceChildren(...characters.map(({ id, name }) => new Option(name, id, false, id === this.#selected)));

    const party = { ...describeParty(menu), isPreview: true };
    // Here a click picks a strip, so none of them is a button, and nothing covers the pictures.
    party.rows = party.rows.map((row) => row.map((strip) => ({ ...strip, canOpen: false, isClaiming: false, opinion: "" })));
    const html = await foundry.applications.handlebars.renderTemplate(`modules/${ID}/templates/party.hbs`, { party, fade: menu.fade });
    if (draw !== this.#lastDraw || !this.#root.isConnected) return;
    const screen = this.#preview.querySelector(`.${ID}-menu`);
    Object.assign(screen.style, { width: `${window.innerWidth}px`, height: `${window.innerHeight}px` });
    screen.innerHTML = html;
    applyLook(screen, menu);
    this.fit();
    this.#showSelected();
  }

  /** Shrink the page to fit. On a hidden tab it has no size yet, so this runs again when the tab opens. */
  fit() {
    const page = this.#preview.querySelector(`.${ID}-party`);
    if (!page?.offsetWidth) return;
    const { offsetWidth: width, offsetHeight: height } = page;
    const scale = Math.min(ROOM.width / width, ROOM.height / height);
    Object.assign(this.#preview.style, { width: `${width * scale}px`, height: `${height * scale}px` });
    page.parentElement.style.transform = `scale(${scale})`;
    this.#showSlider();
  }

  #select(id) {
    if (id === this.#selected) return;
    this.#selected = id;
    this.#choice.value = id;
    this.#showSelected();
  }

  /** The selected strip looks as it does under the pointer, and the fields show its picture. */
  #showSelected() {
    for (const strip of this.#preview.querySelectorAll(`.${ID}-strip`)) {
      strip.classList.toggle(`${ID}-selected`, strip.dataset.id === this.#selected);
    }
    const image = this.#saved?.image ?? game.actors.get(this.#selected)?.img ?? "";
    if (this.#file.value !== image) {
      this.#isShowing = true;
      this.#file.value = image;
      this.#isShowing = false;
    }
    this.#showSlider();
  }

  #showSlider() {
    const img = this.#strip?.querySelector(`.${ID}-strip-front`);
    if (!img) return;
    if (img.complete) this.#slider.value = this.#framing()?.zoom ?? 1;
    else img.addEventListener("load", () => this.#showSlider(), { once: true });
  }

  get #saved() {
    return this.#portraits.find(({ actor }) => actor === this.#selected);
  }

  #remove() {
    const index = this.#portraits.findIndex(({ actor }) => actor === this.#selected);
    if (index >= 0) this.#portraits.splice(index, 1);
  }

  /** How the selected picture sits now. One that was never moved is measured, so it starts from where it is. */
  #framing() {
    const saved = this.#saved;
    if (saved?.ratio) return saved;
    const strip = this.#strip;
    const img = strip?.querySelector(`.${ID}-strip-front`);
    if (!img?.naturalWidth || !strip.offsetHeight) return null;
    const ratio = img.naturalWidth / img.naturalHeight;
    const width = Math.max(img.offsetWidth, img.offsetHeight * ratio);
    const spare = strip.offsetHeight - width / ratio;
    const top = strip.offsetHeight - img.offsetHeight;
    return {
      actor: this.#selected,
      image: saved?.image ?? null,
      x: 50,
      y: Math.abs(spare) < 1 ? 100 : round(Math.clamp((top / spare) * 100, 0, 100)),
      zoom: round(Math.clamp(width / (strip.offsetHeight * ratio), ZOOM.min, ZOOM.max)),
      ratio
    };
  }

  /** Move the picture by a distance in the shrunken preview. It stops at its own edges, and a small one at the strip's. */
  #move(right, down) {
    const framing = this.#framing();
    if (!framing || (!right && !down)) return;
    this.#show(framing);
    const room = this.#strip.getBoundingClientRect();
    const size = this.#strip.querySelector(`.${ID}-strip-front`).getBoundingClientRect();
    const move = (value, distance, spare) => (Math.abs(spare) < 1 ? value : round(Math.clamp(value + (distance / spare) * 100, 0, 100)));
    this.#show({
      ...framing,
      x: move(framing.x, right, room.width - size.width),
      y: move(framing.y, down, room.height - size.height)
    });
  }

  #zoom(zoom) {
    const framing = this.#framing();
    if (!framing) return;
    this.#show({ ...framing, zoom: round(Math.clamp(zoom, ZOOM.min, ZOOM.max)) });
    this.#slider.value = this.#saved.zoom;
  }

  /** Keep a framing in the draft and show it. */
  #show(framing) {
    this.#remove();
    this.#portraits.push(framing);
    const strip = this.#strip;
    strip.classList.add(`${ID}-framed`);
    for (const name of ["x", "y"]) strip.style.setProperty(`--${ID}-portrait-${name}`, `${framing[name]}%`);
    for (const name of ["zoom", "ratio"]) strip.style.setProperty(`--${ID}-portrait-${name}`, framing[name]);
  }

  /** A new picture has nothing to do with where the last one was. Without one, the character's own is back. */
  #choosePicture(image) {
    this.#remove();
    if (image && image !== game.actors.get(this.#selected)?.img) {
      this.#portraits.push({ actor: this.#selected, image, x: 50, y: 100, zoom: 1, ratio: 0 });
    }
    this.draw();
  }
}
