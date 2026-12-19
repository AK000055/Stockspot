import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/auth.js";
import {
  validateBody,
  validateEmptyBody,
  validateObjectId,
} from "../middleware/validate.js";
import {
  createReservation,
  getReservationForRequest,
  cancelReservation,
  pickupReservation,
} from "../services/reservationService.js";

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;
const PHONE_REGEX = /^\d{10}$/;

const createReservationSchema = {
  productId: {
    type: "string",
    required: true,
    pattern: OBJECT_ID_REGEX,
    patternMessage: "productId must be a valid ObjectId",
  },
  shopperName: {
    type: "string",
    required: true,
    minLength: 2,
    maxLength: 80,
  },
  shopperPhone: {
    type: "string",
    required: true,
    pattern: PHONE_REGEX,
    patternMessage: "shopperPhone must be a 10-digit number",
  },
  quantity: {
    type: "number",
    required: true,
    integer: true,
    min: 1,
    max: 10,
  },
};

export function createReservationRouter() {
  const router = Router();

  router.post(
    "/",
    requireAuth,
    requireRole("customer"),
    validateBody(createReservationSchema),
    async (req, res, next) => {
      try {
        const reservation = await createReservation({
          ...req.body,
          customerId: req.user.id,
        });
        return res.status(201).json(reservation);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.get(
    "/:reservationId",
    requireAuth,
    validateObjectId("reservationId"),
    async (req, res, next) => {
      try {
        const reservation = await getReservationForRequest(
          req.params.reservationId,
          req.user
        );
        return res.status(200).json(reservation);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.patch(
    "/:reservationId/cancel",
    requireAuth,
    validateObjectId("reservationId"),
    validateEmptyBody,
    async (req, res, next) => {
      try {
        const reservation = await cancelReservation(req.params.reservationId, req.user);
        return res.status(200).json(reservation);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.patch(
    "/:reservationId/pickup",
    requireAuth,
    requireRole("store_admin"),
    validateObjectId("reservationId"),
    validateEmptyBody,
    async (req, res, next) => {
      try {
        const reservation = await pickupReservation(
          req.params.reservationId,
          req.user.id
        );
        return res.status(200).json(reservation);
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
