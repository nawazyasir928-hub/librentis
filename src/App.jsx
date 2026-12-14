import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import { escapeRegExp, findEBookSearchMatches, paginateEBookText } from "./ebookReaderUtils.js";
import { apiFetch, socketEndpoint } from "./apiClient.js";
import { loadCatalogDetail, loadCatalogPage } from "./catalogContent.js";
import verifiedAuthorPhotos from "./verifiedAuthorPhotos.js";
import "./App.css";

const posts = [
  ["How to build a reading habit that lasts","Reading tips","Start small, choose books you enjoy, and make reading part of your daily routine."],
  ["Five timeless classics to add to your list","Curated lists","Explore enduring stories that continue to inspire readers."],
  ["The joy of discovering a new author","Community","A new author can open the door to unfamiliar ideas and worlds."]
];

const events = [
  ["Community Reading Hour","December 05, 2026","A relaxed gathering to share what everyone is reading."],
  ["The Art of Storytelling","December 12, 2026","Discover story structure, character, and memorable narratives."],
  ["Classic Book Club","December 19, 2026","Join a friendly discussion of a much-loved literary classic."]
];

const CATALOG_PAGE_SIZE = 50;

function CatalogPagination({ page, total, onPageChange, label }) {
  const pageCount = Math.ceil(total / CATALOG_PAGE_SIZE);
  if (pageCount <= 1) return null;
  const first = (page - 1) * CATALOG_PAGE_SIZE + 1;
  const last = Math.min(page * CATALOG_PAGE_SIZE, total);

  return (
    <nav className="catalog-pagination" aria-label={`${label} pages`}>
      <button type="button" className="btn outline" onClick={() => onPageChange(page - 1)} disabled={page <= 1}>Previous</button>
      <span aria-live="polite">Showing {first}–{last} of {total.toLocaleString()} · Page {page} of {pageCount}</span>
      <button type="button" className="btn outline" onClick={() => onPageChange(page + 1)} disabled={page >= pageCount}>Next</button>
    </nav>
  );
}

function hasDisplayableMetadata(value) {
  if (value === null || value === undefined) return false;
  if (Array.isArray(value)) return value.some(hasDisplayableMetadata);
  if (typeof value === "number") return Number.isFinite(value) && value !== 0;
  const text = String(value).trim();
  return Boolean(text) && !/^(?:not available|n\/?a|unknown(?: author)?|undefined|null|none|0(?:\.0+)?)$/i.test(text);
}

function getBookCoverUrl(book) {
  if (hasDisplayableMetadata(book.cover)) return book.cover;
  const source = String(book.contentSource || "");
  const gutenbergId = source.match(/gutenberg\.org\/(?:cache\/epub|files|ebooks)\/(\d+)(?:\/|\.|$)/i)?.[1];
  if (gutenbergId) return `https://www.gutenberg.org/cache/epub/${gutenbergId}/pg${gutenbergId}.cover.medium.jpg`;
  if (hasDisplayableMetadata(book.isbn)) return `https://covers.openlibrary.org/b/isbn/${book.isbn}-L.jpg?default=false`;
  return "";
}

function researchArtworkPath(paper) {
  const sourceId = paper.sourceId || paper._id || paper.title || "research-paper";
  const filename = String(sourceId).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 100);
  return `/images/research/${filename || "research-paper"}.svg`;
}

function getAuthorInitials(name = "") {
  const parts = name.trim().split(/[\s-]+/).filter(Boolean);
  return parts.length > 1
    ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toLocaleUpperCase()
    : (parts[0] || "?").slice(0, 2).toLocaleUpperCase();
}

function authorInitialsPath(author) {
  const identity = String(author.key || author.name || "unknown").trim().toLocaleLowerCase().replace(/\s+/g, " ");
  let hash = 2166136261;
  for (const character of identity) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  const slug = identity.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 72) || "author";
  const suffix = (hash >>> 0).toString(16).padStart(8, "0");
  return `/images/authors/initials-${slug}-${suffix}.svg`;
}

function getNameHue(name = "") {
  let hash = 0;
  for (const character of name) hash = (hash * 31 + character.charCodeAt(0)) | 0;
  return Math.abs(hash) % 360;
}

function readLocalLibrary(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "null");
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

function BackButton({ onClick, children }) {
  return (
    <button className="back-button" onClick={onClick}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5m0 0 7 7m-7-7 7-7" /></svg>
      <span>{children}</span>
    </button>
  );
}

function Cover({ b, large = false }) {
  const [imageError, setImageError] = useState(false);

  const imageUrl = getBookCoverUrl(b);

  return (
    <div
      className={"cover " + (large ? "large" : "")}
      style={{ "--c": b.color }}
    >
      {!imageError && imageUrl ? (
        <img
          src={imageUrl}
          alt={b.title}
          onError={() => setImageError(true)}
        />
      ) : (
        <div className="fallback-cover">
          <small>LIBRENTIS LIBRARY</small>
          <strong>{b.title}</strong>
          {hasDisplayableMetadata(b.author) && <span>{b.author}</span>}
          <i>BOOK</i>
        </div>
      )}
    </div>
  );
}


function EBookCover({ book, detail = false }) {
  const [imageError, setImageError] = useState(false);
  return book.cover && !imageError ? (
    <img
      className={detail ? "ebook-detail-image" : "ebook-cover-image"}
      src={book.cover}
      alt={`${book.title} cover`}
      loading="lazy"
      onError={() => setImageError(true)}
    />
  ) : (
    <div className={`ebook-cover-fallback${detail ? " detail" : ""}`}>
      <small>LIBRENTIS DIGITAL COLLECTION</small>
      <strong>{book.title}</strong>
      {hasDisplayableMetadata(book.author) && <span>{book.author}</span>}
    </div>
  );
}

function highlightEBookSearch(text, query) {
  const needle = query.trim();
  if (!needle) return text;
  const parts = text.split(new RegExp(`(${escapeRegExp(needle)})`, "gi"));
  return parts.map((part, index) => part.toLocaleLowerCase() === needle.toLocaleLowerCase()
    ? <mark key={index}>{part}</mark>
    : part);
}

