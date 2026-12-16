import { appState } from "./config.js";
import { getDocumentHtml, getAnnotationsInText, getChapters } from "./api.js";
import { splitTargetIntoDocAndIds } from "./utils.js";
import { loadLinks, parseTargets } from "./linkController.js";
import { getLangString } from "./languageController.js";
import { ensureAnnotationStylesheets, getAnnotationStylesheetUrl, getEditionStylesheetUrl } from "./annotationSymbols.js";
import { readSessionOverlays, writeSessionOverlays } from "./overlayPreferences.js";
import { interceptLoadLinks, wireFootnotes, annotationBadges, placeAnnotationBadges } from "./textContent.js";

// The prefix of the element IDs in the rendered text (the backend's idPrefix parameter)
const ID_PREFIX = "textView_";

/**
 * Builds the text view: a TEI text, rendered as HTML by the backend, shown like Edirom-Frontend shows it. The HTML
 * goes into the light DOM of an `<edirom-dom class="textViewContent">`, so the page's stylesheets style it: the
 * text styles shared with Edirom-Frontend (`../resources/css/text-view.css`), Mobile's adjustments
 * (`text-view-mobile.css`), the annotation badges' stylesheet and the edition's own CSS.
 *
 * The control bar offers the chapters of the text ("Go to") and the annotation badges, as Edirom-Frontend does.
 * @param {string} target - The document URI (with optional `#id` fragment)
 * @param {Object} [config={}] - Additional link config (currently unused)
 * @returns {{ content: HTMLElement, controlBar: HTMLElement, controlBarWidget: HTMLElement, update: function,
 *   setData: function, captureState: function, restoreState: function }}
 */
