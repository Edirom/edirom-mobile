import { appConfig, appState, setAppState } from "./config.js";
import { switchPage, beginNavigation, isCurrentNavigation, allowNextUnload, closeCurrentPage } from "./pages.js";
import { isShareAvailable, shareDocumentLink } from "./connected-workspace.js";
import { isSentDocumentShown } from "./documentTransfer.js";
import { buildDesktopUrl } from "./uiSwitch.js";
import { getLinkTarget } from "./api.js";
import { getLangString } from "./languageController.js";
import { buildAnnotationView } from "./annotationView.js";
import { buildImageView, disposeImageViewers } from "./imageView.js";
import { buildTextView } from "./textView.js";
import { splitTargetIntoDocAndIds } from "./utils.js";
import { chooseInitialView, withViewKeys } from "./viewSelection.js";
import { showContentLoading, hideContentLoading, resetContentLoadingState } from "./loading.js";

/** @type {function|null} Update function for the currently active view (functions are kept out of appState, which must stay plain data) */
let currentViewUpdate = null;

/** @type {function|null} Writes a data array to the currently active view component */
let currentViewSetData = null;

/** @type {Object[]|null} The full dataset from the last update of the currently active view */
let currentViewMainData = null;

/** @type {Object[]|null} The filtered subset from the last update, or null if none */
let currentViewSubsetData = null;

/** @type {string|null} The current filter state: 'filtered', 'unfiltered', or null when no subset is present */
let currentViewFilterState = null;

/** @type {HTMLElement|null} The filter button for the currently active view */
let currentViewFilterButton = null;

/** @type {HTMLElement|null} The control bar widget (edirom-control-bar) for the currently active view */
let currentViewControlBarWidget = null;

/** @type {Object[]} The views of the currently open document, see `describeViews` */
let currentViewDocumentViews = [];

/** @type {string|null} The target (document URI, optional `#id` fragments) of the view window on screen, as it was opened or last updated */
let currentViewTarget = null;

/** @type {string|null} The key of the view on screen (e.g. `"sourceView"`, see `withViewKeys`) */
let currentViewKey = null;

/** @type {function|null} Reads the state of the view on screen, see `captureViewFrame` */
let currentViewCaptureState = null;

/** @type {function|null} Asks the view on screen which xml:id it shows, see `getCurrentDocumentLink` */
let currentViewGetCurrentInternalId = null;

/** @type {function|null} Asks the view on screen whether a Back has to leave it, see `viewLeavesOnBack` */
let currentViewLeaveOnBack = null;

/**
 * Resolves the view-specific URI for a given view from the views of the document.
 * Each view in getLinkTarget may carry its own `uri` (e.g. a text document URI that
 * differs from the main source document URI). If no match is found, the doc part of
 * the original target is used as a fallback. Fragment IDs from the original target
 * are always preserved.
 * @param {string} viewKey - The key of the view (e.g. `"textView"`)
 * @param {string} target - The original target URI (with optional `#id` fragments)
 * @param {Object[]} views - The views of the document, see `describeViews`
 * @returns {string} The view-specific target URI
 */
function resolveViewSpecificTarget(viewKey, target, views) {
    const { doc, ids } = splitTargetIntoDocAndIds(target);
    const viewEntry = views.find(v => v.key === viewKey);
    const viewUri = viewEntry?.uri ?? doc;
    return ids.length > 0 ? `${viewUri}#${ids.join('#')}` : viewUri;
}

