import { randomBytes, randomUUID } from "node:crypto";
import { Router } from "express";
import { EvalTokenRequestSchema } from "@twiggy/shared";
import { hashPassword, signToken } from "../lib/auth.js";
import { prisma } from "../lib/prisma.js";

export const evalRouter = Router();

evalRouter.post("/token", async (req, res, next) => {
  try {
    const input = EvalTokenRequestSchema.parse(req.body);
    const id = randomUUID();
    const passwordHash = await hashPassword(randomBytes(24).toString("hex"));

    const user = await prisma.user.create({
      data: {
        id,
        email: `eval-${id}@twiggy.local`,
        passwordHash,
        name: `Eval User (${input.diet})`,
        city: input.city,
        address: `100 MG Road, ${input.city}`,
        diet: input.diet,
        allergens: input.allergens,
        budget: Math.round(input.budget),
        isEvalUser: true,
      },
    });

    const token = signToken({ userId: user.id });
    res.json({ token });
  } catch (err) {
    next(err);
  }
});