export function buildTextView(target, config = {}) {
    const textElement = document.createElement("edirom-dom");
    textElement.classList.add("textViewContent");

    // The text scrolls inside this wrapper (#view-content itself does not scroll)
    const scroller = document.createElement("div");
    scroller.className = "text-view-scroller";
    scroller.appendChild(textElement);

    const content = document.createElement("div");
    content.id = "view-content";
    content.appendChild(scroller);

    // The text's annotation badges are styled by the Frontend's annotation stylesheet and maybe the edition's CSS,
    // which may style the text too: Edirom-Frontend has both in its page.
    ensureAnnotationStylesheets([getAnnotationStylesheetUrl(), getEditionStylesheetUrl()].filter(Boolean));

    // --- Data of the current document ---
    let _currentDocUrl = null;
    let _cachedHtml = null;
    let _annotations = [];
    let _chapters = [];
    // The HTML that is in the text element now, and the badges added to it (null until they are first shown)
    let _renderedHtml = null;
    let _badgeElements = null;
    // The fragment ID to scroll to with the next setData call
    let _scrollToId = null;
    // Scroll position to bring back with the next setData call (see restoreState), or null
    let _pendingScrollTop = null;

    // --- Control bar: [ spacer ] [ chapter select ] [ annotation toggle ] ---
    const controlBar = document.createElement("edirom-control-bar");
    controlBar.classList.add("web-component");
    controlBar.setAttribute("layout-mode", "mobile");
    controlBar.setAttribute("gap", "10px");

    const spacer = document.createElement("edirom-spacer-widget");
    controlBar.appendChild(spacer);

    const chapterSelect = document.createElement("edirom-select-widget");
    chapterSelect.id = "text-chapter-select";
    chapterSelect.classList.add("display-none");
    const gotoLabel = getLangString("view.window.text.TextView_gotoMenu", "Go to");
    chapterSelect.setAttribute("label", gotoLabel);
    chapterSelect.setAttribute("accessible-label", gotoLabel);
    chapterSelect.addEventListener("select-value-requested", (event) => {
        const chapterId = event.detail.requestedValue;
        if (!chapterId) return;
        chapterSelect.setAttribute("value", chapterId);
        scrollToId(chapterId);
    });
    controlBar.appendChild(chapterSelect);

    const annotationToggle = document.createElement("edirom-button-widget");
    annotationToggle.id = "text-annotation-toggle-button";
    annotationToggle.classList.add("display-none");
    annotationToggle.setAttribute("states-data", JSON.stringify([
        { name: "off", iconName: "eo_toggle_annotations" },
        { name: "on", iconName: "eo_toggle_annotations" }
    ]));
    annotationToggle.setAttribute("current-state", readSessionOverlays().annotations ? "on" : "off");
    annotationToggle.title = getLangString("view.window.text.TextView_showAnnotations", "Show/hide annotations");
    annotationToggle.addEventListener("button-state-requested", (event) => {
        event.stopPropagation();
        const requestedState = event.detail.requestedState;
        annotationToggle.setAttribute("current-state", requestedState);
        writeSessionOverlays({ annotations: requestedState === "on" });
        applyAnnotations();
    });
    controlBar.appendChild(annotationToggle);

    const controlBarContainer = document.createElement("div");
    controlBarContainer.id = "view-control-bar-container";
    controlBarContainer.appendChild(controlBar);

    // --- Text ---

    // A link in the text: the plist already encodes the URI and the config block of its loadLink call
    function onLoadLink(plist) {
        const parsed = parseTargets(plist);
        const linkConfig = parsed[0]?.config ?? {};

        // Map Edirom Online config keys to a Mobile behaviour.
        // config.behaviour takes precedence if present (forwarded as-is via additionalConfig).
        // useExisting:false means the caller explicitly wants a new view window.
        // All other cases default to updating in-place or opening a new window.
        let defaultBehaviour;
        if (linkConfig.behaviour) {
            defaultBehaviour = linkConfig.behaviour;
        } else if (linkConfig.useExisting === false) {
            defaultBehaviour = "createViewWindow";
        } else {
            defaultBehaviour = "updateViewOrCreateViewWindow";
        }
        loadLinks(plist, { behaviour: defaultBehaviour });
    }

    /** Scrolls the text so that the element with the (unprefixed) ID is at the top. */
    function scrollToId(id) {
        const element = textElement.querySelector(`[id="${CSS.escape(ID_PREFIX + id)}"]`);
        if (!element) return;
        // Measured against the scroller, not scrollIntoView, which would also scroll the page's other containers
        const offset = element.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
        scroller.scrollTop += offset;
    }

    /** Shows the chapters of the current document in the select, which stays hidden for a text without any. */
    function renderChapters() {
        chapterSelect.setAttribute("options-data", JSON.stringify(_chapters.map(c => ({ value: c.id, label: c.name || c.id }))));
        chapterSelect.removeAttribute("value");
        chapterSelect.classList.toggle("display-none", _chapters.length === 0);
    }

    /** Shows or hides the annotation badges, as the toggle says. The badges are added when they are first shown. */
    function applyAnnotations() {
        const visible = annotationToggle.getAttribute("current-state") === "on";
        if (visible && _badgeElements === null) {
            const openAnnotation = (uri) => loadLinks(uri, { behaviour: "updateViewOrCreateViewWindow" });
            _badgeElements = placeAnnotationBadges(textElement, annotationBadges(_annotations, ID_PREFIX), openAnnotation);
        }
        _badgeElements?.forEach(badge => { badge.hidden = !visible; });
    }

    function render(html) {
        textElement.innerHTML = html;
        _renderedHtml = html;
        // Right after the HTML is in: its inline loadLink calls would fail in this page
        interceptLoadLinks(textElement, onLoadLink);
        wireFootnotes(textElement, scrollToId);
        _badgeElements = null;
        annotationToggle.classList.toggle("display-none", annotationBadges(_annotations, ID_PREFIX).length === 0);
        renderChapters();
        applyAnnotations();
        scroller.scrollTop = 0;
    }

    function setData(htmlString) {
        if (htmlString === null) return;
        // A text that is brought back by "Back" returns to where it was left, not to the anchor it was opened at
        const scrollTop = _pendingScrollTop;
        _pendingScrollTop = null;
        // The same text again (another anchor in it was opened): keep it, only scroll
        if (htmlString !== _renderedHtml) render(htmlString);
        if (scrollTop !== null) {
            // Set again after layout, in case the text was still growing
            scroller.scrollTop = scrollTop;
            requestAnimationFrame(() => { scroller.scrollTop = scrollTop; });
        } else if (_scrollToId) {
            const id = _scrollToId;
            requestAnimationFrame(() => scrollToId(id));
        }
    }

    async function update(target) {
        const { doc, ids } = splitTargetIntoDocAndIds(target);
        _scrollToId = ids.length > 0 ? ids[0] : null;

        if (doc === _currentDocUrl && _cachedHtml !== null) {
            return { mainData: _cachedHtml, subsetData: null };
        }

        const [htmlData, annotations, chapters] = await Promise.all([
            getDocumentHtml(doc, ID_PREFIX),
            getAnnotationsInText(doc, appState.edition.doc),
            getChapters(doc)
        ]);
        if (!htmlData) return { mainData: null, subsetData: null };

        _currentDocUrl = doc;
        _cachedHtml = htmlData;
        _annotations = Array.isArray(annotations) ? annotations : [];
        _chapters = Array.isArray(chapters) ? chapters.filter(c => c?.id) : [];
        return { mainData: htmlData, subsetData: null };
    }

    return {
        content,
        controlBar: controlBarContainer,
        controlBarWidget: controlBar,
        update,
        setData,

        // --- "Back" navigation (see buildView in views.js) ---

        /** How far the text is scrolled. */
        captureState() {
            return { scrollTop: scroller.scrollTop };
        },

        restoreState(state) {
            const scrollTop = Number(state?.scrollTop);
            _pendingScrollTop = Number.isFinite(scrollTop) && scrollTop >= 0 ? scrollTop : null;
        }
    };
}
