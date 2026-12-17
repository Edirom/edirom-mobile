/**
 * Which view a view window opens with. Pure decisions, no browser dependencies (so it also runs in Node, see
 * ../../tests).
 *
 * The rule is the one Edirom-Frontend's Desktop uses (`Window.loadInternalId` weighs each view with
 * `getWeightForInternalLink`): the `#xml:id` of a link implies the viewer, e.g. a page or a measure is shown in
 * the facsimile view and an annotation in the annotation view. This is what lets a link such as
 * `source.xml#page1` open the same viewer on both UIs, without the link having to name a viewer.
 */

/**
 * The view an id of a given type is shown in, by the `internalIdType` that `getLinkTarget` reports (the local name
 * of the element the id belongs to). Types that are not listed here (and are not "unknown") are elements of a
 * text and belong to the text view.
 */
const VIEW_FOR_ID_TYPE = {
    measure: "sourceView",
    zone: "sourceView",
    surface: "sourceView",
    graphic: "sourceView",
    annot: "annotationView"
};

/** What `getLinkTarget` reports for an id that does not resolve to an element, or for a link without an id. */
const UNKNOWN_ID_TYPE = "unknown";

/**
 * The view that the type of an id implies, or null if it implies none.
 * @param {string|null|undefined} internalIdType - The `internalIdType` of the link target
 * @returns {string|null}
 */
export function viewForIdType(internalIdType) {
    if (!internalIdType || internalIdType === UNKNOWN_ID_TYPE) return null;
    return VIEW_FOR_ID_TYPE[internalIdType] ?? "textView";
}

/**
 * Gives each view of a document a `key` that is unique in the document. The type is not: a source with a
 * description has two XML views (the source and its description). The first view of a type has the type as its key.
 * @param {{type: string}[]} views - The views of the document
 * @returns {{type: string, key: string}[]} Copies of the views, with their `key`
 */
export function withViewKeys(views) {
    const counts = new Map();
    return views.map(view => {
        const count = (counts.get(view.type) ?? 0) + 1;
        counts.set(view.type, count);
        return { ...view, key: count === 1 ? view.type : `${view.type}:${count}` };
    });
}

/**
 * Chooses the view a view window opens with. In this order:
 * 1. the view that was asked for explicitly (e.g. when "Back" returns to a view window), if the document has it,
 *    whether Mobile can show it or not
 * 2. the view that the type of the link's id implies, if the document has it and Mobile can show it
 * 3. the first view Mobile can show that is marked as default (the backend can mark several; Desktop also takes
 *    the first one)
 * 4. the first view Mobile can show
 * 5. if Mobile can show none of the views: the first default view, else the first view
 *
 * A default view that Mobile cannot show (e.g. the Verovio view) must not win over a view it can.
 * @param {Object} options
 * @param {string|null} [options.requested=null] - The key of a view that is asked for explicitly
 * @param {string|null} [options.internalIdType=null] - The `internalIdType` of the link target
 * @param {{type: string, key: string, supported: boolean, defaultView?: boolean}[]} options.views - The views of the document
 * @returns {string|null} The key of the view, or null if the document has no views
 */
export function chooseInitialView({ requested = null, internalIdType = null, views }) {
    if (!Array.isArray(views) || views.length === 0) return null;

    if (requested && views.some(view => view.key === requested)) return requested;

    const supported = views.filter(view => view.supported);
    const implied = viewForIdType(internalIdType);
    const impliedView = supported.find(view => view.type === implied);
    if (impliedView) return impliedView.key;

    const candidates = supported.length > 0 ? supported : views;
    return (candidates.find(view => view.defaultView === true) ?? candidates[0]).key;
}

/**
 * The icons of the views of a link target, for the navigator: the icon of the view that the link opens with
 * (`chooseInitialView`) first, then the others in the order of the document. Views that share an icon share the entry.
 * @param {Object} options
 * @param {{type: string, defaultView?: boolean}[]|null} options.views - The views of the document
 * @param {string|null} [options.internalIdType=null] - The `internalIdType` of the link target
 * @param {{view: string, icon: string, supported: boolean}[]} options.viewTypes - The known view types (`appConfig.viewTypes`)
 * @returns {string[]} The icon names, empty if the document has no views
 */
export function viewIconsFor({ views, internalIdType = null, viewTypes }) {
    const typeOf = (view) => viewTypes.find(entry => entry.view === view.type);
    const described = withViewKeys(views ?? []).map(view => ({ ...view, supported: typeOf(view)?.supported ?? false }));
    const initialKey = chooseInitialView({ internalIdType, views: described });
    const initial = described.filter(view => view.key === initialKey);
    return [...new Set([...initial, ...described].map(view => typeOf(view)?.icon ?? "visibility"))];
}