function PremiumBookReader({ item, readerType, fullText, onBack, loading = false, error = "" }) {
  const readerIdentity = item._id || item.sourceId || item.id || item.title;
  const storageKey = `librentis-reader:${readerType}:${readerIdentity}`;
  const pages = useMemo(() => paginateEBookText(fullText), [fullText]);
  const [pageIndex, setPageIndex] = useState(() => {
    const saved = Number.parseInt(localStorage.getItem(storageKey) || "0", 10);
    return Number.isFinite(saved) && saved >= 0 ? saved : 0;
  });
  const [fontSize, setFontSize] = useState(16);
  const [zoom, setZoom] = useState(1);
  const [search, setSearch] = useState("");
  const [searchPageCursor, setSearchPageCursor] = useState(null);
  const [isMobile, setIsMobile] = useState(() => window.matchMedia("(max-width: 680px)").matches);
  const [flipDirection, setFlipDirection] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const stageRef = useRef(null);
  const touchStartRef = useRef(null);
  const flipTimerRef = useRef(null);
  const matchingPages = useMemo(() => findEBookSearchMatches(pages, search), [pages, search]);
  const matchCount = matchingPages.reduce((sum, match) => sum + match.count, 0);
  const spreadSize = isMobile ? 1 : 2;
  const activePageIndex = pages.length ? Math.min(pageIndex, pages.length - 1) : 0;
  const lastVisiblePage = pages.length ? Math.min(activePageIndex + spreadSize, pages.length) : 0;
  const progress = pages.length ? Math.round((lastVisiblePage / pages.length) * 100) : 0;
  const title = item.title || "Untitled";
  const author = item.author || "Author unavailable";
  const readerLabel = readerType === "paper" ? "RESEARCH PAPER" : readerType === "book" ? "PRINT COLLECTION" : "DIGITAL READING ROOM";

  const turnPage = useCallback((direction) => {
    if (flipDirection || !pages.length) return;
    const nextIndex = direction > 0
      ? Math.min(pages.length - 1, activePageIndex + spreadSize)
      : Math.max(0, activePageIndex - spreadSize);
    if (nextIndex === activePageIndex) return;
    setFlipDirection(direction);
    flipTimerRef.current = window.setTimeout(() => {
      setPageIndex(nextIndex);
      setFlipDirection(0);
    }, 680);
  }, [flipDirection, pages.length, activePageIndex, spreadSize]);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 680px)");
    const update = () => setIsMobile(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (pages.length) localStorage.setItem(storageKey, String(activePageIndex));
  }, [activePageIndex, pages.length, storageKey]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(event.target?.tagName)) return;
      if (event.key === "ArrowRight") { event.preventDefault(); turnPage(1); }
      if (event.key === "ArrowLeft") { event.preventDefault(); turnPage(-1); }
      if (event.key === "Escape" && isFullscreen) document.exitFullscreen?.();
    };
    const onFullscreenChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, [turnPage, isFullscreen]);

  useEffect(() => () => window.clearTimeout(flipTimerRef.current), []);

  function moveToMatch(direction) {
    if (!matchingPages.length) return;
    const cursor = searchPageCursor ?? activePageIndex;
    const next = direction > 0
      ? matchingPages.find((match) => match.index > cursor) || matchingPages[0]
      : [...matchingPages].reverse().find((match) => match.index < cursor) || matchingPages.at(-1);
    setSearchPageCursor(next.index);
    const target = Math.floor(next.index / spreadSize) * spreadSize;
    if (target !== activePageIndex) {
      setFlipDirection(0);
      window.clearTimeout(flipTimerRef.current);
      setPageIndex(target);
    }
  }

  function updateSearch(value) {
    setSearch(value);
    if (!value.trim()) { setSearchPageCursor(null); return; }
    const firstMatch = findEBookSearchMatches(pages, value)[0];
    if (!firstMatch) { setSearchPageCursor(null); return; }
    setSearchPageCursor(firstMatch.index);
    const target = Math.floor(firstMatch.index / spreadSize) * spreadSize;
    if (target !== activePageIndex) {
      setFlipDirection(0);
      window.clearTimeout(flipTimerRef.current);
      setPageIndex(target);
    }
  }

  async function toggleFullscreen() {
    if (!document.fullscreenElement) await stageRef.current?.requestFullscreen?.();
    else await document.exitFullscreen?.();
  }

  const renderPage = (index, side) => (
    <article className={`reader-paper-page reader-paper-page-${side}`} aria-label={index < pages.length ? `Page ${index + 1}` : "Blank page"} key={`${side}-${index}`}>
      <div className="reader-paper-running-head"><span>{readerType === "paper" ? "LIBRENTIS RESEARCH LIBRARY" : "LIBRENTIS"}</span><span>{title}</span></div>
      <div className={`reader-paper-text${readerType === "paper" ? " academic" : ""}`} style={{ fontSize: `${fontSize}px` }}>
        {index < pages.length ? highlightEBookSearch(pages[index], search) : null}
      </div>
      <span className="reader-paper-number">{index < pages.length ? index + 1 : ""}</span>
    </article>
  );

  const visiblePages = Array.from({ length: spreadSize }, (_, offset) => activePageIndex + offset);
  const frontIndex = flipDirection > 0 ? activePageIndex + (isMobile ? 0 : 1) : activePageIndex;
  const backIndex = flipDirection > 0 ? activePageIndex + (isMobile ? 1 : 2) : activePageIndex - 1;

  return (
    <main className={`premium-reader premium-reader-${readerType}`}>
      <header className="premium-reader-header">
        <div className="premium-reader-brand"><i aria-hidden="true">L</i><span>LIBRENTIS <small>THE DIGITAL READING SPACE</small></span></div>
        <div className="premium-reader-title">
          <small className="eyebrow">{readerLabel}</small>
          <h1>{title}</h1>
          {hasDisplayableMetadata(author) && <p>by {author}</p>}
          {hasDisplayableMetadata(item.category || item.subject) && <span className="premium-reader-category">{item.category || item.subject}</span>}
        </div>
        <BackButton onClick={onBack}>Back to Library</BackButton>
      </header>

      {loading ? (
        <div className="premium-reader-state" role="status"><span className="ebook-reader-spinner" aria-hidden="true"/><h2>Preparing your book</h2><p>Loading the existing text from Librentis.</p></div>
      ) : error ? (
        <div className="premium-reader-state" role="alert"><h2>This item could not be opened.</h2><p>{error}</p><button className="btn" type="button" onClick={onBack}>Back to Library</button></div>
      ) : !pages.length ? (
        <div className="premium-reader-state" role="status"><span className="ebook-reader-unavailable-mark" aria-hidden="true">L</span><small className="eyebrow">CONTENT NOT AVAILABLE LOCALLY</small><h2>Full reading content is not stored in Librentis yet.</h2><p>{hasDisplayableMetadata(item.readUrl) ? "This record has an external link, but Librentis does not have its local full text or a local PDF or EPUB file. No external reader was opened." : "No full text or local PDF or EPUB file is stored for this item."}</p><button className="btn" type="button" onClick={onBack}>Back to Library</button></div>
      ) : (
        <>
          <section className="premium-reader-toolbar" aria-label="Reading tools">
            <label className="ebook-reader-search"><span className="sr-only">Search within this book</span><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.2 4.2"/></svg><input type="search" value={search} onChange={(event) => updateSearch(event.target.value)} placeholder="Search within this book" /></label>
            <div className="ebook-reader-search-results" aria-live="polite">{search.trim() && <><span>{matchCount ? `${matchCount.toLocaleString()} matches` : "No matches"}</span><button type="button" onClick={() => moveToMatch(-1)} disabled={!matchCount} aria-label="Previous search result"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 14 6-6 6 6" /></svg></button><button type="button" onClick={() => moveToMatch(1)} disabled={!matchCount} aria-label="Next search result"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 10 6 6 6-6" /></svg></button></>}</div>
            <div className="premium-reader-tool-group" aria-label="Zoom controls"><span>ZOOM</span><button type="button" onClick={() => setZoom((value) => Math.max(0.85, Number((value - 0.05).toFixed(2))))} disabled={zoom <= 0.85} aria-label="Zoom out">−</button><output>{Math.round(zoom * 100)}%</output><button type="button" onClick={() => setZoom((value) => Math.min(1.15, Number((value + 0.05).toFixed(2))))} disabled={zoom >= 1.15} aria-label="Zoom in">+</button></div>
            <div className="premium-reader-tool-group" aria-label="Text size controls"><span>TEXT</span><button type="button" onClick={() => setFontSize((size) => Math.max(13, size - 1))} disabled={fontSize <= 13} aria-label="Decrease font size">−</button><output>{fontSize}px</output><button type="button" onClick={() => setFontSize((size) => Math.min(21, size + 1))} disabled={fontSize >= 21} aria-label="Increase font size">+</button></div>
            <button className="premium-fullscreen" type="button" onClick={toggleFullscreen} aria-label={isFullscreen ? "Exit full screen" : "Enter full screen"}>{isFullscreen ? "Exit fullscreen" : "Fullscreen"}</button>
          </section>

          <div className="premium-reader-stage-wrap" ref={stageRef}>
            <div className="premium-reader-stage" style={{ "--reader-zoom": zoom }} onTouchStart={(event) => { touchStartRef.current = event.changedTouches[0].clientX; }} onTouchEnd={(event) => { const delta = event.changedTouches[0].clientX - touchStartRef.current; if (Math.abs(delta) > 55) turnPage(delta < 0 ? 1 : -1); }}>
              <div className="premium-open-book" data-mobile={isMobile ? "true" : "false"}>
                <div className="premium-book-spine" aria-hidden="true" />
                {visiblePages.map((index, slot) => renderPage(index, isMobile ? "single" : (slot === 0 ? "left" : "right")))}
                {!isMobile && <div className="premium-book-gutter" aria-hidden="true" />}
                {flipDirection !== 0 && <div key={`${pageIndex}-${flipDirection}`} className={`premium-page-flip ${flipDirection > 0 ? "forward" : "backward"}`}>
                  <div className="premium-page-flip-front">{renderPage(frontIndex, "flip-front")}</div>
                  <div className="premium-page-flip-back">{renderPage(backIndex, "flip-back")}</div>
                </div>}
                <button className="premium-page-corner previous" type="button" aria-label="Turn to previous page" disabled={activePageIndex === 0 || Boolean(flipDirection)} onClick={() => turnPage(-1)} />
                <button className="premium-page-corner next" type="button" aria-label="Turn to next page" disabled={activePageIndex + spreadSize >= pages.length || Boolean(flipDirection)} onClick={() => turnPage(1)} />
              </div>
            </div>
          </div>

          <footer className="premium-reader-controls">
            <button className="btn outline" type="button" onClick={() => turnPage(-1)} disabled={activePageIndex === 0 || Boolean(flipDirection)}>Previous Page</button>
            <div className="premium-reader-progress">
              <div className="premium-reader-page-status"><span>{isMobile || lastVisiblePage === pageIndex + 1 ? `Page ${lastVisiblePage}` : `Pages ${pageIndex + 1}–${lastVisiblePage}`} of {pages.length.toLocaleString()}</span><strong>{progress}%</strong></div>
              <div className="ebook-reader-progress-track"><i style={{ width: `${progress}%` }} /></div>
            </div>
            <button className="btn" type="button" onClick={() => turnPage(1)} disabled={activePageIndex + spreadSize >= pages.length || Boolean(flipDirection)}>Next Page</button>
          </footer>
        </>
      )}
    </main>
  );
}

function ResearchPaperCover({ paper }) {
  const [useGenerated, setUseGenerated] = useState(!paper.image);
  const [fallbackFailed, setFallbackFailed] = useState(false);
  const fallbackUrl = researchArtworkPath(paper);
  const imageUrl = useGenerated ? fallbackUrl : paper.image;
  return !fallbackFailed ? (
    <img
      src={imageUrl}
      alt={`Illustration for ${paper.subject || "research"}: ${paper.title}`}
      loading="lazy"
      onError={() => {
        if (!useGenerated) setUseGenerated(true);
        else setFallbackFailed(true);
      }}
    />
  ) : (
    <div className="research-cover-fallback" role="img" aria-label={`Academic illustration for ${paper.title}`}>
      <small>LIBRENTIS RESEARCH LIBRARY</small>
      <span>{paper.subject || "Research Paper"}</span>
      <strong>{paper.title}</strong>
      {hasDisplayableMetadata(paper.year) && <i>{paper.year}</i>}
    </div>
  );
}

function AuthorPhoto({ author }) {
  const verifiedPhoto = verifiedAuthorPhotos[author.name] || "";
  const [useInitials, setUseInitials] = useState(!verifiedPhoto);
  const [fallbackFailed, setFallbackFailed] = useState(false);
  const initialsPath = authorInitialsPath(author);
  return !fallbackFailed ? (
    <img
      src={useInitials ? initialsPath : verifiedPhoto}
      alt={useInitials ? `Initials avatar for ${author.name}` : `Portrait of ${author.name}`}
      loading="lazy"
      onError={() => {
        if (!useInitials) setUseInitials(true);
        else setFallbackFailed(true);
      }}
    />
  ) : (
    <span aria-label={`Initials avatar for ${author.name}`} title={`Portrait unavailable for ${author.name}`}>
      {getAuthorInitials(author.name)}
    </span>
  );
}

function CatalogWorkCover({ item }) {
  const [imageError, setImageError] = useState(false);
  if (item.type === "ebook") return <EBookCover book={item} />;
  const imageUrl = getBookCoverUrl(item);
  return imageUrl && !imageError ? (
    <img src={imageUrl} alt={`${item.title} cover`} loading="lazy" onError={() => setImageError(true)} />
  ) : (
    <span className="catalog-work-fallback"><strong>{item.title}</strong>{hasDisplayableMetadata(item.author) && <small>{item.author}</small>}</span>
  );
}

function App() {
  const [page, setPage] = useState("Home");
  const [realtimeStatus, setRealtimeStatus] = useState("connecting");
  const [libraryActivity, setLibraryActivity] = useState(null);
  const [authUser, setAuthUser] = useState(null);
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authMessage, setAuthMessage] = useState("");
  const librarySyncReady = useRef(false);
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState("All");
  const [sort, setSort] = useState("featured");
  const [catalogPage, setCatalogPage] = useState(1);
const [booksTotal, setBooksTotal] = useState(0);
const [bookCategories, setBookCategories] = useState([]);
  const [chosen, setChosen] = useState(null);
const [booksData, setBooksData] = useState([]);
const cats = useMemo(() => ["All", ...bookCategories], [bookCategories]);
  const [readerOpen, setReaderOpen] = useState(false);
  const [ebookReaderOpen, setEbookReaderOpen] = useState(false);
  const [researchReaderOpen, setResearchReaderOpen] = useState(false);
  const [readerText, setReaderText] = useState("");
const [readerLoading, setReaderLoading] = useState(false);
const [readerError, setReaderError] = useState("");
const [booksLoading, setBooksLoading] = useState(true);
const [catalogUnavailable, setCatalogUnavailable] = useState(false);
const [favs, setFavs] = useState(() => readLocalLibrary("lf-favs", []));
const [list, setList] = useState(() => readLocalLibrary("lf-list", []));

useEffect(() => {
  const socket = io(socketEndpoint || undefined, { path: "/socket.io/", reconnection: true });
  const handleActivity = (activity) => setLibraryActivity(activity);
  const handleConnect = () => setRealtimeStatus("connected");
  const handleDisconnect = () => setRealtimeStatus("reconnecting");

  socket.on("connect", handleConnect);
  socket.on("disconnect", handleDisconnect);
  socket.on("connect_error", handleDisconnect);
  socket.on("library:activity", handleActivity);

  return () => {
    socket.off("connect", handleConnect);
    socket.off("disconnect", handleDisconnect);
    socket.off("connect_error", handleDisconnect);
    socket.off("library:activity", handleActivity);
    socket.disconnect();
  };
}, []);

