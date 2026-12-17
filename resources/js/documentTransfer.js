/**
 * Sending documents to other devices of a connected workspace session (see "Sending documents" in the README
 * of edirom-connected-workspace). The component decides where a document goes and tells the user what happens;
 * this module only decides what Mobile does with a document it receives.
 * Pure helpers, no browser dependencies (so they also run in Node, see ../../tests).
 */

import { isDocumentUri } from "./targets.js";
import { splitTargetIntoDocAndIds } from "./utils.js";

/**
 * What Mobile does with a document another device sent it.
 *
 * Mobile shows one document at a time. If it shows one, the received document takes its place in the navigation
 * stack ("Back" does not lead to a document that is now on the other device), and the one it showed is given back
 * to the sender in exchange. Otherwise the received document is opened on top of the page on screen (e.g. the
 * navigator).
 *
 * @param {Object} situation
 * @param {*} situation.link - The received link, e.g. `xmldb:exist:///db/…/source.xml#measure12`
 * @param {boolean} situation.hasEdition - Whether an edition is open (without one there is nothing to request
 *   the document from)
 * @param {string|null} situation.currentLink - The document on screen with its position (see
 *   `getCurrentDocumentLink` in views.js), or null if no document is shown
 * @returns {{accept: false, reason: string} | {accept: true, history: "replace"|"push", returnLink: string|null}}
 */
export function decideReceivedDocument({ link, hasEdition, currentLink }) {
    // Only documents of the edition: a link to a web page is not something a session member may open here
    if (typeof link !== "string" || !isDocumentUri(link)) return { accept: false, reason: "unsupportedLink" };
    if (!hasEdition) return { accept: false, reason: "notReady" };
    if (!currentLink) return { accept: true, history: "push", returnLink: null };

    // The same document at another position is no exchange: it just moves here
    const sameDocument = splitTargetIntoDocAndIds(currentLink).doc === splitTargetIntoDocAndIds(link).doc;
    return { accept: true, history: "replace", returnLink: sameDocument ? null : currentLink };
}

/**
 * Whether the document a transfer was started for is still the one on screen, so that it may be closed (or
 * exchanged) now that the other device has it. The user may have gone elsewhere while waiting for the answer.
 * @param {string} sentLink - The link that was sent
 * @param {{page: string, currentLink: string|null}} screen - The page on screen and its document
 * @returns {boolean}
 */
export function isSentDocumentShown(sentLink, { page, currentLink }) {
    if (page !== "views" || !currentLink) return false;
    return splitTargetIntoDocAndIds(currentLink).doc === splitTargetIntoDocAndIds(sentLink).doc;
}
