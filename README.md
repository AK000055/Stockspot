# StockSpot

Find nearby stores with a product variant in stock right now and reserve it for 30-minute pickup.

## Implementation notes

- Mongoose `findOneAndUpdate` uses `{ returnDocument: "after" }` instead of `{ new: true }` (identical behavior, avoids Mongoose 9 deprecation warnings).
- `server/src/services/productService.js` chains `.session(session)` on `Reservation.exists(...)` rather than passing `{ session }` as a second argument, matching Mongoose's `Model.exists` query API.

## Frontend deviations

- **Inventory layout breakpoint (`1024px` / `lg`)**: `client/src/pages/InventoryPage.jsx` displays stacked cards below `1024px` (`lg:hidden`) and renders the multi-column inventory `<table>` starting at `lg` (`hidden lg:block`) instead of `md` (`768px`), preventing horizontal table overflow on `768px` tablet viewports.
- **Vite bundle chunk splitting**: `client/vite.config.js` configures `build.rolldownOptions.output.codeSplitting` with dedicated `react-vendor` (`react`, `react-dom`, `react-router`, `react-router-dom`) and `motion-vendor` (`framer-motion`) chunks so `npm run build` completes with zero chunk-size warnings.
- **Post-screenshot UI polish commit (`5615fe9`)**: Added `fix: polish mobile navbar wrap, sort select width, and empty holds title` to keep top-bar navigation labels on one line at `375px` (`Navbar.jsx`), widen the search sort dropdown (`sm:w-52` in `SearchPage.jsx`) so labels do not clip, and change the empty `All` reservations heading from `"No all holds"` to `"No reservations yet"` (`ReservationsPage.jsx`).
