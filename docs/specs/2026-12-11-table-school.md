# Table School first slice

**Status** Accepted for implementation.

Players can open Table School from Home and practice two fixed Classic decisions on the regular table. The rent puzzle asks them to pay $1 while keeping their complete set. The Just Say No puzzle asks them whether to stop $1 rent or save their counter for a possible Deal Breaker.

Each choice uses the local engine and shows a short explanation of the resulting board. Retry restores the same puzzle position. School attempts live in memory and have no connection to match saves, history, stats, or rooms.

## Implementation plan

1. Wire the rent puzzle from Home to the existing web and iPhone table and its payment controls. Pilot both branches and retry before extending the puzzle list.
2. Add the Just Say No puzzle using the existing counter controls and a scripted Deal Breaker follow-up resolved by the same engine.
3. Check both engines against shared scenario inputs and outcome fixtures. Check the web entry with a lightweight integration test. Hand the iPhone screen check to the coordinated Mac run.

## Verification and demo

Run the web integration test from the repository root.

```sh
npm run test -- --maxWorkers=1 src/test/table-school.test.ts src/test/table-school-app.test.tsx
```

Run the shared fixture and both iPhone screen tests in the coordinated Mac session. The first UI test is the rent pilot and attaches the decision and the result screens. Use just that test name in the final command to review the pilot on its own.

```sh
swift test --package-path apps/ios/DealKit --filter TableSchoolTests
npm run verify -- --only TableSchoolUITests/testRentPaymentAndRetry,TableSchoolUITests/testSpendOrSaveJustSayNo --device phone
```

Start the web demo locally.

```sh
npm run dev -- --host 127.0.0.1 --port 5180 --strictPort
```

Open [the local app](http://127.0.0.1:5180/) on web or the app Home screen in the coordinated iPhone run. Choose **Table School**, then **Pay rent, keep your set**. Pay with a Brown property, read the result, tap **Retry**, and pay with the $1 bank card. In **Spend or save Just Say No**, play the counter on rent, read the result, tap **Retry**, and choose **Accept**. On web, use a landscape phone viewport such as 844 by 390. On iPhone, use the default Landscape Table preference.