/**
 * Fetches view metadata for the given target URI, determines the active view,
 * and switches the app to the views page. If no view is marked as default, the
 * first available view is used.
 * @param {string} target - The document URI to open (e.g. `xmldb:exist:///…#id`)
 * @param {Object} [config={}] - Additional link config (passed through to view components)
 * @param {Object} [options]
 * @param {"push"|"replace"|"restore"} [options.history="push"] - `"push"`: a new page that "Back" returns from.
 *   `"replace"`: takes the place of the page on screen (a document that went to another device, see
 *   `shareCurrentDocument`). `"restore"`: "Back" has returned to this view window (see `restoreViewFrame`).
 * @param {string|null} [options.activeView=null] - The key of the view to show; the default view if null or unavailable
 * @param {{viewState: *, filterState: string|null}|null} [options.restore=null] - What was captured of the view
 *   window when it was left (see `captureViewFrame`), to bring it back as it was
 * @param {number} [options.navigation] - The token of the navigation this belongs to (`beginNavigation`)
 * @returns {Promise<boolean>} `true` if the view window is shown, `false` if it could not be opened or a newer
 *   navigation took over
 */
export async function createViewWindow(target, config = {}, {
    history: historyMode = "push",
    activeView: requestedView = null,
    restore = null,
    navigation = beginNavigation()
} = {}) {
    resetContentLoadingState();
    const loadingToken = showContentLoading();
    try {
    let linkData = await getLinkTarget(target, appState.language, appState.edition.doc);

    // No data, or the user went somewhere else while it was loading (e.g. pressed Back)
    if (!linkData || !isCurrentNavigation(navigation)) return false;

    const views = describeViews(linkData.views ?? []);
    // The requested view, else the one the id of the target implies (like Desktop), else the default view; a view
    // Mobile cannot show only if there is no other. Null if the document has no views at all: the window is still
    // built, with a message.
    const activeView = chooseInitialView({
        requested: requestedView,
        internalIdType: linkData.internalIdType,
        views
    });
    // The view window is built once what is on screen has been captured (switchPage calls the function)
    return await switchPage("views", () => activeView === null
        ? buildEmptyViewsContainer(linkData, target)
        : buildViewsContainer(linkData, activeView, views, target, config, restore), {
        history: historyMode,
        navigation
    });
    } finally {
        hideContentLoading(loadingToken);
    }
}

/**
 * Captures the view window on screen for the navigation stack, so that "Back" can bring it back later. Called
 * when the user leaves the page (see `switchPage`), before anything of the next page is built.
 * @returns {{target: string, viewType: string, viewState: *, filterState: string|null}|null} Plain data: the
 *   window's target, the view type, what the view reports through its `captureState`, and the filter state.
 *   Null if there is no view window to capture.
 */
export function captureViewFrame() {
    if (!currentViewUpdate || !currentViewTarget) return null;

    // A view that cannot report its state must not keep the user from leaving: the window is still restored
    let viewState = null;
    try {
        viewState = currentViewCaptureState?.() ?? null;
    } catch (error) {
        console.warn("Could not capture the state of the view:", error);
    }
    return { target: currentViewTarget, viewType: currentViewKey, viewState, filterState: currentViewFilterState };
}

/**
 * Brings back a view window that was captured with `captureViewFrame`: the same target and view type, with the
 * view state as it was. Used when "Back" returns to a view window.
 * @param {{target: string, viewType: string, viewState: *, filterState: string|null}} frame
 * @param {Object} [options]
 * @param {number} [options.navigation] - The token of the navigation this belongs to (`beginNavigation`)
 * @returns {Promise<boolean>} `false` if the window could not be brought back
 */
export function restoreViewFrame(frame, { navigation } = {}) {
    if (!frame?.target) return Promise.resolve(false);
    return createViewWindow(frame.target, {}, {
        history: "restore",
        activeView: frame.viewType,
        restore: { viewState: frame.viewState, filterState: frame.filterState },
        navigation
    });
}

/**
 * A link to where the user is, for the "Switch to desktop mode": the document of the view window on screen, with
 * the xml:id of what the view shows (the page, the measure, the annotation). Desktop opens the link in the viewer
 * that the id implies. A view that has no id to report (see `getCurrentInternalId` in `buildView`) leaves the id
 * the window was opened with.
 * @returns {string|null} `doc.xml#id` (or `doc.xml`), or null if no view window is on screen
 */
