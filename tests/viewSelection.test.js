import { test } from "node:test";
import assert from "node:assert/strict";
import { chooseInitialView, viewForIdType, viewIconsFor, withViewKeys } from "../resources/js/viewSelection.js";

function view(type, { supported = true, defaultView, key = type } = {}) {
    return { type, key, supported, ...(defaultView ? { defaultView } : {}) };
}

const SOURCE = view("sourceView", { defaultView: true });
const ANNOTATIONS = view("annotationView", { defaultView: true });
const TEXT = view("textView");
const VEROVIO = view("verovioView", { supported: false, defaultView: true });
const XML = view("xmlView", { supported: false });

test("the type of an id implies the view, like on Desktop", () => {
    for (const type of ["measure", "zone", "surface", "graphic"]) {
        assert.equal(viewForIdType(type), "sourceView", type);
    }
    assert.equal(viewForIdType("annot"), "annotationView");
    // An element of a text
    assert.equal(viewForIdType("div"), "textView");
});

test("an unknown or missing id type implies no view", () => {
    assert.equal(viewForIdType("unknown"), null);
    assert.equal(viewForIdType(""), null);
    assert.equal(viewForIdType(null), null);
    assert.equal(viewForIdType(undefined), null);
});

test("the view that is asked for wins, if the document has it", () => {
    const views = [SOURCE, ANNOTATIONS, TEXT];
    assert.equal(chooseInitialView({ requested: "textView", internalIdType: "measure", views }), "textView");
    // ... otherwise the choice goes on
    assert.equal(chooseInitialView({ requested: "audioView", internalIdType: "annot", views }), "annotationView");
});

test("a view Mobile cannot show is chosen if it is asked for (e.g. by Back)", () => {
    assert.equal(chooseInitialView({ requested: "xmlView", views: [SOURCE, XML] }), "xmlView");
});

test("the type of the id decides over the default view", () => {
    const views = [SOURCE, ANNOTATIONS];
    assert.equal(chooseInitialView({ internalIdType: "surface", views }), "sourceView");
    assert.equal(chooseInitialView({ internalIdType: "annot", views }), "annotationView");
});

test("without an id the first default view wins, like on Desktop", () => {
    assert.equal(chooseInitialView({ views: [SOURCE, ANNOTATIONS] }), "sourceView");
    assert.equal(chooseInitialView({ internalIdType: "unknown", views: [ANNOTATIONS, SOURCE] }), "annotationView");
    assert.equal(chooseInitialView({ views: [TEXT, SOURCE, ANNOTATIONS] }), "sourceView");
});

test("an implied view the document does not have falls back to the default", () => {
    assert.equal(chooseInitialView({ internalIdType: "annot", views: [SOURCE, TEXT] }), "sourceView");
});

test("an implied view Mobile cannot show is not chosen", () => {
    const views = [view("textView", { supported: false }), SOURCE];
    assert.equal(chooseInitialView({ internalIdType: "div", views }), "sourceView");
});

test("a default view Mobile cannot show does not win over one it can", () => {
    assert.equal(chooseInitialView({ views: [VEROVIO, SOURCE] }), "sourceView");
    // ... not even over one that is no default
    assert.equal(chooseInitialView({ views: [VEROVIO, XML, TEXT] }), "textView");
});

test("without a default view the first one Mobile can show is chosen", () => {
    assert.equal(chooseInitialView({ views: [XML, TEXT, view("annotationView")] }), "textView");
});

test("if Mobile can show none of the views, the default view is chosen, else the first one", () => {
    assert.equal(chooseInitialView({ views: [XML, VEROVIO] }), "verovioView");
    assert.equal(chooseInitialView({ views: [XML, view("audioView", { supported: false })] }), "xmlView");
});

test("no views to choose from gives null", () => {
    assert.equal(chooseInitialView({ views: [] }), null);
    assert.equal(chooseInitialView({ views: undefined }), null);
});

test("every view gets a key that is unique in the document", () => {
    const views = withViewKeys([{ type: "sourceView" }, { type: "xmlView" }, { type: "textView" }, { type: "xmlView", uri: "description.xml" }]);
    assert.deepEqual(views.map(v => v.key), ["sourceView", "xmlView", "textView", "xmlView:2"]);
    assert.equal(views[3].uri, "description.xml");
});

const VIEW_TYPES = [
    { view: "annotationView", supported: true, icon: "list" },
    { view: "sourceView", supported: true, icon: "image" },
    { view: "textView", supported: true, icon: "text_fields" },
    { view: "verovioView", supported: false, icon: "music_note" },
    { view: "xmlView", supported: false, icon: "code" }
];
const icons = (views, internalIdType) => viewIconsFor({ views, internalIdType, viewTypes: VIEW_TYPES });

test("the icon of the view that opens comes first, the others keep their order", () => {
    const views = [{ type: "textView" }, { type: "verovioView", defaultView: true }, { type: "annotationView", defaultView: true }, { type: "xmlView" }];
    assert.deepEqual(icons(views), ["list", "text_fields", "music_note", "code"]);
});

test("the id of the link decides which icon comes first", () => {
    const views = [{ type: "sourceView", defaultView: true }, { type: "annotationView", defaultView: true }];
    assert.deepEqual(icons(views, "measure"), ["image", "list"]);
    assert.deepEqual(icons(views, "annot"), ["list", "image"]);
});

test("if Mobile can show none of the views, the icon of the one with the note comes first", () => {
    assert.deepEqual(icons([{ type: "xmlView" }, { type: "verovioView", defaultView: true }]), ["music_note", "code"]);
});

test("views that share an icon share the entry, and an unknown type has the generic icon", () => {
    assert.deepEqual(icons([{ type: "xmlView" }, { type: "sourceView" }, { type: "xmlView" }, { type: "newView" }]), ["image", "code", "visibility"]);
    assert.deepEqual(icons([]), []);
    assert.deepEqual(icons(null), []);
});
