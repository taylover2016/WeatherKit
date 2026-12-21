import assert from "node:assert/strict";
import test from "node:test";
import { Builder, ByteBuffer } from "flatbuffers";
import { WK3 } from "@nsringo/weatherkit";
import HonoWorkerAdapter from "../src/class/HonoWorkerAdapter.mjs";

globalThis.$environment = { "surge-version": "test" };
globalThis.$persistentStore = { read: () => null, write: () => true };
const { Response } = await import("../src/process/Response.mjs");
const { default: WeatherKit3 } = await import("../src/class/WeatherKit3.mjs");

test("custom Pages hostname preserves WK2, WK3, and query", () => {
    for (const version of ["v2", "v3"]) {
        const path = "/api/" + version + "/weather/en-US/30/120";
        const query = "?country=CN&dataSets=airQuality";
        const target = HonoWorkerAdapter.routeRewrite(new URL("https://weatherkit-352.pages.dev/weatherkit.apple.com" + path + query), "weatherkit.apple.com" + path);
        assert.equal(target.href, "https://weatherkit.apple.com" + path + query);
    }
});

const aq = {
    metadata: { providerName: "Apple", sourceType: "STATION", temporarilyUnavailable: false, reportedTime: 1800000000, readTime: 1800000000, latitude: 30, longitude: 120 },
    scale: "HJ6332012", index: 60, categoryIndex: 2, isSignificant: false,
    primaryPollutant: "PM2_5", previousDayComparison: "BETTER",
    pollutants: [{ pollutantType: "PM2_5", amount: 25, units: "MICROGRAMS_PER_CUBIC_METER" }]
};
function request() {
    // Deliberately conflicting settings: production policy must override these.
    globalThis.$argument = {LogLevel: "OFF", Storage: "Argument", DataSets: ["airQuality"], AirQuality: {Current: {Index: {Provider: "Calculate", Replace: []}}, Calculate: {Algorithm: "EU_EAQI"}, Comparison: {ReplaceWhenCurrentChange: true}}};
    globalThis.$httpClient = { get: () => assert.fail("unexpected provider request") };
    globalThis.$request = {method:"GET", headers: {}, url:"https://weatherkit.apple.com/api/v3/weather/en-US/30/120?country=CN&dataSets=airQuality"};
    return globalThis.$request;
}
function verify(product) {
    assert.equal(product.scale, "EPA_NowCast");
    assert.equal(product.previousDayComparison, "UNKNOWN");
    assert.ok(Number.isFinite(product.index));
}
test("fixed US AQI in WK3 JSON", async () => {
    const result = await Response(request(), {status:200, headers:{"Content-Type":"application/json"}, body:JSON.stringify({airQuality:aq})}, {personalUSPolicy: true});
    verify(JSON.parse(result.body).airQuality);
});
test("fixed US AQI in WK3 FlatBuffer", async () => {
    const builder = new Builder(4096);
    const offset = WK3.Codec.encode("AirQuality", builder, aq);
    WK3.Weather.startWeather(builder);
    WK3.Weather.addAirQuality(builder, offset);
    builder.finish(WK3.Weather.endWeather(builder));
    const result = await Response(request(), {status:200,headers:{"Content-Type":"application/vnd.apple.flatbuffer;messageType=WK3.Weather"},bodyBytes:builder.asUint8Array().slice()}, {personalUSPolicy: true});
    const decoded = WeatherKit3.decode(new ByteBuffer(result.body), ["airQuality"]);
    verify(decoded.airQuality);
});
