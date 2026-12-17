/**
 * The languages Mobile can show: the backend has a `data/locale/edirom-lang-xx.xml` for each, and Edirom-Frontend
 * loads the same two (Application.js).
 */
export const SUPPORTED_LANGUAGES = ["de", "en"];
/**
 * The language until the preferences are loaded. Edirom-Frontend's `getLanguage()` also returns "en" before its
 * preferences are available.
 */
const DEFAULT_LANGUAGE = "en";
/**
 * The view types a document can have (see the backend's `linktarget.xqm`). All of them are listed for a document;
 * only the `supported` ones can be shown by Mobile, the others show a note with a switch to the desktop view.
 *
 * `labelKey` is the backend language key of the label, `label` the fallback for a language file without it (the
 * English text of the key), or the label itself if there is no key. The label is resolved when the views are
 * listed, so that it follows the language.
 */
const VIEW_TYPES = [
    { view: "annotationView", supported: true, labelKey: "controller.window.Window_annotationView", label: "Annotations", icon: "list" },
    { view: "sourceView", supported: true, labelKey: "controller.window.Window_sourceView", label: "Facsimile", icon: "image" },
    { view: "textView", supported: true, labelKey: "controller.window.Window_textView", label: "Text", icon: "text_fields" },
    { view: "facsimileView", supported: false, labelKey: "controller.window.Window_sourceView", label: "Facsimile", icon: "image" },
    { view: "textFacsimileSplitView", supported: false, labelKey: "controller.window.Window_textFacsimileSplitView", label: "Text-Facsimile", icon: "vertical_split" },
    { view: "verovioView", supported: false, labelKey: "controller.window.Window_verovioView", label: "Rendering", icon: "music_note" },
    { view: "audioView", supported: false, labelKey: "controller.window.Window_audioView", label: "Audio", icon: "headphones" },
    { view: "x3dView", supported: false, label: "3D Viewer", icon: "3d" },
    { view: "xmlView", supported: false, labelKey: "controller.window.Window_xmlView", label: "XML-View", icon: "code" },
    { view: "iFrameView", supported: false, labelKey: "controller.window.Window_iFrameView", label: "HTML-View", icon: "web" },
    { view: "headerView", supported: false, labelKey: "controller.window.Window_headerView", label: "Metadata", icon: "description" }
];
const DEFAULT_VIEW_HEADER_ID = "view-header";

export const appConfig = {
    backendUrl: "",
    wsUrl: "",
    viewHeaderId: DEFAULT_VIEW_HEADER_ID,
    viewTypes: [...VIEW_TYPES]
};

/**
 * Fetches Frontend's config.json (the same file Desktop's ConfigController
 * reads) and populates `appConfig.backendUrl`/`appConfig.wsUrl`. Must be
 * awaited before anything that reads those two fields — see `initApp()` in
 * main.js. `backendUrl` is used exactly like Desktop uses it: the full base
 * URL (including path), with relative paths appended directly on top — see
 * api.js.
 * @returns {Promise<void>}
 */
export async function loadAppConfig() {
    try {
        const response = await fetch("../config.json");
        if (!response.ok) throw new Error(`Status: ${response.status}`);
        const config = await response.json();
        appConfig.backendUrl = config.backendURL ?? "";
        appConfig.wsUrl = config.wsURL ?? "";
    } catch (e) {
        console.warn("Failed to load ../config.json:", e);
    }
}

/**
 * The state of the navigator, which shows tabs like the Navigator of Edirom-Frontend.
 * @returns {{config: Object|null, concordance: Object|null, activeTab: string, subNavigators: Object[]}}
 *   `config`: the edition's navigatorConfig for the current work, in the "main" tab.
 *   `concordance`: the members of the shown concordance connection, arranged like `config`, in the
 *   "concordance" tab; null in free exploration, when the tab does not exist.
 *   `activeTab`: the id of the tab that is shown.
 *   `subNavigators`: the lists opened from items with several targets, for "back" navigation. The
 *   last one is shown instead of the tabs.
 */
export function createNavigatorData() {
    return { config: null, concordance: null, activeTab: "main", subNavigators: [] };
}

export const appState = {
    page: "",
    allEditions: [], // List of all editions from the configured backend
    edition: {},
    worksInEdition: [],
    work: {},
    connection: null, // ID of the currently shown concordance connection, or null
    language: DEFAULT_LANGUAGE,
    navigatorData: createNavigatorData(),
    viewWindow: {
        view: null,
        target: null
    }
};

/**
 * Central setter for `appState`. Merges the given key-value pairs into
 * `appState`.
 * @param {Object} updates - Key-value pairs to set on `appState`
 * @returns {Object} The updated `appState`
 */
export function setAppState(updates) {
    Object.assign(appState, updates);
    return appState;
}