export function getCurrentDocumentLink() {
    if (appState.page !== "views" || !currentViewTarget) return null;

    const { doc, ids } = splitTargetIntoDocAndIds(currentViewTarget);
    let id = null;
    try {
        id = currentViewGetCurrentInternalId?.() ?? null;
    } catch (error) {
        console.warn("Could not read the position of the view:", error);
    }
    id = id || ids[0] || null;
    return id ? `${doc}#${id}` : doc;
}

/**
 * Leaves Mobile for Edirom-Frontend's Desktop UI, at the document that is open (if one is). This is the "Switch to
 * desktop mode" of the main menu and of the views that Mobile cannot show.
 */
export function switchToDesktop() {
    // Deliberate exit: skip the "Leave site?" dialog for this navigation only
    allowNextUnload();
    window.location.href = buildDesktopUrl({ documentLink: getCurrentDocumentLink() });
}

/**
 * Hands the document on screen over to another device of the connected workspace session ("Send to another
 * device" in the view header). The connected workspace picks the device and tells the user what happens. Once the
 * other device has opened the document, it is closed here as "Back" would close it. If that device gave its own
 * document back in exchange, that one takes its place instead.
 * @returns {Promise<void>}
 */
export async function shareCurrentDocument() {
    const link = getCurrentDocumentLink();
    if (!link) return;

    const result = await shareDocumentLink(link);
    if (result?.status !== "sent") return;

    // The user may have gone elsewhere while the other device was opening it: then there is nothing to close
    const stillShown = isSentDocumentShown(link, { page: appState.page, currentLink: getCurrentDocumentLink() });
    if (result.returnLink) {
        await createViewWindow(result.returnLink, {}, { history: stillShown ? "replace" : "push" });
    } else if (stillShown) {
        await closeCurrentPage();
    }
}

/**
 * Builds a "Send to another device" button (the edirom-icon "share"). Without a connected workspace there is none.
 * @param {Object} [options]
 * @param {boolean} [options.withLabel=false] - Show the text next to the icon (else it is the tooltip and the
 *   accessible name only)
 * @returns {HTMLButtonElement|null}
 */
function buildShareButton({ withLabel = false } = {}) {
    if (!isShareAvailable()) return null;
    const label = getLangString("mobile.Views_sendToDevice", "Send to another device");
    const button = document.createElement("button");
    button.type = "button";
    const icon = document.createElement("edirom-icon");
    icon.setAttribute("name", "share");
    icon.setAttribute("aria-hidden", "true");
    button.appendChild(icon);
    if (withLabel) {
        button.appendChild(document.createTextNode(label));
    } else {
        button.classList.add("view-share-button");
        button.title = label;
        button.setAttribute("aria-label", label);
    }
    button.addEventListener("click", () => {
        shareCurrentDocument().catch((error) => console.error("Could not send the document:", error));
    });
    return button;
}

/**
 * Asks the view on screen whether a Back has to leave it right now, without the view's web components getting a
 * `back-request` first. A view says so through its `leaveOnBack` function (see `buildAnnotationView`); most
 * views have none, so their components handle the Back as before.
 * @param {{returnsToView: boolean}} context - `returnsToView`: "Back" leaves this view for another view
 *   window (it was opened from there), not for the navigator
 * @returns {boolean}
 */
export function viewLeavesOnBack(context) {
    if (!currentViewLeaveOnBack) return false;
    try {
        return currentViewLeaveOnBack(context) === true;
    } catch (error) {
        console.warn("The view could not tell whether Back leaves it:", error);
        return false;
    }
}

