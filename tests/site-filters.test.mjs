import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DESCRIPTION_TRUNCATE_LIMIT,
  buildFilterSearchParams,
  buildPluginPath,
  createSequenceGuard,
  formatFilterToggleLabel,
  getActiveFilterCount,
  hasActiveResettableFilters,
  isValidPluginId,
  parseFilterParams,
  parsePluginPath,
  shouldTruncateDescription,
} from "../site/filters.js";

function makeDefaultState(overrides = {}) {
  return {
    q: "",
    author: "",
    cat: "all",
    surface: "all",
    risk: "all",
    sort: "default",
    noCreds: false,
    npmOnly: false,
    bookmarksOnly: false,
    drawer: { open: false, pluginId: null },
    ...overrides,
  };
}

describe("site/filters.js — filter state, truncation, URL sync, and sequence guard", () => {
  it("getActiveFilterCount counts only collapsible drawer filters and rejects non-object state", () => {
    assert.equal(getActiveFilterCount(makeDefaultState()), 0);
    assert.equal(getActiveFilterCount({}), 0);

    // Sort, search query, and bookmarksOnly are intentionally excluded from drawer badge count.
    assert.equal(
      getActiveFilterCount(
        makeDefaultState({ q: "agent", sort: "updated", bookmarksOnly: true })
      ),
      0
    );

    assert.equal(getActiveFilterCount(makeDefaultState({ cat: "productivity" })), 1);
    assert.equal(
      getActiveFilterCount(makeDefaultState({ cat: "productivity", surface: "mcp_stdio" })),
      2
    );
    assert.equal(
      getActiveFilterCount(
        makeDefaultState({ cat: "productivity", surface: "mcp_stdio", risk: "low" })
      ),
      3
    );
    assert.equal(
      getActiveFilterCount(
        makeDefaultState({
          cat: "productivity",
          surface: "hooks",
          risk: "elevated",
          noCreds: true,
          npmOnly: true,
          sort: "name",
        })
      ),
      5
    );

    for (const invalid of [null, undefined, "all", 42, true]) {
      assert.throws(() => getActiveFilterCount(invalid), {
        name: "TypeError",
        message: /getActiveFilterCount requires a state object/,
      });
    }
  });

  it("hasActiveResettableFilters detects any non-default query, filter, sort, or saved state", () => {
    assert.equal(hasActiveResettableFilters(makeDefaultState()), false);
    assert.equal(hasActiveResettableFilters(makeDefaultState({ q: "   \t\n  " })), false);

    assert.equal(hasActiveResettableFilters(makeDefaultState({ q: "mcp" })), true);
    assert.equal(hasActiveResettableFilters(makeDefaultState({ author: "Domush" })), true);
    assert.equal(hasActiveResettableFilters(makeDefaultState({ cat: "devops" })), true);
    assert.equal(hasActiveResettableFilters(makeDefaultState({ surface: "sidebar_ui" })), true);
    assert.equal(hasActiveResettableFilters(makeDefaultState({ risk: "low" })), true);
    assert.equal(hasActiveResettableFilters(makeDefaultState({ noCreds: true })), true);
    assert.equal(hasActiveResettableFilters(makeDefaultState({ npmOnly: true })), true);
    assert.equal(hasActiveResettableFilters(makeDefaultState({ sort: "stars" })), true);
    assert.equal(hasActiveResettableFilters(makeDefaultState({ sort: "updated" })), true);
    assert.equal(hasActiveResettableFilters(makeDefaultState({ sort: "risk" })), true);
    assert.equal(hasActiveResettableFilters(makeDefaultState({ sort: "name" })), true);
    assert.equal(hasActiveResettableFilters(makeDefaultState({ bookmarksOnly: true })), true);

    for (const invalid of [null, undefined, "default", 0]) {
      assert.throws(() => hasActiveResettableFilters(invalid), {
        name: "TypeError",
        message: /hasActiveResettableFilters requires a state object/,
      });
    }
  });

  it("formatFilterToggleLabel formats zero and positive counts and rejects invalid inputs", () => {
    assert.equal(formatFilterToggleLabel(0), "Filters");
    assert.equal(formatFilterToggleLabel(1), "Filters (1)");
    assert.equal(formatFilterToggleLabel(4), "Filters (4)");

    for (const invalid of [-1, -100, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "2", null, undefined]) {
      assert.throws(() => formatFilterToggleLabel(invalid), {
        name: "TypeError",
        message: /formatFilterToggleLabel requires a non-negative integer activeCount/,
      });
    }
  });

  it("shouldTruncateDescription enforces exact 95-char trimmed boundary and non-string safety", () => {
    assert.equal(DESCRIPTION_TRUNCATE_LIMIT, 95);

    assert.equal(shouldTruncateDescription("a".repeat(95)), false);
    assert.equal(shouldTruncateDescription("a".repeat(96)), true);
    assert.equal(shouldTruncateDescription(`   ${"b".repeat(95)}   `), false);
    assert.equal(shouldTruncateDescription(`   ${"b".repeat(96)}   `), true);

    for (const emptyOrInvalid of ["", "     ", null, undefined, 123, {}, []]) {
      assert.equal(shouldTruncateDescription(emptyOrInvalid), false);
    }
  });

  it("parseFilterParams hydrates defaults, validates enums, and rejects non-string queries", () => {
    assert.deepEqual(parseFilterParams(), {
      q: "",
      author: "",
      cat: "all",
      surface: "all",
      risk: "all",
      sort: "default",
      noCreds: false,
      npmOnly: false,
      bookmarksOnly: false,
    });
    assert.deepEqual(parseFilterParams(""), {
      q: "",
      author: "",
      cat: "all",
      surface: "all",
      risk: "all",
      sort: "default",
      noCreds: false,
      npmOnly: false,
      bookmarksOnly: false,
    });

    assert.deepEqual(
      parseFilterParams(
        "?q=git%20helper&author=Domush&cat=developer-tools&surface=mcp_stdio&risk=elevated&sort=updated&nocreds=1&npm=1&saved=1"
      ),
      {
        q: "git helper",
        author: "Domush",
        cat: "developer-tools",
        surface: "mcp_stdio",
        risk: "elevated",
        sort: "updated",
        noCreds: true,
        npmOnly: true,
        bookmarksOnly: true,
      }
    );

    // Invalid enum values fall back safely; non-"1" boolean flags stay false.
    assert.deepEqual(
      parseFilterParams("surface=evil&risk=high&sort=arbitrary&nocreds=true&npm=yes&saved=0"),
      {
        q: "",
        author: "",
        cat: "all",
        surface: "all",
        risk: "all",
        sort: "default",
        noCreds: false,
        npmOnly: false,
        bookmarksOnly: false,
      }
    );

    for (const surface of ["all", "sidebar_ui", "prompt_only", "mcp_stdio", "mcp_remote", "hooks"]) {
      assert.equal(parseFilterParams(`surface=${surface}`).surface, surface);
    }
    for (const risk of ["all", "low", "elevated"]) {
      assert.equal(parseFilterParams(`risk=${risk}`).risk, risk);
    }
    for (const sort of ["default", "stars", "updated", "risk", "name"]) {
      assert.equal(parseFilterParams(`sort=${sort}`).sort, sort);
    }

    for (const invalid of [null, 42, {}, []]) {
      assert.throws(() => parseFilterParams(invalid), {
        name: "TypeError",
        message: /parseFilterParams requires a string query/,
      });
    }
  });

  it("buildFilterSearchParams omits defaults, trims q, gates deep-link plugin, and round-trips", () => {
    assert.equal(buildFilterSearchParams(makeDefaultState()).toString(), "");
    assert.equal(
      buildFilterSearchParams(
        makeDefaultState({
          q: "   ",
          drawer: { open: false, pluginId: "acme/closed" },
        })
      ).toString(),
      ""
    );
    assert.equal(
      buildFilterSearchParams(
        makeDefaultState({
          drawer: { open: true, pluginId: "" },
        })
      ).toString(),
      ""
    );

    const activeState = makeDefaultState({
      q: "  vector search  ",
      author: "acme",
      cat: "ai",
      surface: "mcp_remote",
      risk: "low",
      sort: "name",
      noCreds: true,
      npmOnly: true,
      bookmarksOnly: true,
      drawer: { open: true, pluginId: "acme/vector-search" },
    });

    const params = buildFilterSearchParams(activeState);
    assert.equal(params.get("q"), "vector search");
    assert.equal(params.get("author"), "acme");
    assert.equal(params.get("cat"), "ai");
    assert.equal(params.get("surface"), "mcp_remote");
    assert.equal(params.get("risk"), "low");
    assert.equal(params.get("sort"), "name");
    assert.equal(params.get("nocreds"), "1");
    assert.equal(params.get("npm"), "1");
    assert.equal(params.get("saved"), "1");
    assert.equal(params.has("plugin"), false);

    const hydrated = parseFilterParams(params.toString());
    assert.deepEqual(hydrated, {
      q: "vector search",
      author: "acme",
      cat: "ai",
      surface: "mcp_remote",
      risk: "low",
      sort: "name",
      noCreds: true,
      npmOnly: true,
      bookmarksOnly: true,
    });

    for (const invalid of [null, undefined, "state", 99]) {
      assert.throws(() => buildFilterSearchParams(invalid), {
        name: "TypeError",
        message: /buildFilterSearchParams requires a state object/,
      });
    }
  });

  it("isValidPluginId, buildPluginPath, and parsePluginPath enforce clean path routing and reject traversal", () => {
    assert.equal(isValidPluginId("acme/sample-plugin"), true);
    assert.equal(buildPluginPath("acme/sample-plugin"), "plugins/acme/sample-plugin/");
    assert.equal(
      parsePluginPath("/antigravity-plugin-registry/plugins/acme/sample-plugin/", "/antigravity-plugin-registry/"),
      "acme/sample-plugin"
    );
    assert.equal(
      parsePluginPath("/plugins/acme/sample-plugin", "/"),
      "acme/sample-plugin"
    );
    assert.equal(parsePluginPath("/antigravity-plugin-registry/", "/antigravity-plugin-registry/"), null);

    for (const badId of ["", "../etc", "acme/..", "acme/.", 'evil/"<script>', "only-one-part", null]) {
      assert.equal(isValidPluginId(badId), false);
      assert.equal(buildPluginPath(badId), "");
    }

    assert.equal(parsePluginPath("/plugins/acme/../", "/"), null);
    assert.equal(parsePluginPath("/plugins/%ZZ/bad/", "/"), null);
    assert.throws(() => parsePluginPath(null, "/"), {
      name: "TypeError",
      message: /parsePluginPath requires a string pathname/,
    });
  });

  it("createSequenceGuard generates monotonic tokens and rejects stale or invalidated tokens", () => {
    const guardA = createSequenceGuard();
    const guardB = createSequenceGuard();

    assert.equal(guardA.isCurrent(0), false);
    assert.equal(guardA.isCurrent(-1), false);
    assert.equal(guardA.isCurrent(null), false);
    assert.equal(guardA.isCurrent(undefined), false);

    const t1 = guardA.next();
    assert.equal(t1, 1);
    assert.equal(guardA.isCurrent(t1), true);

    const t2 = guardA.next();
    assert.equal(t2, 2);
    assert.equal(guardA.isCurrent(t1), false);
    assert.equal(guardA.isCurrent(t2), true);

    // Independent sequence guard remains at its own counter.
    assert.equal(guardB.next(), 1);
    assert.equal(guardA.isCurrent(t2), true);

    const inv = guardA.invalidate();
    assert.equal(inv, 3);
    assert.equal(guardA.isCurrent(t1), false);
    assert.equal(guardA.isCurrent(t2), false);

    const t3 = guardA.next();
    assert.equal(t3, 4);
    assert.equal(guardA.isCurrent(inv), false);
    assert.equal(guardA.isCurrent(t3), true);
  });
});
