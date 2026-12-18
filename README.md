# StockSpot

Find nearby stores with a product variant in stock right now and reserve it for 30-minute pickup.

## Implementation notes

- Mongoose `findOneAndUpdate` uses `{ returnDocument: "after" }` instead of `{ new: true }` (identical behavior, avoids Mongoose 9 deprecation warnings).
- `server/src/services/productService.js` chains `.session(session)` on `Reservation.exists(...)` rather than passing `{ session }` as a second argument, matching Mongoose's `Model.exists` query API.