/**
 * Assembles the views page container with a view header (view selector + title),
 * an empty view content slot, and an empty control bar slot. Immediately calls
 * `switchView` to populate both slots with the initial active view.
 * @param {Object} linkData - Link target data (used for title and view list)
 * @param {string} activeView - The key of the view to display initially
 * @param {Object[]} views - The views of the document (at least one), see `describeViews`
 * @param {string} target - The document URI for the displayed content
 * @param {Object} [config={}] - Additional link config passed to view components
 * @param {{viewState: *, filterState: string|null}|null} [restore=null] - What was captured of this window when it
 *   was left, to bring the initial view back as it was (see `captureViewFrame`)
 * @returns {HTMLElement} The views container element
 */
function buildViewsContainer(linkData, activeView, views, target, config = {}, restore = null) {
    let viewsContainer = document.createElement("div");
    viewsContainer.id = "views-container";

    viewsContainer.appendChild(buildViewHeader(linkData, views, activeView));

    viewsContainer.addEventListener("switch-view-request", (event) => {
        // The target of the window may have changed since it was built (see `updateCurrentView`)
        switchView(viewsContainer, event.detail.newView, currentViewTarget ?? target, config, views);
    });

    const viewContent = document.createElement("div");
    viewContent.id = "view-content";
    viewsContainer.appendChild(viewContent);

    const controlBarWrapper = document.createElement("div");
    controlBarWrapper.id = "view-control-bar-wrapper";
    viewsContainer.appendChild(controlBarWrapper);

    switchView(viewsContainer, activeView, target, config, views, restore);

    return viewsContainer;
}

/**
 * Assembles the views page for a document for which the backend reports no view at all: the
 * same container and header as a view window, without the view selector, and a message instead of a view. The
 * window takes part in "Back" and in "Switch to desktop mode" like any other: it is captured by its target
 * alone.
 * @param {Object} linkData - Link target data (used for the title)
 * @param {string} target - The document URI of the window
 * @returns {HTMLElement} The views container element
 */
function buildEmptyViewsContainer(linkData, target) {
    const viewsContainer = document.createElement("div");
    viewsContainer.id = "views-container";
    viewsContainer.appendChild(buildViewHeader(linkData, [], null));

    const viewContent = document.createElement("div");
    viewContent.id = "view-content";
    const message = document.createElement("p");
    message.classList.add("no-view-message");
    message.textContent = getLangString("mobile.Views_noViewAvailable", "No view available for this document yet");
    viewContent.appendChild(message);
    viewsContainer.appendChild(viewContent);

    const controlBarWrapper = document.createElement("div");
    controlBarWrapper.id = "view-control-bar-wrapper";
    viewsContainer.appendChild(controlBarWrapper);

    // The state of the view before must not stay: it would be captured as this window's, and its data written in
    currentViewDocumentViews = [];
    currentViewUpdate = async () => ({ mainData: null, subsetData: null });
    currentViewSetData = () => { };
    currentViewMainData = null;
    currentViewSubsetData = null;
    currentViewFilterState = null;
    currentViewFilterButton = null;
    currentViewControlBarWidget = null;
    currentViewTarget = target;
    currentViewKey = null;
    currentViewCaptureState = null;
    currentViewGetCurrentInternalId = null;
    currentViewLeaveOnBack = null;
    setAppState({ viewWindow: { view: null, target, viewSpecificTarget: target } });

    return viewsContainer;
}

/**
 * Builds what is shown for a view that Mobile cannot show (e.g. the XML or the Verovio view): a note, and below it
 * the same "Switch to desktop mode" as in the main menu. It has no data and no control bar, but otherwise the form
 * of the other views (see `buildView`), so that switching views and "Back" treat it like them.
 * @returns {{ content: HTMLElement, controlBar: HTMLElement, controlBarWidget: HTMLElement, update: function, setData: function }}
 */
