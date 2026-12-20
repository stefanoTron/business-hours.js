# The example app

A shop door that knows the hours: one restaurant in Amsterdam, read through
[business-hours.js](https://github.com/stefanoTron/business-hours.js). The page
says whether the place is open right now and when that changes, and prints the
hours of the week and the days off still to come.

It is online at
[stefanotron.github.io/business-hours.js](https://stefanotron.github.io/business-hours.js/).

It is built with Vite, React and TypeScript, and uses nothing else but the
library.

## Run it

From the root of the repository:

```
pnpm install
pnpm --filter business-hours-example dev
```

Then open the address Vite prints. The script builds the library first: the
example imports it from the checkout next to it, not from a registry.

To get the page as files instead, run
`pnpm --filter business-hours-example build`. They end up in `dist/` here, with
relative paths, so they can be served from any folder.

## Read it

- `src/App.tsx` creates one `BusinessHours` and asks it everything on each
  tick: `isOpenNow`, `nextOpeningHour`, `nextClosingHour`, `formatWeeklyHours`
  and `getHolidays`.
- `src/hours.ts` writes the configuration for whichever year it is. The week
  comes from `hours.json`; the days off and the one date with hours of its own,
  Christmas Eve, are dated afresh each year so the example does not go stale.
- `src/useNow.ts` is the hook that keeps the page on the current second. One
  instant is shared by the sign and both clocks, so they cannot disagree.

The names of the weekdays and the times follow the language of the browser.
To choose one, give `App` a `locale` prop, for instance `<App locale="de-DE" />`.
The words of the page itself are English.

## Use the library in your own project

Install it and import it:

```
npm install business-hours.js
```

It is on JSR as well:

```
pnpm add jsr:@stefanotron/business-hours
```

```js
import businessHours from "business-hours.js";
```

This example instead names `workspace:*` as its dependency, which is how a
workspace package refers to the package at its root.

## Test it

`pnpm test` at the root runs the example's tests together with the library's.
They are in `src/App.test.tsx` and pin the page to single instants.
