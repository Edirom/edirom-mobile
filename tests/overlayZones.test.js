import { test } from "node:test";
import assert from "node:assert/strict";
import { groupAnnotationsWithMeasures } from "../resources/js/overlayZones.js";

const REGION = { page: 3, ulx: 100, uly: 200, lrx: 400, lry: 500 };

const measure = (group, region = REGION) => ({ type: "measure", ...region, containerClass: "measure", label: "7", group });
const annotation = (group, region = REGION) => ({ type: "annotation", ...region, containerClass: "annotation", group });

test("an annotation on exactly the region of a measure joins the measure's group", () => {
    const zones = { "annotation:s1:a1": annotation("annotation:s1"), "measure:z1": measure("measure:z1") };
    const grouped = groupAnnotationsWithMeasures(zones);
    assert.equal(grouped["annotation:s1:a1"].group, "measure:z1");
    assert.equal(grouped["measure:z1"].group, "measure:z1");
});

test("the measure zones come first, so the group's container is the measure's", () => {
    const zones = { "annotation:s1:a1": annotation("annotation:s1"), "measure:z1": measure("measure:z1") };
    assert.deepEqual(Object.keys(groupAnnotationsWithMeasures(zones)), ["measure:z1", "annotation:s1:a1"]);
});

test("a different page or region keeps the annotation in its own group", () => {
    const zones = {
        "measure:z1": measure("measure:z1"),
        "annotation:other-page": annotation("annotation:p", { ...REGION, page: 4 }),
        "annotation:other-region": annotation("annotation:r", { ...REGION, lrx: 401 })
    };
    const grouped = groupAnnotationsWithMeasures(zones);
    assert.equal(grouped["annotation:other-page"].group, "annotation:p");
    assert.equal(grouped["annotation:other-region"].group, "annotation:r");
});

test("coordinates are compared as numbers, not as strings", () => {
    const zones = {
        "measure:z1": measure("measure:z1", { page: 3, ulx: "100", uly: "200", lrx: "400", lry: "500" }),
        "annotation:s1:a1": annotation("annotation:s1")
    };
    assert.equal(groupAnnotationsWithMeasures(zones)["annotation:s1:a1"].group, "measure:z1");
});

test("zones without a type (navigation zones) pass through untouched, and the input is not modified", () => {
    const nav = { page: 3, ...REGION };
    const zones = { m1: nav, "measure:z1": measure("measure:z1"), "annotation:s1:a1": annotation("annotation:s1") };
    const grouped = groupAnnotationsWithMeasures(zones);
    assert.equal(grouped.m1, nav);
    assert.equal(zones["annotation:s1:a1"].group, "annotation:s1");
});

test("annotations without a measure on their region keep their own group", () => {
    const grouped = groupAnnotationsWithMeasures({ "annotation:s1:a1": annotation("annotation:s1") });
    assert.equal(grouped["annotation:s1:a1"].group, "annotation:s1");
});
