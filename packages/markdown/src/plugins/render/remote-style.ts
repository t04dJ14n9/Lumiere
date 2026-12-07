/** CSS strings, comments and escaped punctuation cannot end a declaration. */
const punctuation =
  /\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\\n\r\f])*"?|'(?:\\[\s\S]|[^'\\\n\r\f])*'?|\\[\s\S]|[()[\]{};]/g;

/** Remove whole declarations so earlier fallback values keep their place in the cascade. */
export function stripRemoteStyle(element: Element): void {
  const style = element.getAttribute("style") ?? "";
  if (!/https?:|\/\/|\\/i.test(style)) {
    return;
  }
  const kept: string[] = [];
  let start = 0;
  let depth = 0;
  for (const token of style.matchAll(punctuation)) {
    const symbol = token[0];
    if (symbol === ";" && depth === 0) {
      const end = token.index + 1;
      const declaration = style.slice(start, end);
      if (!loadsRemoteUrl(declaration)) {
        kept.push(declaration);
      }
      start = end;
    } else if (["(", "[", "{"].includes(symbol)) {
      depth++;
    } else if ([")", "]", "}"].includes(symbol)) {
      depth = Math.max(0, depth - 1);
    }
  }
  const final = style.slice(start);
  if (!loadsRemoteUrl(final)) {
    kept.push(final);
  }
  const filtered = kept.join("");
  if (!filtered.trim()) {
    element.removeAttribute("style");
  } else if (filtered !== style) {
    element.setAttribute("style", filtered);
  }
}

// Inspect function names before decoding escapes: an escaped quote is data,
// and a string containing the text "url(...)" is not a URL token.
const functionsAndStrings =
  /\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\\n\r\f])*"?|'(?:\\[\s\S]|[^'\\\n\r\f])*'?|(?:[\w-]|\\(?:[\da-f]{1,6}\s?|[^\da-f\n\r\f]))+\(?/gi;

function loadsRemoteUrl(declaration: string): boolean {
  let imageSet = false;
  for (const token of declaration.matchAll(functionsAndStrings)) {
    const value = decodeCss(token[0]).toLowerCase();
    if (value === "url(") {
      const argument = declaration.slice(token.index + token[0].length);
      if (remoteArgument(argument)) {
        return true;
      }
    } else if (value === "image-set(" || value === "-webkit-image-set(") {
      imageSet = true;
    } else if (imageSet && /^["']/.test(value) && remoteArgument(token[0])) {
      return true;
    }
  }
  return false;
}

function remoteArgument(raw: string): boolean {
  const argument = raw.replace(/^(?:\s|\/\*[\s\S]*?\*\/)+/, "");
  return /^["']?\s*(?:https?:|[\\/]{2})/i.test(
    decodeCss(argument).replace(/[\t\r\n]/g, ""),
  );
}

function decodeCss(value: string): string {
  return value
    .replace(/\\(?:\r\n|[\n\r\f])/g, "")
    .replace(
      /\\(?:([\da-f]{1,6})\s?|(.))/gi,
      (_, hex: string | undefined, char: string) =>
        hex
          ? String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff))
          : char,
    );
}
