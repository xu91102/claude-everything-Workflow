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
    case "key-case":
    case "value-case": {
      if (typeof value !== "string") return value;
      return value.replace(/^[^?#]*\?[^#]*/, head => {
        const start = head.indexOf("?") + 1;
        return head.slice(0, start) + head.slice(start).split("&").map(pair => {
          const split = pair.indexOf("=");
          const i = split < 0 ? pair.length : split;
          const flip = s => s.replace(/%[a-f\d]{2}/gi, x =>
            x === x.toUpperCase() ? x.toLowerCase() : x.toUpperCase());
          return fault === "key-case" ? flip(pair.slice(0, i)) + pair.slice(i)
            : pair.slice(0, i) + flip(pair.slice(i));
        }).join("&");
      });
    }
    case "strip-slash": return typeof value === "string" ? value.replace(/^(https?:\/\/[^?#]*)\/(?=[?#]|$)/i, "$1") : value;
    case "round-integer": return typeof value === "string" ?
      value.replace(/^([+ -]?\d{3,})[1-9](?=\s|$)/, (_, digits) => digits + "0") : value;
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

// Probe only mutations with a witness on the current passing subset.
// Prefer rare effects, then the richest witness for each effect.
function adaptiveFaults(numbers, expected) {
  const effects = [];
  for (const fault of ["key-case", "value-case", "strip-slash", "round-integer",
    "drop-sign", "truncate-fraction", "off-by-one", "drop-fragment", "drop-query"]) {
    let count = 0, best = 0, number;
    for (const n of numbers) {
      const item = expected[n - 1];
      const value = item && typeof item === "object" ? item.value : item;
      const mutated = mutateValue(value, fault);
      if (mutated === value) continue;
      count++;
      let score = 1;
      if (typeof value === "string") {
        for (let i = 0; i < value.length; i++) if (value[i] !== mutated[i]) score++;
      }
      if (score > best) { best = score; number = n; }
    }
    if (count) effects.push({ fault, count, number });
  }
  return effects.sort((a, b) => a.count - b.count).slice(0, 4);
}

module.exports = { variants, mutateValue, adaptiveFaults };
