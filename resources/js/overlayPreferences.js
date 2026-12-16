/**
 * The overlay toggles (measure numbers, annotations) are remembered for the browser session: a freshly built view
 * starts with whatever the user last chose, in whichever document. Like Edirom-Frontend's global annotation
 * visibility, the annotation toggle is shared by the image view and the text view. sessionStorage ends with the
 * browser session; the module variable keeps the choice within the page where storage is blocked.
 */

// The key is kept from when only the image view had overlays, so a choice made before still applies.
const OVERLAY_STORAGE_KEY = "edirom-mobile.imageView.overlays";
let _sessionOverlays = null;

/** @returns {{measures: boolean, annotations: boolean}} The current overlay choice (both off by default) */
export function readSessionOverlays() {
    if (_sessionOverlays) return _sessionOverlays;
    let stored = null;
    try {
        stored = JSON.parse(sessionStorage.getItem(OVERLAY_STORAGE_KEY));
    } catch (e) { /* storage unavailable or malformed: fall back to the defaults */ }
    _sessionOverlays = { measures: stored?.measures === true, annotations: stored?.annotations === true };
    return _sessionOverlays;
}

/**
 * Changes some of the overlay choices and keeps the others.
 * @param {{measures?: boolean, annotations?: boolean}} changes
 */
export function writeSessionOverlays(changes) {
    _sessionOverlays = { ...readSessionOverlays(), ...changes };
    try {
        sessionStorage.setItem(OVERLAY_STORAGE_KEY, JSON.stringify(_sessionOverlays));
    } catch (e) { /* storage unavailable: the module variable still holds it */ }
}