function buildUnsupportedView() {
    const content = document.createElement("div");
    content.id = "view-content";

    const notice = document.createElement("div");
    notice.classList.add("unsupported-view-notice");

    const message = document.createElement("p");
    message.textContent = getLangString("mobile.Views_viewNotAvailable", "This view is not available in mobile mode yet");
    notice.appendChild(message);

    const button = document.createElement("button");
    button.type = "button";
    const icon = document.createElement("edirom-icon");
    icon.setAttribute("name", "devices");
    icon.setAttribute("aria-hidden", "true");
    button.appendChild(icon);
    button.appendChild(document.createTextNode(getLangString("mobile.Header_switchToDesktop", "Switch to desktop mode")));
    button.addEventListener("click", switchToDesktop);
    notice.appendChild(button);

    // The other way to see the document: on another device of the connected workspace session
    const shareButton = buildShareButton({ withLabel: true });
    if (shareButton) notice.appendChild(shareButton);

    content.appendChild(notice);
    return {
        content,
        // Without the id of a control bar, so that no height is reserved for one (see layout.js)
        controlBar: document.createElement("div"),
        controlBarWidget: document.createElement("div"),
        update: async () => ({ mainData: null, subsetData: null }),
        setData: () => { }
    };
}

/**
 * Dispatches to the appropriate view-type-specific builder. Each builder
 * constructs the view web component, its control bar, wires up their
 * bidirectional event listeners, and returns an update function for fetching
 * new data and a setData function for writing data to the component.
 *
 * A view can also take part in "Back" navigation (all three are optional; a view without them is brought
 * back by its target alone):
 * - `captureState()` returns the state of the view as plain, structured-cloneable data (or null), read when
 *   the user leaves the page.
 * - `restoreState(state)` is called once, right after the view is built and before its data is fetched, with
 *   what `captureState` returned. The view applies it together with its first `setData`.
 * - `leaveOnBack({ returnsToView })` returns true if a Back has to leave the view straight away, so that the
 *   web components of the view are not sent the `back-request` first. Most views leave this to their components.
 *
 * A view can also say where it is, for the "Switch to desktop mode" (optional; a view without it keeps the id of
 * the target it was opened with):
 * - `getCurrentInternalId()` returns the xml:id of what the view shows right now (the counterpart of an id in the
 *   target, which the view shows when it is opened), or null if it shows nothing that has an id.
 * @param {string} viewType - The view type to build (e.g. `"annotationView"`)
 * @param {string} target - The document URI (with optional `#id` fragment)
 * @param {Object} [config={}] - Additional link config passed to the view component
 * @returns {{ content: HTMLElement, controlBar: HTMLElement, controlBarWidget: HTMLElement, update: function, setData: function, captureState?: function, restoreState?: function, leaveOnBack?: function, getCurrentInternalId?: function }} The view content, control bar wrapper, control bar widget, data-fetch function, data-write function and the optional "Back" and position hooks
 */
function buildView(viewType, target, config = {}) {
    switch (viewType) {
        case "annotationView":
            return buildAnnotationView(target, config);
        case "sourceView":
            return buildImageView(target, config);
        case "textView":
            return buildTextView(target, config);
        default:
            console.warn(`Unknown view type: ${viewType}`);
            return {
                content: Object.assign(document.createElement("div"), { id: "view-content" }),
                controlBar: Object.assign(document.createElement("div"), { id: "view-control-bar-container" }),
                controlBarWidget: document.createElement("edirom-control-bar"),
                update: async () => ({ mainData: null, subsetData: null }),
                setData: () => { }
            };
    }
}

/**
 * Builds the view header element containing the view type (a dropdown if there are several) and a title.
 * @param {Object} linkData - Link target data, used for the title
 * @param {Object[]} views - The views to show as options in the selector
 * @param {string|null} activeView - The key of the currently active view
 * @returns {HTMLElement} The view header container element
 */
