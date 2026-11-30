/**
 * Annotation badge symbols. Edirom-Frontend derives the glyph of an annotation category from the annotation CSS
 * that is loaded in the document (resources/js/annotation-symbols.js, a plain script exposing
 * `EdiromOnline.getAnnotationSymbol`), and the image viewer draws it as an inline SVG centred on its ink. This
 * module gives Mobile the same: it makes sure that CSS (and with it the glyph fonts) is loaded in the Mobile
 * page, and wraps the Frontend helper.
 */

// How long the glyph fonts may take before the badges are drawn anyway.
const FONTS_TIMEOUT_MS = 3000;

// Settled once the stylesheets given to ensureAnnotationStylesheets are loaded (or have failed to load).
let stylesheetsReady = Promise.resolve();

/**
 * Loads stylesheets into the page, unless a link for the same href is already there. The edirom-image-viewer
 * clones its overlay stylesheets into its shadow root, where neither `getComputedStyle` of a probe in the page
 * nor `@font-face` (which shadow roots ignore) can see them. A failing stylesheet does not block anything.
 * @param {string[]} hrefs - Absolute URLs
 */
export function ensureAnnotationStylesheets(hrefs) {
    const pending = [];
    for (const href of hrefs) {
        const existing = [...document.head.querySelectorAll('link[rel="stylesheet"]')].find(link => link.href === href);
        if (existing) continue;
        pending.push(new Promise(resolve => {
            const link = document.createElement("link");
            link.rel = "stylesheet";
            link.href = href;
            link.addEventListener("load", resolve, { once: true });
            link.addEventListener("error", resolve, { once: true });
            document.head.appendChild(link);
        }));
    }
    if (pending.length) stylesheetsReady = Promise.all([stylesheetsReady, ...pending]);
}

/** @returns {string} the class list of a badge for the category tokens, as the Frontend measures it */
function badgeClasses(categories) {
    return `annotIcon ${categories || ""}`;
}

/**
 * Resolves once the glyph fonts of the given category lists are loaded, so that the symbols are measured on the
 * real glyphs. Always resolves, after at most a few seconds.
 * @param {string[]} categoryLists - The `categories` strings of the annotations
 * @returns {Promise<void>}
 */
export async function whenAnnotationSymbolsReady(categoryLists) {
    const frontend = window.EdiromOnline;
    if (!frontend?.getAnnotationSymbol) return;
    const classStrings = [...new Set(categoryLists.map(badgeClasses))];
    const ready = stylesheetsReady.then(() => frontend.whenAnnotationFontsLoaded?.(classStrings));
    await Promise.race([ready, new Promise(resolve => setTimeout(resolve, FONTS_TIMEOUT_MS))]);
}

/**
 * The symbol of a badge with the given categories, as `zone.symbol` of the image viewer takes it.
 * @param {string} categories - The annotation's category tokens, space separated
 * @returns {object|undefined} undefined when the category has no glyph, or the Frontend helper is not loaded
 */
export function getAnnotationSymbol(categories) {
    return window.EdiromOnline?.getAnnotationSymbol?.(badgeClasses(categories)) || undefined;
}
