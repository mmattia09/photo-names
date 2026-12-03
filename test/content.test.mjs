// src/content.js — quick add, its keys and its geometry
//
// No browser and no dependencies: the file is run in a vm with just enough DOM
// stubbed to drive its own listeners, and the assertions are on what it would
// have sent or drawn. Run from the repo root with `npm test`.

import fs from "node:fs";
import vm from "node:vm";

const frames = new Map();
let frameId = 0;
const timers = [];
const clicked = [];
const blurred = [];
let mutationCallback = null;

function el(props = {}) {
  const node = {
    className: "", dataset: {}, style: {}, tagName: "DIV", textContent: "",
    isConnected: true, offsetParent: {}, _on: {},
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute() {}, getAttribute: () => null,
    addEventListener(type, fn) { (this._on[type] ||= []).push(fn); },
    remove() {}, appendChild() {}, insertBefore() {}, append() {},
    focus() {}, blur() { blurred.push(props.name || "?"); }, setSelectionRange() {},
    querySelector: () => null, querySelectorAll: () => [], closest: () => null,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
    click() { clicked.push(props.name || "?"); },
  };
  return Object.assign(node, props);
}

// What the API says about each asset, by id.
const PHOTO = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const VIDEO = "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff";
const VIDEO_NO_SIZE = "cccccccc-dddd-4eee-8fff-aaaaaaaaaaaa";
const assets = {
  [PHOTO]: { type: "IMAGE", width: 4032, height: 3024 },
  [VIDEO]: { type: "VIDEO", width: 1920, height: 1080 },
  [VIDEO_NO_SIZE]: { type: "VIDEO", width: null, height: null },
};
let openAsset = PHOTO;

// Photo 1920x1440 drawn at 480x360 from (100,50): a zoomed, panned frame.
const image = el({
  naturalWidth: 1920, naturalHeight: 1440,
  getBoundingClientRect: () => ({ left: 100, top: 50, width: 480, height: 360 }),
  getAttribute: (a) => (a === "src" ? `/api/assets/${openAsset}/thumbnail?size=fullsize` : null),
});

const plusPath = el({ getAttribute: (a) => (a === "d" ? "M19,13H13V19H11V13H5V11H11V5H13V11H19V13Z" : null) });
let toggleButton = null;
const plusButton = el({
  name: "immich-plus",
  querySelector: (s) => (s === "svg path" ? plusPath : null),
});
plusButton.parentElement = el({ querySelector: () => null, insertBefore: (n) => { toggleButton = n; } });

const trashBtn = el({ name: "trash", querySelector: (s) => (s === "svg path" ? el({ getAttribute: (a) => (a === "d" ? "M6,19A2,2 0 0,0 8,21H16A2,2 0 0,0 18,19V7H6V19M8,9H16V19H8V9M15.5,4L14.5,3H9.5L8.5,4H5V6H19V4H15.5Z" : null) }) : null) });
let descriptionFocused = false;
const descriptionField = el({ name: "description", value: "abc", focus: () => { descriptionFocused = true; } });
const fillBtn = el({ name: "fill" });
const toastClose = el({ name: "toast-close" });
const toastCard = el({ querySelector: () => toastClose });
const toastStack = el({ children: [toastCard] });
const person = () => el({ name: "person", querySelector: (s) => (s.includes("/api/people/") ? el() : null) });
const state = { canvas: false, confirmBtn: null, personBtn: null, description: true, toasts: true };
const documentElement = { dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false } };
const docOn = {};

const document = {
  documentElement, body: { appendChild() {}, dataset: {} }, activeElement: null,
  addEventListener: (t, fn) => { (docOn[t] ||= []).push(fn); },
  removeEventListener() {}, createElement: () => el(),
  getElementById: (id) =>
    id === "immich-asset-viewer"
      ? el({
          querySelector: () => null,
          // Immich's toolbar and, while it is open, the tag picker's rows.
          querySelectorAll: () => [trashBtn, ...(state.personBtn ? [state.personBtn] : [])],
        })
      : null,
  querySelector: (sel) => {
    if (sel.includes("canvas-container")) return state.canvas ? el() : null;
    if (sel.includes('role="dialog"')) return state.confirmBtn ? el({ querySelectorAll: () => [state.confirmBtn] }) : null;
    if (sel.includes("autogrow-textarea")) return state.description ? descriptionField : null;
    if (sel.includes("photo-names-button")) return fillBtn;
    if (sel.includes("z-60")) return state.toasts ? toastStack : null;
    return null;
  },
  querySelectorAll: (sel) => {
    if (sel.includes("img[src*=")) return [image];
    if (sel.includes("detail-panel") && sel.endsWith(" button")) return [plusButton];
    if (sel.includes("photo-names-quick-toggle")) return toggleButton ? [toggleButton] : [];
    return [];
  },
};

