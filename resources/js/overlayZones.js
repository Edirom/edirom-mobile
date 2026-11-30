/**
 * The image viewer's overlay zones are drawn as one badge each. Zones that share a `group` are stacked in one
 * container, centred on the region, instead of being drawn on top of each other.
 */

/**
 * A key for the exact image region (and page) of a zone.
 * @param {{page?: number, ulx: number, uly: number, lrx: number, lry: number}} zone
 * @returns {string}
 */
function regionKey(zone) {
    return JSON.stringify([
        zone.page == null ? null : Number(zone.page),
        Number(zone.ulx), Number(zone.uly), Number(zone.lrx), Number(zone.lry)
    ]);
}

/**
 * Puts the annotation badges of a measure into the measure's group, so that the measure number and the badges
 * form one centred stack (like Edirom-Frontend's ImageViewer). Only exactly the same page and region share a
 * stack. The measure zones come first, so that a group's container is the measure's (`.measure`).
 * The zones passed in are not modified.
 * @param {Object<string, object>} zones - Overlay zones by key; measures have `type: "measure"` and a `group`
 * @returns {Object<string, object>}
 */
export function groupAnnotationsWithMeasures(zones) {
    const measureGroups = new Map();
    for (const zone of Object.values(zones)) {
        if (zone.type === "measure" && zone.group) measureGroups.set(regionKey(zone), zone.group);
    }

    const measures = {};
    const others = {};
    for (const [key, zone] of Object.entries(zones)) {
        if (zone.type === "measure") {
            measures[key] = zone;
            continue;
        }
        const group = zone.type === "annotation" ? measureGroups.get(regionKey(zone)) : undefined;
        others[key] = group ? { ...zone, group } : zone;
    }
    return { ...measures, ...others };
}