function buildViewHeader(linkData, views, activeView) {
    const viewHeaderContainer = document.createElement("div");
    viewHeaderContainer.id = "view-header-container";

    const viewHeader = document.createElement("div");
    viewHeader.id = appConfig.viewHeaderId;

    // Without a view there is nothing to select: only the title is shown
    if (views.length > 0) viewHeader.appendChild(buildViewSelector(views, activeView, viewHeaderContainer));

    const titleEl = document.createElement("div");
    titleEl.classList.add("view-title");
    titleEl.textContent = linkData.title || "";
    viewHeader.appendChild(titleEl);

    const shareButton = buildShareButton();
    if (shareButton) viewHeader.appendChild(shareButton);

    viewHeaderContainer.appendChild(viewHeader);
    return viewHeaderContainer;
}

/**
 * Builds the view selector: the icon and name of the view on screen. With several views the name is a dropdown,
 * and choosing another view dispatches a `switch-view-request` from the header; a single view is plain text.
 * @param {Object[]} views - The views to show as options (at least one), see `describeViews`
 * @param {string} activeView - The key of the currently active view
 * @param {HTMLElement} viewHeaderContainer - The header that dispatches the request
 * @returns {HTMLElement} The selector container element
 */
function buildViewSelector(views, activeView, viewHeaderContainer) {
    const selectContainer = document.createElement("div");
    selectContainer.classList.add("view-select-container");

    const viewIcon = document.createElement("edirom-icon");
    const activeViewConfig = views.find(v => v.key === activeView);
    viewIcon.setAttribute("name", activeViewConfig?.icon || "visibility");
    viewIcon.setAttribute("size", "1.3em");
    selectContainer.appendChild(viewIcon);

    if (views.length === 1) {
        const viewLabel = document.createElement("span");
        viewLabel.classList.add("view-label");
        viewLabel.textContent = views[0].label;
        selectContainer.appendChild(viewLabel);
        return selectContainer;
    }

    selectContainer.classList.add("has-dropdown");
    const viewSelect = document.createElement("select");
    viewSelect.setAttribute("aria-label", getLangString("view.window.TopBar_View", "View"));

    views.forEach(view => {
        const option = document.createElement("option");
        option.value = view.key;
        option.textContent = view.label;
        option.selected = (view.key === activeView);
        viewSelect.appendChild(option);
    });

    viewSelect.addEventListener("change", (event) => {
        const selectedView = event.target.value;
        if (selectedView !== activeView) {
            activeView = selectedView;
            const selectedViewConfig = views.find(v => v.key === selectedView);
            viewIcon.setAttribute("name", selectedViewConfig?.icon || "visibility");
            viewHeaderContainer.dispatchEvent(new CustomEvent("switch-view-request", {
                detail: { newView: selectedView },
                bubbles: true
            }));
        }
    });

    selectContainer.appendChild(viewSelect);
    return selectContainer;
}

/**
 * Applies main and subset data to the currently active view, updating filter
 * button visibility and pushing the effective dataset to the view component.
 * Called after both initial data loads and subsequent updates.
 * @param {Object[]|null} mainData - The full dataset fetched for the active target
 * @param {Object[]|null} subsetData - The filtered subset, or null if none
 * @param {boolean} [isNavigationUpdate=false] - True when called from a view update
 *   triggered by navigation (e.g. concordance connection switch), as opposed to a
 *   filter-state toggle. Views may use this to decide whether to derive their internal
 *   display mode from the new data rather than preserving the current mode.
 * @param {boolean} [defaultFiltered=true] - Whether filtered mode should be active
 *   by default when a subset exists. Targets with a single ID still expose the
 *   subset/filter button for the user to activate manually, but start unfiltered.
 */
function applyViewData(mainData, subsetData, isNavigationUpdate = false, defaultFiltered = true) {
    if (mainData === null) return;
    currentViewMainData = mainData;
    currentViewSubsetData = subsetData;
    if (subsetData !== null) {
        currentViewFilterState = defaultFiltered ? 'filtered' : 'unfiltered';
        currentViewFilterButton.setAttribute("current-state", currentViewFilterState);
        currentViewFilterButton.classList.remove("hidden");
        currentViewControlBarWidget?.classList.toggle("filtered-state", defaultFiltered);
        currentViewSetData(defaultFiltered ? subsetData : mainData, { isNavigationUpdate });
    } else {
        currentViewFilterState = null;
        currentViewFilterButton.classList.add("hidden");
        currentViewControlBarWidget?.classList.remove("filtered-state");
        currentViewSetData(mainData, { isNavigationUpdate });
    }
}

