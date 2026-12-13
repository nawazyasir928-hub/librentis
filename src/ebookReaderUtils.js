export function paginateEBookText(source, pageLength = 2800) {
  const text = String(source || "").replace(/\r\n?/g, "\n").trim();
  if (!text) return [];

  const pages = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + pageLength, text.length);
    if (end < text.length) {
      const paragraphEnd = text.lastIndexOf("\n\n", end);
      const sentenceEnd = text.lastIndexOf(". ", end);
      const wordEnd = text.lastIndexOf(" ", end);
      if (paragraphEnd > start + pageLength * 0.55) end = paragraphEnd + 2;
      else if (sentenceEnd > start + pageLength * 0.65) end = sentenceEnd + 1;
      else if (wordEnd > start + pageLength * 0.65) end = wordEnd + 1;
    }
    pages.push(text.slice(start, end));
    start = end;
  }
  return pages;
}

export function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function findEBookSearchMatches(pages, query) {
  const needle = query.trim();
  if (!needle) return [];
  const expression = new RegExp(escapeRegExp(needle), "gi");
  return pages.flatMap((text, index) => {
    const matches = text.match(expression);
    return matches ? [{ index, count: matches.length }] : [];
  });
}