useEffect(() => {
  let cancelled = false;

  const loadBooks = async () => {
    try {
      const bookSearchIsActive = ["Books", "Categories"].includes(page);
      const filters = {
        ...(bookSearchIsActive && cat !== "All" ? { category: cat } : {}),
        ...(page === "New Arrivals" ? { isNew: true } : {}),
        ...(page === "Popular Books" ? { trending: true } : {}),
        ...(page === "Favourites" ? { ids: favs.map(String) } : {}),
        ...(page === "Reading List" ? { ids: list.map(String) } : {}),
      };
      const sortBy = bookSearchIsActive
        ? ({ featured: "originalId", title: "title", rating: "rating", new: "year" }[sort] || "originalId")
        : "originalId";
      const order = bookSearchIsActive && sort === "title" ? "asc" : bookSearchIsActive && sort === "featured" ? "asc" : "desc";
      const result = await loadCatalogPage("books", {
        page: catalogPage,
        limit: CATALOG_PAGE_SIZE,
        search: bookSearchIsActive ? query : "",
        filters,
        sortBy,
        order,
      });
      const data = result.records;
      if (!cancelled) setCatalogUnavailable(false);

      const normalizedBooks = data.map((book) => ({
        ...book,
        id: book.originalId,
        cover: book.cover || "",
        color: book.color || "#e8d8bb",
        pages: book.pages ?? null,
        year: book.year ?? null,
        rating: Number(book.rating) || 0,
        description: book.description || "",
      }));

      if (!cancelled && normalizedBooks.length) {
        setBooksData(normalizedBooks);
        setBooksTotal(result.total);
      } else if (!cancelled) {
        setBooksData([]);
        setBooksTotal(result.total);
      }
    } catch (error) {
      console.error("Books loading error:", error);
      if (!cancelled) setCatalogUnavailable(true);
    } finally {
      if (!cancelled) setBooksLoading(false);
    }
  };

  loadBooks();

  return () => {
    cancelled = true;
  };
}, [catalogPage, query, cat, sort, page, favs, list]);

