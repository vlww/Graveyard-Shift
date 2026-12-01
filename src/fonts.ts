/**
 * Font loading for canvas text.
 *
 * Canvas text bakes in whatever font is resolved at draw time, so every font
 * face must be loaded before the renderer draws any text. `loadFonts` awaits
 * `document.fonts.load` for each family and resolves once all faces have either
 * loaded or the timeout has elapsed.
 *
 * It is designed to never reject: a font that fails to load, a missing
 * `document.fonts` API, or a slow network must not block the game from
 * starting. The caller proceeds with the best-available face after the
 * timeout (Requirement 3.2). The returned `ok` flag reports whether every
 * requested face resolved in time, so the caller can redraw later if desired
 * (Requirement 3.3).
 */
export interface FontsResult {
  /** True when every requested face loaded before the timeout. */
  ok: boolean;
}

/** A sentinel size+family used to request a face via `document.fonts.load`. */
function faceSpec(family: string): string {
  // Quote the family so names with spaces (e.g. "Press Start 2P") are valid.
  return `16px "${family}"`;
}

/**
 * Await `document.fonts.load` for each requested family, resolving even on
 * failure.
 *
 * @param families    Font family names to load (e.g. "Press Start 2P").
 * @param timeoutMs   Fallback timeout in milliseconds (default 3000). After
 *                    this elapses the promise resolves with `ok: false`
 *                    regardless of outstanding loads.
 * @returns A promise that always resolves (never rejects) with a result flag.
 */
export function loadFonts(
  families: string[],
  timeoutMs = 3000,
): Promise<FontsResult> {
  // No Font Loading API (or no DOM): nothing to await, report not-ok so the
  // caller knows the intended faces may be unavailable.
  if (
    typeof document === "undefined" ||
    typeof (document as Document).fonts === "undefined"
  ) {
    return Promise.resolve({ ok: false });
  }

  const fonts = document.fonts;

  return new Promise<FontsResult>((resolve) => {
    let settled = false;
    const finish = (ok: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok });
    };

    // Hard fallback: proceed with best-available faces after the timeout.
    const timer = setTimeout(() => finish(false), timeoutMs);

    // Load every face; swallow per-face rejections so one failure does not
    // reject the whole batch.
    const loads = families.map((family) =>
      fonts.load(faceSpec(family)).then(
        () => true,
        () => false,
      ),
    );

    Promise.all(loads).then(
      (results) => finish(results.every((loaded) => loaded)),
      // Promise.all here cannot reject (each load is caught above), but guard
      // anyway so the promise still resolves.
      () => finish(false),
    );
  });
}
