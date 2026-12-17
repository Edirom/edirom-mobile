import { test } from "node:test";
import assert from "node:assert/strict";
import { decideReceivedDocument, isSentDocumentShown } from "../resources/js/documentTransfer.js";

const SOURCE = "xmldb:exist:///db/apps/ed/sources/source1.xml#measure12";
const TEXT = "xmldb:exist:///db/apps/ed/texts/text1.xml#p3";

test("a received document replaces the one on screen, which is given back in exchange", () => {
    assert.deepEqual(decideReceivedDocument({ link: SOURCE, hasEdition: true, currentLink: TEXT }),
        { accept: true, history: "replace", returnLink: TEXT });
});

test("without a document on screen the received one is opened on top, nothing is given back", () => {
    assert.deepEqual(decideReceivedDocument({ link: SOURCE, hasEdition: true, currentLink: null }),
        { accept: true, history: "push", returnLink: null });
});

test("the same document at another position is no exchange", () => {
    const decision = decideReceivedDocument({ link: SOURCE, hasEdition: true, currentLink: "xmldb:exist:///db/apps/ed/sources/source1.xml#page4" });
    assert.deepEqual(decision, { accept: true, history: "replace", returnLink: null });
});

test("without an edition the document is refused", () => {
    assert.deepEqual(decideReceivedDocument({ link: SOURCE, hasEdition: false, currentLink: null }),
        { accept: false, reason: "notReady" });
});

test("links that are no edition documents are refused", () => {
    for (const link of ["https://example.org/", "javascript:alert(1)", "", null, 42]) {
        assert.deepEqual(decideReceivedDocument({ link, hasEdition: true, currentLink: TEXT }),
            { accept: false, reason: "unsupportedLink" }, String(link));
    }
});

test("the sent document counts as shown only while its view window is on screen", () => {
    assert.equal(isSentDocumentShown(SOURCE, { page: "views", currentLink: "xmldb:exist:///db/apps/ed/sources/source1.xml#measure13" }), true);
    assert.equal(isSentDocumentShown(SOURCE, { page: "views", currentLink: TEXT }), false);
    assert.equal(isSentDocumentShown(SOURCE, { page: "navigator", currentLink: null }), false);
    assert.equal(isSentDocumentShown(SOURCE, { page: "views", currentLink: null }), false);
});