useEffect(() => {
  let cancelled = false;
  apiFetch("/api/books/categories")
    .then(async (response) => {
      if (!response.ok) throw new Error("Book categories are unavailable.");
      return response.json();
    })
    .then((categories) => { if (!cancelled && Array.isArray(categories)) setBookCategories(categories); })
    .catch((error) => console.error("Book categories loading error:", error));
  return () => { cancelled = true; };
}, []);
useEffect(() => {
  if (!readerOpen || !chosen?._id) return;

  if (hasDisplayableMetadata(chosen.fullText)) return;

  let cancelled = false;

  const loadFullText = async () => {
    setReaderLoading(true);
    setReaderText("");
    setReaderError("");

    try {
      const data = await loadCatalogDetail("books", chosen._id, chosen);

      if (!cancelled) {
        setChosen((current) => current?._id === chosen._id ? { ...current, ...data } : current);
        setReaderText(data.fullText || "");
      }
    } catch (error) {
      if (!cancelled) {
        setReaderError(error.message);
      }
    } finally {
      if (!cancelled) {
        setReaderLoading(false);
      }
    }
  };

  loadFullText();

  return () => {
    cancelled = true;
  };
}, [readerOpen, chosen?._id, chosen?.fullText]);

  const [readingListNotice, setReadingListNotice] = useState("");

  const [reviews, setReviews] = useState(() =>
    readLocalLibrary("lf-reviews", {})
  );

  const [review, setReview] = useState("");
  const [stars, setStars] = useState(5);
  const [email, setEmail] = useState("");
  const [subscribed, setSubscribed] = useState(false);
  const [tour, setTour] = useState(0);
  const [menu, setMenu] = useState(false);
  const [ebooks, setEbooks] = useState([]);
  const [ebooksTotal, setEbooksTotal] = useState(0);
  const [ebookQuery, setEbookQuery] = useState("");
  const [ebookCategory, setEbookCategory] = useState("All");
  const [ebookSort, setEbookSort] = useState("title");
  const [ebookCategories, setEbookCategories] = useState([]);
  const [selectedEbook, setSelectedEbook] = useState(null);
  const [ebooksLoading, setEbooksLoading] = useState(false);
  const [ebookReaderLoading, setEbookReaderLoading] = useState(false);
  const [ebookReaderError, setEbookReaderError] = useState("");
  const ebookReaderRequest = useRef(0);
  const routeRequest = useRef(0);

  useEffect(() => {
    if (!authUser) {
      localStorage.setItem("lf-favs", JSON.stringify(favs));
      localStorage.setItem("lf-list", JSON.stringify(list));
      localStorage.setItem("lf-reviews", JSON.stringify(reviews));
      return;
    }
    if (!librarySyncReady.current) return;
    const prefix = `lf-user:${authUser.id}`;
    localStorage.setItem(`${prefix}:favs`, JSON.stringify(favs));
    localStorage.setItem(`${prefix}:list`, JSON.stringify(list));
    localStorage.setItem(`${prefix}:reviews`, JSON.stringify(reviews));
    const reviewRows = Object.entries(reviews).flatMap(([bookId, entries]) => entries.map((entry) => ({ bookId, rating: Number(entry.rating), text: String(entry.text || ""), createdAt: entry.createdAt || entry.date })));
    apiFetch("/api/users/me/library", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ favorites: favs.map(String), readingList: list.map(String), reviews: reviewRows }) }).catch(() => {});
  }, [favs, list, reviews, authUser?.id]);

  useEffect(() => {
    let cancelled = false;
    apiFetch("/api/auth/me").then(async (response) => {
      if (!response.ok) return null;
      return (await response.json()).user;
    }).then((user) => { if (!cancelled && user) setAuthUser(user); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!authUser) { librarySyncReady.current = false; return; }
    let cancelled = false;
    librarySyncReady.current = false;
    apiFetch("/api/users/me/library").then(async (response) => {
      if (!response.ok) throw new Error("Could not load your saved library.");
      return response.json();
    }).then(async (saved) => {
      if (cancelled) return;
      const prefix = `lf-user:${authUser.id}`;
      const hasAccountCache = localStorage.getItem(`${prefix}:favs`) !== null || localStorage.getItem(`${prefix}:list`) !== null || localStorage.getItem(`${prefix}:reviews`) !== null;
      const migrateGuestLibrary = !hasAccountCache && localStorage.getItem("lf-guest-library-migrated") !== "true";
      const localFavs = hasAccountCache ? readLocalLibrary(`${prefix}:favs`, []) : migrateGuestLibrary ? readLocalLibrary("lf-favs", []) : [];
      const localList = hasAccountCache ? readLocalLibrary(`${prefix}:list`, []) : migrateGuestLibrary ? readLocalLibrary("lf-list", []) : [];
      const localReviews = hasAccountCache ? readLocalLibrary(`${prefix}:reviews`, {}) : migrateGuestLibrary ? readLocalLibrary("lf-reviews", {}) : {};
      const normalizeLibraryId = (id) => typeof id === "string" && /^\d+$/.test(id) ? Number(id) : id;
      const mergeIds = (local, remote) => [...new Map([...(Array.isArray(local) ? local : []), ...(Array.isArray(remote) ? remote : [])].map(normalizeLibraryId).map((id) => [String(id), id])).values()];
      const mergedFavs = mergeIds(localFavs, saved.favorites);
      const mergedList = mergeIds(localList, saved.readingList);
      const mergedReviews = { ...localReviews };
      for (const item of saved.reviews || []) {
        const current = mergedReviews[item.bookId] || [];
        if (!current.some((entry) => Number(entry.rating) === Number(item.rating) && String(entry.text || "") === String(item.text || ""))) {
          mergedReviews[item.bookId] = [item, ...current];
        }
      }
      setFavs(mergedFavs); setList(mergedList); setReviews(mergedReviews);
      const allReviews = Object.entries(mergedReviews).flatMap(([bookId, entries]) => entries.map((entry) => ({ bookId, rating: Number(entry.rating), text: String(entry.text || ""), createdAt: entry.createdAt || entry.date })));
      localStorage.setItem(`${prefix}:favs`, JSON.stringify(mergedFavs));
      localStorage.setItem(`${prefix}:list`, JSON.stringify(mergedList));
      localStorage.setItem(`${prefix}:reviews`, JSON.stringify(mergedReviews));
      const syncResponse = await apiFetch("/api/users/me/library", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ favorites: mergedFavs.map(String), readingList: mergedList.map(String), reviews: allReviews }) });
      if (!syncResponse.ok) throw new Error("Your saved library could not be synchronized.");
      localStorage.setItem("lf-guest-library-migrated", "true");
      librarySyncReady.current = true;
    }).catch((error) => { if (!cancelled) console.error(error.message); });
    return () => { cancelled = true; };
  }, [authUser?.id]);

  const submitAuth = async (event, mode) => {
    event.preventDefault();
    setAuthMessage("");
    try {
      const response = await apiFetch(`/api/auth/${mode}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: authName, email: authEmail, password: authPassword }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Authentication failed.");
      setAuthUser(result.user); setAuthPassword(""); setAuthMessage("You are signed in."); setPage("Home");
    } catch (error) { setAuthMessage(error.message); }
  };

  const signOut = async () => {
    await apiFetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    setFavs(readLocalLibrary("lf-favs", []));
    setList(readLocalLibrary("lf-list", []));
    setReviews(readLocalLibrary("lf-reviews", {}));
    setAuthUser(null); librarySyncReady.current = false;
  };

  const currentAppRoute = () => window.location.hash.slice(1) || `/page/${encodeURIComponent(page)}`;
  const pushBrowserRoute = (route, previousRoute = currentAppRoute()) => {
    routeRequest.current += 1;
    const normalized = route.startsWith("/") ? route : `/${route}`;
    window.history.replaceState({ ...(window.history.state || {}), librentisRoute: previousRoute, scrollY: window.scrollY }, "");
    window.history.pushState({ librentisRoute: normalized, previousRoute, scrollY: 0 }, "", `#${normalized}`);
    window.scrollTo(0, 0);
  };
  const replaceBrowserRoute = (route) => {
    routeRequest.current += 1;
    const normalized = route.startsWith("/") ? route : `/${route}`;
    window.history.replaceState({ librentisRoute: normalized }, "", `#${normalized}`);
    window.scrollTo(0, 0);
  };
  const backToListing = (section) => {
    const listingRoute = `/page/${encodeURIComponent(section)}`;
    if (window.history.state?.previousRoute === listingRoute) {
      window.history.back();
      return;
    }
    replaceBrowserRoute(listingRoute);
    setPage(section);
    setChosen(null);
    setSelectedAuthor(null);
    setSelectedEbook(null);
    setSelectedResearchPaper(null);
    setReaderOpen(false);
    setEbookReaderOpen(false);
    setResearchReaderOpen(false);
  };

  const chooseBookForDetails = (book) => {
    setReadingListNotice("");
    setChosen(book);
    setPage("Books");
    pushBrowserRoute(`/book/${encodeURIComponent(book._id)}`);
  };

// Research Papers catalogue
const [researchPapers, setResearchPapers] = useState([]);
const [researchPapersTotal, setResearchPapersTotal] = useState(0);
const [papersLoading, setPapersLoading] = useState(false);
const [paperQuery, setPaperQuery] = useState("");
const [paperSubject, setPaperSubject] = useState("All");
const [paperSort, setPaperSort] = useState("year");
const [paperSubjects, setPaperSubjects] = useState([]);
const [selectedResearchPaper, setSelectedResearchPaper] = useState(null);
const [researchPaperLoading, setResearchPaperLoading] = useState(false);
const openResearchPaper = async (paper) => {
  setPage("Research Papers");
  setResearchReaderOpen(false);
  pushBrowserRoute(`/paper/${encodeURIComponent(paper._id)}`);
  const requestId = routeRequest.current;
  setSelectedResearchPaper(paper);
  setResearchPaperLoading(true);
  try {
    const fullPaper = await loadCatalogDetail("papers", paper._id, paper);
    if (requestId === routeRequest.current) setSelectedResearchPaper(fullPaper);
  } catch (error) {
    console.error("Research paper error:", error);
  } finally {
    if (requestId === routeRequest.current) setResearchPaperLoading(false);
  }
};
 useEffect(() => {
  if (page !== "Research Papers") return undefined;
  let cancelled = false;


  const loadResearchPapers = async () => {
    setPapersLoading(true);

    try {
      const result = await loadCatalogPage("papers", {
        page: catalogPage,
        limit: CATALOG_PAGE_SIZE,
        search: paperQuery,
        filters: paperSubject === "All" ? {} : { subject: paperSubject },
        sortBy: paperSort,
        order: paperSort === "title" ? "asc" : "desc",
      });

      const normalizedPapers = result.records.map((paper) => ({
        ...paper,
        id: paper.sourceId,
        title: paper.title,
        author: paper.author,
        subject: paper.subject,
        year: paper.year,
        image: paper.image || "",
        url: paper.url || "",
        description: paper.description || "",
      }));

      if (!cancelled) {
        setResearchPapers(normalizedPapers);
        setResearchPapersTotal(result.total);
      }
    } catch (error) {
      console.error("Research Papers loading error:", error);

      if (!cancelled) {
        setResearchPapers([]);
      }
    } finally {
      if (!cancelled) {
        setPapersLoading(false);
      }
    }
  };

  loadResearchPapers();

  return () => {
    cancelled = true;
  };
}, [page, catalogPage, paperQuery, paperSubject, paperSort]);

useEffect(() => {
  if (page !== "Research Papers") return undefined;
  let cancelled = false;
  apiFetch("/api/research-papers/subjects")
    .then(async (response) => {
      if (!response.ok) throw new Error("Research subjects are unavailable.");
      return response.json();
    })
    .then((subjects) => { if (!cancelled && Array.isArray(subjects)) setPaperSubjects(subjects); })
    .catch((error) => console.error("Research subjects loading error:", error));
  return () => { cancelled = true; };
}, [page]);

// Authors catalogue
const [authors, setAuthors] = useState([]);
const [authorsTotal, setAuthorsTotal] = useState(0);
const [authorsLoading, setAuthorsLoading] = useState(false);
const [authorQuery, setAuthorQuery] = useState("");
const [selectedAuthor, setSelectedAuthor] = useState(null);
  useEffect(() => {
  if (page !== "Authors") return undefined;
  let cancelled = false;
  const loadAuthors = async () => {
    setAuthorsLoading(true);
    try {
      const result = await loadCatalogPage("authors", { page: catalogPage, limit: CATALOG_PAGE_SIZE, search: authorQuery });
      if (!cancelled) { setAuthors(result.records); setAuthorsTotal(result.total); }
    } catch (error) {
      console.error("Authors loading error:", error);
      if (!cancelled) setAuthors([]);
    } finally {
      if (!cancelled) setAuthorsLoading(false);
    }
  };
  loadAuthors();
  const refreshTimer = page === "Authors" ? window.setInterval(loadAuthors, 30000) : null;
  if (page === "Authors") window.addEventListener("focus", loadAuthors);
  return () => {
    cancelled = true;
    if (refreshTimer) window.clearInterval(refreshTimer);
    if (page === "Authors") window.removeEventListener("focus", loadAuthors);
  };
}, [page, catalogPage, authorQuery]);

useEffect(() => {
  if (!selectedAuthor?.name || page !== "Authors") return undefined;
  let cancelled = false;
  const refreshProfile = async () => {
    try {
      const response = await apiFetch(`/api/authors/profile?name=${encodeURIComponent(selectedAuthor.name)}`);
      if (!response.ok) return;
      const profile = await response.json();
      if (!cancelled) setSelectedAuthor(profile);
    } catch (error) {
      console.error("Author profile refresh error:", error);
    }
  };
  const refreshTimer = window.setInterval(refreshProfile, 30000);
  window.addEventListener("focus", refreshProfile);
  return () => {
    cancelled = true;
    window.clearInterval(refreshTimer);
    window.removeEventListener("focus", refreshProfile);
  };
}, [selectedAuthor?.key, selectedAuthor?.name, page]);

useEffect(() => {
  if (page !== "E-Books") return undefined;
  let cancelled = false;
  const loadEbooks = async () => {
    setEbooksLoading(true);
    try {
      const result = await loadCatalogPage("ebooks", {
        page: catalogPage,
        limit: CATALOG_PAGE_SIZE,
        search: ebookQuery,
        filters: ebookCategory === "All" ? {} : { category: ebookCategory },
        sortBy: ebookSort,
        order: ebookSort === "title" ? "asc" : "desc",
      });
      const normalizedEbooks = result.records.map((book) => ({
        ...book,
        id: book.openLibraryId,
        title: book.title,
        author: book.author,
        year: book.year,
        cover: book.cover || "",
        category: book.category,
        subjects: book.subjects || [],
        readUrl: book.readUrl || "",
      }));
      if (!cancelled) {
        setEbooks(normalizedEbooks);
        setEbooksTotal(result.total);
      }
    } catch (error) {
      console.error("E-Books loading error:", error);
      if (!cancelled) setEbooks([]);
    } finally {
      if (!cancelled) setEbooksLoading(false);
    }
  };
  loadEbooks();
  return () => { cancelled = true; };
}, [page, catalogPage, ebookQuery, ebookCategory, ebookSort]);

useEffect(() => {
  if (page !== "E-Books") return undefined;
  let cancelled = false;
  apiFetch("/api/ebooks/categories")
    .then(async (response) => {
      if (!response.ok) throw new Error("E-Book categories are unavailable.");
      return response.json();
    })
    .then((categories) => { if (!cancelled && Array.isArray(categories)) setEbookCategories(categories); })
    .catch((error) => console.error("E-Book categories loading error:", error));
  return () => { cancelled = true; };
}, [page]);

const filtered = booksData;

const newestBooks = useMemo(() => [...booksData].sort((a, b) => {
  const dateA = Date.parse(a.updatedAt || a.createdAt || "") || Number(a.year) || 0;
  const dateB = Date.parse(b.updatedAt || b.createdAt || "") || Number(b.year) || 0;
  return dateB - dateA;
}), [booksData]);

const trendingBooks = useMemo(() => {
  const tagged = booksData.filter((book) => book.trending);
  const rated = [...booksData].filter((book) => book.rating > 0).sort((a, b) => b.rating - a.rating);
  const priority = tagged.length ? tagged : rated;
  const selectedIds = new Set(priority.map((book) => book._id));
  return [...priority, ...newestBooks.filter((book) => !selectedIds.has(book._id))].slice(0, 4);
}, [booksData, newestBooks]);

const newArrivals = useMemo(() => {
  const tagged = booksData.filter((book) => book.isNew);
  return (tagged.length ? tagged : newestBooks).slice(0, Math.max(4, tagged.length));
}, [booksData, newestBooks]);

  const go = p => {
    ebookReaderRequest.current += 1;
    setCatalogPage(1);
    pushBrowserRoute(`/page/${encodeURIComponent(p)}`);
    setPage(p);
    setChosen(null);
    setSelectedAuthor(null);
    setSelectedEbook(null);
    setSelectedResearchPaper(null);
    setReaderOpen(false);
    setEbookReaderOpen(false);
    setResearchReaderOpen(false);
    setEbookReaderLoading(false);
    setEbookReaderError("");
    setMenu(false);
    window.scrollTo(0, 0);
  };

  const toggle = (arr, set, id) =>
    set(old => old.includes(id) ? old.filter(x => x !== id) : [...old, id]);

  const addChosenBookToReadingList = () => {
    if (!chosen) return;
    if (list.includes(chosen.id)) {
      setReadingListNotice(`"${chosen.title}" is already in your Reading List.`);
      return;
    }
    setList((current) => current.includes(chosen.id) ? current : [...current, chosen.id]);
    setReadingListNotice(`Added "${chosen.title}" to your Reading List.`);
  };

  const removeChosenBookFromReadingList = () => {
    if (!chosen) return;
    setList((current) => current.filter((id) => id !== chosen.id));
    setReadingListNotice(`Removed "${chosen.title}" from your Reading List.`);
  };

const nav = [
  "Home",
  "Books",
  "E-Books",
  "Research Papers",
  "Authors",
  "Donate a Book",
  "About",
  "Services",
  "Events & Blog",
  "Virtual Tour",
  "Contact",
  "Signup",
  "Login"
];

  const header = (tag, title, desc, action) => (
    <div className="section-head">
      <div>
        <small className="eyebrow">{tag}</small>
        <h2>{title}</h2>
        {desc && <p>{desc}</p>}
      </div>
      {action}
    </div>
  );

  const card = b => (
    <article className="book-card" key={b.id}>
      <div
        className="book-art"
        onClick={() => {
          chooseBookForDetails(b);
          window.scrollTo(0, 0);
        }}
      >
        <Cover b={b} />
        {b.isNew && <label className="new">NEW</label>}
        <button
          className={"heart " + (favs.includes(b.id) ? "on" : "")}
          aria-label={favs.includes(b.id) ? "Remove from favourites" : "Add to favourites"}
          onClick={e => {
            e.stopPropagation();
            toggle(favs, setFavs, b.id);
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 8.8c0 5.1-8.8 10.2-8.8 10.2S3.2 13.9 3.2 8.8A4.3 4.3 0 0 1 12 6.5a4.3 4.3 0 0 1 8.8 2.3Z" /></svg>
        </button>
      </div>

      <div className="book-info">
        {hasDisplayableMetadata(b.category) && <small className="eyebrow">{b.category}</small>}
        <h3 onClick={() => chooseBookForDetails(b)}>{b.title}</h3>
        {hasDisplayableMetadata(b.author) && <p>{b.author}</p>}
        <div className="book-foot">
          {hasDisplayableMetadata(b.rating) && <b>Rating: {b.rating.toFixed(1)}</b>}
          <button onClick={() => chooseBookForDetails(b)}>Details</button>
        </div>
      </div>
    </article>
  );

  const grid = a =>
    a.length ? (
      <div className="book-grid">{a.map(card)}</div>
    ) : (
      <div className="empty">
        <h3>No books found</h3>
        <p>Try another search or category.</p>
      </div>
    );

  const articles = (
    <div className="post-grid">
      {posts.map((p, i) => (
        <article className="post" key={p[0]}>
          <div className={"post-art p" + i}>
            <img src={["/images/optimized/reading-cafe-optimized.jpg", "/images/optimized/study-desk-optimized.jpg", "/images/optimized/library-community-optimized.jpg"][i]} alt="" loading="lazy" />
            <b>0{i + 1}</b>
            <strong>{["MAKE TIME FOR STORIES","TIMELESS READS","MEET A NEW VOICE"][i]}</strong>
          </div>
          <small className="eyebrow">{p[1]}</small>
          <h3>{p[0]}</h3>
          <p>{p[2]}</p>
        </article>
      ))}
    </div>
  );
 const openAuthorProfile = async (author) => {
  let requestId;
  try {
    setPage("Authors");
    pushBrowserRoute(`/author/${encodeURIComponent(author.name)}`);
    requestId = routeRequest.current;
    setAuthorsLoading(true);
    const response = await apiFetch(`/api/authors/profile?name=${encodeURIComponent(author.name)}`);
    if (!response.ok) throw new Error("Author profile could not be loaded.");
    const profile = await response.json();
    if (requestId === routeRequest.current) setSelectedAuthor(profile);
    window.scrollTo(0, 0);
  } catch (error) {
    console.error("Author profile error:", error);
  } finally {
    if (requestId === routeRequest.current) setAuthorsLoading(false);
  }
};

const openEBookDetails = async (book, openReader = false) => {
  const requestId = ++ebookReaderRequest.current;
  setPage("E-Books");
  pushBrowserRoute(`/ebook/${encodeURIComponent(book._id)}`);
  if (openReader) pushBrowserRoute(`/ebook/${encodeURIComponent(book._id)}/read`);
  setSelectedEbook(null);
  setEbookReaderOpen(openReader);
  setEbookReaderError("");
  setEbookReaderLoading(true);
  setSelectedEbook(book);

  try {
    const completeBook = await loadCatalogDetail("ebooks", book._id, book);
    if (requestId === ebookReaderRequest.current) setSelectedEbook(completeBook);
  } catch (error) {
    console.error("E-Book reader error:", error);
    if (requestId === ebookReaderRequest.current) setEbookReaderError(error.message || "The eBook could not be loaded.");
  } finally {
    if (requestId === ebookReaderRequest.current) setEbookReaderLoading(false);
  }
};

const openEBookReader = (book) => openEBookDetails(book, true);

const startBookReading = () => {
  if (!chosen) return;
  pushBrowserRoute(`/book/${encodeURIComponent(chosen._id)}/read`);
  setReaderError("");
  setReaderLoading(true);
  setReaderOpen(true);
};

const closeBookReader = () => {
  if (!chosen) { backToListing("Books"); return; }
  const detailRoute = `/book/${encodeURIComponent(chosen._id)}`;
  if (window.history.state?.previousRoute === detailRoute) window.history.back();
  else {
    replaceBrowserRoute(detailRoute);
    setReaderOpen(false);
  }
};

const startResearchReading = () => {
  if (!selectedResearchPaper) return;
  pushBrowserRoute(`/paper/${encodeURIComponent(selectedResearchPaper._id)}/read`);
  setResearchReaderOpen(true);
};

const closeResearchReader = () => {
  if (!selectedResearchPaper) { backToListing("Research Papers"); return; }
  const detailRoute = `/paper/${encodeURIComponent(selectedResearchPaper._id)}`;
  if (window.history.state?.previousRoute === detailRoute) window.history.back();
  else {
    replaceBrowserRoute(detailRoute);
    setResearchReaderOpen(false);
  }
};

const startEBookReading = () => {
  if (!selectedEbook) return;
  pushBrowserRoute(`/ebook/${encodeURIComponent(selectedEbook._id)}/read`);
  setEbookReaderOpen(true);
};

const closeEBookReader = () => {
  if (!selectedEbook) { backToListing("E-Books"); return; }
  const detailRoute = `/ebook/${encodeURIComponent(selectedEbook._id)}`;
  if (window.history.state?.previousRoute === detailRoute) window.history.back();
  else {
    replaceBrowserRoute(detailRoute);
    setEbookReaderOpen(false);
  }
};

const openAuthorCatalogItem = async (item) => {
  try {
    if (item.type === "ebook") {
      setSelectedAuthor(null);
      await openEBookDetails(item);
      return;
    } else {
      setReadingListNotice("");
      const book = {
        ...item,
        id: item.originalId,
        isbn: item.isbn || "",
        color: item.color || "#e8d8bb",
        pages: item.pages || 0,
        year: item.year || 0,
        rating: Number(item.rating) || 0,
        description: item.description || "",
      };
      chooseBookForDetails(book);
    }
    setSelectedAuthor(null);
    window.scrollTo(0, 0);
  } catch (error) {
    console.error("Catalog item error:", error);
  }
};

const restoreBrowserRoute = useCallback(async () => {
  const routeId = ++routeRequest.current;
  ebookReaderRequest.current += 1;
  const rawRoute = window.location.hash.slice(1).replace(/^\/+/, "");
  const parts = rawRoute.split("/").filter(Boolean).map((part) => {
    try { return decodeURIComponent(part); } catch { return part; }
  });
  const [type, identity, mode] = parts;
  const readMode = mode === "read";
  setChosen(null);
  setSelectedAuthor(null);
  setSelectedEbook(null);
  setSelectedResearchPaper(null);
  setReaderOpen(false);
  setEbookReaderOpen(false);
  setResearchReaderOpen(false);
  setEbookReaderLoading(false);
  setEbookReaderError("");
  setReaderLoading(false);
  setReaderError("");
  setMenu(false);

  if (type === "page" && identity) {
    setPage(identity);
    window.scrollTo(0, Number(window.history.state?.scrollY) || 0);
    return;
  }
  if (!type || !identity) {
    setPage("Home");
    return;
  }

  window.scrollTo(0, 0);
  if (type === "book") {
    setPage("Books");
    setReaderLoading(readMode);
    try {
      const data = await loadCatalogDetail("books", identity);
      if (routeId !== routeRequest.current) return;
      setChosen({ ...data, id: data.originalId, cover: data.cover || "", color: data.color || "#e8d8bb", pages: data.pages ?? null, rating: Number(data.rating) || 0, description: data.description || "" });
      setReaderOpen(readMode);
      setReaderText(readMode ? data.fullText || "" : "");
      setReaderLoading(false);
    } catch (error) {
      if (routeId === routeRequest.current) {
        setReaderError(error.message || "Book details could not be loaded.");
        setReaderLoading(false);
      }
    }
    return;
  }
  if (type === "ebook") {
    setPage("E-Books");
    setEbookReaderLoading(true);
    try {
      const book = await loadCatalogDetail("ebooks", identity);
      if (routeId !== routeRequest.current) return;
      setSelectedEbook(book);
      setEbookReaderOpen(readMode);
      setEbookReaderLoading(false);
    } catch (error) {
      if (routeId === routeRequest.current) {
        setEbookReaderError(error.message || "E-Book details could not be loaded.");
        setEbookReaderLoading(false);
      }
    }
    return;
  }
  if (type === "paper") {
    setPage("Research Papers");
    setResearchPaperLoading(true);
    try {
      const paper = await loadCatalogDetail("papers", identity);
      if (routeId !== routeRequest.current) return;
      setSelectedResearchPaper(paper);
      setResearchReaderOpen(readMode);
      setResearchPaperLoading(false);
    } catch (error) {
      if (routeId === routeRequest.current) {
        setResearchPaperLoading(false);
        console.error("Research paper detail error:", error);
      }
    }
    return;
  }
  if (type === "author") {
    setPage("Authors");
    setAuthorsLoading(true);
    try {
      const response = await apiFetch(`/api/authors/profile?name=${encodeURIComponent(identity)}`);
      if (!response.ok) throw new Error("Author profile could not be loaded.");
      const author = await response.json();
      if (routeId === routeRequest.current) setSelectedAuthor(author);
    } catch (error) {
      console.error("Author profile error:", error);
    } finally {
      if (routeId === routeRequest.current) setAuthorsLoading(false);
    }
  }
}, []);

useEffect(() => {
  window.history.scrollRestoration = "manual";
  window.addEventListener("popstate", restoreBrowserRoute);
  const restoreTimer = window.setTimeout(() => {
    if (window.location.hash) restoreBrowserRoute();
  }, 0);
  return () => {
    window.clearTimeout(restoreTimer);
    window.removeEventListener("popstate", restoreBrowserRoute);
  };
}, [restoreBrowserRoute]);

let content;
if (readerOpen && chosen) {
  content = <PremiumBookReader key={`book-${chosen._id}`} item={chosen} readerType="book" fullText={readerText} loading={readerLoading} error={readerError} onBack={closeBookReader} />;
} else if (ebookReaderLoading) {
  content = (
    <main className="ebook-reader-page ebook-reader-state" role="status" aria-live="polite">
      <div className="ebook-reader-topbar"><BackButton onClick={closeEBookReader}>Back to E-Books</BackButton><span className="ebook-reader-brand"><i aria-hidden="true">L</i> LIBRENTIS READER</span></div>
      <div className="ebook-reader-message"><span className="ebook-reader-spinner" aria-hidden="true"/><small className="eyebrow">OPENING YOUR BOOK</small><h1>Preparing your reading space…</h1><p>Loading the stored eBook content from Librentis.</p></div>
    </main>
  );
} else if (ebookReaderError) {
  content = (
    <main className="ebook-reader-page ebook-reader-state">
      <div className="ebook-reader-topbar"><BackButton onClick={closeEBookReader}>Back to E-Books</BackButton><span className="ebook-reader-brand"><i aria-hidden="true">L</i> LIBRENTIS READER</span></div>
      <div className="ebook-reader-message ebook-reader-error" role="alert"><small className="eyebrow">BOOK UNAVAILABLE</small><h1>We couldn’t open this eBook.</h1><p>{ebookReaderError}</p><button className="btn" type="button" onClick={closeEBookReader}>Return to E-Books</button></div>
    </main>
  );
} else if (selectedResearchPaper && researchReaderOpen) {
  content = <PremiumBookReader key={`paper-${selectedResearchPaper._id}`} item={selectedResearchPaper} readerType="paper" fullText={selectedResearchPaper.fullText} loading={researchPaperLoading} onBack={closeResearchReader} />;
} else if (selectedResearchPaper) {
  content = (
    <main className="container detail content-detail-page">
      <BackButton onClick={() => backToListing("Research Papers")}>Back to Research Papers</BackButton>
      <section className="content-detail-grid">
        <div className="content-detail-art research-detail-cover"><ResearchPaperCover paper={selectedResearchPaper} /></div>
        <div className="content-detail-copy">
          <small className="eyebrow">RESEARCH PAPER{hasDisplayableMetadata(selectedResearchPaper.subject) ? ` · ${selectedResearchPaper.subject}` : ""}</small>
          <h1>{selectedResearchPaper.title}</h1>
          {hasDisplayableMetadata(selectedResearchPaper.author) && <p className="content-detail-author">{selectedResearchPaper.author}</p>}
          {hasDisplayableMetadata(selectedResearchPaper.description) && <p className="description">{selectedResearchPaper.description}</p>}
          <div className="facts">
            {hasDisplayableMetadata(selectedResearchPaper.year) && <span>Year<b>{selectedResearchPaper.year}</b></span>}
            {hasDisplayableMetadata(selectedResearchPaper.journal || selectedResearchPaper.publication) && <span>Publication<b>{selectedResearchPaper.journal || selectedResearchPaper.publication}</b></span>}
          </div>
          <button className="btn" type="button" onClick={startResearchReading}>Read Paper</button>
        </div>
      </section>
    </main>
  );
} else if (selectedEbook) {
  content = ebookReaderOpen ? (
    <PremiumBookReader key={`ebook-${selectedEbook._id}`} item={selectedEbook} readerType="ebook" fullText={selectedEbook.fullText} onBack={closeEBookReader} />
  ) : (
    <main className="container detail content-detail-page">
      <BackButton onClick={() => backToListing("E-Books")}>Back to E-Books</BackButton>
      <section className="content-detail-grid">
        <div className="content-detail-art ebook-detail-art"><EBookCover book={selectedEbook} detail /></div>
        <div className="content-detail-copy">
          <small className="eyebrow">E-BOOK{hasDisplayableMetadata(selectedEbook.category) ? ` · ${selectedEbook.category}` : ""}</small>
          <h1>{selectedEbook.title}</h1>
          {hasDisplayableMetadata(selectedEbook.author) && <p className="content-detail-author">{selectedEbook.author}</p>}
          {hasDisplayableMetadata(selectedEbook.description) && <p className="description">{selectedEbook.description}</p>}
          <div className="facts">
            {hasDisplayableMetadata(selectedEbook.year) && <span>Year<b>{selectedEbook.year}</b></span>}
            {hasDisplayableMetadata(selectedEbook.fullTextAvailable) && <span>Full text<b>{selectedEbook.fullTextAvailable ? "Available in Librentis" : "Unavailable"}</b></span>}
            {hasDisplayableMetadata(selectedEbook.contentLicense) && <span>License<b>{selectedEbook.contentLicense}</b></span>}
          </div>
          <button className="btn" type="button" onClick={startEBookReading}>Read Book</button>
        </div>
      </section>
    </main>
  );
} else if (selectedAuthor) {
  const catalogCard = (item) => (
    <article className="author-work-card" key={`${item.type}-${item._id}`}>
      <button className="author-work-cover" onClick={() => openAuthorCatalogItem(item)} aria-label={`Open ${item.title}`}>
        <CatalogWorkCover item={item} />
      </button>
      <div className="author-work-info">
        {hasDisplayableMetadata(item.category) && <small className="eyebrow">{item.category}</small>}
        <h3>{item.title}</h3>
        <p>{item.author}</p>
        <button className="btn outline" onClick={() => openAuthorCatalogItem(item)}>View {item.type === "ebook" ? "E-Book" : "Book"}</button>
      </div>
    </article>
  );
  content = (
    <main className="container content author-profile-page">
      <BackButton onClick={() => backToListing("Authors")}>Back to Authors</BackButton>
      <section className="author-profile-hero">
        <div className="author-profile-photo" style={{ "--author-hue": getNameHue(selectedAuthor.name) }}><AuthorPhoto author={selectedAuthor} /></div>
        <div className="author-profile-copy">
          <small className="eyebrow">AUTHOR PROFILE</small>
          <h1>{selectedAuthor.name}</h1>
          {hasDisplayableMetadata(selectedAuthor.bio) && <p>{selectedAuthor.bio}</p>}
          <strong>{selectedAuthor.totalCount} available {selectedAuthor.totalCount === 1 ? "title" : "titles"}</strong>
          <div className="author-profile-counts">
            <span>{selectedAuthor.books.length} {selectedAuthor.books.length === 1 ? "Book" : "Books"}</span>
            <span>{selectedAuthor.ebooks.length} {selectedAuthor.ebooks.length === 1 ? "E-Book" : "E-Books"}</span>
          </div>
        </div>
      </section>
      {selectedAuthor.books.length > 0 && <section className="author-works-section"><div className="section-head"><div><small className="eyebrow">PRINT COLLECTION</small><h2>Books</h2></div></div><div className="author-work-grid">{selectedAuthor.books.map(catalogCard)}</div></section>}
      {selectedAuthor.ebooks.length > 0 && <section className="author-works-section"><div className="section-head"><div><small className="eyebrow">DIGITAL COLLECTION</small><h2>E-Books</h2></div></div><div className="author-work-grid">{selectedAuthor.ebooks.map(catalogCard)}</div></section>}
    </main>
  );
} else if (chosen) {

    const rs = reviews[chosen.id] || [];

    content = (
      <main className="container detail content-detail-page">
        <BackButton onClick={() => backToListing("Books")}>Back to Books</BackButton>

        <div className="detail-grid">
          <div className="detail-art">
            <Cover b={chosen} large />
          </div>

          <div className="content-detail-copy">
            <small className="eyebrow">{hasDisplayableMetadata(chosen.category) ? chosen.category : "BOOK"}</small>
            <h1>{chosen.title}</h1>
            {hasDisplayableMetadata(chosen.author) && <p className="muted">By {chosen.author}</p>}
            {hasDisplayableMetadata(chosen.rating) && <p className="stars">Rating: {chosen.rating.toFixed(1)} · {rs.length} community reviews</p>}
            {hasDisplayableMetadata(chosen.description) && <p className="description">{chosen.description}</p>}

            <div className="facts">
              {hasDisplayableMetadata(chosen.isbn) && <span>ISBN<b>{chosen.isbn}</b></span>}
              {hasDisplayableMetadata(chosen.pages) && <span>Pages<b>{chosen.pages}</b></span>}
              {hasDisplayableMetadata(chosen.year) && <span>Year<b>{chosen.year}</b></span>}
            </div>

            <button className="btn" onClick={() => toggle(favs, setFavs, chosen.id)}>
              {favs.includes(chosen.id) ? "Saved to favourites" : "Add to favourites"}
            </button>

<button
  className="btn" style={{ marginLeft: "16px" }}
  onClick={startBookReading}
>
Read Book</button>


            {" "}

                        <div className="reading-list-actions">
              <button className="btn outline reading-list-toggle" onClick={addChosenBookToReadingList}>
                {list.includes(chosen.id) ? (
                  <><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4.3 4.3L19 6.8" /></svg>Reading List</>
                ) : (
                  <><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4.5h12v16l-6-3.8-6 3.8z" /><path d="M12 8v6m-3-3h6" /></svg>Add to Reading List</>
                )}
              </button>
              {list.includes(chosen.id) && <button className="btn outline reading-list-remove" onClick={removeChosenBookFromReadingList}>Remove from Reading List</button>}
            </div>
            {readingListNotice && <p className="reading-list-status" role="status" aria-live="polite">{readingListNotice}</p>}
          </div>
        </div>

        <section className="reviews">
          <h2>Ratings & reviews</h2>

          <form
            onSubmit={e => {
              e.preventDefault();

              if (review.trim()) {
                setReviews(o => ({
                  ...o,
                  [chosen.id]: [
                    {
                      text: review,
                      rating: stars,
                      date: new Date().toLocaleDateString()
                    },
                    ...(o[chosen.id] || [])
                  ]
                }));

                setReview("");
              }
            }}
          >
            <label>
              Your rating
              <select value={stars} onChange={e => setStars(+e.target.value)}>
                {[5,4,3,2,1].map(n => <option key={n}>{n}</option>)}
              </select>
            </label>

            <textarea
              value={review}
              onChange={e => setReview(e.target.value)}
              placeholder="Share your thoughts about this book..."
              required
            />

            <button className="btn">Post review</button>
          </form>

          {rs.length ? rs.map((r, i) => (
            <p className="review" key={i}>
              <b>Reader review - {r.rating} / 5</b>
              <small>{r.date}</small>
              <br />
              {r.text}
            </p>
          )) : <p className="muted">Be the first to review this book.</p>}
        </section>
      </main>
    );
  }
else if (page === "Signup") {
  content = (
    <main className="container auth-page">
      <div className="auth-card">
        <small className="eyebrow">JOIN LIBRENTIS</small>
        <h1>Create Your Account</h1>
        <p>Join our reading community and explore new books.</p>

        <form onSubmit={(e) => submitAuth(e, "register")}>
          <label>Full Name</label>
          <input type="text" placeholder="Enter your full name" value={authName} onChange={(e) => setAuthName(e.target.value)} minLength={2} maxLength={100} required />

          <label>Email Address</label>
          <input type="email" placeholder="Enter your email" value={authEmail} onChange={(e) => setAuthEmail(e.target.value)} required />

          <label>Password</label>
          <input type="password" placeholder="Use at least 10 characters" value={authPassword} onChange={(e) => setAuthPassword(e.target.value)} minLength={10} maxLength={128} required />

          <button className="btn" type="submit">Create Account</button>
        </form>
        {authMessage && <p role="status">{authMessage}</p>}

        <p>Already have an account?
          <button className="auth-link" onClick={() => go("Login")}> Login</button>
        </p>
      </div>
    </main>
  );
}

else if (page === "Login") {
  content = (
    <main className="container auth-page">
      <div className="auth-card">
        <small className="eyebrow">WELCOME BACK</small>
        <h1>Login to Librentis</h1>
        <p>Continue your reading journey with us.</p>

        <form onSubmit={(e) => submitAuth(e, "login")}>
          <label>Email Address</label>
          <input type="email" placeholder="Enter your email" value={authEmail} onChange={(e) => setAuthEmail(e.target.value)} required />

          <label>Password</label>
          <input type="password" placeholder="Enter your password" value={authPassword} onChange={(e) => setAuthPassword(e.target.value)} required />

          <button className="btn" type="submit">Login</button>
        </form>
        {authMessage && <p role="status">{authMessage}</p>}

        <p>Don't have an account?
          <button className="auth-link" onClick={() => go("Signup")}> Sign Up</button>
        </p>
      </div>
    </main>
  );
}
  else if (page === "Home") {
    content = (
      <>
        <section className="hero container">
          <div>
            <small className="eyebrow">A WORLD OF STORIES, ONE PLACE</small>
            <h1>Find your next <em>favourite</em> chapter.</h1>
            <p>
              Discover thoughtful reads, timeless classics, and fresh perspectives.
              Your next great read is waiting at Librentis.
            </p>
            <button className="btn" onClick={() => go("Books")}>
              Explore the collection</button>
            {" "}
            <button className="btn outline" onClick={() => go("Virtual Tour")}>
              Take a virtual tour
            </button>
            <p className="hero-note">A calm place for curious minds.</p>
          </div>

          <div className="hero-visual"><img className="hero-image" src="/images/optimized/library-modern-optimized.jpg" alt="A modern library reading room lined with bookshelves" fetchPriority="high" /><div className="hero-image-caption"><small>THE LIBRENTIS COLLECTION</small><strong>A world of stories,<br />within reach.</strong></div><span className="hero-image-index">01 <i /> 04</span></div>
        </section>

        <div className="stats">
          <div><b>{booksData.length.toLocaleString()}</b><span>Books to explore</span></div>
          <div><b>{Math.max(cats.length - 1, 0)}</b><span>Reading categories</span></div>
          <div><b>Anytime</b><span>Your reading space</span></div>
          <div><b>Curated</b><span>For curious minds</span></div>
        </div>

        <section className="section container">
          {header(
            "A GOOD PLACE TO BEGIN",
            "Trending this week",
            "Reader favourites and stories making their way onto more bookshelves.",
            <button className="link" onClick={() => go("Popular Books")}>View all</button>
          )}
{grid(trendingBooks)}
        </section>

        <section className="feature">
          <div className="container feature-inner">
            <div>
              <small className="eyebrow">FRESH OFF THE SHELF</small>
              <h2>New stories.<br /><em>New perspectives.</em></h2>
              <p>Meet the latest additions to our growing collection.</p>
              <button className="btn light" onClick={() => go("New Arrivals")}>
                Discover new arrivals</button>
            </div>
            <div className="feature-books">
{newArrivals.slice(0, 3).map(b => <Cover b={b} key={b.id} />)}
            </div>
          </div>
        </section>

        <section className="section container">
          {header(
            "FROM THE READING ROOM",
            "Ideas worth turning a page for",
            "Notes, recommendations, and inspiration for your reading life.",
            <button className="link" onClick={() => go("Events & Blog")}>Read the journal</button>
          )}
          {articles}
        </section>
      </>
    );
  }

  else if (["Books","Categories","New Arrivals","Popular Books","Favourites","Reading List"].includes(page)) {
    let a =
page === "New Arrivals" ? booksData.filter(b => b.isNew) :
page === "Popular Books" ? booksData.filter(b => b.trending) :
page === "Favourites" ? booksData.filter(b => favs.includes(b.id)) :
page === "Reading List" ? booksData.filter(b => list.includes(b.id)) :
      filtered;
    const bookPageCount = Math.max(1, Math.ceil(booksTotal / CATALOG_PAGE_SIZE));
    const visibleBookPage = Math.min(catalogPage, bookPageCount);
    const visibleBooks = a;

    content = (
      <main className="container catalog">
        <div className="page-title">
          <small className="eyebrow">THE LIBRENTIS COLLECTION</small>
          <h1>
            {({
              Books:"Find a book that moves you.",
              Categories:"Explore by interest.",
              Favourites:"Your saved stories.",
              "Reading List":"Your reading list.",
              "New Arrivals":"Fresh from the shelf.",
              "Popular Books":"Reader favourites."
            })[page]}
          </h1>
          <p>Browse stories, ideas, and knowledge for every curious mind.</p>
        </div>

        {["Books","Categories"].includes(page) && (
          <div className="tools">
            <input
              value={query}
              onChange={e => { setQuery(e.target.value); setCatalogPage(1); }}
              placeholder="Search by title, author, ISBN or subject..."
            />

            <select value={cat} onChange={e => { setCat(e.target.value); setCatalogPage(1); }}>
              {cats.map(c => <option key={c}>{c}</option>)}
            </select>

            <select value={sort} onChange={e => { setSort(e.target.value); setCatalogPage(1); }}>
              <option value="featured">Featured</option>
              <option value="title">Title A-Z</option>
              <option value="rating">Top rated</option>
              <option value="new">Newest</option>
            </select>
          </div>
        )}

        {page === "Categories" && (
          <div className="pills">
            {cats.slice(1).map(c => (
              <button key={c} onClick={() => { setCat(c); setPage("Books"); setCatalogPage(1); }}>
                {c}
              </button>
            ))}
          </div>
        )}

        <p className="result-count">
          {booksTotal.toLocaleString()} {booksTotal === 1 ? "book" : "books"} in this view
        </p>

{booksLoading && booksData.length === 0 ? (
  <div className="empty" role="status"><h3>Loading the catalog…</h3><p>Gathering available titles.</p></div>
) : (
  <>
    <CatalogPagination page={visibleBookPage} total={booksTotal} onPageChange={setCatalogPage} label="Books" />
    {grid(visibleBooks)}
    <CatalogPagination page={visibleBookPage} total={booksTotal} onPageChange={setCatalogPage} label="Books" />
  </>
)}
      </main>
    );
  }

  else if (page === "About") {
    content = (
      <main className="container content">
        <div className="page-title">
          <small className="eyebrow">OUR STORY</small>
          <h1>A little space for <em>big ideas.</em></h1>
          <p>
            Librentis is a welcoming digital library concept built around the
            simple joy of discovering a good book.
          </p>
        </div>

        <div className="about-grid">
          <div className="about-art"><img src="/images/library/grand-reading-room.jpg" alt="The grand reading room at a historic public library" loading="lazy" /><span className="about-art-label">A PLACE TO PAUSE</span><strong>Every book<br />opens a door.</strong></div>

          <div>
            <h2>Reading brings us closer to new worlds.</h2>
            <p>
              We believe a library should feel inviting, easy to explore, and full
              of possibility. Librentis brings books, reading inspiration, and
              community moments together in one calm digital space.
            </p>
            <button className="btn" onClick={() => go("Books")}>Explore books</button>
          </div>
        </div>
      </main>
    );
  }

  else if (page === "Services") {
    content = (
      <main className="container content">
        <div className="page-title">
          <small className="eyebrow">WHAT YOU CAN DO</small>
          <h1>More ways to enjoy <em>reading.</em></h1>
          <p>Explore tools and experiences designed to make discovering books easier.</p>
        </div>

        <div className="services">
          {[
            ["01","Discover & search","Find titles by name, author, ISBN, or subject."],
            ["02","Personal collections","Save favourites and build a reading list."],
            ["03","Reader reviews","Explore ratings and share your thoughts."],
            ["04","Reading inspiration","Browse new arrivals, trending titles, and events."],
            ["05","Virtual tour","Take a guided look around Librentis."],
            ["06","Stay connected","Subscribe for reading ideas and updates."]
          ].map(x => (
            <article key={x[0]}>
              <small>{x[0]}</small>
              <h3>{x[1]}</h3>
              <p>{x[2]}</p>
            </article>
          ))}
        </div>
        <section className="services-feature">
          <img src="/images/optimized/study-desk-optimized.jpg" alt="A quiet study desk with research books and notes" loading="lazy" />
          <div><small className="eyebrow">A BETTER WAY TO EXPLORE</small><h2>Find your next idea, then follow it.</h2><p>Search the catalog, save what interests you, and read wherever you are.</p><button className="btn" onClick={() => go("Books")}>Explore the collection</button></div>
        </section>
      </main>
    );
  }

  else if (page === "Events & Blog") {
    content = (
      <main className="container content">
        <div className="page-title">
          <small className="eyebrow">THE READING ROOM</small>
          <h1>Stories, ideas & <em>gatherings.</em></h1>
          <p>Reading inspiration and community moments from Librentis.</p>
        </div>

        {articles}

        <h2 className="subhead">Upcoming events</h2>

        {events.map((e, index) => (
          <article className="event" key={e[0]}>
            <img src={["/images/optimized/library-community-optimized.jpg", "/images/optimized/study-desk-optimized.jpg", "/images/optimized/reading-cafe-optimized.jpg"][index]} alt="" loading="lazy" />
            <b>{e[1]}</b>
            <div>
              <h3>{e[0]}</h3>
              <p>{e[2]}</p>
            </div>
            <button
              className="btn outline"
              onClick={() => alert("Thanks for your interest! This is a prototype.")}
            >
              I'm interested
            </button>
          </article>
        ))}
      </main>
    );
  }

  else if (page === "Virtual Tour") {
    content = (
      <main className="container content">
        <div className="page-title">
          <small className="eyebrow">STEP INSIDE</small>
          <h1>Your library, <em>wherever you are.</em></h1>
          <p>Take a short guided tour of the Librentis experience.</p>
        </div>

        <div className="tour">
          <div className="tour-art"><img src="/images/library/grand-reading-room.jpg" alt="A bright, spacious library reading hall" loading="lazy" /><img src="/images/virtual-tour/cozy-reading-space.jpg" alt="A welcoming community reading space" loading="lazy" /><img src="/images/optimized/library-modern-optimized.jpg" alt="Modern library bookshelves and browsing area" loading="lazy" /></div>

          <div>
            <small className="eyebrow">GUIDED TOUR / {tour + 1} OF 4</small>
            <h2>
              {[
                "Welcome to Librentis",
                "Discover your next read",
                "Make it your own",
                "Stay inspired"
              ][tour]}
            </h2>
            <p>
              {[
                "A welcoming space to explore books and reading inspiration.",
                "Search by title, author, ISBN, or subject.",
                "Save favourites, create reading lists, and share reviews.",
                "Find new arrivals, trending stories, events, and updates."
              ][tour]}
            </p>

            <button className="btn outline" disabled={!tour} onClick={() => setTour(t => t - 1)}>
              Previous
            </button>

            {" "}

            <button className="btn" onClick={() => tour === 3 ? go("Books") : setTour(t => t + 1)}>
              {tour === 3 ? "Explore books" : "Next step"}
            </button>

            <div className="dots">
              {[0,1,2,3].map(n => (
                <button
                  key={n}
                  className={tour === n ? "active" : ""}
                  onClick={() => setTour(n)}
                  aria-label={`Tour step ${n + 1}`}
                />
              ))}
            </div>
          </div>
        </div>
      </main>
    );
  }



else if (page === "E-Books") {
  const ebookPageCount = Math.max(1, Math.ceil(ebooksTotal / CATALOG_PAGE_SIZE));
  const visibleEbookPage = Math.min(catalogPage, ebookPageCount);
  const visibleEbooks = ebooks;
  content = (
    <main className="container content">
      <div className="page-title">
        <small className="eyebrow">DIGITAL LIBRARY</small>
        <h1>Explore <em>E-Books.</em></h1>
        <p>Discover books with real cover images from our digital collection.</p>
      </div>
      <div className="collection-banner ebook-banner">
        <img src="/images/optimized/reading-cafe-optimized.jpg" alt="A quiet reading corner with a book and warm light" loading="lazy" />
        <div><small className="eyebrow">READ AT YOUR PACE</small><strong>A whole library, wherever you are.</strong></div>
      </div>

      <div className="tools">
        <input type="search" value={ebookQuery} onChange={(event) => { setEbookQuery(event.target.value); setCatalogPage(1); }} placeholder="Search e-books by title, author or subject..." aria-label="Search e-books" />
        <select value={ebookCategory} onChange={(event) => { setEbookCategory(event.target.value); setCatalogPage(1); }} aria-label="Filter e-books by category">
          <option value="All">All categories</option>
          {ebookCategories.map((category) => <option key={category} value={category}>{category}</option>)}
        </select>
        <select value={ebookSort} onChange={(event) => { setEbookSort(event.target.value); setCatalogPage(1); }} aria-label="Sort e-books">
          <option value="title">Title A–Z</option>
          <option value="year">Newest</option>
          <option value="author">Author</option>
        </select>
      </div>

      <p className="result-count">
        {ebooksLoading
          ? `Loading books... ${ebooksTotal.toLocaleString()} found`
          : `${ebooksTotal.toLocaleString()} E-Books found`}
      </p>

      {ebooksLoading && ebooks.length === 0 ? (
        <div className="empty">
          <h3>Loading your digital library...</h3>
          <p>Please wait while book covers and details are fetched.</p>
        </div>
      ) : ebooks.length > 0 ? (
        <>
        <CatalogPagination page={visibleEbookPage} total={ebooksTotal} onPageChange={setCatalogPage} label="E-Books" />
        <div className="book-grid">
   {visibleEbooks.map(book => (
            <article className="book-card" key={book.id}>
              <div className="book-art" style={{ height: "300px", padding: "12px" }}>
                <EBookCover book={book} />
              </div>

              <div className="book-info">
                {hasDisplayableMetadata(book.category) && <small className="eyebrow">{book.category}</small>}
                <h3>{book.title}</h3>
                {hasDisplayableMetadata(book.author) && <p>{book.author}</p>}
                {hasDisplayableMetadata(book.year) && <p>{book.year}</p>}

                <div className="card-action-row">
                  <button className="btn outline" type="button" onClick={() => openEBookDetails(book)}>View Details</button>
                  <button className="btn" type="button" onClick={() => openEBookReader(book)}>Read Book</button>
                </div>

              </div>
            </article>
          ))}
        </div>
        <CatalogPagination page={visibleEbookPage} total={ebooksTotal} onPageChange={setCatalogPage} label="E-Books" />
        </>
      ) : (
        <div className="empty">
          <h3>No E-Books loaded</h3>
          <p>Check your internet connection and refresh the page.</p>
        </div>
      )}
    </main>
  );
}



else if (page === "Research Papers") {
  const papers = researchPapers;
  const paperPageCount = Math.max(1, Math.ceil(researchPapersTotal / CATALOG_PAGE_SIZE));
  const visiblePaperPage = Math.min(catalogPage, paperPageCount);
  const visiblePapers = papers;
  content = (
    <main className="container content">
      <div className="page-title"><small className="eyebrow">ACADEMIC COLLECTION</small><h1>Research <em>Papers.</em></h1><p>Explore academic research, technology and knowledge.</p></div>
      <div className="collection-banner research-banner">
        <img src="/images/optimized/study-desk-optimized.jpg" alt="Books and notes arranged on a research desk" loading="lazy" />
        <div><small className="eyebrow">IDEAS IN DEPTH</small><strong>Explore knowledge, evidence, and discovery.</strong></div>
      </div>
      <div className="tools">
        <input type="search" value={paperQuery} onChange={(event) => { setPaperQuery(event.target.value); setCatalogPage(1); }} placeholder="Search papers by title, author or description..." aria-label="Search research papers" />
        <select value={paperSubject} onChange={(event) => { setPaperSubject(event.target.value); setCatalogPage(1); }} aria-label="Filter research papers by subject">
          <option value="All">All subjects</option>
          {paperSubjects.map((subject) => <option key={subject} value={subject}>{subject}</option>)}
        </select>
        <select value={paperSort} onChange={(event) => { setPaperSort(event.target.value); setCatalogPage(1); }} aria-label="Sort research papers">
          <option value="year">Newest</option>
          <option value="title">Title A–Z</option>
          <option value="author">Author</option>
        </select>
      </div>
      <p className="result-count">{researchPapersTotal.toLocaleString()} research papers found</p>
      {researchPaperLoading && <div className="empty"><p>Opening the research paper...</p></div>}
      {papersLoading && papers.length === 0 ? <div className="empty"><h3>Loading research papers...</h3></div> : papers.length > 0 ? (
        <>
        <CatalogPagination page={visiblePaperPage} total={researchPapersTotal} onPageChange={setCatalogPage} label="Research papers" />
        <div className="book-grid research-grid">
          {visiblePapers.map((paper) => (
            <article className="book-card research-card" key={paper._id}>
              <div className="research-art"><ResearchPaperCover paper={paper} /></div>
              <div className="book-info research-info">
                {hasDisplayableMetadata(paper.subject) && <small className="eyebrow">{paper.subject}</small>}
                <h3>{paper.title}</h3>
                {hasDisplayableMetadata(paper.author) && <p>{paper.author}</p>}
                {hasDisplayableMetadata(paper.year) && <p>{paper.year}</p>}
                {hasDisplayableMetadata(paper.journal || paper.publication) && <p>{paper.journal || paper.publication}</p>}
                <button className="btn research-paper-button" onClick={() => openResearchPaper(paper)}>View Paper</button>
              </div>
            </article>
          ))}
        </div>
        <CatalogPagination page={visiblePaperPage} total={researchPapersTotal} onPageChange={setCatalogPage} label="Research papers" />
        </>
      ) : <div className="empty"><h3>No research papers available</h3></div>}
    </main>
  );
}
else if (page === "Authors") {
  const visibleAuthors = authors;
  const authorPageCount = Math.max(1, Math.ceil(authorsTotal / CATALOG_PAGE_SIZE));
  const visibleAuthorPage = Math.min(catalogPage, authorPageCount);
  const authorsOnPage = visibleAuthors;
  content = (
    <main className="container content authors-directory">
      <div className="page-title">
        <small className="eyebrow">THE LIBRENTIS COLLECTION</small>
        <h1>Authors <em>Directory.</em></h1>
        <p>Meet the writers represented in our Books and E-Books collection.</p>
      </div>
      <label className="author-search-wrap">
        <span>Search authors</span>
        <input type="search" value={authorQuery} onChange={(event) => { setAuthorQuery(event.target.value); setCatalogPage(1); }} placeholder="Search by author name" aria-label="Search authors by name" />
      </label>
      <p className="result-count">{authorsLoading ? "Loading authors..." : `${authorsTotal.toLocaleString()} ${authorsTotal === 1 ? "author" : "authors"} in the catalog`}</p>
      {authorsLoading && authors.length === 0 ? (
        <div className="empty"><h3>Loading authors...</h3><p>Finding authors from the available catalog.</p></div>
      ) : visibleAuthors.length ? (
        <>
        <CatalogPagination page={visibleAuthorPage} total={authorsTotal} onPageChange={setCatalogPage} label="Authors" />
        <div className="author-directory-grid">
          {authorsOnPage.map((author) => (
            <article className="author-directory-card" key={author.key}>
              <button className="author-card-main" onClick={() => openAuthorProfile(author)}>
                <span className="author-card-photo" style={{ "--author-hue": getNameHue(author.name) }}><AuthorPhoto author={author} /></span>
                <span className="author-card-copy">
                  <small className="eyebrow">AUTHOR</small>
                  <strong>{author.name}</strong>
                  {hasDisplayableMetadata(author.bio) && <span className="author-card-bio">{author.bio}</span>}
                  <span>{author.totalCount} available {author.totalCount === 1 ? "title" : "titles"}</span>
                </span>
              </button>
              <button className="btn author-card-cta" onClick={() => openAuthorProfile(author)}>View all</button>
            </article>
          ))}
        </div>
        <CatalogPagination page={visibleAuthorPage} total={authorsTotal} onPageChange={setCatalogPage} label="Authors" />
        </>
      ) : (
        <div className="empty"><h3>{authorQuery ? "No authors match your search" : "No authors available yet"}</h3><p>{authorQuery ? "Try another name." : "Authors will appear when Books or E-Books are available in the catalog."}</p></div>
      )}
    </main>
  );
}
else if (page === "Donate a Book") {
  content = (
    <main className="container content">
      <div className="page-title">
        <small className="eyebrow">SHARE THE JOY OF READING</small>
        <h1>Donate a Book</h1>
        <p>Share your books with readers and support our library community.</p>
      </div>

      <div className="donate-layout">
      <aside className="donate-image-panel">
        <img src="/images/donate/book-stack.jpg" alt="A reader carrying a stack of books to share" loading="lazy" />
        <div><small className="eyebrow">PASS A STORY ALONG</small><h2>Good books make their way around.</h2><p>Tell us what you would like to donate and our team will be in touch.</p></div>
      </aside>
      <form className="contact" onSubmit={(e) => {
        e.preventDefault();
        alert("Thank you! Your book donation request has been submitted as a frontend demo.");
        e.target.reset();
      }}>
        <label>Your Name</label>
        <input type="text" placeholder="Enter your full name" required />

        <label>Email Address</label>
        <input type="email" placeholder="Enter your email" required />

        <label>Book Title</label>
        <input type="text" placeholder="Enter book title" required />

        <label>Author Name</label>
        <input type="text" placeholder="Enter author name" required />

        <label>Book Category</label>
        <select required defaultValue="">
          <option value="" disabled>Select category</option>
          <option>Fiction</option>
          <option>Education</option>
          <option>Technology</option>
          <option>Research</option>
          <option>Other</option>
        </select>

        <label>Book Condition</label>
        <select required defaultValue="">
          <option value="" disabled>Select condition</option>
          <option>Brand New</option>
          <option>Like New</option>
          <option>Good</option>
          <option>Used</option>
        </select>

        <label>Upload Book Cover (Optional)</label>
        <input type="file" accept="image/*" />

        <label>Additional Details</label>
        <textarea placeholder="Tell us about your book..." rows="4" />

        <button className="btn" type="submit">Submit Donation</button>
      </form>
      </div>
    </main>
  );
}

 else if (page === "Contact") {
    content = (
      <main className="container content">
        <div className="page-title">
          <small className="eyebrow">SAY HELLO</small>
          <h1>We'd love to <em>hear from you.</em></h1>
          <p>Questions, suggestions, or a book recommendation? Send us a note.</p>
        </div>

        <div className="contact-layout">
        <div className="contact-photo"><img src="/images/optimized/reading-cafe-optimized.jpg" alt="A peaceful place to read and reflect" loading="lazy" /><div><small className="eyebrow">WE ARE HERE TO HELP</small><strong>Every good idea starts with a conversation.</strong></div></div>
        <form
          className="contact"
          onSubmit={e => {
            e.preventDefault();
            alert("Thank you! Your message was recorded in this prototype.");
          }}
        >
          <label>Your name<input required placeholder="Your name" /></label>
          <label>Email address<input type="email" required placeholder="you@example.com" /></label>
          <label>Subject<input required placeholder="How can we help?" /></label>
          <label>Message<textarea required placeholder="Write your message..." /></label>
          <button className="btn">Send message</button>
        </form>
        </div>
      </main>
    );
  }

  const isDetailPage = Boolean(chosen || selectedEbook || ebookReaderLoading || ebookReaderError || selectedResearchPaper || selectedAuthor);
  return (
    <div className="app">
      <header>
        <div className="container nav">
          <button className="brand" onClick={() => go("Home")}>
            <img className="brand-mark" src="/images/branding/librentis-mark.svg" alt="" />
            <span>
              <b>Librentis</b>
              <small>THE DIGITAL READING SPACE</small>
            </span>
          </button>

          <nav className={menu ? "open" : ""}>
            {nav.map(n => (
              <button
                key={n}
                className={page === n ? "active" : ""}
                onClick={() => go(n)}
              >
                {n}
              </button>
            ))}
          </nav>

          <div className="nav-tools">
            <span className={`realtime-connection ${realtimeStatus}`} role="status" aria-label={`Live updates ${realtimeStatus}`}>
              <i aria-hidden="true" />Live {realtimeStatus === "connected" ? "on" : realtimeStatus}
            </span>
            {authUser ? <><span className="nav-user">{authUser.name}</span><button className="auth-link" onClick={signOut}>Log out</button></> : <button className="auth-link" onClick={() => go("Login")}>Log in</button>}

            <button className="circle" onClick={() => go("Favourites")}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 4.6a5.4 5.4 0 0 0-7.6 0L12 5.8l-1.2-1.2a5.4 5.4 0 1 0-7.6 7.6l1.2 1.2L12 21l7.6-7.6 1.2-1.2a5.4 5.4 0 0 0 0-7.6Z"/></svg> {favs.length}
            </button>

            <button className="hamb" onClick={() => setMenu(v => !v)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg><span className="sr-only">Toggle navigation</span></button>
          </div>
        </div>
      </header>

      {catalogUnavailable && <aside className="catalog-unavailable" role="status">
        <strong>Live catalog temporarily unavailable.</strong> Librentis is still available, but catalog-backed pages need a connection to the library service.
      </aside>}

      {libraryActivity && <aside className="library-activity-toast" role="status" aria-live="polite">
        <span><b>Live library update</b><br />{libraryActivity.title} was {libraryActivity.action} ({libraryActivity.resource}).</span>
        <button type="button" onClick={() => setLibraryActivity(null)} aria-label="Dismiss live library update">×</button>
      </aside>}

      {content}

      {!isDetailPage && <section className="newsletter">
        <div className="container news-inner">
          <div>
            <small className="eyebrow">A LETTER FOR BOOK LOVERS</small>
            <h2>A little reading inspiration, <em>delivered.</em></h2>
            <p>Get new arrivals, recommendations, and Librentis updates.</p>
          </div>

          <form
            onSubmit={e => {
              e.preventDefault();
              setSubscribed(true);
              setEmail("");
            }}
          >
            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
              placeholder="Your email address"
            />
            <button type="submit">Join</button>
            {subscribed && <small>Thanks for subscribing!</small>}
          </form>
        </div>
      </section>}

      <footer>
        <div className="container foot">
          <div>
            <b>Librentis</b>
            <p>Discover stories. Explore ideas.<br />Find your next favourite chapter.</p>
          </div>

          <div>
            <b>Explore</b>
            {["Books","Categories","New Arrivals","Popular Books"].map(n => (
              <button key={n} onClick={() => go(n)}>{n}</button>
            ))}
          </div>

          <div>
            <b>About</b>
            {["About","Services","Events & Blog","Virtual Tour","Contact"].map(n => (
              <button key={n} onClick={() => go(n)}>{n}</button>
            ))}
          </div>

          <div>
            <b>Your space</b>
            {["Favourites","Reading List"].map(n => (
              <button key={n} onClick={() => go(n)}>{n}</button>
            ))}
          </div>
        </div>

        <div className="container copyright">
          Copyright 2026 Librentis - Digital library
        </div>
      </footer>
    </div>
  );
}

export default App;