const sandbox = {
  document, JSON, Math, console, RegExp, Object, Array, String, Number, Error, Map, Promise,
  URL, URLSearchParams,
  location: { origin: "http://x", search: "", pathname: `/photos/${PHOTO}` },
  requestAnimationFrame: (cb) => { frames.set(++frameId, cb); return frameId; },
  cancelAnimationFrame: (id) => { frames.delete(id); },
  setTimeout: (cb, ms) => { timers.push(cb); return timers.length; },
  clearTimeout: () => {},
  MutationObserver: class { constructor(cb) { mutationCallback = cb; } observe() {} },
  browser: { storage: { local: { get: async () => ({ immichUrl: "http://x" }) } } },
  fetch: async (url) => {
    const id = String(url).match(/\/api\/assets\/([0-9a-f-]{36})/)?.[1];
    const asset = assets[id];
    return { ok: !!asset, json: async () => ({ id, people: [], ...asset }) };
  },
  Event: class {},
};
sandbox.window = sandbox;
sandbox.window.addEventListener = () => {};
sandbox.window.innerWidth = 1200;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync("src/content.js", "utf8"), sandbox);

/** One animation frame: whatever was queued for it runs, what it queues waits for the next. */
const drain = () => { for (const [id, cb] of [...frames]) { frames.delete(id); cb(); } };
/** The page changed: what Immich re-rendering would make the observer see. */
const mutate = () => { mutationCallback?.(); drain(); };
/** Let the API reads that X and asset changes start come back. */
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
const runTimers = () => { while (timers.length) timers.shift()(); };
const fire = (t, ev) => (docOn[t] || []).forEach((fn) => fn(ev));
const mouse = (x, y, alt = false) => ({ clientX: x, clientY: y, altKey: alt, target: { closest: () => null }, preventDefault() {}, stopPropagation() {} });
const kb = (k, extra = {}) => ({ key: k, preventDefault() {}, stopPropagation() {}, ...extra });
const cx = (ix) => 100 + (ix / 1920) * 480;
const cy = (iy) => 50 + (iy / 1440) * 360;
const rect = () => (documentElement.dataset.photoNamesRect ? JSON.parse(documentElement.dataset.photoNamesRect) : null);
const reset = () => { clicked.length = 0; };
const noField = { target: { closest: () => null } };
const isOn = () => toggleButton.dataset.active === "true";
const pressX = async () => { fire("keydown", kb("x", noField)); await settle(); };

let ok = true;
const check = (cond, msg, got) => { console.log(`${cond ? "  ok  " : "  FAIL"}  ${msg}${cond ? "" : "  -> " + JSON.stringify(got)}`); if (!cond) ok = false; };

drain();
await settle();
check(!!toggleButton, "toggle button attached beside Immich's");
toggleButton._on.click[0]({ preventDefault() {}, stopPropagation() {} });   // quick add ON
await settle();
check(isOn(), "the toggle turns quick add on for a photo", toggleButton.dataset.active);

console.log("\n1. plain two-corner drag");
reset();
fire("click", mouse(cx(400), cy(300)));
fire("mousemove", mouse(cx(500), cy(400)));
fire("click", mouse(cx(500), cy(400)));
check(JSON.stringify(rect()) === JSON.stringify({ x: 400, y: 300, width: 100, height: 100, imageWidth: 1920, imageHeight: 1440 }), "box is the two corners", rect());
check(clicked.includes("immich-plus"), "Immich's tag button was pressed", clicked);

console.log("\n2. Option holds the size and moves the box");
reset();
fire("keydown", kb("Escape"));
fire("click", mouse(cx(400), cy(300)));
fire("mousemove", mouse(cx(500), cy(400)));            // 100x100 box at 400,300
fire("mousemove", mouse(cx(500), cy(400), true));      // Option down: grab it here
fire("mousemove", mouse(cx(700), cy(600), true));      // move by +200,+200
fire("click", mouse(cx(700), cy(600), true));
check(JSON.stringify(rect()) === JSON.stringify({ x: 600, y: 500, width: 100, height: 100, imageWidth: 1920, imageHeight: 1440 }), "same size, moved by the same delta", rect());

