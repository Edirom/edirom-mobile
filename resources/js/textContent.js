/**
 * Helpers for a TEI text rendered as HTML by the backend and shown in the page itself (light DOM), as
 * Edirom-Frontend's text view does it. The functions that only work on data are separated from those that touch the
 * DOM, so the former can be tested without a browser.
 */

// loadLink("uri") or loadLink('uri', {key:value,...}), as the backend's TEI stylesheets write them into onclick
const LOADLINK_RE = /loadLink\(\s*["']([^"']+)["']\s*(?:,\s*(\{[^}]*\}))?\s*\)/;

/**
 * Turns the `onclick` of a link in the text into the plist string that `parseTargets` (linkController.js) reads.
 * The `{key:value,...}` config of the call becomes the `[key:value,...]` block of the plist; what the keys mean is
 * left to the caller.
 * @param {string|null} onclick - The value of the onclick attribute
 * @returns {string|null} The plist, or null when the attribute is no loadLink call
 */
export function parseLoadLinkOnclick(onclick) {
    const match = onclick?.match(LOADLINK_RE);
    if (!match) return null;
    const [, uri, rawConfig] = match;
    return rawConfig ? `${uri}[${rawConfig.slice(1, -1)}]` : uri;
}

/**
 * Replaces the inline `onclick="loadLink(...)"` of the links in the text with a listener. Has to run right after
 * the HTML is inserted: in the page, the inline call would look for a global `loadLink`, which only
 * Edirom-Frontend has. The default action is prevented too, as the links' href holds an xmldb: URI.
 * @param {ParentNode} root - The element holding the text
 * @param {function(string): void} onLink - Called with the plist of the clicked link
 */
export function interceptLoadLinks(root, onLink) {
    root.querySelectorAll("[onclick]").forEach(element => {
        const plist = parseLoadLinkOnclick(element.getAttribute("onclick"));
        if (plist === null) return;
        element.removeAttribute("onclick");
        element.addEventListener("click", (event) => {
            event.preventDefault();
            onLink(plist);
        });
    });
}

/**
 * Makes the footnote markers of the text (`.scrollto` with `data-footnote`) jump to their note, like
 * Edirom-Frontend's text view.
 * @param {ParentNode} root - The element holding the text
 * @param {function(string): void} scrollToId - Called with the note's ID (without the ID prefix)
 */
export function wireFootnotes(root, scrollToId) {
    root.querySelectorAll(".scrollto[data-footnote]").forEach(element => {
        element.addEventListener("click", () => scrollToId(element.getAttribute("data-footnote")));
    });
}

/**
 * Works out where the badges of the annotations go: one badge per text element an annotation points at, as in
 * Edirom-Frontend's text view. The backend names each target `<annotation ID>__<element ID>`.
 * @param {Array<{id: string, uri: string, plist?: Array<{id: string}>, priority?: string, categories?: string,
 *   taxonomyClasses?: string}>} annotations - As getAnnotationsInText.xql returns them
 * @param {string} idPrefix - The prefix of the element IDs in the rendered text
 * @returns {Array<{targetId: string, badgeId: string, classes: string[], annotId: string, uri: string}>}
 *   `targetId` is the ID of the text element, `classes` the badge's classes (after `annotIcon`)
 */
export function annotationBadges(annotations, idPrefix) {
    const badges = [];
    for (const annotation of annotations ?? []) {
        const classes = [annotation.taxonomyClasses || annotation.categories, annotation.priority]
            .join(" ").split(/\s+/).filter(Boolean);
        for (const p of annotation.plist ?? []) {
            if (!p?.id?.startsWith(`${annotation.id}__`)) continue;
            badges.push({
                targetId: idPrefix + p.id.substring(annotation.id.length + 2),
                badgeId: idPrefix + p.id,
                classes,
                annotId: annotation.id,
                uri: annotation.uri
            });
        }
    }
    return badges;
}

/**
 * Adds the badges to the text, with Edirom-Frontend's markup, which the annotation stylesheet styles. Badges
 * whose element is not in the text are left out.
 * @param {ParentNode} root - The element holding the text
 * @param {ReturnType<typeof annotationBadges>} badges
 * @param {function(string): void} onOpen - Called with the annotation's URI when a badge is tapped
 * @returns {HTMLElement[]} The added badges (the `div.annotation` wrappers)
 */
export function placeAnnotationBadges(root, badges, onOpen) {
    const placed = [];
    for (const badge of badges) {
        const target = root.querySelector(`[id="${CSS.escape(badge.targetId)}"]`);
        if (!target) continue;
        const wrapper = document.createElement("div");
        wrapper.className = "annotation";
        const icon = document.createElement("div");
        icon.id = badge.badgeId;
        icon.classList.add("annotIcon", ...badge.classes);
        icon.setAttribute("data-edirom-annot-id", badge.annotId);
        icon.setAttribute("role", "button");
        icon.tabIndex = 0;
        wrapper.appendChild(icon);
        wrapper.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            onOpen(badge.uri);
        });
        icon.addEventListener("keydown", (event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            onOpen(badge.uri);
        });
        target.appendChild(wrapper);
        placed.push(wrapper);
    }
    return placed;
}