/**
 * Applies a new filter state to the currently active view: switches between
 * main data and subset data and updates the filter button accordingly.
 * @param {string} newFilterState - Either `'filtered'` or `'unfiltered'`
 */
function applyCurrentViewFilterState(newFilterState) {
    currentViewFilterState = newFilterState;
    const effectiveData = newFilterState === 'filtered' ? currentViewSubsetData : currentViewMainData;
    currentViewSetData(effectiveData);
    currentViewFilterButton.setAttribute("current-state", newFilterState);
    currentViewControlBarWidget?.classList.toggle("filtered-state", newFilterState === 'filtered');
}

/**
 * Replaces the view content and control bar inside `viewsContainer` with
 * newly built elements for `newView`, stores the update function, and
 * triggers an initial data load.
 * @param {HTMLElement} viewsContainer - The views page container element
 * @param {string} newView - The key of the view to switch to (e.g. `"annotationView"`)
 * @param {string} target - The document URI for the new view
 * @param {Object} [config={}] - Additional link config passed to view components
 * @param {Object[]} views - The views of the document, see `describeViews`
 * @param {{viewState: *, filterState: string|null}|null} [restore=null] - What was captured when the window was
 *   left: the view gets its `viewState` (see `restoreState` of the view builders) and the filter state is
 *   applied with the first data
 */
async function switchView(viewsContainer, newView, target, config, views, restore = null) {
    currentViewDocumentViews = views;
    const viewSpecificTarget = resolveViewSpecificTarget(newView, target, views);
    const viewEntry = views.find(v => v.key === newView);
    const view = viewEntry.supported
        ? buildView(viewEntry.type, viewSpecificTarget, config)
        : buildUnsupportedView();

    const filterButton = document.createElement("edirom-button-widget");
    filterButton.id = "view-filter-button";
    filterButton.setAttribute("states-data", JSON.stringify([
        { name: "filtered", iconName: "filter_alt" },
        { name: "unfiltered", iconName: "filter_alt_off" },
    ]));
    filterButton.classList.add("hidden");
    filterButton.addEventListener("button-state-requested", (event) => {
        applyCurrentViewFilterState(event.detail.requestedState);
    });
    view.controlBarWidget.appendChild(filterButton);
    currentViewControlBarWidget = view.controlBarWidget;
    currentViewControlBarWidget.classList.remove("filtered-state");

    const previousContent = viewsContainer.querySelector("#view-content");
    disposeImageViewers(previousContent);
    previousContent.replaceWith(view.content);

    const controlBarSlot = viewsContainer.querySelector("#view-control-bar-wrapper");
    controlBarSlot.innerHTML = "";
    controlBarSlot.appendChild(view.controlBar);

    setAppState({ viewWindow: { ...appState.viewWindow, view: newView } });
    currentViewUpdate = view.update;
    currentViewSetData = view.setData;
    currentViewFilterButton = filterButton;
    currentViewMainData = null;
    currentViewSubsetData = null;
    currentViewFilterState = null;
    currentViewTarget = target;
    currentViewKey = newView;
    currentViewCaptureState = view.captureState ?? null;
    currentViewGetCurrentInternalId = view.getCurrentInternalId ?? null;
    currentViewLeaveOnBack = view.leaveOnBack ?? null;

    // The view applies this together with its first data (it may not have any yet)
    if (restore?.viewState != null && view.restoreState) {
        try {
            view.restoreState(restore.viewState);
        } catch (error) {
            console.warn("Could not restore the state of the view:", error);
        }
    }

    const loadingToken = showContentLoading();
    let mainData, subsetData;
    try {
        ({ mainData, subsetData } = await view.update(viewSpecificTarget, viewsContainer));
    } finally {
        hideContentLoading(loadingToken);
    }
    // Another view took over while this one was loading (the user went Back, or chose another view type):
    // its data must not be written into the view that is current now.
    if (currentViewSetData !== view.setData) return;

    const { ids } = splitTargetIntoDocAndIds(viewSpecificTarget);
    // A window that comes back from "Back" keeps the filter state it was left in
    const restoredFilter = restore?.filterState === "filtered" ? true : restore?.filterState === "unfiltered" ? false : null;
    applyViewData(mainData, subsetData, true, restoredFilter ?? ids.length > 1);
    setAppState({ viewWindow: { ...appState.viewWindow, target, viewSpecificTarget } });
}

