import { Router } from "express";
import {
  LoginRequestSchema,
  SignupRequestSchema,
  UpdateProfileRequestSchema,
} from "@twiggy/shared";
import {
  hashPassword,
  requireAuth,
  sanitizeUser,
  signToken,
  verifyPassword,
} from "../lib/auth.js";
import { prisma } from "../lib/prisma.js";

export const authRouter = Router();
export const profileRouter = Router();

authRouter.post("/signup", async (req, res, next) => {
  try {
    const input = SignupRequestSchema.parse(req.body);
    const existing = await prisma.user.findUnique({
      where: { email: input.email },
    });
    if (existing) {
      res.status(409).json({
        error: {
          code: "EMAIL_EXISTS",
          message: "An account with this email already exists.",
        },
      });
      return;
    }

    const passwordHash = await hashPassword(input.password);
    const user = await prisma.user.create({
      data: {
        email: input.email,
        passwordHash,
        name: input.name,
        city: input.city,
        address: input.address,
        diet: input.diet,
        allergens: input.allergens,
        budget: input.budget,
        isEvalUser: false,
      },
    });

    const token = signToken({ userId: user.id });
    res.status(201).json({ token, user: sanitizeUser(user) });
  } catch (err) {
    next(err);
  }
});

authRouter.post("/login", async (req, res, next) => {
  try {
    const input = LoginRequestSchema.parse(req.body);
    const user = await prisma.user.findUnique({
      where: { email: input.email },
    });

    if (!user || !(await verifyPassword(input.password, user.passwordHash))) {
      res.status(401).json({
        error: {
          code: "INVALID_CREDENTIALS",
          message: "Invalid email or password.",
        },
      });
      return;
    }

    const token = signToken({ userId: user.id });
    res.json({ token, user: sanitizeUser(user) });
  } catch (err) {
    next(err);
  }
});

profileRouter.get("/", requireAuth, (req, res) => {
  res.json({ user: sanitizeUser(req.user!) });
});

profileRouter.patch("/", requireAuth, async (req, res, next) => {
  try {
    const input = UpdateProfileRequestSchema.parse(req.body);
    const updated = await prisma.user.update({
      where: { id: req.user!.id },
      data: input,
    });
    res.json({ user: sanitizeUser(updated) });
  } catch (err) {
    next(err);
  }
});