console.log("\n3. releasing Option resizes again from the far corner");
reset();
fire("keydown", kb("Escape"));
fire("click", mouse(cx(400), cy(300)));
fire("mousemove", mouse(cx(500), cy(400)));
fire("mousemove", mouse(cx(500), cy(400), true));
fire("mousemove", mouse(cx(600), cy(500), true));      // box now 500,400 100x100, pointer at its corner
fire("mousemove", mouse(cx(650), cy(550)));            // Option released, then dragged out
fire("click", mouse(cx(650), cy(550)));
const r3 = rect();
check(r3 && r3.x === 500 && r3.y === 400 && r3.width === 150 && r3.height === 150, "far corner stayed, pointer took the other", r3);

console.log("\n4. Option-drag cannot push the box off the photo");
reset();
fire("keydown", kb("Escape"));
fire("click", mouse(cx(100), cy(100)));
fire("mousemove", mouse(cx(200), cy(200)));
fire("mousemove", mouse(cx(200), cy(200), true));
fire("mousemove", mouse(cx(-500), cy(-500), true));
fire("click", mouse(cx(-500), cy(-500), true));
const r4 = rect();
check(r4 && r4.x >= 0 && r4.y >= 0 && r4.x + r4.width <= 1920 && r4.y + r4.height <= 1440, "stays on the photo", r4);

console.log("\n5. Enter, gated on the tagging flow");
fire("keydown", kb("Escape"));                         // drop the box section 4 left waiting
reset();
state.canvas = false;
state.personBtn = person();
fire("keydown", kb("Enter"));
check(clicked.length === 0, "does nothing while tagging is closed, even with people on screen", clicked);

state.canvas = true;
fire("keydown", kb("Enter"));
check(clicked.includes("person"), "picks the first person in the picker", clicked);

reset();
state.confirmBtn = el({ name: "confirm", className: "bg-danger text-light", textContent: "Conferma" });
fire("keydown", kb("Enter"));
check(clicked.includes("confirm") && !clicked.includes("person"), "the confirm dialog wins over the list", clicked);

reset();
fire("keydown", kb("Enter", { metaKey: true }));
check(clicked.length === 0, "Cmd+Enter is left alone", clicked);


console.log("\n6. the X shortcut");
reset();
state.canvas = false; state.confirmBtn = null; state.personBtn = null;
if (isOn()) await pressX();
check(!isOn(), "starts off for this check", toggleButton.dataset.active);
await pressX();
check(isOn(), "X turns it on", toggleButton.dataset.active);
await pressX();
check(!isOn(), "X turns it off again", toggleButton.dataset.active);

fire("keydown", kb("x", { target: { closest: () => ({ tagName: "INPUT" }) } }));
await settle();
check(!isOn(), "typing an x in a field does not toggle", toggleButton.dataset.active);

fire("keydown", kb("x", { metaKey: true, target: { closest: () => null } }));
await settle();
check(!isOn(), "Cmd+X is left alone", toggleButton.dataset.active);

// A is Immich's own "next photo" and must stay Immich's.
fire("keydown", kb("a", noField));
await settle();
check(!isOn(), "A is left to Immich", toggleButton.dataset.active);

await pressX();
check(isOn(), "on again", toggleButton.dataset.active);
fire("keydown", kb("Escape", noField));
check(!isOn(), "Escape still leaves the mode", toggleButton.dataset.active);

console.log("\n7. Escape steps out of the description");
let descriptionBlurred = false;
document.activeElement = el({ matches: (sel) => sel.includes("autogrow-textarea"), blur: () => { descriptionBlurred = true; } });
let stopped = false;
fire("keydown", { key: "Escape", target: { closest: () => null }, preventDefault() {}, stopPropagation() { stopped = true; } });
check(descriptionBlurred, "the field is blurred", descriptionBlurred);
check(stopped, "and Immich never sees the key, so the viewer stays open", stopped);
document.activeElement = null;


console.log("\n8. C, V and R");
reset();
state.canvas = false; state.confirmBtn = null;

descriptionFocused = false;
fire("keydown", kb("c", noField));
check(descriptionFocused, "C puts the caret in the description", descriptionFocused);

