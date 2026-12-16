import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLoadLinkOnclick, annotationBadges } from "../resources/js/textContent.js";

// --- parseLoadLinkOnclick: the onclick values the backend's TEI stylesheets write ---

test("a plain loadLink call becomes its URI", () => {
    assert.equal(
        parseLoadLinkOnclick('loadLink("xmldb:exist:///db/contents/sources/a.xml#m1"); return false;'),
        "xmldb:exist:///db/contents/sources/a.xml#m1");
});

test("the config object of a loadLink call becomes the plist's bracket block", () => {
    assert.equal(
        parseLoadLinkOnclick("loadLink('xmldb:exist:///db/texts/t.xml#textView_n1', {useExisting:true}); return false;"),
        "xmldb:exist:///db/texts/t.xml#textView_n1[useExisting:true]");
    assert.equal(
        parseLoadLinkOnclick("loadLink('xmldb:exist:///db/a.xml', {useExisting:false,behaviour:createViewWindow})"),
        "xmldb:exist:///db/a.xml[useExisting:false,behaviour:createViewWindow]");
});

test("an onclick that is no loadLink call is left alone", () => {
    assert.equal(parseLoadLinkOnclick("doSomething('x')"), null);
    assert.equal(parseLoadLinkOnclick(""), null);
    assert.equal(parseLoadLinkOnclick(null), null);
});

// --- annotationBadges: where the badges of getAnnotationsInText.xql go ---

const annotation = (overrides = {}) => ({
    id: "annot1",
    uri: "xmldb:exist:///db/edition/annotations.xml#annot1",
    plist: [{ id: "annot1__p3" }],
    priority: "ediromAnnotPrio1",
    categories: "annotation.category.notentext",
    ...overrides
});

test("a badge goes into the prefixed text element named after the annotation ID", () => {
    const [badge] = annotationBadges([annotation()], "textView_");
    assert.deepEqual(badge, {
        targetId: "textView_p3",
        badgeId: "textView_annot1__p3",
        classes: ["annotation.category.notentext", "ediromAnnotPrio1"],
        annotId: "annot1",
        uri: "xmldb:exist:///db/edition/annotations.xml#annot1"
    });
});

test("an annotation gets one badge per text element it points at", () => {
    const badges = annotationBadges([annotation({ plist: [{ id: "annot1__p3" }, { id: "annot1__p7" }] })], "textView_");
    assert.deepEqual(badges.map(b => b.targetId), ["textView_p3", "textView_p7"]);
});

test("the taxonomy classes take the place of the categories, as in Edirom-Frontend", () => {
    const [badge] = annotationBadges([annotation({ taxonomyClasses: "tax.a  tax.b" })], "textView_");
    assert.deepEqual(badge.classes, ["tax.a", "tax.b", "ediromAnnotPrio1"]);
    const [fallback] = annotationBadges([annotation({ taxonomyClasses: "" })], "textView_");
    assert.deepEqual(fallback.classes, ["annotation.category.notentext", "ediromAnnotPrio1"]);
});

test("targets of other annotations and missing data are skipped", () => {
    assert.deepEqual(annotationBadges([annotation({ plist: [{ id: "other__p3" }, {}, null] })], "textView_"), []);
    assert.deepEqual(annotationBadges([annotation({ plist: undefined })], "textView_"), []);
    assert.deepEqual(annotationBadges(null, "textView_"), []);
});
