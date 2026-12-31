"use strict";

const flags = ["--no-env-file", "--no-install"];

function bunArgs(runtimeDir) {
  return [...flags, `--config=${runtimeDir}/bunfig.toml`];
}

// Only fixed host paths are passed here. Never interpolate a runtime from the environment.
function bunCommand(hostRoot) {
  return `bun ${flags.join(" ")} --config="${hostRoot}/hooks/runtime/bunfig.toml"`;
}

module.exports = { bunArgs, bunCommand };
