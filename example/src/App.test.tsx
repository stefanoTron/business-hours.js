import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";

/**
 * The example app, read through what it puts on the page. Times are pinned to
 * one language so that the words do not depend on the machine running the
 * tests; the dates are pinned to December 2026.
 */

const utc = (iso: string) => Date.parse(iso);

/** The page as it stands at an instant, in British English. */
function showAt(iso: string, locale = "en-GB") {
  vi.setSystemTime(utc(iso));
  return render(<App locale={locale} />);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
});

afterEach(() => {
  // One page per test: without the framework's globals the library does
  // not unmount by itself.
  cleanup();
  vi.useRealTimers();
});

describe("the example app", () => {
  it("says closed before the first opening of the day, and says when it opens", () => {
    // Monday 14 December 2026, 07:00 in Amsterdam.
    showAt("2026-12-14T06:00:00Z");
    expect(screen.getByRole("status").textContent).toBe("Closed");
    const change = screen.getByTestId("change");
    // The opening is later today, and the sign says so.
    expect(change.textContent).toBe("Opens today at 10:00");
    expect(change.querySelector("time")?.dateTime).toBe(
      "2026-12-14T09:00:00.000Z"
    );
  });

  it("says open during an opening, and says when it closes", () => {
    // 11:00 in Amsterdam, inside the morning opening.
    showAt("2026-12-14T10:00:00Z");
    expect(screen.getByRole("status").textContent).toBe("Open");
    const change = screen.getByTestId("change");
    expect(change.textContent).toBe("Closes today at 13:30");
    expect(change.querySelector("time")?.dateTime).toBe(
      "2026-12-14T12:30:00.000Z"
    );
  });

  it("looks past a closed day for the next opening", () => {
    // Monday 23:00: the day is over and Tuesday is closed.
    showAt("2026-12-14T22:00:00Z");
    expect(screen.getByTestId("change").textContent).toBe(
      "Opens Wed 16 Dec, 10:00"
    );
  });

  it("closes early on the day with hours of its own", () => {
    // Christmas Eve, 13:00 in Amsterdam.
    showAt("2026-12-24T12:00:00Z");
    expect(screen.getByRole("status").textContent).toBe("Open");
    expect(screen.getByTestId("change").textContent).toBe(
      "Closes today at 14:00"
    );
  });

  it("is closed all day on a day off", () => {
    // Christmas Day, noon.
    showAt("2026-12-25T11:00:00Z");
    expect(screen.getByRole("status").textContent).toBe("Closed");
    expect(screen.getByTestId("change").textContent).toBe(
      "Opens Sun 27 Dec, 10:00"
    );
  });

  it("names the table of hours, and marks the row of today", () => {
    showAt("2026-12-14T06:00:00Z");
    const table = screen.getByRole("table", { name: "Opening hours" });
    const rows = table.querySelectorAll("tr");
    expect(rows).toHaveLength(7);
    expect(rows[0]?.getAttribute("aria-current")).toBe("date");
    expect(rows[1]?.getAttribute("aria-current")).toBeNull();
  });

  it("keeps both clocks moving", () => {
    showAt("2026-12-14T06:00:00Z");
    expect(screen.getByTestId("clock-business").textContent).toBe(
      "Monday 14 December at 07:00:00 GMT+1"
    );
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByTestId("clock-business").textContent).toBe(
      "Monday 14 December at 07:00:01 GMT+1"
    );
    // The browser's own clock reads whatever this machine is set to; the
    // instant underneath is the same.
    expect(
      screen.getByTestId("clock-browser").querySelector("time")?.dateTime
    ).toBe("2026-12-14T06:00:01.000Z");
  });

  it("lists the week, with today's row marked", () => {
    showAt("2026-12-14T06:00:00Z");
    const rows = screen.getAllByRole("row");
    expect(rows.map((row) => row.textContent)).toEqual([
      "Monday10:00 – 13:30, 18:00 – 22:00",
      "TuesdayClosed",
      "Wednesday10:00 – 13:30, 18:00 – 22:00",
      "Thursday10:00 – 13:30, 18:00 – 22:00",
      "Friday10:00 – 13:30, 18:00 – 01:00",
      "Saturday10:00 – 01:00",
      "Sunday10:00 – 13:30, 17:00 – 24:00"
    ]);
    expect(rows.filter((row) => row.classList.contains("is-today"))).toEqual([
      rows[0]
    ]);
  });

  it("marks whichever day it is there", () => {
    // Just before midnight in Amsterdam it is still Monday; an hour later it
    // is Tuesday.
    const { unmount } = showAt("2026-12-14T22:59:00Z");
    expect(screen.getAllByRole("row")[0]?.classList).toContain("is-today");
    unmount();
    showAt("2026-12-14T23:01:00Z");
    expect(screen.getAllByRole("row")[1]?.classList).toContain("is-today");
  });

  it("lists the days off that are still to come", () => {
    showAt("2026-12-14T06:00:00Z");
    expect(
      screen.getAllByRole("listitem").map((item) => item.textContent)
    ).toEqual(["25 Dec 2026 – 26 Dec 2026", "31 Dec 2026 – 1 Jan 2027"]);
  });

  it("shows the configuration the answers come from", () => {
    showAt("2026-12-14T06:00:00Z");
    const shown = screen.getByTestId("configuration").textContent ?? "";
    expect(shown).toContain('"Tuesday": "closed"');
    expect(shown).toContain('"2026-12-24"');
  });

  it("shows the questions it asked and the answers as they came back", () => {
    showAt("2026-12-14T06:00:00Z");
    expect(screen.getByTestId("asked").textContent).toBe(
      [
        "isOpenNow()         false",
        "nextOpeningHour()   2026-12-14T09:00:00.000Z",
        "nextClosingHour()   2026-12-14T12:30:00.000Z"
      ].join("\n")
    );
  });

  it("follows the language it is given", () => {
    showAt("2026-12-14T06:00:00Z", "de-DE");
    const [monday, , , , , , sunday] = screen.getAllByRole("row");
    expect(monday?.textContent).toBe("Montag10:00 – 13:30, 18:00 – 22:00");
    expect(sunday?.textContent).toBe("Sonntag10:00 – 13:30, 17:00 – 24:00");
    expect(screen.getByRole("status").textContent).toBe("Closed");
  });
});
