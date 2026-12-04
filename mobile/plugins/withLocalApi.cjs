// The original app talks to a local HTTP API. Native Android builds need
// this manifest attribute; certificate verification for HTTPS stays intact.
const { withAndroidManifest } = require("expo/config-plugins");
module.exports = function withLocalApi(config) {
  return withAndroidManifest(config, (config) => {
    config.modResults.manifest.application[0].$[
      "android:usesCleartextTraffic"
    ] = "true";
    return config;
  });
};