/** Counts the calls of `updateCurrentView`, so that the data of a superseded update is dropped. */
let viewUpdateCount = 0;

/**
 * Updates the currently displayed view with new target data using the stored
 * update function. Also writes the new target to `appState.viewWindow.target`.
 *
 * The data is only written if the view is still the one the update was started for, and no newer update has
 * been started since: the user may have chosen another view type (or left the window) while it was loading.
 * The window shows the new target from the start, so a view type chosen meanwhile is built for it.
 * @param {string} target - The document URI (with optional `#id` fragment) to load
 * @param {HTMLElement} viewContentDiv - The container element holding the active view component
 * @param {Object} [config={}] - Additional link config (currently unused)
 */
export async function updateCurrentView(target, viewContentDiv, config = {}) {
    if (!currentViewUpdate) {
        console.warn(`No update function defined for view type: ${appState.viewWindow.view}`);
        return;
    }

    const update = currentViewUpdate;
    const setData = currentViewSetData;
    const updateId = ++viewUpdateCount;
    const viewSpecificTarget = resolveViewSpecificTarget(appState.viewWindow.view, target, currentViewDocumentViews);
    currentViewTarget = target;

    resetContentLoadingState();
    const loadingToken = showContentLoading();
    let mainData, subsetData;
    try {
        ({ mainData, subsetData } = await update(viewSpecificTarget, viewContentDiv));
    } finally {
        hideContentLoading(loadingToken);
    }
    // Another view took over (another view type, another window) or a newer update was started meanwhile
    if (currentViewSetData !== setData || updateId !== viewUpdateCount) return;

    const { ids } = splitTargetIntoDocAndIds(viewSpecificTarget);
    applyViewData(mainData, subsetData, true, ids.length > 1);
    setAppState({ viewWindow: { ...appState.viewWindow, target, viewSpecificTarget } });
}

/**
 * Clears the subset from the currently active view, falling back to main data.
 * Hides the filter button. Only acts when a view is currently displayed.
 */
export function removeCurrentViewSubset() {
    if (appState.page !== "views" || !currentViewSetData) return;
    currentViewSubsetData = null;
    currentViewFilterState = null;
    currentViewFilterButton?.classList.add("hidden");
    currentViewControlBarWidget?.classList.remove("filtered-state");
    currentViewSetData(currentViewMainData);
}


/**
 * Describes the views of a document for the view window: every view the backend reports, with a unique `key`, its
 * icon, its label in the current language (a label of the backend comes first) and whether Mobile can show it.
 * A type that is not in `appConfig.viewTypes` is listed as one that Mobile cannot show.
 * @param {Object[]} views - The view objects from the link target data
 * @returns {Object[]} The views with `key`, `label`, `icon` and `supported`
 */
function describeViews(views) {
    return withViewKeys(views).map(view => {
        const viewType = appConfig.viewTypes.find(entry => entry.view === view.type);
        return {
            ...view,
            label: view.label || (viewType ? getLangString(viewType.labelKey, viewType.label) : view.type),
            icon: viewType?.icon ?? "visibility",
            supported: viewType?.supported ?? false
        };
    });
}
