import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { validateQuery } from "../middleware/validate.js";
import { listCustomerReservations } from "../services/reservationService.js";

const listCustomerReservationsQuerySchema = {
  status: {
    type: "string",
    enum: ["active", "picked_up", "expired", "cancelled"],
  },
  page: { type: "integer", min: 1, default: 1 },
  limit: { type: "integer", min: 1, max: 100, default: 20 },
};

export function createCustomerRouter() {
  const router = Router();

  router.use(requireAuth, requireRole("customer"));

  router.get(
    "/reservations",
    validateQuery(listCustomerReservationsQuerySchema),
    async (req, res, next) => {
      try {
        const { status, page, limit } = req.validatedQuery;
        const result = await listCustomerReservations(req.user.id, {
          status,
          page,
          limit,
        });
        return res.status(200).json(result);
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
