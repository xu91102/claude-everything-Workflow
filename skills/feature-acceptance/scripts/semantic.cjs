"use strict";

// Mutate data only. Preserve the original authority and raw query spelling.
function variants(value) {
  if (Number.isSafeInteger(value)) return value === 0 ? [] : [-value, 0];
  if (typeof value !== "string" || !value || value.length > 2048) return [];
  if (/^-?\d+n?$/.test(value)) return [value.startsWith("-") ? value.slice(1) : "-" + value,
    value.endsWith("n") ? "0n" : "0"];
  const upper = value.replace(/%[a-f\d]{2}/gi, x => x.toUpperCase());
  const lower = value.replace(/%[a-f\d]{2}/gi, x => x.toLowerCase());
  const url = /^((?:[a-z][a-z\d+.\-]*:)?\/\/[^/?#]+)([^?#]*)(.*)$/i.exec(value);
  if (!url) return ["", value.trim(), value.toLowerCase(), value.toUpperCase(), upper, lower];
  const [, origin, path, suffix] = url;
  const leaf = path.split("/").filter(Boolean).pop();
  const results = [upper, lower, origin, origin + "/"];
  if (leaf) {
    results.push(origin + "/" + leaf, origin + "/" + leaf + "/");
    results.push(origin + (path.endsWith("/") ? path.slice(0, -1) : path + "/") + suffix);
  }
  if (suffix.startsWith("?")) {
    const reserved = [...":/?#[]@!$&'()*+,;="].map(c => "%" + c.charCodeAt(0).toString(16)).join("");
    for (const token of [reserved, reserved.toUpperCase()]) {
      results.push(origin + path + "?" + token + "=" + token + "&empty=&empty");
    }
  }
  return results;
}

// Trusted isolated runners can wrap their public return value with these
// deterministic mutations. No project source or model text is evaluated here.
function mutateValue(value, fault) {
  switch (fault) {
    case "drop-sign": return typeof value === "string" ? value.replace(/^[+-]/, "") : value;
    case "truncate-fraction": return typeof value === "string" ? value.replace(/(\d)[.,]\d+/, "$1") : value;
    case "drop-query": return typeof value === "string" ? value.replace(/\?[^#]*/, "") : value;
    case "lower-escapes": return typeof value === "string" ?
      value.replace(/%[a-f\d]{2}/gi, x => x.toLowerCase()) : value;
    case "drop-fragment": return typeof value === "string" ? value.replace(/#.*/, "") : value;
    case "off-by-one": return typeof value === "number" ? value + 1 : value;
    default: throw Error("Unknown output mutation");
  }
}

module.exports = { variants, mutateValue };
