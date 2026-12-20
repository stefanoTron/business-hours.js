import { Fragment, useMemo } from "react";
import { BusinessHours } from "business-hours.js";
import { hoursFor, timeZone } from "./hours";
import { useNow } from "./useNow";

/**
 * The example: a shop door that knows the hours.
 *
 * Everything on the page is an answer from the library for one schedule and
 * the current instant. Pass a language tag to see the weekday names and times
 * in another locale; without one, the browser's own is used.
 */

// The year and the weekday are looked up in English whatever language the
// page is shown in, so that the row for today can be found.
const LOOKUP_LOCALE = "en-US";
const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday"
];

function formatters(locale: string | undefined) {
  const inZone = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone });
  return {
    clock: inZone({
      weekday: "long",
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
      timeZoneName: "shortOffset"
    }),
    change: inZone({
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    }),
    day: inZone({ weekday: "short", day: "numeric", month: "short" }),
    time: inZone({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
    browser: new Intl.DateTimeFormat(locale, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
      timeZoneName: "shortOffset"
    }),
    // A day off is a date, not an instant: it has no zone.
    dayOff: new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC"
    })
  };
}

export default function App({ locale }: { locale?: string }) {
  const now = useNow(1000);
  const f = useMemo(() => formatters(locale), [locale]);

  const year = Number(
    new Intl.DateTimeFormat(LOOKUP_LOCALE, {
      year: "numeric",
      timeZone
    }).format(now)
  );
  // The configuration is written for the year it is there. The library reads
  // it once and remembers the answers to the questions it has been asked.
  const config = useMemo(() => hoursFor(year), [year]);
  const business = useMemo(() => new BusinessHours(config), [config]);

  const open = business.isOpenNow(now);
  const weekday = new Intl.DateTimeFormat(LOOKUP_LOCALE, {
    weekday: "long",
    timeZone
  }).format(now);
  const daysOff = business.getHolidays(now);
  const week = business.formatWeeklyHours({ locale });

  // The sign says when the state changes: the next closing while open, the
  // next opening while closed.
  const nextOpening = business.nextOpeningHour(now);
  const nextClosing = business.nextClosingHour(now);
  const changeAt = open ? nextClosing : nextOpening;
  const isToday = (instant: Date) =>
    f.day.format(instant) === f.day.format(now);
  const dayOff = (date: string) =>
    f.dayOff.format(Date.parse(`${date}T00:00:00Z`));
  // The library answers with Date objects; the page shows them as they travel.
  const answer = (value: Date | null) =>
    value === null ? "null" : value.toISOString();

  // The library's rows run from Monday; this index counts from Sunday.
  const todaysRow = (WEEKDAYS.indexOf(weekday) + 6) % 7;

  const asked = [
    `isOpenNow()         ${open}`,
    `nextOpeningHour()   ${answer(nextOpening)}`,
    `nextClosingHour()   ${answer(nextClosing)}`
  ].join("\n");

  return (
    <main className="door" data-state={open ? "open" : "closed"}>
      <header className="door-header">
        <h1>business-hours.js</h1>
        <p>One restaurant in Amsterdam, read through the library.</p>
      </header>

      <section className="door-left">
        <div className="sign">
          <p className="sign-state" role="status">
            {open ? "Open" : "Closed"}
          </p>
          <p className="sign-change" data-testid="change">
            {changeAt === null ? (
              open ? (
                "Never closes"
              ) : (
                "Never opens"
              )
            ) : (
              <>
                {open ? "Closes" : "Opens"}{" "}
                <time dateTime={changeAt.toISOString()}>
                  {isToday(changeAt)
                    ? `today at ${f.time.format(changeAt)}`
                    : f.change.format(changeAt)}
                </time>
              </>
            )}
          </p>
        </div>

        <dl className="clocks">
          <dt>At the business</dt>
          <dd data-testid="clock-business">
            <time dateTime={new Date(now).toISOString()}>
              {f.clock.format(now)}
            </time>
          </dd>
          <dt>Your clock</dt>
          <dd data-testid="clock-browser">
            <time dateTime={new Date(now).toISOString()}>
              {f.browser.format(now)}
            </time>
          </dd>
        </dl>

        <section className="card">
          <h2>What the page asked</h2>
          <pre className="asked" data-testid="asked">
            {asked}
          </pre>
        </section>
      </section>

      <section className="door-right">
        <section className="card">
          <h2>Hours</h2>
          <table className="week" aria-label="Opening hours">
            <tbody>
              {week.map((day, index) => (
                <tr
                  key={day.weekday}
                  className={index === todaysRow ? "is-today" : undefined}
                  aria-current={index === todaysRow ? "date" : undefined}
                >
                  <th scope="row">{day.weekday}</th>
                  <td>
                    {/* One period to a line at most: the times are built from
                        the list, not from `text`, so that each stays whole. */}
                    {day.periods.map((period, position) => (
                      <Fragment key={position}>
                        {position > 0 && ", "}
                        <span className="period">
                          {period.from} – {period.to}
                        </span>
                      </Fragment>
                    ))}
                    {day.closed && day.text}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="card">
          <h2>Days off</h2>
          {daysOff.length === 0 ? (
            <p className="none">None coming up.</p>
          ) : (
            <ul className="days-off">
              {daysOff.map((period) => (
                <li key={period.startDate}>
                  {period.startDate === period.endDate
                    ? dayOff(period.startDate)
                    : `${dayOff(period.startDate)} – ${dayOff(period.endDate)}`}
                </li>
              ))}
            </ul>
          )}
        </section>

        <details className="card">
          <summary>The configuration</summary>
          <pre data-testid="configuration">
            {JSON.stringify(config, null, 2)}
          </pre>
        </details>
      </section>
    </main>
  );
}