fire("keydown", kb("v", noField));
check(clicked.includes("fill"), "V runs the same fill the button does", clicked);

reset();
fire("keydown", kb("r", noField));
check(clicked.includes("toast-close"), "R closes the notification", clicked);

reset();
descriptionFocused = false;
fire("keydown", kb("c", { target: { closest: () => ({ tagName: "TEXTAREA" }) } }));
fire("keydown", kb("v", { target: { closest: () => ({ tagName: "TEXTAREA" }) } }));
fire("keydown", kb("r", { target: { closest: () => ({ tagName: "TEXTAREA" }) } }));
check(clicked.length === 0 && !descriptionFocused, "none of them fire while typing", { clicked, descriptionFocused });

console.log("\n9. Backspace asks first");
reset();
fire("keydown", kb("Backspace", noField));
check(!clicked.includes("trash"), "Backspace alone deletes nothing", clicked);

fire("keydown", kb("Enter", noField));
check(clicked.includes("trash"), "Enter on the dialog goes through to Immich's own delete", clicked);

reset();
fire("keydown", kb("Backspace", noField));
fire("keydown", kb("Escape", noField));
fire("keydown", kb("Enter", noField));
check(!clicked.includes("trash"), "Escape drops it, and Enter afterwards does nothing", clicked);

reset();
fire("keydown", kb("Backspace", { target: { closest: () => ({ tagName: "TEXTAREA" }) } }));
fire("keydown", kb("Enter", noField));
check(!clicked.includes("trash"), "Backspace while typing never opens it", clicked);


console.log("\n10. Videos: no drawing, a centred square");
reset();
state.canvas = false; state.confirmBtn = null; state.personBtn = null;
if (!isOn()) await pressX();
check(isOn(), "quick add is on while on a photo", toggleButton.dataset.active);

openAsset = VIDEO;
mutate();
await settle();
check(!isOn(), "stepping onto a video leaves quick add", toggleButton.dataset.active);
check(toggleButton.dataset.tip === "Add a person to this video (X)", "the toggle says what X does here", toggleButton.dataset.tip);

reset();
await pressX();
const v = rect();
check(v && v.x === 780 && v.y === 360 && v.width === 360 && v.height === 360 && v.imageWidth === 1920 && v.imageHeight === 1080,
  "X hands over a square a third of the short side, centred in the 1920x1080 frame", v);
check(clicked.includes("immich-plus"), "and presses Immich's tag button at once", clicked);
check(!isOn(), "without entering quick add", toggleButton.dataset.active);

reset();
await pressX();
check(!clicked.includes("immich-plus"), "a second X while the picker is up does not stack another", clicked);

console.log("\n11. The video picker, with or without Immich's canvas");
state.canvas = false;
state.personBtn = person();                            // the picker is up; no canvas on a video
mutate();
reset();
fire("keydown", kb("Enter"));
check(clicked.includes("person"), "Enter takes the top match even with no canvas", clicked);

state.personBtn = null;                                // picker closed
mutate();
check(rect() === null, "once the picker closes the box is gone, not left for a later manual tag", rect());

reset();
await pressX();                                        // picker that never opens
check(rect() !== null, "box handed over again", rect());
runTimers();
check(rect() === null, "dropped when no picker turned up for it", rect());

reset();
await pressX();
state.personBtn = person(); mutate();
fire("keydown", kb("Escape", noField));
check(rect() === null, "Escape with the video picker open drops the box too", rect());
state.personBtn = null; mutate();

console.log("\n12. A video with no recorded size");
openAsset = VIDEO_NO_SIZE;
mutate();
await settle();
reset();
await pressX();
const u = rect();
check(u && u.x === 334 && u.y === 334 && u.width === 333 && u.height === 333 && u.imageWidth === 1000 && u.imageHeight === 1000,
  "falls back to a unit square, still centred", u);
state.personBtn = person(); mutate(); state.personBtn = null; mutate();

console.log("\n13. Back on a photo");
openAsset = PHOTO;
mutate();
await settle();
check(!isOn(), "quick add stays off until asked for", toggleButton.dataset.active);
await pressX();
check(isOn(), "and X on a photo turns it on, as before", toggleButton.dataset.active);

console.log(ok ? "\nALL PASS" : "\nFAILURES");
process.exit(ok ? 0 : 1);
